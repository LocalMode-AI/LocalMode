/**
 * wllama 4.x runtime contract tests.
 *
 * Two layers:
 * - The loader's CDN pins and build choice are checked against the REAL
 *   installed `@wllama/wllama` package (its own `WasmFromCDN` /
 *   `WasmCompatFromCDN`, its file layout, and a real `Wllama` instance's
 *   `getWorkerResources()`), so a pin that names a file the release does not
 *   ship, or a compat override the release cannot start, fails here.
 * - The model classes' load parameters (default thread count, recorded
 *   runtime facts) are checked one layer below the classes: the loader's
 *   `importWllama` returns a recording runtime; every other loader export is
 *   the real one.
 *
 * OPFS (`navigator.storage`) is the browser boundary of the cache helpers; it
 * is replaced by an in-memory directory that stores what wllama 4 writes
 * (a model file, `__metadata__<key>` once complete, and
 * `__metadata____partial__<key>` while a download can still resume).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const recorded: {
  loads: Array<{ source: unknown; params: Record<string, unknown> }>;
  rpcWorkers: number;
} = { loads: [], rpcWorkers: 0 };

class RecordingWllama {
  static getLibllamaVersion(): string {
    return 'b13358-08c00f2';
  }
  private logger: { debug: (...a: unknown[]) => void } | undefined;
  constructor(_paths: unknown, config?: { logger?: { debug: (...a: unknown[]) => void } }) {
    this.logger = config?.logger;
  }
  async loadModelFromUrl(source: unknown, params: Record<string, unknown>) {
    recorded.loads.push({ source, params });
    // wllama 4's own line when the CPU part of a model does not fit one wasm instance.
    if (recorded.rpcWorkers > 0) {
      this.logger?.debug(`The model does not fit in one wasm instance, using ${recorded.rpcWorkers} rpc workers`);
    }
  }
  getChatTemplate() {
    return null;
  }
  async createCompletion() {
    return { choices: [{ text: 'ok', finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
  }
  async createEmbedding() {
    return { data: [{ embedding: [0.1, 0.2] }] };
  }
  async createRerank() {
    return { results: [{ index: 0, relevance_score: 1 }] };
  }
  async exit() {}
}

vi.mock('../src/wllama-loader.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/wllama-loader.js')>()),
  importWllama: async () => ({ Wllama: RecordingWllama }),
}));

import {
  hookWasmBuild,
  WLLAMA_CDN_ESM,
  WLLAMA_CDN_WASM,
  WLLAMA_COMPAT_CDN,
  WLLAMA_VERSION,
} from '../src/wllama-loader.js';
import { WllamaLanguageModel } from '../src/model.js';
import { WllamaEmbeddingModel } from '../src/embedding.js';
import { WllamaRerankerModel } from '../src/reranker.js';
import { defaultThreadCount, deleteModelCache, isModelCached, listCachedModels } from '../src/utils.js';

const require = createRequire(import.meta.url);
const wllamaPackageDir = dirname(require.resolve('@wllama/wllama/package.json'));
const installedVersion = (JSON.parse(readFileSync(join(wllamaPackageDir, 'package.json'), 'utf8')) as { version: string }).version;

// ─────────────────────────────────────────────────────────────
// CDN pins vs the installed release
// ─────────────────────────────────────────────────────────────
describe('loader pins match the installed @wllama/wllama release', () => {
  it('the installed release is a 4.x release (the provider is written against its layout)', () => {
    expect(Number(installedVersion.split('.')[0])).toBeGreaterThanOrEqual(4);
  });

  it('WLLAMA_VERSION is the installed version, read from the pinned CDN URL', () => {
    expect(WLLAMA_VERSION).toBe(installedVersion);
    expect(WLLAMA_CDN_ESM).toBe(`https://cdn.jsdelivr.net/npm/@wllama/wllama@${installedVersion}/esm/index.js`);
  });

  it("WLLAMA_CDN_WASM is wllama's own WasmFromCDN, a file the release ships", async () => {
    const cdn = (await import('@wllama/wllama/esm/wasm-from-cdn.js')) as {
      default: { default: string };
      WasmCompatFromCDN: Record<string, string>;
    };
    expect(WLLAMA_CDN_WASM).toBe(cdn.default.default);
    const pathInPackage = WLLAMA_CDN_WASM.split(`@wllama/wllama@${installedVersion}/`)[1];
    expect(pathInPackage).toBe('esm/wasm/wllama.wasm');
    expect(existsSync(join(wllamaPackageDir, pathInPackage))).toBe(true);
    // 3.x shipped a second copy under src/wasm/; 4.x does not.
    expect(existsSync(join(wllamaPackageDir, 'src/wasm/wllama.wasm'))).toBe(false);
  });

  it("WLLAMA_COMPAT_CDN is wllama's own WasmCompatFromCDN: the wasm only (the worker JS is embedded in it)", async () => {
    const cdn = (await import('@wllama/wllama/esm/wasm-from-cdn.js')) as { WasmCompatFromCDN: Record<string, string> };
    expect({ ...WLLAMA_COMPAT_CDN }).toEqual(cdn.WasmCompatFromCDN);
    expect('worker' in WLLAMA_COMPAT_CDN).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
// Build choice on a real wllama 4 instance
// ─────────────────────────────────────────────────────────────
describe('hookWasmBuild on a real wllama 4 instance', () => {
  const silent = { debug() {}, log() {}, warn() {}, error() {} };
  const MAIN_WASM = 'https://example.com/wllama/esm/wasm/wllama.wasm';
  const suspending = Object.getOwnPropertyDescriptor(WebAssembly, 'Suspending');

  // wllama 4 starts its main build only with JSPI (`WebAssembly.Suspending`)
  // and wasm relaxed SIMD; the precondition is checked with wllama's own probe.
  const relaxedSimd = WebAssembly.validate(
    new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 0, 253, 15, 65, 0, 253, 15, 253, 128, 2, 11]),
  );

  async function realInstance(): Promise<{ getWorkerResources: () => Record<string, unknown> }> {
    const { Wllama } = (await import('@wllama/wllama')) as unknown as {
      Wllama: new (p: { default: string }, c: Record<string, unknown>) => { getWorkerResources: () => Record<string, unknown> };
    };
    // The cache and model managers need OPFS, which this environment has not; the build choice does not use them.
    return new Wllama({ default: MAIN_WASM }, { logger: silent, cacheManager: {}, modelManager: {} });
  }

  function withJspi(present: boolean) {
    if (present) Object.defineProperty(WebAssembly, 'Suspending', { value: function Suspending() {}, configurable: true, writable: true });
    else Reflect.deleteProperty(WebAssembly, 'Suspending');
  }

  afterEach(() => {
    if (suspending) Object.defineProperty(WebAssembly, 'Suspending', suspending);
    else Reflect.deleteProperty(WebAssembly, 'Suspending');
  });

  it('this environment validates wasm relaxed SIMD (precondition of the main-build cases)', () => {
    expect(relaxedSimd).toBe(true);
  });

  it("records 'main' where wllama starts its main build, leaving the resources untouched", async () => {
    withJspi(true);
    const instance = await realInstance();
    const handle = hookWasmBuild(instance, 'auto');
    expect(handle.used).toBeNull();
    const resources = instance.getWorkerResources();
    expect(resources).toEqual({ wasmPath: MAIN_WASM, compat: false });
    expect(handle.used).toBe('main');
  });

  it("records 'compat' where wllama itself picks its compatibility build (no JSPI)", async () => {
    withJspi(false);
    const instance = await realInstance();
    const handle = hookWasmBuild(instance, 'auto');
    const resources = instance.getWorkerResources();
    expect(resources.compat).toBe(true);
    expect(resources.wasmPath).toBe(WLLAMA_COMPAT_CDN.wasm);
    expect(resources.jsPath).toBeUndefined();
    expect(handle.used).toBe('compat');
  });

  it("wasmBuild 'compat' starts the compatibility wasm with no worker JS override where wllama would start main", async () => {
    withJspi(true);
    const instance = await realInstance();
    const handle = hookWasmBuild(instance, 'compat');
    const resources = instance.getWorkerResources();
    expect(resources).toEqual({ wasmPath: WLLAMA_COMPAT_CDN.wasm, compat: true });
    expect('jsPath' in resources).toBe(false);
    expect(handle.used).toBe('compat');
  });
});

// ─────────────────────────────────────────────────────────────
// Default thread count
// ─────────────────────────────────────────────────────────────
describe('default thread count: half the logical processors, as wllama itself', () => {
  const coi = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated');
  const hc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(navigator), 'hardwareConcurrency');

  function environment(isolated: boolean, logical: number | undefined) {
    Object.defineProperty(globalThis, 'crossOriginIsolated', { value: isolated, configurable: true, writable: true });
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: logical, configurable: true });
  }

  beforeEach(() => {
    recorded.loads = [];
    recorded.rpcWorkers = 0;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (coi) Object.defineProperty(globalThis, 'crossOriginIsolated', coi);
    else Reflect.deleteProperty(globalThis, 'crossOriginIsolated');
    Reflect.deleteProperty(navigator, 'hardwareConcurrency');
    if (hc && !Object.getOwnPropertyDescriptor(Object.getPrototypeOf(navigator), 'hardwareConcurrency')) {
      Object.defineProperty(Object.getPrototypeOf(navigator), 'hardwareConcurrency', hc);
    }
  });

  it.each([
    [10, 5],
    [8, 4],
    [7, 3],
    [3, 1],
    [2, 1],
    [1, 1],
    [undefined, 1],
  ])('defaultThreadCount() with %s logical processors, cross-origin isolated: %s', (logical, expected) => {
    environment(true, logical);
    expect(defaultThreadCount()).toBe(expected);
  });

  it('defaultThreadCount() is 1 without cross-origin isolation (no SharedArrayBuffer, no thread pool)', () => {
    environment(false, 10);
    expect(defaultThreadCount()).toBe(1);
  });

  it('the language model loads with half the logical processors by default', async () => {
    environment(true, 10);
    await new WllamaLanguageModel('t', { modelUrl: 'https://example.com/m.gguf', contextLength: 512 }).doGenerate({ prompt: 'hi' });
    expect(recorded.loads[0].params.n_threads).toBe(5);
  });

  it('the embedding model loads with half the logical processors by default', async () => {
    environment(true, 10);
    await new WllamaEmbeddingModel('e', { modelUrl: 'https://example.com/e.gguf', dimensions: 2 }).doEmbed({ values: ['a'] });
    expect(recorded.loads[0].params.n_threads).toBe(5);
  });

  it('the reranker loads with half the logical processors by default', async () => {
    environment(true, 10);
    await new WllamaRerankerModel('r', { modelUrl: 'https://example.com/r.gguf' }).doRerank({ query: 'q', documents: ['d'] });
    expect(recorded.loads[0].params.n_threads).toBe(5);
  });

  it('numThreads overrides the default on every model kind', async () => {
    environment(true, 10);
    await new WllamaLanguageModel('t', { modelUrl: 'https://example.com/m.gguf', contextLength: 512, numThreads: 10 }).doGenerate({ prompt: 'hi' });
    await new WllamaEmbeddingModel('e', { modelUrl: 'https://example.com/e.gguf', dimensions: 2, numThreads: 3 }).doEmbed({ values: ['a'] });
    await new WllamaRerankerModel('r', { modelUrl: 'https://example.com/r.gguf', numThreads: 2 }).doRerank({ query: 'q', documents: ['d'] });
    expect(recorded.loads.map((l) => l.params.n_threads)).toEqual([10, 3, 2]);
  });
});

// ─────────────────────────────────────────────────────────────
// Runtime facts recorded at load
// ─────────────────────────────────────────────────────────────
describe('runtime facts recorded at load', () => {
  beforeEach(() => {
    recorded.loads = [];
    recorded.rpcWorkers = 0;
  });

  it('libllamaVersion is the llama.cpp build the runtime reports, null before load', async () => {
    const model = new WllamaLanguageModel('t', { modelUrl: 'https://example.com/m.gguf', contextLength: 512 });
    expect(model.libllamaVersion).toBeNull();
    await model.doGenerate({ prompt: 'hi' });
    expect(model.libllamaVersion).toBe('b13358-08c00f2');
    const embed = new WllamaEmbeddingModel('e', { modelUrl: 'https://example.com/e.gguf', dimensions: 2 });
    await embed.doEmbed({ values: ['a'] });
    expect(embed.libllamaVersion).toBe('b13358-08c00f2');
  });

  it('rpcWorkers is the count of extra wasm instances wllama started, 0 when the model fit one instance', async () => {
    const small = new WllamaLanguageModel('t', { modelUrl: 'https://example.com/m.gguf', contextLength: 512 });
    expect(small.rpcWorkers).toBeNull();
    await small.doGenerate({ prompt: 'hi' });
    expect(small.rpcWorkers).toBe(0);

    recorded.rpcWorkers = 2;
    const big = new WllamaLanguageModel('t', { modelUrl: 'https://example.com/big.gguf', contextLength: 512 });
    await big.doGenerate({ prompt: 'hi' });
    expect(big.rpcWorkers).toBe(2);
  });
});

// ─────────────────────────────────────────────────────────────
// rpcWorkerCount: a fixed RPC worker count (wllama's rpc_workers)
// ─────────────────────────────────────────────────────────────
describe('rpcWorkerCount pins wllama 4 RPC workers', () => {
  beforeEach(() => {
    recorded.loads = [];
    recorded.rpcWorkers = 0;
  });

  it('is absent from the load by default, so wllama measures the model itself', async () => {
    await new WllamaLanguageModel('t', { modelUrl: 'https://example.com/m.gguf', contextLength: 512 }).doGenerate({ prompt: 'hi' });
    expect('rpc_workers' in recorded.loads[0].params).toBe(false);
  });

  it('passes rpc_workers on the language and embedding model loads when set', async () => {
    await new WllamaLanguageModel('t', { modelUrl: 'https://example.com/m.gguf', contextLength: 512, rpcWorkerCount: 0 }).doGenerate({ prompt: 'hi' });
    await new WllamaEmbeddingModel('e', { modelUrl: 'https://example.com/e.gguf', dimensions: 2, rpcWorkerCount: 0 }).doEmbed({ values: ['a'] });
    expect(recorded.loads.map((l) => l.params.rpc_workers)).toEqual([0, 0]);
  });

  it('refuses a count that is not an integer from 0 before anything loads', async () => {
    const model = new WllamaLanguageModel('t', { modelUrl: 'https://example.com/m.gguf', contextLength: 512, rpcWorkerCount: -1 });
    await expect(model.doGenerate({ prompt: 'hi' })).rejects.toThrow(/rpcWorkerCount/);
    expect(recorded.loads).toHaveLength(0);
  });

  it('the real wllama 4 runtime takes rpc_workers 0 as "no RPC workers" (its own pickRpcWorkers)', async () => {
    const { Wllama } = (await import('@wllama/wllama')) as unknown as {
      Wllama: new (p: { default: string }, c: Record<string, unknown>) => {
        pickRpcWorkers: (params: Record<string, unknown>, resources: Record<string, unknown>) => number;
      };
    };
    const silent = { debug() {}, log() {}, warn() {}, error() {} };
    const instance = new Wllama({ default: 'https://example.com/wllama.wasm' }, { logger: silent, cacheManager: {}, modelManager: {} });
    expect(instance.pickRpcWorkers({ rpc_workers: 0 }, { compat: false })).toBe(0);
    expect(() => instance.pickRpcWorkers({ rpc_workers: -1 }, { compat: false })).toThrow(/rpc_workers must be an integer/);
  });
});

// ─────────────────────────────────────────────────────────────
// OPFS cache helpers vs what wllama 4 writes
// ─────────────────────────────────────────────────────────────
describe('cache helpers read the wllama 4 OPFS layout', () => {
  const URL_ = 'https://huggingface.co/r/m/resolve/main/model.gguf';
  const storage = Object.getOwnPropertyDescriptor(navigator, 'storage');
  let files: Map<string, Uint8Array>;

  async function keyOf(url: string): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(url));
    return `${Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('')}_${url.split('/').pop()}`;
  }

  function put(name: string, content: string | Uint8Array) {
    files.set(name, typeof content === 'string' ? new TextEncoder().encode(content) : content);
  }

  beforeEach(() => {
    files = new Map();
    const fileHandle = (name: string) => ({
      kind: 'file' as const,
      getFile: async () => {
        const bytes = files.get(name)!;
        return { size: bytes.length, text: async () => new TextDecoder().decode(bytes) };
      },
    });
    const cacheDir = {
      getFileHandle: async (name: string) => {
        if (!files.has(name)) throw new DOMException('not found', 'NotFoundError');
        return fileHandle(name);
      },
      removeEntry: async (name: string) => {
        if (!files.delete(name)) throw new DOMException('not found', 'NotFoundError');
      },
      async *[Symbol.asyncIterator]() {
        for (const name of [...files.keys()]) yield [name, fileHandle(name)] as const;
      },
    };
    const root = {
      getDirectoryHandle: async (name: string) => {
        if (name !== 'cache') throw new DOMException('not found', 'NotFoundError');
        return cacheDir;
      },
      removeEntry: async () => files.clear(),
    };
    Object.defineProperty(navigator, 'storage', { value: { getDirectory: async () => root }, configurable: true });
  });

  afterEach(() => {
    if (storage) Object.defineProperty(navigator, 'storage', storage);
    else Reflect.deleteProperty(navigator, 'storage');
  });

  it('a completed download (file + its metadata, sizes equal) is cached', async () => {
    const key = await keyOf(URL_);
    put(key, new Uint8Array(100));
    put(`__metadata__${key}`, JSON.stringify({ originalURL: URL_, originalSize: 100, etag: 'x' }));
    expect(await isModelCached(URL_)).toBe(true);
    expect(await listCachedModels()).toEqual([{ name: key, size: 100 }]);
  });

  it('an interrupted wllama 4 download (bytes on disk, only partial metadata) is NOT cached', async () => {
    const key = await keyOf(URL_);
    put(key, new Uint8Array(40));
    put(`__metadata____partial__${key}`, JSON.stringify({ originalURL: URL_, originalSize: 100, etag: '"s"', contiguous: 40 }));
    expect(await isModelCached(URL_)).toBe(false);
    expect(await listCachedModels()).toEqual([]);
  });

  it('a file whose metadata gives another size is NOT cached', async () => {
    const key = await keyOf(URL_);
    put(key, new Uint8Array(40));
    put(`__metadata__${key}`, JSON.stringify({ originalURL: URL_, originalSize: 100 }));
    expect(await isModelCached(URL_)).toBe(false);
  });

  it('deleteModelCache removes the file, its metadata and the partial-download metadata', async () => {
    const key = await keyOf(URL_);
    put(key, new Uint8Array(40));
    put(`__metadata__${key}`, '{}');
    put(`__metadata____partial__${key}`, '{}');
    put('other', new Uint8Array(1));
    await deleteModelCache(URL_);
    expect([...files.keys()]).toEqual(['other']);
  });
});
