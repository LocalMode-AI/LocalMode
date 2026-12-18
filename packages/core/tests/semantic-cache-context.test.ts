/**
 * @fileoverview A cached answer is reused only in the context it was given in.
 *
 * Every case goes through generateText() or streamText() on a model wrapped
 * with semanticCacheMiddleware(). The model below answers with a running number,
 * so a reused answer and a fresh one can always be told apart.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  composeLanguageModelMiddleware,
  createMockEmbeddingModel,
  createSemanticCache,
  generateText,
  semanticCacheMiddleware,
  streamText,
  wrapLanguageModel,
} from '../src/index.js';
import type {
  ChatMessage,
  GenerateTextOptions,
  LanguageModel,
  LanguageModelMiddleware,
  SemanticCache,
} from '../src/index.js';

type CallOptions = Omit<GenerateTextOptions, 'model'>;

/** A model that counts its calls; `settings` is where providers keep theirs. */
function createCountingModel(settings?: Record<string, unknown>) {
  let calls = 0;
  const answer = () => ({
    text: `answer ${++calls}`,
    finishReason: 'stop' as const,
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, durationMs: 1 },
  });
  const model: LanguageModel & { settings?: Record<string, unknown> } = {
    modelId: 'test:counting',
    provider: 'test',
    contextLength: 4096,
    settings,
    doGenerate: async () => answer(),
    async *doStream() {
      yield { ...answer(), done: true };
    },
  };
  return { model, calls: () => calls };
}

const run: Record<string, (model: LanguageModel, options: CallOptions) => Promise<string>> = {
  'generateText()': async (model, options) => (await generateText({ model, ...options })).text,
  'streamText()': async (model, options) => {
    const result = await streamText({ model, ...options });
    let text = '';
    for await (const chunk of result.stream) text += chunk.text;
    return text;
  },
};

const image = (data: string): ChatMessage => ({
  role: 'user',
  content: [
    { type: 'text', text: 'What is this?' },
    { type: 'image', data, mimeType: 'image/png' },
  ],
});
const history = (answer: string): ChatMessage[] => [
  { role: 'user', content: 'Hello' },
  { role: 'assistant', content: answer },
];

const PROMPT = 'What should I do next?';
const DIFFERENT: Record<string, [Partial<CallOptions>, Partial<CallOptions>]> = {
  'system prompt': [{ systemPrompt: 'You are a doctor.' }, { systemPrompt: 'You are a lawyer.' }],
  'system prompt against none': [{ systemPrompt: 'You are a doctor.' }, {}],
  'earlier messages': [{ messages: history('Patient A') }, { messages: history('Patient B') }],
  'attached image': [{ messages: [image('AAAA')] }, { messages: [image('BBBB')] }],
  'maximum tokens': [{ maxTokens: 10 }, { maxTokens: 100 }],
  temperature: [{ temperature: 0 }, { temperature: 1 }],
  'top-p': [{ topP: 0.5 }, { topP: 0.9 }],
  'stop sequences': [{ stopSequences: ['.'] }, { stopSequences: ['!'] }],
  'provider options': [
    { providerOptions: { test: { grammar: 'a' } } },
    { providerOptions: { test: { grammar: 'b' } } },
  ],
};

describe('semanticCacheMiddleware() context', () => {
  let cache: SemanticCache;
  const wrap = (model: LanguageModel) =>
    wrapLanguageModel({ model, middleware: semanticCacheMiddleware(cache) });

  /** Entries are stored without blocking the answer. */
  const stored = (entries: number) =>
    expect.poll(() => cache.stats().entries).toBe(entries);

  beforeEach(async () => {
    cache = await createSemanticCache({ embeddingModel: createMockEmbeddingModel() });
  });
  afterEach(() => cache.destroy());

  for (const [api, call] of Object.entries(run)) {
    describe(api, () => {
      for (const [name, [first, second]] of Object.entries(DIFFERENT)) {
        it(`does not share an answer between calls that differ in ${name}`, async () => {
          const { model } = createCountingModel();
          const cached = wrap(model);

          expect(await call(cached, { prompt: PROMPT, ...first })).toBe('answer 1');
          await stored(1);
          expect(await call(cached, { prompt: PROMPT, ...second })).toBe('answer 2');
          await stored(2);

          // Both stay available, each in its own context
          expect(await call(cached, { prompt: PROMPT, ...first })).toBe('answer 1');
          expect(await call(cached, { prompt: PROMPT, ...second })).toBe('answer 2');
        });
      }

      it('reuses an answer when the whole context is equal', async () => {
        const { model, calls } = createCountingModel();
        const cached = wrap(model);
        const options = (): CallOptions => ({
          prompt: PROMPT,
          systemPrompt: 'You are a doctor.',
          messages: history('Patient A'),
          providerOptions: { test: { b: 2, a: new Uint8Array([1, 2]) } },
        });
        await call(cached, options());
        await stored(1);
        expect(
          await call(cached, {
            ...options(),
            providerOptions: { test: { a: new Uint8Array([1, 2]), b: 2 } },
          })
        ).toBe('answer 1');
        expect(calls()).toBe(1);
      });

      it('does not share between models created with different settings', async () => {
        const doctor = createCountingModel({ systemPrompt: 'You are a doctor.' });
        const lawyer = createCountingModel({ systemPrompt: 'You are a lawyer.' });
        const again = createCountingModel({
          systemPrompt: 'You are a doctor.',
          onProgress: () => {},
        });
        await call(wrap(doctor.model), { prompt: PROMPT });
        await stored(1);
        await call(wrap(lawyer.model), { prompt: PROMPT });
        expect(lawyer.calls()).toBe(1);
        await call(wrap(again.model), { prompt: PROMPT });
        expect(again.calls()).toBe(0);
      });

      it('does not share between models with different inner middleware', async () => {
        const { model, calls } = createCountingModel();
        const inner = (systemPrompt: string): LanguageModelMiddleware => ({
          transformParams: async (params) => ({ ...params, systemPrompt }),
        });
        const doctor = wrapLanguageModel({ model, middleware: inner('You are a doctor.') });
        const lawyer = wrapLanguageModel({ model, middleware: inner('You are a lawyer.') });
        await call(wrap(doctor), { prompt: PROMPT });
        await stored(1);
        await call(wrap(lawyer), { prompt: PROMPT });
        expect(calls()).toBe(2);
      });

      it('compares the system prompt that a composed middleware sets', async () => {
        const { model, calls } = createCountingModel();
        const withSystem = (systemPrompt: string) =>
          wrapLanguageModel({
            model,
            middleware: composeLanguageModelMiddleware([
              { transformParams: async (params) => ({ ...params, systemPrompt }) },
              semanticCacheMiddleware(cache),
            ]),
          });
        await call(withSystem('You are a doctor.'), { prompt: PROMPT });
        await stored(1);
        await call(withSystem('You are a lawyer.'), { prompt: PROMPT });
        expect(calls()).toBe(2);
        await stored(2);
        await call(withSystem('You are a doctor.'), { prompt: PROMPT });
        expect(calls()).toBe(2);
      });
    });
  }

  it('matches a reworded question when the last message repeats the prompt', async () => {
    const { model, calls } = createCountingModel();
    const cached = wrap(model);
    const ask = (prompt: string) =>
      generateText({
        model: cached,
        prompt,
        messages: [...history('Patient A'), { role: 'user', content: prompt }],
      });
    await ask('What should I do next?');
    await stored(1);
    await ask('  what should I do   NEXT? ');
    expect(calls()).toBe(1);
  });

  it('does not answer a middleware caller that gives no call parameters', async () => {
    const { model } = createCountingModel();
    await cache.store({ prompt: PROMPT, response: 'cached', modelId: model.modelId });
    const result = await semanticCacheMiddleware(cache).wrapGenerate!({
      doGenerate: () => model.doGenerate({ prompt: PROMPT }),
      prompt: PROMPT,
      model,
    });
    expect(result.text).toBe('answer 1');
  });

  it('lookup() and store() take the context directly', async () => {
    const modelId = 'test:counting';
    const context = { systemPrompt: 'You are a doctor.' };
    await cache.store({ prompt: PROMPT, response: 'for doctors', modelId, context });
    await cache.store({ prompt: PROMPT, response: 'for anyone', modelId });

    const lookup = async (c?: object) => (await cache.lookup({ prompt: PROMPT, modelId, context: c })).response;
    expect(await lookup(context)).toBe('for doctors');
    expect(await lookup()).toBe('for anyone');
    expect(await lookup({})).toBe('for anyone');
    expect(await lookup({ systemPrompt: 'You are a lawyer.' })).toBeUndefined();
  });
});
