/**
 * @file wllama-loader.ts
 * @description Single shared loader for the wllama runtime module.
 *
 * Imports `@wllama/wllama` from the jsDelivr CDN ESM build via a
 * runtime-constructed dynamic import (`new Function('u', 'return import(u)')`).
 * The indirection is deliberate: bundlers (Turbopack, Webpack) break wllama's
 * Web Worker when they transpile the `@wllama/wllama` package, so the import
 * MUST stay invisible to static analysis. Do not convert this to a regular
 * `import` / `import()` — it will compile, then break at runtime in apps.
 *
 * This module is also the test seam: unit tests mock `./wllama-loader.js`
 * (one layer below the model/embedding/reranker classes under test) instead of
 * `@wllama/wllama`, which the code never imports statically.
 */

/**
 * CDN base pinned to the version range declared in package.json.
 *
 * wllama 4 is the first release whose main build runs llama.cpp's wasm SIMD
 * and relaxed-SIMD kernels on 32-bit memory; its file layout differs from 3.x
 * (the wasm ships only under `esm/wasm/`, and the compatibility build embeds
 * its worker JS in the wasm).
 */
const WLLAMA_CDN_BASE = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0';

/**
 * The `@wllama/wllama` release the provider loads, read from the CDN pin (so
 * a build that rewrites the pin also reports the version it loads).
 */
export const WLLAMA_VERSION: string = WLLAMA_CDN_BASE.slice(WLLAMA_CDN_BASE.lastIndexOf('@') + 1);

/** CDN URL of the wllama ESM entry. */
export const WLLAMA_CDN_ESM = `${WLLAMA_CDN_BASE}/esm/index.js`;

/** CDN URL of wllama's main WASM binary (single- and multi-thread), equal to wllama's own `WasmFromCDN`. */
export const WLLAMA_CDN_WASM = `${WLLAMA_CDN_BASE}/esm/wasm/wllama.wasm`;

/**
 * CDN URL of wllama's compatibility build (`@wllama/wllama-compat`, the same
 * version as the runtime): the 32-bit, JSPI-free WASM binary, whose worker JS
 * is embedded in the wasm. It equals wllama's own `WasmCompatFromCDN`.
 */
export const WLLAMA_COMPAT_CDN = {
  wasm: 'https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.1.0/wasm/wllama.wasm',
} as const;

/**
 * The wllama WASM build a worker runs: `main`, the default build of wllama 4
 * (32-bit memory, JSPI, wasm SIMD and relaxed-SIMD kernels), `memory64`, the
 * default build of wllama 3 (64-bit memory; reported only when the provider
 * is built against a 3.x pin), or `compat`, the compatibility build (32-bit
 * memory, no JSPI, no relaxed SIMD).
 */
export type WllamaWasmBuild = 'main' | 'memory64' | 'compat';

/**
 * Which build to start the worker on: `auto` leaves the choice to wllama
 * (wllama 4 starts its compatibility build only where the browser lacks JSPI
 * or wasm relaxed SIMD; on Firefox only without relaxed SIMD); `compat`
 * starts the compatibility build in every browser.
 */
export type WllamaWasmBuildSetting = 'auto' | 'compat';

/** The worker resources wllama's `getWorkerResources()` returns (its `WllamaWorkerResources`). */
interface WorkerResourcesLike {
  wasmPath: string;
  jsPath?: string | { code: string };
  compat: boolean;
  noWebGPU?: boolean;
}

/** The name of the default build of the pinned wllama release (`main` from 4.0, `memory64` before). */
function defaultBuildName(): WllamaWasmBuild {
  return Number(WLLAMA_VERSION.split('.')[0]) >= 4 ? 'main' : 'memory64';
}

/**
 * Hook the build choice of a wllama instance before it loads: record the
 * build its worker starts with and, for `compat`, start the compatibility
 * build wherever wllama would have picked the default one. wllama reads its
 * worker resources from its public `getWorkerResources()` when it loads a
 * model (and again for each RPC worker), so the hook wraps that method on
 * this instance only.
 *
 * @param instance - A wllama instance that has not loaded a model yet.
 * @param setting - `auto` (record only) or `compat` (force the compatibility build).
 * @returns A handle whose `used` is the build the worker started with, null until wllama read its resources.
 * @throws {Error} For `compat`, when the runtime has no `getWorkerResources()` to hook, or when the
 *   pinned wllama is a 3.x release (its compatibility build needs a separate worker script).
 * @example
 * const build = hookWasmBuild(wllamaInstance, 'compat');
 * await wllamaInstance.loadModelFromUrl(url);
 * build.used; // 'compat'
 */
export function hookWasmBuild(instance: object, setting: WllamaWasmBuildSetting): { readonly used: WllamaWasmBuild | null } {
  const target = instance as { getWorkerResources?: () => WorkerResourcesLike };
  let used: WllamaWasmBuild | null = null;
  const handle = {
    get used() {
      return used;
    },
  };
  if (setting === 'compat' && defaultBuildName() !== 'main') {
    throw new Error(
      `wasmBuild: "compat" needs wllama 4 or later, whose compatibility wasm embeds its worker; this build loads wllama ${WLLAMA_VERSION}`
    );
  }
  if (typeof target.getWorkerResources !== 'function') {
    if (setting === 'compat') {
      throw new Error(
        'this wllama runtime exposes no getWorkerResources(), so it cannot be started on its compatibility build; use wasmBuild: "auto"'
      );
    }
    return handle;
  }
  const original = target.getWorkerResources.bind(instance);
  target.getWorkerResources = () => {
    let resources = original();
    if (setting === 'compat' && !resources.compat) {
      // No jsPath: the compatibility wasm carries its own worker JS, and a
      // jsPath would replace it.
      const { jsPath: _mainWorker, ...rest } = resources;
      resources = { ...rest, wasmPath: WLLAMA_COMPAT_CDN.wasm, compat: true };
    }
    used = resources.compat ? 'compat' : defaultBuildName();
    return resources;
  };
  return handle;
}

/** Instance type of the wllama runtime class (types come from the npm dep). */
export type WllamaInstance = InstanceType<
  Awaited<typeof import('@wllama/wllama')>['Wllama']
>;

/**
 * The thread pool a loaded wllama instance actually built, from the runtime's
 * own `isMultithread()` / `getNumThreads()`; null when the runtime does not
 * expose them. Recorded next to the requested thread count so a lane that
 * fell back to one thread says so.
 */
export function readThreadPool(
  instance: Partial<Pick<WllamaInstance, 'isMultithread' | 'getNumThreads'>>,
): { multithread: boolean; threads: number } | null {
  if (typeof instance.isMultithread !== 'function' || typeof instance.getNumThreads !== 'function') return null;
  const multithread = instance.isMultithread();
  const threads = instance.getNumThreads();
  if (typeof multithread !== 'boolean' || typeof threads !== 'number') return null;
  return { multithread, threads };
}

/** wllama's logger hooks (console-compatible). */
export interface WllamaLoggerLike {
  debug: (...args: unknown[]) => void;
  log: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

/** Constructor shape of the wllama runtime class. */
export type WllamaCtor = (new (
  config: { default: string },
  wllamaConfig?: { logger?: WllamaLoggerLike; suppressNativeLog?: boolean },
) => WllamaInstance) & {
  /** The llama.cpp build the runtime bundles, e.g. `b13358-08c00f2`. */
  getLibllamaVersion?: () => string;
};

/**
 * The llama.cpp build a wllama runtime bundles (`Wllama.getLibllamaVersion()`,
 * e.g. `b13358-08c00f2`: build number and commit), or null when the runtime
 * does not report it.
 */
export function readLibllamaVersion(ctor: { getLibllamaVersion?: () => string }): string | null {
  if (typeof ctor.getLibllamaVersion !== 'function') return null;
  const version = ctor.getLibllamaVersion();
  return typeof version === 'string' && version.length > 0 ? version : null;
}

/** Layers llama.cpp reported offloading to the GPU at load, from its own log line. */
export interface OffloadedLayers {
  gpu: number;
  total: number;
}

/**
 * A wllama logger that forwards everything to the console and records what
 * the runtime says while a model loads: llama.cpp's GPU offload line (wllama
 * offloads every layer to WebGPU by default when `navigator.gpu` exists, and
 * nothing but this line says whether it happened), and wllama 4's line naming
 * the extra wasm instances (RPC workers) it started for a model whose CPU
 * part does not fit one 4 GiB instance.
 *
 * @example
 * const capture = createOffloadCapturingLogger();
 * new Wllama(paths, { logger: capture.logger });
 * // after loadModelFromUrl(): capture.offloaded -> { gpu: 31, total: 31 }, capture.rpcWorkers -> 0
 */
export function createOffloadCapturingLogger(): {
  logger: WllamaLoggerLike;
  readonly offloaded: OffloadedLayers | null;
  readonly rpcWorkers: number;
} {
  let offloaded: OffloadedLayers | null = null;
  let rpcWorkers = 0;
  const scan = (args: unknown[]) => {
    for (const a of args) {
      if (typeof a !== 'string') continue;
      const m = a.match(/offloaded (\d+)\/(\d+) layers to GPU/);
      if (m) offloaded = { gpu: Number(m[1]), total: Number(m[2]) };
      const rpc = a.match(/using (\d+) rpc workers/);
      if (rpc) rpcWorkers = Number(rpc[1]);
    }
  };
  return {
    logger: {
      debug: (...args) => { scan(args); console.debug(...args); },
      log: (...args) => { scan(args); console.log(...args); },
      warn: (...args) => { scan(args); console.warn(...args); },
      error: (...args) => { scan(args); console.error(...args); },
    },
    get offloaded() {
      return offloaded;
    },
    get rpcWorkers() {
      return rpcWorkers;
    },
  };
}

/**
 * Minimal shape of wllama's ModelManager: downloads GGUF files into the OPFS
 * cache WITHOUT creating an inference context. This is the only safe way to
 * preload a model of unknown task type — loading an embedding/reranker GGUF
 * through a plain `loadModelFromUrl()` runs llama.cpp's causal-LLM init warmup
 * on an encoder-only model and aborts the WASM (`llama_context::output_reserve`).
 */
export interface ModelManagerLike {
  getModelOrDownload(
    sourceOrURL: string | { url: string; mmprojUrl?: string },
    options?: {
      progressCallback?: (opts: { loaded: number; total: number }) => unknown;
    }
  ): Promise<unknown>;
}

/** Constructor shape of wllama's ModelManager. */
export type ModelManagerCtor = new (params?: {
  parallelDownloads?: number;
}) => ModelManagerLike;

/** The wllama module exports the loader returns. */
export interface WllamaModule {
  Wllama: WllamaCtor;
  ModelManager: ModelManagerCtor;
}

/**
 * Import the wllama runtime module from the CDN.
 *
 * @returns The module's exports (at minimum `{ Wllama, ModelManager }`).
 * @internal
 */
export async function importWllama(): Promise<WllamaModule> {
  const dynamicImport = new Function('u', 'return import(u)') as (
    url: string
  ) => Promise<WllamaModule>;
  return dynamicImport(WLLAMA_CDN_ESM);
}
