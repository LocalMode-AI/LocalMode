/**
 * @file session-isolation.test.ts
 * @description Independent calls on one Chrome AI language model never share a
 * conversation, and no call leaves a Prompt API session behind. Runs the public API over a
 * stand-in for `window.LanguageModel` that keeps history as the Prompt API documents it.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateText, streamText, type StreamChunk } from '@localmode/core';
import { ChromeAILanguageModel, chromeAI } from '../src/index.js';
import { FakePromptAPI, type FakePromptAPIOptions } from './helpers/fake-prompt-api.js';

function install(options?: FakePromptAPIOptions): FakePromptAPI {
  const api = new FakePromptAPI(options);
  vi.stubGlobal('self', { LanguageModel: api.factory });
  return api;
}

async function readAll(stream: AsyncIterable<StreamChunk>): Promise<{ text: string; last: StreamChunk }> {
  let text = '';
  let last: StreamChunk | undefined;
  for await (const chunk of stream) {
    text += chunk.text;
    last = chunk;
  }
  return { text, last: last! };
}

/** Let queued callbacks and the fake's timers run */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** Wait for a moment in the middle of a call; the fake's steps last a few milliseconds */
const soon = (check: () => void) => vi.waitFor(check, { interval: 1 });

const PRIVATE = 'My account number is 4471.';
const OTHER = 'Name a colour.';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ChromeAILanguageModel: independent calls do not share a conversation', () => {
  it('two generateText() calls: the second sees neither the first prompt nor its answer', async () => {
    const api = install();
    const model = chromeAI.languageModel();

    const first = await generateText({ model, prompt: PRIVATE });
    const second = await generateText({ model, prompt: OTHER });

    expect(first.text).toBe(`<user:${PRIVATE}>`);
    expect(second.text).toBe(`<user:${OTHER}>`);
    expect(api.prompts[1].transcript).toEqual([{ role: 'user', content: OTHER }]);
  });

  it('two streamText() calls: the second sees neither the first prompt nor its answer', async () => {
    const api = install();
    const model = chromeAI.languageModel();

    const first = await readAll((await streamText({ model, prompt: PRIVATE })).stream);
    const second = await readAll((await streamText({ model, prompt: OTHER })).stream);

    expect(first.text).toBe(`<user:${PRIVATE}>`);
    expect(second.text).toBe(`<user:${OTHER}>`);
    expect(api.prompts[1].transcript).toEqual([{ role: 'user', content: OTHER }]);
  });

  it('doGenerate() after doStream() starts clean, and so does doStream() after doGenerate()', async () => {
    install();
    const model = new ChromeAILanguageModel();

    await readAll(model.doStream({ prompt: 'one' }));
    expect((await model.doGenerate({ prompt: 'two' })).text).toBe('<user:two>');
    expect((await readAll(model.doStream({ prompt: 'three' }))).text).toBe('<user:three>');
  });

  it('two calls at the same time each run in their own conversation over one created session', async () => {
    const api = install();
    const model = new ChromeAILanguageModel();

    const [generated, streamed] = await Promise.all([
      model.doGenerate({ prompt: PRIVATE }),
      readAll(model.doStream({ prompt: OTHER })),
    ]);

    expect(generated.text).toBe(`<user:${PRIVATE}>`);
    expect(streamed.text).toBe(`<user:${OTHER}>`);
    expect(api.createCalls).toHaveLength(1);
    expect(api.live()).toHaveLength(1);
  });

  it('every call still gets the system prompt and the messages the caller passed', async () => {
    const api = install();
    const model = new ChromeAILanguageModel({ systemPrompt: 'Be brief.' });
    const messages = [
      { role: 'user' as const, content: 'Hi' },
      { role: 'assistant' as const, content: 'Hello' },
    ];

    await model.doGenerate({ prompt: 'A', messages });
    await model.doGenerate({ prompt: 'B', messages });

    expect(api.prompts[1].transcript).toEqual([
      { role: 'system', content: 'Be brief.' },
      ...messages,
      { role: 'user', content: 'B' },
    ]);
    expect(api.createCalls).toHaveLength(1);
  });

  it('many long calls never fill the context window', async () => {
    const api = install({ contextWindow: 1000, delayMs: 0, respond: () => 'x'.repeat(400) });
    const model = new ChromeAILanguageModel();

    for (let i = 0; i < 12; i++) await readAll(model.doStream({ prompt: 'p'.repeat(1600) }));

    expect(api.sessions.reduce((n, s) => n + s.overflows, 0)).toBe(0);
    expect(api.prompts.every((p) => p.transcript.length === 1)).toBe(true);
  });

  it('reports the same usage for the same call, whatever ran before it', async () => {
    install({ respond: () => 'ok' });
    const model = new ChromeAILanguageModel({ systemPrompt: 'Be brief.' });

    const first = await model.doGenerate({ prompt: 'Count these tokens.' });
    const second = await model.doGenerate({ prompt: 'Count these tokens.' });
    const { last } = await readAll(model.doStream({ prompt: 'Count these tokens.' }));

    const { durationMs: _first, ...expected } = first.usage;
    expect(expected.inputTokens).toBeGreaterThan(0);
    expect(second.usage).toMatchObject(expected);
    expect(last.usage).toMatchObject(expected);
  });
});

describe('ChromeAILanguageModel: calls end without leaving a session behind', () => {
  it('abort during doGenerate() rejects with AbortError and the next call is clean', async () => {
    const api = install({ delayMs: 15 });
    const model = new ChromeAILanguageModel();
    await model.warmUp();

    const controller = new AbortController();
    const call = model.doGenerate({ prompt: PRIVATE, abortSignal: controller.signal });
    await soon(() => expect(api.prompts).toHaveLength(1));
    controller.abort();

    await expect(call).rejects.toMatchObject({ name: 'AbortError' });
    expect(api.live()).toHaveLength(1);
    expect((await model.doGenerate({ prompt: OTHER })).text).toBe(`<user:${OTHER}>`);
    expect(api.createCalls).toHaveLength(1);
  });

  it('abort during doStream() rejects with AbortError and the next call is clean', async () => {
    const api = install({ delayMs: 2 });
    const model = new ChromeAILanguageModel();
    const controller = new AbortController();

    const run = (async () => {
      for await (const chunk of model.doStream({ prompt: PRIVATE, abortSignal: controller.signal })) {
        if (!chunk.done) controller.abort();
      }
    })();

    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(api.live()).toHaveLength(1);
    expect((await readAll(model.doStream({ prompt: OTHER }))).text).toBe(`<user:${OTHER}>`);
    expect(api.createCalls).toHaveLength(1);
  });

  it('aborting the signal of a finished call does not take the model down', async () => {
    const api = install();
    const model = new ChromeAILanguageModel();
    const controller = new AbortController();

    await model.doGenerate({ prompt: 'one', abortSignal: controller.signal });
    controller.abort();

    expect((await model.doGenerate({ prompt: 'two' })).text).toBe('<user:two>');
    expect(api.createCalls).toHaveLength(1);
  });

  it('aborting one of two calls that wait for the same session leaves the other running', async () => {
    const api = install({ delayMs: 15 });
    const model = new ChromeAILanguageModel();
    const controller = new AbortController();

    const aborted = model.doGenerate({ prompt: 'one', abortSignal: controller.signal });
    const kept = model.doGenerate({ prompt: 'two' });
    await soon(() => expect(api.createCalls).toHaveLength(1));
    controller.abort();

    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
    expect((await kept).text).toBe('<user:two>');
    expect(api.createCalls).toHaveLength(1);
    expect(api.live()).toHaveLength(1);
  });

  it('aborting the only call that waits for a session cancels its creation', async () => {
    const api = install({ delayMs: 20 });
    const model = new ChromeAILanguageModel();
    const controller = new AbortController();

    const call = model.doGenerate({ prompt: 'one', abortSignal: controller.signal });
    await soon(() => expect(api.createCalls).toHaveLength(1));
    controller.abort();

    await expect(call).rejects.toMatchObject({ name: 'AbortError' });
    expect(api.createCalls[0].signal?.aborted).toBe(true);
    await settle();
    expect(api.live()).toHaveLength(0);
    expect((await model.doGenerate({ prompt: 'two' })).text).toBe('<user:two>');
  });

  it('a failed prompt is reported, its session destroyed, and the next call is clean', async () => {
    const api = install();
    const model = new ChromeAILanguageModel();

    api.failNextPrompt = new DOMException('Something broke.', 'UnknownError');
    await expect(model.doGenerate({ prompt: 'one' })).rejects.toMatchObject({ code: 'chrome-ai-generation-failed' });
    expect(api.live()).toHaveLength(1);

    api.failNextPrompt = new DOMException('Something broke.', 'UnknownError');
    await expect(readAll(model.doStream({ prompt: 'two' }))).rejects.toMatchObject({
      code: 'chrome-ai-generation-failed',
    });
    expect(api.live()).toHaveLength(1);

    expect((await model.doGenerate({ prompt: 'three' })).text).toBe('<user:three>');
    expect(api.createCalls).toHaveLength(1);
  });

  it('a stop sequence ends the stream, cancels the generation and destroys the session', async () => {
    const api = install({ respond: () => 'keep this STOP and drop all of this text' });
    const model = new ChromeAILanguageModel();

    const { text, last } = await readAll(model.doStream({ prompt: 'one', stopSequences: ['STOP'] }));

    expect(text).toBe('keep this ');
    expect(last).toMatchObject({ done: true, finishReason: 'stop' });
    expect(api.prompts[0].session.cancelledStreams).toBe(1);
    expect(api.prompts[0].session.destroyed).toBe(true);
    expect(api.live()).toHaveLength(1);
  });

  it('a consumer that leaves the stream early cancels the generation and destroys the session', async () => {
    const api = install();
    const model = new ChromeAILanguageModel();

    const { stream } = await streamText({ model, prompt: PRIVATE });
    for await (const _chunk of stream) break;
    await settle();

    expect(api.prompts[0].session.cancelledStreams).toBe(1);
    expect(api.prompts[0].session.destroyed).toBe(true);
    expect(api.live()).toHaveLength(1);
    expect((await model.doGenerate({ prompt: OTHER })).text).toBe(`<user:${OTHER}>`);
  });

  it('the session is gone when the final chunk arrives, even if the consumer never asks for more', async () => {
    const api = install({ respond: () => 'ok' });
    const iterator = new ChromeAILanguageModel().doStream({ prompt: 'one' })[Symbol.asyncIterator]();

    let result = await iterator.next();
    while (!result.value.done) result = await iterator.next();

    expect(api.prompts[0].session.destroyed).toBe(true);
    expect(api.live()).toHaveLength(1);
  });

  it('changing the settings while a call runs does not break that call', async () => {
    const api = install({ delayMs: 3 });
    const model = new ChromeAILanguageModel();

    const running = model.doGenerate({ prompt: 'one', systemPrompt: 'A' });
    await soon(() => expect(api.prompts).toHaveLength(1));
    const [first, second] = await Promise.all([running, model.doGenerate({ prompt: 'two', systemPrompt: 'B' })]);

    expect(first.text).toBe('<user:one>');
    expect(second.text).toBe('<user:two>');
    expect(api.live()).toHaveLength(1);
  });

  it('two calls with different settings started together both complete', async () => {
    const api = install({ delayMs: 3 });
    const model = new ChromeAILanguageModel();

    await Promise.all([
      model.doGenerate({ prompt: 'one', systemPrompt: 'A' }),
      model.doGenerate({ prompt: 'two', systemPrompt: 'B' }),
    ]);

    expect(api.prompts.map((p) => p.transcript.map((t) => t.content)).sort()).toEqual([
      ['A', 'one'],
      ['B', 'two'],
    ]);
    expect(api.live()).toHaveLength(1);
  });
});

describe('ChromeAILanguageModel: destroy()', () => {
  it('ends running calls with AbortError and leaves no session', async () => {
    const api = install({ delayMs: 15 });
    const model = new ChromeAILanguageModel();

    const generate = model.doGenerate({ prompt: 'one' });
    const stream = readAll(model.doStream({ prompt: 'two' }));
    const outcomes = Promise.allSettled([generate, stream]);
    await soon(() => expect(api.prompts).toHaveLength(2));
    model.destroy();

    for (const outcome of await outcomes) {
      expect(outcome).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } });
    }
    expect(api.live()).toHaveLength(0);
    expect(model.isReady()).toBe(false);
    expect((await model.doGenerate({ prompt: 'three' })).text).toBe('<user:three>');
  });

  it('while a call waits for its session: the call ends with AbortError and nothing is created later', async () => {
    const api = install({ delayMs: 10 });
    const model = new ChromeAILanguageModel();

    const call = model.doGenerate({ prompt: 'one' });
    const outcome = expect(call).rejects.toMatchObject({ name: 'AbortError' });
    await soon(() => expect(api.createCalls).toHaveLength(1));
    model.destroy();

    await outcome;
    await settle();
    expect(api.live()).toHaveLength(0);
    expect(api.createCalls).toHaveLength(1);
    expect(model.isReady()).toBe(false);
  });

  it('while a clone is being made: the call ends with AbortError and nothing is created later', async () => {
    const api = install({ delayMs: 10 });
    const model = new ChromeAILanguageModel();
    await model.warmUp();

    const call = model.doGenerate({ prompt: 'one' });
    const outcome = expect(call).rejects.toMatchObject({ name: 'AbortError' });
    await Promise.resolve();
    model.destroy();

    await outcome;
    await settle();
    expect(api.live()).toHaveLength(0);
    expect(api.createCalls).toHaveLength(1);
  });
});

describe('ChromeAILanguageModel: download gate and user activation', () => {
  it('without allowDownload a downloadable model is refused before create()', async () => {
    const api = install({ availability: 'downloadable' });
    api.userActivation = true;

    await expect(new ChromeAILanguageModel().doGenerate({ prompt: 'one' })).rejects.toMatchObject({
      code: 'chrome-ai-download-required',
    });
    expect(api.createCalls).toHaveLength(0);
    expect(api.downloadsStarted).toBe(0);
  });

  it('after one click and one download, later calls need neither', async () => {
    const api = install({ availability: 'downloadable' });
    const model = new ChromeAILanguageModel();
    const providerOptions = { chromeAI: { allowDownload: true } };

    api.userActivation = true;
    await model.doGenerate({ prompt: 'one', providerOptions });
    api.userActivation = false;
    await model.doGenerate({ prompt: 'two', providerOptions });
    await readAll(model.doStream({ prompt: 'three', providerOptions }));

    expect(api.downloadsStarted).toBe(1);
    expect(api.createCalls).toHaveLength(1);
  });

  it('download progress is wired to the kept session only, not to every call', async () => {
    const api = install({ withoutClone: true });
    const model = new ChromeAILanguageModel({ onProgress: () => undefined });

    await model.doGenerate({ prompt: 'one' });
    await model.doGenerate({ prompt: 'two' });

    expect(api.createCalls.filter((options) => options.monitor)).toHaveLength(1);
  });
});

describe('ChromeAILanguageModel: sessions that cannot be cloned', () => {
  it('without clone() every call gets a newly created session with the same options', async () => {
    const api = install({ withoutClone: true });
    const model = new ChromeAILanguageModel({ systemPrompt: 'Be brief.', temperature: 0.2, topK: 3 });

    expect((await model.doGenerate({ prompt: 'one' })).text).toBe('<user:one>');
    expect((await readAll(model.doStream({ prompt: 'two' }))).text).toBe('<user:two>');

    for (const options of api.createCalls) {
      expect(options).toMatchObject({
        initialPrompts: [{ role: 'system', content: 'Be brief.' }],
        temperature: 0.2,
        topK: 3,
      });
    }
    expect(api.live()).toHaveLength(1);
    expect(model.isReady()).toBe(true);
  });

  it('a call never starts a download to get its own session', async () => {
    const api = install({ withoutClone: true });
    const model = new ChromeAILanguageModel();
    await model.warmUp();

    // Chrome removed the model after the kept session was made.
    api.options.availability = 'downloadable';
    api.userActivation = true;

    await expect(
      model.doGenerate({ prompt: 'one', providerOptions: { chromeAI: { allowDownload: true } } }),
    ).rejects.toMatchObject({ code: 'chrome-ai-download-required' });
    expect(api.downloadsStarted).toBe(0);
  });

  it('a failed clone() falls back to a new session and replaces the kept one', async () => {
    const api = install();
    const model = new ChromeAILanguageModel();
    await model.warmUp();
    const kept = api.sessions[0];

    api.failNextClone = new DOMException('The session could not be cloned.', 'OperationError');
    expect((await model.doGenerate({ prompt: 'one' })).text).toBe('<user:one>');
    expect(kept.destroyed).toBe(true);

    expect((await model.doGenerate({ prompt: 'two' })).text).toBe('<user:two>');
    expect(api.live()).toHaveLength(1);
  });
});
