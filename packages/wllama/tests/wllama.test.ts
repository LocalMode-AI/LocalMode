/**
 * @localmode/wllama Tests — Provider & Model
 *
 * Unit tests for the wllama provider package.
 * All tests mock the @wllama/wllama 4 runtime since actual model inference requires browser + WASM.
 *
 * @packageDocumentation
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { LanguageModel } from '@localmode/core';
import { ModelLoadError, GenerationError } from '@localmode/core';

// ═══════════════════════════════════════════════════════════════
// MOCKS: wllama OAI-compatible API shape
// ═══════════════════════════════════════════════════════════════

const mockState: {
  logger: { debug: (...a: unknown[]) => void } | null;
  loadModelFromUrl: ReturnType<typeof vi.fn>;
  createChatCompletion: ReturnType<typeof vi.fn>;
  createCompletion: ReturnType<typeof vi.fn>;
  exit: ReturnType<typeof vi.fn>;
  getChatTemplate: ReturnType<typeof vi.fn>;
  /** What the mock runtime's `isMultithread()` / `getNumThreads()` answer; undefined = methods absent. */
  multithread: boolean | undefined;
  numThreads: number | undefined;
  /**
   * What the mock runtime's own `getWorkerResources()` picks (wllama 4's
   * build choice: `compat: true` only where it needs and has the
   * compatibility build); undefined = method absent.
   */
  workerResources: { wasmPath: string; jsPath?: string; compat: boolean } | undefined;
  /** The worker resources the mock runtime started its worker with at load, as wllama's loadModel() reads them. */
  usedResources: { wasmPath: string; jsPath?: string; compat: boolean } | null;
} = {
  logger: null,
  multithread: undefined,
  numThreads: undefined,
  workerResources: undefined,
  usedResources: null,
  loadModelFromUrl: vi.fn().mockResolvedValue(undefined),
  createChatCompletion: vi.fn().mockResolvedValue({
    id: 'chatcmpl-1',
    object: 'chat.completion',
    created: Date.now(),
    model: 'test-model',
    choices: [{
      index: 0,
      message: { role: 'assistant', content: 'Hello, world!' },
      finish_reason: 'stop',
      logprobs: null,
    }],
    usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
  }),
  createCompletion: vi.fn().mockResolvedValue({
    id: 'cmpl-1',
    object: 'text_completion',
    created: Date.now(),
    model: 'test-model',
    choices: [{
      text: 'Hello, world!',
      index: 0,
      finish_reason: 'stop',
      logprobs: null,
    }],
    usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
  }),
  exit: vi.fn().mockResolvedValue(undefined),
  /** GGUF chat-template metadata; null = base model without a template. */
  getChatTemplate: vi.fn().mockReturnValue(null),
};

// Mock OUR loader seam (src/wllama-loader.ts) — the runtime imports @wllama/wllama
// from a CDN via a bundler-invisible dynamic import that vi.mock('@wllama/wllama')
// can never intercept (the root cause of 23 long-standing failures).

/** Build a v3-style async-iterable stream from an array of OAI delta chunks. */
async function* streamOf(chunks: Array<Record<string, unknown>>) {
  for (const chunk of chunks) yield chunk;
}

vi.mock('../src/wllama-loader.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/wllama-loader.js')>()),
  WLLAMA_CDN_ESM: 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/index.js',
  WLLAMA_CDN_WASM: 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/wasm/wllama.wasm',
  importWllama: async () => ({ Wllama: MockWllama }),
}));

function MockWllama(_paths: unknown, config?: { logger?: { debug: (...a: unknown[]) => void } }) {
    mockState.logger = config?.logger ?? null;
    const instance: Record<string, unknown> = {
      // Like wllama's loadModel(): read the worker resources (the build) once, then load.
      loadModelFromUrl: (...args: unknown[]) => {
        const get = instance.getWorkerResources as (() => typeof mockState.usedResources) | undefined;
        if (typeof get === 'function') mockState.usedResources = get();
        return mockState.loadModelFromUrl(...args);
      },
      // Like wllama 4: stream=true with onData delivers every chunk to onData and
      // resolves once the request ends (an onData throw rejects it); the
      // async-iterator form is wllama's wrapper over that same callback path.
      createChatCompletion: async (...args: unknown[]) => {
        const result = await mockState.createChatCompletion(...args);
        const options = args[0] as { stream?: boolean; onData?: (chunk: unknown) => void } | undefined;
        if (options?.stream && typeof options.onData === 'function'
          && result && typeof (result as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function') {
          for await (const chunk of result as AsyncIterable<unknown>) options.onData(chunk);
          return undefined;
        }
        return result;
      },
      createCompletion: (...args: unknown[]) => mockState.createCompletion(...args),
      createEmbedding: vi.fn().mockResolvedValue({
        object: 'list',
        data: [{ object: 'embedding', index: 0, embedding: [0.1, 0.2, 0.3, 0.4] }],
        model: 'test-model',
        usage: { prompt_tokens: 3, total_tokens: 3 },
      }),
      exit: (...args: unknown[]) => mockState.exit(...args),
      getChatTemplate: () => mockState.getChatTemplate(),
      cacheManager: { open: vi.fn().mockResolvedValue(null), list: vi.fn().mockResolvedValue([]) },
      // wllama 3.x answers these after load; a runtime without them (older build) simply lacks the methods.
      ...(mockState.multithread === undefined
        ? {}
        : { isMultithread: () => mockState.multithread, getNumThreads: () => mockState.numThreads }),
      ...(mockState.workerResources === undefined
        ? {}
        : { getWorkerResources: () => ({ ...mockState.workerResources! }) }),
    };
    return instance;
}

vi.mock('@huggingface/gguf', () => ({
  gguf: vi.fn().mockResolvedValue({
    metadata: {
      'general.architecture': 'llama',
      'llama.context_length': 8192,
      'llama.embedding_length': 2048,
      'llama.vocab_size': 32000,
      'llama.attention.head_count': 32,
      'llama.block_count': 22,
      'general.name': 'Test Model',
      'general.file_type': 15,
      version: 3,
      tensor_count: BigInt(100),
      kv_count: BigInt(20),
    },
    tensorInfos: [
      { name: 'token_embd.weight', n_dims: 2, shape: [BigInt(32000), BigInt(2048)], dtype: 15, offset: BigInt(0) },
    ],
    tensorDataOffset: BigInt(4096),
    parameterCount: 1_236_000_000,
  }),
}));

// ═══════════════════════════════════════════════════════════════
// IMPORTS (after mocks)
// ═══════════════════════════════════════════════════════════════

import { WllamaLanguageModel, createLanguageModel, resolveMmprojUrl } from '../src/model.js';
import { WllamaEmbeddingModel } from '../src/embedding.js';
import { createWllama } from '../src/provider.js';
import { isCrossOriginIsolated, resolveModelUrl } from '../src/utils.js';
import { WLLAMA_MODELS } from '../src/models.js';

// ═══════════════════════════════════════════════════════════════
// TESTS
// ═══════════════════════════════════════════════════════════════

describe('@localmode/wllama', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.loadModelFromUrl.mockResolvedValue(undefined);
    mockState.getChatTemplate.mockReturnValue(null);
    mockState.createChatCompletion.mockResolvedValue({
      id: 'chatcmpl-1',
      object: 'chat.completion',
      created: Date.now(),
      model: 'test-model',
      choices: [{
        index: 0,
        message: { role: 'assistant', content: 'Hello, world!' },
        finish_reason: 'stop',
        logprobs: null,
      }],
      usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
    });
    mockState.createCompletion.mockResolvedValue({
      id: 'cmpl-1',
      object: 'text_completion',
      created: Date.now(),
      model: 'test-model',
      choices: [{
        text: 'Hello, world!',
        index: 0,
        finish_reason: 'stop',
        logprobs: null,
      }],
      usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
    });
    mockState.exit.mockResolvedValue(undefined);
  });

  // ─────────────────────────────────────────────────────────────
  // Construction
  // ─────────────────────────────────────────────────────────────
  describe('WllamaLanguageModel construction', () => {
    it('should have modelId formatted as wllama:{baseModelId}', () => {
      const model = new WllamaLanguageModel('bartowski/Llama-3.2-1B-Instruct-GGUF:Q4_K_M');
      expect(model.modelId).toBe('wllama:bartowski/Llama-3.2-1B-Instruct-GGUF:Q4_K_M');
    });

    it('should have provider set to "wllama"', () => {
      const model = new WllamaLanguageModel('test-model');
      expect(model.provider).toBe('wllama');
    });

    it('should default contextLength to 4096', () => {
      const model = new WllamaLanguageModel('test-model');
      expect(model.contextLength).toBe(4096);
    });

    it('should use custom contextLength from settings', () => {
      const model = new WllamaLanguageModel('test-model', { contextLength: 8192 });
      expect(model.contextLength).toBe(8192);
    });

    it('should be assignable to LanguageModel', () => {
      const model: LanguageModel = new WllamaLanguageModel('test-model');
      expect(model.modelId).toContain('wllama');
      expect(model.provider).toBe('wllama');
      expect(model.contextLength).toBeGreaterThan(0);
      expect(typeof model.doGenerate).toBe('function');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // doGenerate() — with messages (always uses createCompletion with manual prompt)
  // ─────────────────────────────────────────────────────────────
  describe('doGenerate() with messages', () => {
    it('should return { text, finishReason, usage } from OAI response', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const result = await model.doGenerate({
        prompt: 'Hello',
        messages: [{ role: 'user', content: 'Hi there' }],
      });

      expect(result.text).toBe('Hello, world!');
      expect(result.finishReason).toBe('stop');
      expect(result.usage.inputTokens).toBe(5);
      expect(result.usage.outputTokens).toBe(3);
      expect(result.usage.totalTokens).toBe(8);
      expect(result.usage.durationMs).toBeGreaterThanOrEqual(0);
    });

    it('should call createChatCompletion with messages', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({
        prompt: 'What is AI?',
        messages: [{ role: 'user', content: 'Explain AI' }],
      });

      expect(mockState.createChatCompletion).toHaveBeenCalledTimes(1);
      const callArgs = mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>;
      const msgs = callArgs.messages as Array<{ role: string; content: string }>;
      expect(msgs.some(m => m.content === 'Explain AI')).toBe(true);
      expect(msgs.some(m => m.content === 'What is AI?')).toBe(true);
    });

    it('should include system prompt as system message', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({
        prompt: 'Hello',
        systemPrompt: 'You are helpful.',
      });

      expect(mockState.createChatCompletion).toHaveBeenCalledTimes(1);
      const callArgs = mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>;
      const msgs = callArgs.messages as Array<{ role: string; content: string }>;
      expect(msgs[0]).toEqual({ role: 'system', content: 'You are helpful.' });
    });

    it('should include sampling params in chat request', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({
        prompt: 'Hello',
        systemPrompt: 'Be concise',
        temperature: 0.5,
        topP: 0.9,
        providerOptions: { wllama: { top_k: 40 } },
      });

      const callArgs = mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>;
      expect(callArgs.temperature).toBe(0.5);
      expect(callArgs.top_p).toBe(0.9);
      expect(callArgs.top_k).toBe(40);
      expect(callArgs).not.toHaveProperty('temp');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Sampling request fields. wllama forwards the request body verbatim to
  // llama.cpp's server request parser, which reads its own field names
  // (`temperature`, `repeat_penalty`, `repeat_last_n`, `typical_p`,
  // `frequency_penalty`, `presence_penalty`, `samplers`) and silently ignores
  // anything else, falling back to its defaults (temperature 0.8, a random
  // seed). A misnamed field therefore never fails; it only changes sampling.
  // ─────────────────────────────────────────────────────────────
  describe('sampling request fields', () => {
    const LLAMA_STRUCT_NAMES = [
      'temp',
      'penalty_repeat',
      'penalty_last_n',
      'typ_p',
      'penalty_freq',
      'penalty_present',
      'samplers_sequence',
    ];

    const ALL_OPTIONS = {
      top_k: 40,
      repeat_penalty: 1.1,
      repeat_last_n: 64,
      mirostat: 2,
      mirostat_tau: 5,
      mirostat_eta: 0.1,
      min_p: 0.05,
      seed: 42,
      penalty_freq: 0.5,
      penalty_present: 0.25,
      typ_p: 0.95,
      dynatemp_range: 0.3,
      dynatemp_exponent: 1.5,
      samplers_sequence: 'tkpm',
      n_probs: 3,
    };

    const EXPECTED_SERVER_FIELDS = {
      temperature: 0.4,
      top_p: 0.8,
      top_k: 40,
      repeat_penalty: 1.1,
      repeat_last_n: 64,
      mirostat: 2,
      mirostat_tau: 5,
      mirostat_eta: 0.1,
      min_p: 0.05,
      seed: 42,
      frequency_penalty: 0.5,
      presence_penalty: 0.25,
      typical_p: 0.95,
      dynatemp_range: 0.3,
      dynatemp_exponent: 1.5,
      samplers: 'tkpm',
      n_probs: 3,
    };

    function expectServerFields(body: Record<string, unknown>) {
      expect(body).toMatchObject(EXPECTED_SERVER_FIELDS);
      for (const name of LLAMA_STRUCT_NAMES) expect(body).not.toHaveProperty(name);
    }

    it('temperature 0 reaches the chat request as `temperature: 0`', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'Hello', systemPrompt: 'Be concise', temperature: 0 });

      const body = mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>;
      expect(body.temperature).toBe(0);
      expect(body).not.toHaveProperty('temp');
    });

    it('temperature 0 reaches the streamed chat request as `temperature: 0`', async () => {
      mockState.createChatCompletion.mockImplementation(async () => streamOf([
        { choices: [{ index: 0, delta: { content: 'B' } }] },
        { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      ]));
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      for await (const _ of model.doStream({ prompt: 'Hello', systemPrompt: 'test', temperature: 0 })) { /* drain */ }

      const body = mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>;
      expect(body.stream).toBe(true);
      expect(body.temperature).toBe(0);
      expect(body).not.toHaveProperty('temp');
    });

    it('temperature 0 reaches the raw completion request as `temperature: 0`', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'Once upon a time', temperature: 0 });

      const body = mockState.createCompletion.mock.calls[0][0] as Record<string, unknown>;
      expect(body.temperature).toBe(0);
      expect(body).not.toHaveProperty('temp');
    });

    it('the model-level default temperature is sent under the server field name', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf', temperature: 0 });
      await model.doGenerate({ prompt: 'Hello', systemPrompt: 'Be concise' });

      const body = mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>;
      expect(body.temperature).toBe(0);
    });

    it('every sampling option of the chat request uses the server field name', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({
        prompt: 'Hello',
        systemPrompt: 'Be concise',
        temperature: 0.4,
        topP: 0.8,
        providerOptions: { wllama: ALL_OPTIONS },
      });

      expectServerFields(mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>);
    });

    it('every sampling option of the streamed chat request uses the server field name', async () => {
      mockState.createChatCompletion.mockImplementation(async () => streamOf([
        { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      ]));
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      for await (const _ of model.doStream({
        prompt: 'Hello',
        systemPrompt: 'test',
        temperature: 0.4,
        topP: 0.8,
        providerOptions: { wllama: ALL_OPTIONS },
      })) { /* drain */ }

      expectServerFields(mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>);
    });

    it('every sampling option of the raw completion request uses the server field name', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({
        prompt: 'Once upon a time',
        temperature: 0.4,
        topP: 0.8,
        providerOptions: { wllama: ALL_OPTIONS },
      });

      expectServerFields(mockState.createCompletion.mock.calls[0][0] as Record<string, unknown>);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // doGenerate() — raw completion path (prompt only)
  // ─────────────────────────────────────────────────────────────
  describe('doGenerate() with prompt only on a model WITHOUT a chat template (createCompletion)', () => {
    it('should call createCompletion for prompt-only input', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'Once upon a time' });

      expect(mockState.createCompletion).toHaveBeenCalledTimes(1);
      expect(mockState.createChatCompletion).not.toHaveBeenCalled();
    });

    it('should pass prompt string to createCompletion', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'Once upon a time' });

      const callArgs = mockState.createCompletion.mock.calls[0][0] as Record<string, unknown>;
      expect(callArgs.prompt).toContain('Once upon a time');
    });

    it('should return text from choices[0].text', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const result = await model.doGenerate({ prompt: 'Once' });

      expect(result.text).toBe('Hello, world!');
      expect(result.usage.inputTokens).toBe(5);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Uniform user-turn contract: a bare `prompt` on an instruct model goes
  // through the GGUF chat template (like webllm/transformers/litert), with
  // real streaming. Raw untemplated completion stays available via
  // providerOptions.wllama.raw or for GGUFs that ship no template.
  // ─────────────────────────────────────────────────────────────
  describe('prompt only on a model WITH a chat template (uniform user-turn contract)', () => {
    const INSTRUCT_TEMPLATE = '{% for m in messages %}<|{{ m.role }}|>{{ m.content }}{% endfor %}<|assistant|>';

    beforeEach(() => {
      mockState.getChatTemplate.mockReturnValue(INSTRUCT_TEMPLATE);
    });

    it('doGenerate() sends the prompt as a single user turn through createChatCompletion', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const result = await model.doGenerate({ prompt: 'Plan the library move.' });

      expect(mockState.createChatCompletion).toHaveBeenCalledTimes(1);
      expect(mockState.createCompletion).not.toHaveBeenCalled();
      const callArgs = mockState.createChatCompletion.mock.calls[0][0] as { messages: Array<{ role: string; content: string }> };
      expect(callArgs.messages).toEqual([{ role: 'user', content: 'Plan the library move.' }]);
      expect(result.text).toBe('Hello, world!');
    });

    it('doStream() streams token-by-token for a bare prompt (no single-chunk fallback)', async () => {
      mockState.createChatCompletion.mockImplementation(async () => streamOf([
        { choices: [{ delta: { content: 'Week ' } }] },
        { choices: [{ delta: { content: 'one: ' } }] },
        { choices: [{ delta: { content: 'label.' }, finish_reason: 'stop' }] },
      ]));
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const chunks: string[] = [];
      for await (const c of model.doStream({ prompt: 'Plan the library move.' })) {
        if (c.text) chunks.push(c.text);
      }
      expect(chunks).toEqual(['Week ', 'one: ', 'label.']);
      const callArgs = mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>;
      expect(callArgs.stream).toBe(true);
      expect(mockState.createCompletion).not.toHaveBeenCalled();
    });

    it('providerOptions.wllama.raw forces untemplated createCompletion even with a template', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'Once upon a time', providerOptions: { wllama: { raw: true } } });

      expect(mockState.createCompletion).toHaveBeenCalledTimes(1);
      expect(mockState.createChatCompletion).not.toHaveBeenCalled();
    });

    it('passes cache_prompt through so callers can disable llama.cpp prompt-KV reuse', async () => {
      // Benchmarks repeat one prompt; with the default prompt cache the second
      // request skips prefill entirely (observed TTFT 1018ms → 24ms).
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'Plan the library move.', providerOptions: { wllama: { cache_prompt: false } } });
      const gen = mockState.createChatCompletion.mock.calls[0][0] as Record<string, unknown>;
      expect(gen.cache_prompt).toBe(false);

      mockState.createChatCompletion.mockImplementation(async () => streamOf([
        { choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] },
      ]));
      for await (const _ of model.doStream({ prompt: 'Plan the library move.', providerOptions: { wllama: { cache_prompt: false } } })) { /* drain */ }
      const stream = mockState.createChatCompletion.mock.calls[1][0] as Record<string, unknown>;
      expect(stream.cache_prompt).toBe(false);
    });

    it('a base GGUF without a template keeps the raw completion path', async () => {
      mockState.getChatTemplate.mockReturnValue(null);
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'Once upon a time' });

      expect(mockState.createCompletion).toHaveBeenCalledTimes(1);
      expect(mockState.createChatCompletion).not.toHaveBeenCalled();
    });
  });

  // ─────────────────────────────────────────────────────────────
  // doGenerate() — finish reason mapping
  // ─────────────────────────────────────────────────────────────
  describe('Finish reason mapping', () => {
    it('should map "stop" to "stop"', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const result = await model.doGenerate({ prompt: 'Hi', systemPrompt: 'test' });
      expect(result.finishReason).toBe('stop');
    });

    it('should map "length" to "length"', async () => {
      mockState.createChatCompletion.mockResolvedValue({
        id: 'chatcmpl-2',
        object: 'chat.completion',
        created: Date.now(),
        model: 'test-model',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Long...' },
          finish_reason: 'length',
          logprobs: null,
        }],
        usage: { prompt_tokens: 5, completion_tokens: 100, total_tokens: 105 },
      });

      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const result = await model.doGenerate({ prompt: 'Hi', systemPrompt: 'test' });
      expect(result.finishReason).toBe('length');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // doGenerate() with AbortSignal
  // ─────────────────────────────────────────────────────────────
  describe('doGenerate() with AbortSignal', () => {
    it('should throw immediately with already-aborted signal', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const controller = new AbortController();
      controller.abort();

      await expect(
        model.doGenerate({ prompt: 'Hello', abortSignal: controller.signal })
      ).rejects.toThrow();

      expect(mockState.createChatCompletion).not.toHaveBeenCalled();
      expect(mockState.createCompletion).not.toHaveBeenCalled();
    });
  });

  // ─────────────────────────────────────────────────────────────
  // doStream() — v3 streaming with onData callback
  // ─────────────────────────────────────────────────────────────
  describe('doStream()', () => {
    it('should yield StreamChunk objects with text deltas', async () => {
      // v3 streaming: createChatCompletion({ stream: true }) returns an async
      // iterable of OAI-style delta chunks (the previous arrangement mocked the
      // non-streaming completion shape, which doStream never consumes).
      mockState.createChatCompletion.mockImplementation(async () => streamOf([
        { choices: [{ index: 0, delta: { content: 'Hello ' } }] },
        { choices: [{ index: 0, delta: { content: 'world!' } }] },
        {
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
        },
      ]));

      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const chunks: Array<{ text: string; done: boolean }> = [];

      for await (const chunk of model.doStream({ prompt: 'Hello', systemPrompt: 'test' })) {
        chunks.push({ text: chunk.text, done: chunk.done });
      }

      expect(chunks.length).toBeGreaterThanOrEqual(2);

      const nonFinalChunks = chunks.filter(c => !c.done);
      expect(nonFinalChunks.length).toBeGreaterThan(0);
      for (const chunk of nonFinalChunks) {
        expect(chunk.text.length).toBeGreaterThan(0);
      }
    });

    it('should include finishReason and usage in final chunk', async () => {
      mockState.createChatCompletion.mockImplementation(async () => streamOf([
        { choices: [{ index: 0, delta: { content: 'Hi' } }] },
        {
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
        },
      ]));

      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      let finalChunk;

      for await (const chunk of model.doStream({ prompt: 'Hello', systemPrompt: 'test' })) {
        if (chunk.done) finalChunk = chunk;
      }

      expect(finalChunk).toBeDefined();
      expect(finalChunk!.finishReason).toBe('stop');
      expect(finalChunk!.usage).toBeDefined();
      expect(finalChunk!.usage!.inputTokens).toBe(5);
      expect(finalChunk!.usage!.outputTokens).toBe(3);
      expect(finalChunk!.usage!.durationMs).toBeGreaterThanOrEqual(0);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // doStream() with AbortSignal
  // ─────────────────────────────────────────────────────────────
  describe('doStream() with AbortSignal', () => {
    it('should throw with already-aborted signal', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const controller = new AbortController();
      controller.abort();

      const streamFn = async () => {
        for await (const _chunk of model.doStream({ prompt: 'Hello', abortSignal: controller.signal })) {
          // Should not reach here
        }
      };

      await expect(streamFn()).rejects.toThrow();
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Model load deduplication
  // ─────────────────────────────────────────────────────────────
  describe('Model load deduplication', () => {
    it('should load model only once for concurrent calls', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });

      const [result1, result2] = await Promise.all([
        model.doGenerate({ prompt: 'Hello' }),
        model.doGenerate({ prompt: 'World' }),
      ]);

      expect(result1).toBeDefined();
      expect(result2).toBeDefined();
      expect(mockState.loadModelFromUrl).toHaveBeenCalledTimes(1);
    });

    it('should reuse loaded model on subsequent calls', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });

      await model.doGenerate({ prompt: 'First' });
      await model.doGenerate({ prompt: 'Second' });

      expect(mockState.loadModelFromUrl).toHaveBeenCalledTimes(1);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Default context-length cap (KV-cache budget under the 4 GiB memory cap)
  // ─────────────────────────────────────────────────────────────
  describe('Default context-length cap', () => {
    it('caps the catalog-inferred context length at 8192 for n_ctx', async () => {
      // Regression: the DeepSeek-R1 distills advertise a 131072-token native
      // window in the catalog. Passing that straight to n_ctx asks llama.cpp
      // for a ~3.5GiB KV cache, which cannot fit beside the weights in one
      // 4 GiB wasm instance (wllama 4's builds are both 32-bit, and its RPC
      // workers are used only for files of 2.5 GiB or more), so the load
      // aborts with "ggml_aligned_malloc: insufficient memory". The DEFAULT inferred from
      // the catalog must be capped; found by the blocks-chat reasoning E2E lane.
      const model = new WllamaLanguageModel('DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M');
      await model.doGenerate({ prompt: 'Hi' });

      expect(mockState.loadModelFromUrl).toHaveBeenCalledTimes(1);
      const loadOptions = mockState.loadModelFromUrl.mock.calls[0][1] as { n_ctx: number };
      expect(loadOptions.n_ctx).toBe(8192);
      expect(model.contextLength).toBe(8192);
    });

    it('never caps an explicit settings.contextLength (caller owns the budget)', async () => {
      const model = new WllamaLanguageModel('DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M', {
        contextLength: 131072,
      });
      await model.doGenerate({ prompt: 'Hi' });

      const loadOptions = mockState.loadModelFromUrl.mock.calls[0][1] as { n_ctx: number };
      expect(loadOptions.n_ctx).toBe(131072);
      expect(model.contextLength).toBe(131072);
    });

    it('leaves small catalog context lengths untouched', async () => {
      // SmolLM2-135M advertises 8192 in the catalog — at or below the cap the
      // inferred value passes through unchanged.
      const model = new WllamaLanguageModel('SmolLM2-135M-Instruct-Q4_K_M');
      await model.doGenerate({ prompt: 'Hi' });

      const loadOptions = mockState.loadModelFromUrl.mock.calls[0][1] as { n_ctx: number };
      const catalogContext = (WLLAMA_MODELS as Record<string, { contextLength: number }>)[
        'SmolLM2-135M-Instruct-Q4_K_M'
      ].contextLength;
      expect(catalogContext).toBeLessThanOrEqual(8192);
      expect(loadOptions.n_ctx).toBe(catalogContext);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // unload()
  // ─────────────────────────────────────────────────────────────
  describe('unload()', () => {
    it('should call exit() on wllama instance', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'Hello' });
      await model.unload();
      expect(mockState.exit).toHaveBeenCalled();
    });

    it('should be a no-op when model is not loaded', async () => {
      const model = new WllamaLanguageModel('test-model');
      await model.unload();
    });

    it('should trigger fresh load on next doGenerate() after unload', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'First' });
      expect(mockState.loadModelFromUrl).toHaveBeenCalledTimes(1);

      await model.unload();

      await model.doGenerate({ prompt: 'Second' });
      expect(mockState.loadModelFromUrl).toHaveBeenCalledTimes(2);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Error wrapping
  // ─────────────────────────────────────────────────────────────
  describe('Error wrapping', () => {
    it('should wrap model load errors as ModelLoadError', async () => {
      mockState.loadModelFromUrl.mockRejectedValue(new Error('Network error: 404'));

      const model = new WllamaLanguageModel('bad-model', { modelUrl: 'https://example.com/nonexistent.gguf' });
      await expect(model.doGenerate({ prompt: 'Hello' })).rejects.toThrow(ModelLoadError);
    });

    it('should wrap generation errors as GenerationError', async () => {
      mockState.createCompletion.mockRejectedValue(new Error('WASM OOM'));

      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await expect(model.doGenerate({ prompt: 'Hello' })).rejects.toThrow(GenerationError);
    });

    it('should include cause in GenerationError', async () => {
      const originalError = new Error('WASM OOM');
      mockState.createCompletion.mockRejectedValue(originalError);

      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });

      try {
        await model.doGenerate({ prompt: 'Hello' });
        expect.unreachable('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(GenerationError);
        expect((error as GenerationError).cause).toBe(originalError);
      }
    });

    it('should wrap chat completion errors as GenerationError when both paths fail', async () => {
      mockState.createChatCompletion.mockRejectedValue(new Error('Template error'));
      mockState.createCompletion.mockRejectedValue(new Error('Fallback also failed'));

      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await expect(
        model.doGenerate({ prompt: 'Hello', systemPrompt: 'test' })
      ).rejects.toThrow(GenerationError);
    });

    it('should use createChatCompletion when messages or systemPrompt present', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const result = await model.doGenerate({ prompt: 'Hello', systemPrompt: 'test' });
      expect(result.text).toBe('Hello, world!');
      expect(mockState.createChatCompletion).toHaveBeenCalledTimes(1);
    });

    it('should wrap chat completion errors as GenerationError', async () => {
      mockState.createChatCompletion.mockRejectedValue(new Error('Template error'));

      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await expect(
        model.doGenerate({ prompt: 'Hello', systemPrompt: 'test' })
      ).rejects.toThrow(GenerationError);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // createWllama() factory
  // ─────────────────────────────────────────────────────────────
  describe('createWllama() factory', () => {
    it('should return a provider with languageModel method', () => {
      const provider = createWllama();
      expect(provider).toHaveProperty('languageModel');
      expect(typeof provider.languageModel).toBe('function');
    });

    it('should create models with merged settings', () => {
      const onProgress = vi.fn();
      const provider = createWllama({ onProgress, numThreads: 4 });
      const model = provider.languageModel('test-model');
      expect(model).toBeInstanceOf(WllamaLanguageModel);
      expect(model.modelId).toBe('wllama:test-model');
    });

    it('should allow model settings to override provider settings', () => {
      const providerCb = vi.fn();
      const modelCb = vi.fn();
      const provider = createWllama({ onProgress: providerCb });
      const model = provider.languageModel('test-model', { onProgress: modelCb }) as WllamaLanguageModel;
      expect(model).toBeInstanceOf(WllamaLanguageModel);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // isCrossOriginIsolated()
  // ─────────────────────────────────────────────────────────────
  describe('isCrossOriginIsolated()', () => {
    const original = globalThis.crossOriginIsolated;

    afterEach(() => {
      Object.defineProperty(globalThis, 'crossOriginIsolated', {
        value: original, writable: true, configurable: true,
      });
    });

    it('should return true when crossOriginIsolated is true', () => {
      Object.defineProperty(globalThis, 'crossOriginIsolated', { value: true, writable: true, configurable: true });
      expect(isCrossOriginIsolated()).toBe(true);
    });

    it('should return false when crossOriginIsolated is false', () => {
      Object.defineProperty(globalThis, 'crossOriginIsolated', { value: false, writable: true, configurable: true });
      expect(isCrossOriginIsolated()).toBe(false);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Utilities
  // ─────────────────────────────────────────────────────────────
  describe('resolveModelUrl()', () => {
    it('should return URL as-is when full URL provided', () => {
      const url = 'https://huggingface.co/repo/model/resolve/main/model.gguf';
      expect(resolveModelUrl(url)).toBe(url);
    });

    it('should resolve shorthand format repo/name:filename.gguf', () => {
      const result = resolveModelUrl('bartowski/Llama-3.2-1B-Instruct-GGUF:Llama-3.2-1B-Instruct-Q4_K_M.gguf');
      expect(result).toBe('https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf');
    });

    it('should use explicit modelUrl override', () => {
      const url = 'https://cdn.example.com/custom.gguf';
      expect(resolveModelUrl('anything', url)).toBe(url);
    });
  });

  describe('WLLAMA_MODELS catalog', () => {
    it('should contain models across size categories', () => {
      const models = Object.values(WLLAMA_MODELS);
      const tiny = models.filter(m => m.sizeBytes < 500 * 1024 * 1024);
      const small = models.filter(m => m.sizeBytes >= 500 * 1024 * 1024 && m.sizeBytes < 1024 * 1024 * 1024);
      const medium = models.filter(m => m.sizeBytes >= 1024 * 1024 * 1024 && m.sizeBytes < 2 * 1024 * 1024 * 1024);
      const large = models.filter(m => m.sizeBytes >= 2 * 1024 * 1024 * 1024);

      expect(tiny.length).toBeGreaterThan(0);
      expect(small.length).toBeGreaterThan(0);
      expect(medium.length).toBeGreaterThan(0);
      expect(large.length).toBeGreaterThan(0);
    });

    it('should have required metadata on each entry', () => {
      for (const entry of Object.values(WLLAMA_MODELS)) {
        expect(entry.name).toBeTruthy();
        expect(entry.contextLength).toBeGreaterThan(0);
        expect(entry.sizeBytes).toBeGreaterThan(0);
        expect(entry.size).toBeTruthy();
        expect(entry.description).toBeTruthy();
        expect(entry.url).toMatch(/^https:\/\//);
        expect(entry.architecture).toBeTruthy();
        expect(entry.quantization).toBeTruthy();
        expect(entry.parameterCount).toBeGreaterThan(0);
      }
    });
  });

  describe('createLanguageModel()', () => {
    it('should create a WllamaLanguageModel instance', () => {
      const model = createLanguageModel('test-model', { temperature: 0.5 });
      expect(model).toBeInstanceOf(WllamaLanguageModel);
      expect(model.modelId).toBe('wllama:test-model');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Vision support (supportsVision)
  // ─────────────────────────────────────────────────────────────
  describe('Vision support', () => {
    it('should set supportsVision=true when mmprojUrl is provided', () => {
      const model = new WllamaLanguageModel('test-model', {
        mmprojUrl: 'https://example.com/mmproj.gguf',
      });
      expect(model.supportsVision).toBe(true);
    });

    it('should set supportsVision=false when no mmprojUrl', () => {
      const model = new WllamaLanguageModel('test-model');
      expect(model.supportsVision).toBe(false);
    });

    // Catalog vision models attach their projector by default; a text-only
    // caller (a benchmark lane, a chat app without image input) can opt out.
    // Without the opt-out, Gemma 4 E2B's 3.46 GB GGUF plus its 557 MB projector
    // did not fit on the CPU under the 4 GiB memory cap of wllama 3's
    // memory64 build, and wllama disabled its model cache
    // for the multi-file source, re-downloading the weights on every load.
    describe('vision: false (text-only)', () => {
      it('attaches the catalog projector by default and disables wllama caching for the pair', async () => {
        const model = new WllamaLanguageModel('Gemma-4-E2B-IT-Q4_K_M');
        expect(model.supportsVision).toBe(true);
        await model.doGenerate({ prompt: 'hi' });
        const [source, opts] = mockState.loadModelFromUrl.mock.calls[0] as [unknown, Record<string, unknown>];
        expect(source).toEqual({
          url: WLLAMA_MODELS['Gemma-4-E2B-IT-Q4_K_M'].url,
          mmprojUrl: WLLAMA_MODELS['Gemma-4-E2B-IT-Q4_K_M'].mmprojUrl,
        });
        expect(opts.useCache).toBe(false);
      });

      it('loads the language model alone with vision: false', async () => {
        const model = new WllamaLanguageModel('Gemma-4-E2B-IT-Q4_K_M', { vision: false });
        expect(model.supportsVision).toBe(false);
        await model.doGenerate({ prompt: 'hi' });
        const [source, opts] = mockState.loadModelFromUrl.mock.calls[0] as [unknown, Record<string, unknown>];
        expect(source).toBe(WLLAMA_MODELS['Gemma-4-E2B-IT-Q4_K_M'].url);
        expect('useCache' in opts).toBe(false);
      });

      it('vision: false wins over an explicit mmprojUrl', () => {
        expect(resolveMmprojUrl('test-model', { mmprojUrl: 'https://example.com/mmproj.gguf', vision: false })).toBeUndefined();
        expect(resolveMmprojUrl('test-model', { mmprojUrl: 'https://example.com/mmproj.gguf' })).toBe('https://example.com/mmproj.gguf');
        expect(resolveMmprojUrl('Gemma-4-E2B-IT-Q4_K_M', {})).toBe(WLLAMA_MODELS['Gemma-4-E2B-IT-Q4_K_M'].mmprojUrl);
        expect(resolveMmprojUrl('Gemma-4-E2B-IT-Q4_K_M', { vision: true })).toBe(WLLAMA_MODELS['Gemma-4-E2B-IT-Q4_K_M'].mmprojUrl);
        expect(resolveMmprojUrl('test-model', {})).toBeUndefined();
      });
    });
  });

  // ─────────────────────────────────────────────────────────────
  // WebGPU settings
  // ─────────────────────────────────────────────────────────────
  describe('WebGPU settings', () => {
    // wllama 3.5 offloads every layer to WebGPU by default (n_gpu_layers 99999)
    // whenever navigator.gpu exists. The provider's report has to follow what
    // llama.cpp actually did, and `useWebGPU: false` has to actually turn it off:
    // a benchmark lane documented as "WASM, CPU" ran on WebGPU on every
    // WebGPU-capable browser while reporting gpuAccelerated=false.
    const nav = globalThis.navigator as { gpu?: unknown } | undefined;

    afterEach(() => {
      if (nav && 'gpu' in nav) delete nav.gpu;
    });

    it('predicts gpuAccelerated from WebGPU presence by default (wllama offloads unless told otherwise)', () => {
      expect(new WllamaLanguageModel('test-model').gpuAccelerated).toBe(false);
      (globalThis as { navigator: { gpu?: unknown } }).navigator.gpu = {};
      expect(new WllamaLanguageModel('test-model').gpuAccelerated).toBe(true);
      expect(new WllamaLanguageModel('test-model', { useWebGPU: 'auto' }).gpuAccelerated).toBe(true);
      expect(new WllamaLanguageModel('test-model', { useWebGPU: false }).gpuAccelerated).toBe(false);
    });

    it('should set gpuAccelerated=true when nGpuLayers is set and WebGPU exists (no GPU device, no offload)', () => {
      expect(new WllamaLanguageModel('test-model', { nGpuLayers: 16 }).gpuAccelerated).toBe(false);
      (globalThis as { navigator: { gpu?: unknown } }).navigator.gpu = {};
      expect(new WllamaLanguageModel('test-model', { nGpuLayers: 16 }).gpuAccelerated).toBe(true);
    });

    it('should set gpuAccelerated=false when nGpuLayers is 0', () => {
      const model = new WllamaLanguageModel('test-model', { nGpuLayers: 0 });
      expect(model.gpuAccelerated).toBe(false);
    });

    it('passes n_gpu_layers: 0 to wllama for useWebGPU: false (wllama would otherwise offload by default)', async () => {
      (globalThis as { navigator: { gpu?: unknown } }).navigator.gpu = {};
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf', useWebGPU: false });
      await model.doGenerate({ prompt: 'hi' });
      const options = mockState.loadModelFromUrl.mock.calls[0][1] as { n_gpu_layers?: number };
      expect(options.n_gpu_layers).toBe(0);
    });

    it('leaves n_gpu_layers to wllama by default and reports the offload llama.cpp logged', async () => {
      (globalThis as { navigator: { gpu?: unknown } }).navigator.gpu = {};
      mockState.loadModelFromUrl.mockImplementation(async () => {
        // The provider hands wllama a logger; llama.cpp's load log names the outcome.
        mockState.logger?.debug('llama_prepare_model_devices: using device WebGPU (WebGPU) (unknown id) - 4096 MiB free');
        mockState.logger?.debug('load_tensors: offloaded 31/31 layers to GPU');
      });
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'hi' });
      const options = mockState.loadModelFromUrl.mock.calls[0][1] as { n_gpu_layers?: number };
      expect(options.n_gpu_layers).toBeUndefined();
      expect(model.offloadedLayers).toEqual({ gpu: 31, total: 31 });
      expect(model.gpuAccelerated).toBe(true);
    });

    it('reports gpuAccelerated=false after a load that offloaded nothing, whatever was predicted', async () => {
      (globalThis as { navigator: { gpu?: unknown } }).navigator.gpu = {};
      mockState.loadModelFromUrl.mockImplementation(async () => {
        mockState.logger?.debug('load_tensors: offloaded 0/31 layers to GPU');
      });
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      expect(model.gpuAccelerated).toBe(true);
      await model.doGenerate({ prompt: 'hi' });
      expect(model.offloadedLayers).toEqual({ gpu: 0, total: 31 });
      expect(model.gpuAccelerated).toBe(false);
    });

    // Firefox ran the llama.cpp lanes at single-thread speed with 10 threads
    // requested; the request is recorded, the achieved thread mode was not.
    it('reports the thread pool wllama actually built once the model loaded', async () => {
      mockState.multithread = true;
      mockState.numThreads = 10;
      try {
        const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf', numThreads: 10 });
        expect(model.threadPool).toBeNull();
        await model.doGenerate({ prompt: 'hi' });
        expect(model.threadPool).toEqual({ multithread: true, threads: 10 });
      } finally {
        mockState.multithread = undefined;
        mockState.numThreads = undefined;
      }
    });

    it('reports a single-thread pool when the runtime fell back to it', async () => {
      mockState.multithread = false;
      mockState.numThreads = 1;
      try {
        const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf', numThreads: 10 });
        await model.doGenerate({ prompt: 'hi' });
        expect(model.threadPool).toEqual({ multithread: false, threads: 1 });
      } finally {
        mockState.multithread = undefined;
        mockState.numThreads = undefined;
      }
    });

    it('leaves threadPool null when the runtime does not expose it', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'hi' });
      expect(model.threadPool).toBeNull();
    });
  });

  // ─────────────────────────────────────────────────────────────
  // WASM build (main vs the compatibility build)
  // ─────────────────────────────────────────────────────────────
  describe('WASM build', () => {
    // wllama 4 starts its compatibility build only where the browser lacks
    // JSPI or wasm relaxed SIMD (Firefox: only without relaxed SIMD). The
    // provider records the build the worker started with, and `wasmBuild:
    // 'compat'` forces the compatibility build in every browser. The 4.x
    // compatibility build carries its worker JS inside the wasm, so no worker
    // path is passed.
    const MAIN = { wasmPath: 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/wasm/wllama.wasm', compat: false };

    afterEach(() => {
      mockState.workerResources = undefined;
      mockState.usedResources = null;
    });

    it('records main when wllama starts its worker on the main build, leaving the resources untouched', async () => {
      mockState.workerResources = MAIN;
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      expect(model.loadedBuild).toBeNull();
      await model.doGenerate({ prompt: 'hi' });
      expect(mockState.usedResources).toEqual(MAIN);
      expect(model.loadedBuild).toBe('main');
    });

    it('records compat when wllama picks the compatibility build itself (Safari)', async () => {
      mockState.workerResources = { wasmPath: 'https://example.com/compat.wasm', compat: true };
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'hi' });
      expect(mockState.usedResources?.compat).toBe(true);
      expect(model.loadedBuild).toBe('compat');
    });

    it("wasmBuild: 'compat' starts the worker on the pinned compatibility build where wllama would pick main", async () => {
      mockState.workerResources = MAIN;
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf', wasmBuild: 'compat' });
      await model.doGenerate({ prompt: 'hi' });
      expect(mockState.usedResources).toEqual({
        wasmPath: 'https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.1.0/wasm/wllama.wasm',
        compat: true,
      });
      expect(model.loadedBuild).toBe('compat');
    });

    it("wasmBuild: 'compat' keeps wllama's own compat resources where it already picked them", async () => {
      const own = { wasmPath: 'https://example.com/compat.wasm', compat: true };
      mockState.workerResources = own;
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf', wasmBuild: 'compat' });
      await model.doGenerate({ prompt: 'hi' });
      expect(mockState.usedResources).toEqual(own);
      expect(model.loadedBuild).toBe('compat');
    });

    it("wasmBuild: 'compat' fails the load on a runtime that cannot be told which build to start", async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf', wasmBuild: 'compat' });
      const error = await model.doGenerate({ prompt: 'hi' }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ModelLoadError);
      expect(String((error as Error).cause)).toContain('compatibility build');
      expect(mockState.loadModelFromUrl).not.toHaveBeenCalled();
      expect(model.loadedBuild).toBeNull();
    });

    it('leaves loadedBuild null on a runtime that does not expose its worker resources', async () => {
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'hi' });
      expect(model.loadedBuild).toBeNull();
    });

    it('the embedding model records and forces the build the same way', async () => {
      mockState.workerResources = MAIN;
      const auto = new WllamaEmbeddingModel('test-embed', { modelUrl: 'https://example.com/e.gguf' });
      expect(auto.loadedBuild).toBeNull();
      await auto.doEmbed({ values: ['a'] });
      expect(auto.loadedBuild).toBe('main');
      const forced = new WllamaEmbeddingModel('test-embed', { modelUrl: 'https://example.com/e.gguf', wasmBuild: 'compat' });
      await forced.doEmbed({ values: ['a'] });
      expect(mockState.usedResources).toEqual({
        wasmPath: 'https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.1.0/wasm/wllama.wasm',
        compat: true,
      });
      expect(forced.loadedBuild).toBe('compat');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // logit_bias (wllama 4.1 changed its shape)
  // ─────────────────────────────────────────────────────────────
  describe('logit_bias', () => {
    // wllama 4.1 takes `[[token, bias]]` or `{ [token]: bias }` and silently
    // ignores the old `{ token, bias }[]` shape, so the provider converts it.
    it('converts the legacy { token, bias }[] shape to [token, bias] pairs', async () => {
      mockState.getChatTemplate.mockReturnValue('{{ messages }}');
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({
        prompt: 'hi',
        providerOptions: { wllama: { logit_bias: [{ token: 15, bias: -100 }, { token: 7, bias: 2.5 }] } },
      });
      const params = mockState.createChatCompletion.mock.calls[0][0] as { logit_bias: unknown };
      expect(params.logit_bias).toEqual([[15, -100], [7, 2.5]]);
    });

    it('passes the wllama 4.1 shapes through unchanged', async () => {
      mockState.getChatTemplate.mockReturnValue('{{ messages }}');
      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      await model.doGenerate({ prompt: 'a', providerOptions: { wllama: { logit_bias: [[15, false], ['hello', 1]] } } });
      await model.doGenerate({ prompt: 'b', providerOptions: { wllama: { logit_bias: { '15': -1 } } } });
      expect((mockState.createChatCompletion.mock.calls[0][0] as { logit_bias: unknown }).logit_bias).toEqual([[15, false], ['hello', 1]]);
      expect((mockState.createChatCompletion.mock.calls[1][0] as { logit_bias: unknown }).logit_bias).toEqual({ '15': -1 });
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Tool calling (providerOptions accepted, forwarded via prompt)
  // ─────────────────────────────────────────────────────────────
  describe('Tool calling', () => {
    it('should accept tool providerOptions without error', async () => {
      const tools = [{
        type: 'function' as const,
        function: { name: 'get_weather', description: 'Get weather', parameters: { type: 'object' as const, properties: { city: { type: 'string' } } } },
      }];

      const model = new WllamaLanguageModel('test-model', { modelUrl: 'https://example.com/test.gguf' });
      const result = await model.doGenerate({
        prompt: 'What is the weather?',
        systemPrompt: 'Use tools',
        providerOptions: { wllama: { tools, tool_choice: 'auto' } },
      });

      expect(result.text).toBeDefined();
      expect(mockState.createChatCompletion).toHaveBeenCalledTimes(1);
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Catalog — new fields
  // ─────────────────────────────────────────────────────────────
  describe('WLLAMA_MODELS catalog — v3 fields', () => {
    it('should have tool-calling models marked', () => {
      const toolModels = Object.values(WLLAMA_MODELS).filter(
        m => 'supportsToolCalling' in m && m.supportsToolCalling
      );
      expect(toolModels.length).toBeGreaterThan(0);
    });

    it('should have embedding models with dimensions', () => {
      const embeddingModels = Object.values(WLLAMA_MODELS).filter(
        m => 'isEmbeddingModel' in m && m.isEmbeddingModel
      );
      expect(embeddingModels.length).toBeGreaterThan(0);
      for (const m of embeddingModels) {
        expect('dimensions' in m && m.dimensions).toBeGreaterThan(0);
      }
    });

    it('should have vision models with mmprojUrl', () => {
      const visionModels = Object.values(WLLAMA_MODELS).filter(m => m.vision);
      expect(visionModels.length).toBeGreaterThan(0);
      for (const m of visionModels) {
        expect('mmprojUrl' in m && m.mmprojUrl).toBeTruthy();
      }
    });
  });

  // ─────────────────────────────────────────────────────────────
  // Embedding model
  // ─────────────────────────────────────────────────────────────
  describe('WllamaEmbeddingModel', () => {
    it('should be created via provider.embedding()', () => {
      const provider = createWllama();
      expect(provider).toHaveProperty('embedding');
      const model = provider.embedding('test-embed');
      expect(model.modelId).toBe('wllama:test-embed');
      expect(model.provider).toBe('wllama');
    });
  });
});
