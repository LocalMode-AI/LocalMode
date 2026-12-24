/**
 * Stream teardown of `WllamaLanguageModel.doStream()` against the REAL
 * `@wllama/wllama` 4 JavaScript layer.
 *
 * The provider, wllama's `Wllama` class (`createChatCompletion`, its request
 * loop `getResponse`, its `exit()`), and LocalMode Bench's thread calibration
 * all run unmodified. Only the wllama worker is replaced, by a proxy with the
 * contract of wllama's `ProxyToWorker`: `wllamaAction()` answers one request
 * at a time (`completion`, `get_result`, `cancel`), each `get_result` returns
 * the next token after a scripted delay, and `wllamaExit()` rejects every
 * action still waiting, and every later one, with wllama's own
 * `WllamaError('The model was unloaded')`. The wasm engine below the worker
 * is not exercised; the token timings stand in for its decode speed.
 *
 * The defect: a consumer that leaves a stream early (LocalMode Bench's
 * calibration stops a probe past its cap) closed wllama's own async iterator
 * while the worker kept generating; the unload that followed rejected the
 * request, and wllama's iterator turned that into a rejected promise nothing
 * awaited: an unhandled "Error: The model was unloaded" in the page.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Wllama as RealWllama, WllamaError } from '@wllama/wllama';

type Action = { name: string; body: Record<string, unknown> };

/**
 * A worker with wllama's ProxyToWorker contract. Each completion request
 * streams ` t0`, ` t1`, ... up to its `max_tokens`; `delayMs(n)` is the delay
 * of the n-th token this worker serves (counted over all its requests).
 */
class ScriptedWorker {
  events: string[] = [];
  requests: Action[] = [];
  private exited = false;
  private pending = new Set<(e: Error) => void>();
  private served = 0;
  private request: { maxTokens: number; sent: number; cancelled: boolean } | null = null;
  constructor(private readonly delayMs: (n: number) => number) {}

  wllamaAction(name: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.exited) return Promise.reject(new WllamaError('The model was unloaded', 'model_not_loaded'));
    this.requests.push({ name, body });
    this.events.push(name);
    return new Promise((resolve, reject) => {
      this.pending.add(reject);
      const done = (value: Record<string, unknown>) => {
        this.pending.delete(reject);
        resolve(value);
      };
      if (name === 'completion') {
        const { max_tokens } = JSON.parse(String(body.data_json)) as { max_tokens: number };
        this.request = { maxTokens: max_tokens, sent: 0, cancelled: false };
        setTimeout(() => done({ _name: 'cmpl_res', success: true, req_id: 7 }), 0);
      } else if (name === 'cancel') {
        if (this.request) this.request.cancelled = true;
        setTimeout(() => done({ _name: 'cncl_res' }), 0);
      } else if (name === 'get_result') {
        const request = this.request!;
        const n = this.served++;
        setTimeout(() => {
          if (request.cancelled) return done({ _name: 'gres_res', data_json: '', has_more: false, is_error: false });
          const k = request.sent++;
          const last = request.sent >= request.maxTokens;
          const chunk = last
            ? {
                choices: [{ index: 0, delta: { content: ` t${k}` }, finish_reason: 'length' }],
                usage: { prompt_tokens: 12, completion_tokens: request.sent, total_tokens: 12 + request.sent },
              }
            : { choices: [{ index: 0, delta: { content: ` t${k}` }, finish_reason: null }] };
          done({ _name: 'gres_res', data_json: JSON.stringify(chunk), has_more: !last, is_error: false });
        }, this.delayMs(n));
      } else {
        done({});
      }
    });
  }

  async wllamaExit(): Promise<void> {
    this.events.push('exit');
    this.exited = true;
    for (const reject of this.pending) reject(new WllamaError('The model was unloaded', 'model_not_loaded'));
    this.pending.clear();
  }
}

const silent = { debug() {}, log() {}, warn() {}, error() {} };
let nextWorker: () => ScriptedWorker;
const workers: ScriptedWorker[] = [];

/** The real wllama 4 class; only the load attaches the scripted worker instead of starting wasm. */
class WllamaOnScriptedWorker extends (RealWllama as unknown as new (p: unknown, c: Record<string, unknown>) => object) {
  constructor(paths: unknown, config: Record<string, unknown> = {}) {
    super(paths, { ...config, logger: silent, cacheManager: {}, modelManager: {} });
  }
  async loadModelFromUrl(): Promise<void> {
    const worker = nextWorker();
    workers.push(worker);
    Object.assign(this, {
      proxy: worker,
      metadata: { hparams: {}, meta: {} },
      chatTemplate: '{% for m in messages %}{{ m.content }}{% endfor %}',
      useMultiThread: true,
      nbThreads: 4,
    });
  }
}

vi.mock('../src/wllama-loader.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/wllama-loader.js')>()),
  importWllama: async () => ({ Wllama: WllamaOnScriptedWorker }),
}));

import { WllamaLanguageModel } from '../src/model.js';
import { calibrateThreads } from '../../bench/src/calibration.js';

const TOKENS = Array.from({ length: 8 }, (_, i) => ` t${i}`);
const model = () => new WllamaLanguageModel('test/repo:model-Q4_K_M.gguf', { contextLength: 2048, numThreads: 4 });

let unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);
const settleTasks = (ms = 100) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  unhandled = [];
  workers.length = 0;
  process.on('unhandledRejection', onUnhandled);
});

afterEach(() => {
  process.off('unhandledRejection', onUnhandled);
});

describe('WllamaLanguageModel.doStream() teardown on wllama 4', () => {
  it('a consumer that leaves after the first token, then unloads, leaves no unhandled rejection', async () => {
    // The first token comes at once, the rest slowly: the second get_result is still waiting when the consumer leaves.
    nextWorker = () => new ScriptedWorker((n) => (n === 0 ? 1 : 60));
    const llm = model();
    const seen: string[] = [];
    for await (const chunk of llm.doStream({ prompt: 'Plan a week.', maxTokens: 32, temperature: 0 })) {
      seen.push(chunk.text);
      if (chunk.text.length > 0) break;
    }
    await llm.unload();
    await settleTasks();

    expect(seen).toEqual([' t0']);
    expect(unhandled.map((e) => String((e as Error)?.message ?? e))).toEqual([]);
    // The request was stopped in the worker (wllama freed its slot) before the unload, and nothing ran after it.
    const events = workers[0].events;
    expect(events.indexOf('cancel')).toBeGreaterThan(-1);
    expect(events.indexOf('cancel')).toBeLessThan(events.indexOf('exit'));
    expect(events.slice(events.indexOf('exit') + 1)).toEqual([]);
  });

  it('a stream read to its end delivers every token in order, then the done chunk, and sends no cancel', async () => {
    nextWorker = () => new ScriptedWorker(() => 1);
    const llm = model();
    const chunks = [];
    for await (const chunk of llm.doStream({ prompt: 'Plan a week.', maxTokens: 8, temperature: 0 })) chunks.push(chunk);
    await llm.unload();
    await settleTasks(20);

    expect(chunks.filter((c) => !c.done).map((c) => c.text)).toEqual(TOKENS);
    const done = chunks[chunks.length - 1];
    expect(done).toMatchObject({ text: '', done: true, finishReason: 'length', usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 } });
    expect(workers[0].events.filter((e) => e === 'get_result')).toHaveLength(TOKENS.length);
    expect(workers[0].events).not.toContain('cancel');
    expect(unhandled).toEqual([]);
    // The request body llama.cpp receives carries the sampling fields and nothing from the callback form.
    const body = JSON.parse(String(workers[0].requests[0].body.data_json)) as Record<string, unknown>;
    expect(body).toMatchObject({ max_tokens: 8, temperature: 0, stream: true });
    expect(Object.keys(body)).not.toContain('onData');
    expect(Object.keys(body)).not.toContain('abortSignal');
  });

  it('an abort mid-stream stops the request in the worker and ends with the done chunk, as before', async () => {
    nextWorker = () => new ScriptedWorker((n) => (n < 2 ? 1 : 40));
    const llm = model();
    const controller = new AbortController();
    const texts: string[] = [];
    let last;
    for await (const chunk of llm.doStream({ prompt: 'Plan a week.', maxTokens: 32, temperature: 0, abortSignal: controller.signal })) {
      last = chunk;
      if (chunk.text) texts.push(chunk.text);
      if (texts.length === 2) controller.abort();
    }
    await llm.unload();
    await settleTasks();

    expect(texts).toEqual([' t0', ' t1']);
    expect(last).toMatchObject({ done: true });
    expect(workers[0].events.indexOf('cancel')).toBeLessThan(workers[0].events.indexOf('exit'));
    expect(unhandled).toEqual([]);
  });

  it('an unload while the consumer still reads fails the stream with a GenerationError, not an unhandled rejection', async () => {
    nextWorker = () => new ScriptedWorker((n) => (n === 0 ? 1 : 60));
    const llm = model();
    const reading = (async () => {
      const texts: string[] = [];
      for await (const chunk of llm.doStream({ prompt: 'Plan a week.', maxTokens: 32, temperature: 0 })) {
        if (chunk.text) {
          texts.push(chunk.text);
          if (texts.length === 1) void llm.unload();
        }
      }
      return texts;
    })();
    await expect(reading).rejects.toMatchObject({ name: 'GenerationError', message: expect.stringContaining('The model was unloaded') });
    await settleTasks();
    expect(unhandled).toEqual([]);
  });
});

describe('LocalMode Bench thread calibration over the wllama provider', () => {
  it('a capped candidate is stopped and disposed without an unhandled rejection; the record is unchanged in kind', async () => {
    // Candidate 2 decodes at 2 ms per token; candidate 4 serves its 8 warm tokens at once, then its probe stalls at 40 ms per token.
    const speeds = new Map<number, (i: number) => number>([
      [2, () => 2],
      [4, (n) => (n < 8 ? 1 : 40)],
    ]);
    const loads: number[] = [];
    let current = 0;
    nextWorker = () => new ScriptedWorker(speeds.get(current)!);
    const record = await calibrateThreads({
      candidates: [2, 4],
      spec: { warmTokens: 8, probeTokens: 32, capFactor: 2 },
      load: (threads) => {
        loads.push(threads);
        current = threads;
        const llm = new WllamaLanguageModel('test/repo:model-Q4_K_M.gguf', { contextLength: 2048, numThreads: threads });
        return { model: llm, dispose: () => llm.unload() };
      },
    });
    await settleTasks();

    expect(loads).toEqual([2, 4]);
    expect(record.chosen).toBe(2);
    const [fast, slow] = record.candidates;
    expect(fast).toMatchObject({ threads: 2, capped: false, tokens: 32 });
    expect(slow).toMatchObject({ threads: 4, capped: true });
    expect(slow.error).toBeUndefined();
    expect(slow.probeMs).toBeGreaterThan(2 * fast.probeMs);
    expect(unhandled.map((e) => String((e as Error)?.message ?? e))).toEqual([]);
    // The capped probe's request was cancelled before its model was unloaded.
    const events = workers[1].events;
    expect(events.indexOf('cancel')).toBeGreaterThan(-1);
    expect(events.indexOf('cancel')).toBeLessThan(events.indexOf('exit'));
  });
});
