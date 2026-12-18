/**
 * wllama Embedding Model Implementation
 *
 * Implements EmbeddingModel interface using wllama's createEmbedding() API.
 * Enables GGUF embedding models (e.g., nomic-embed, mxbai-embed) in the browser.
 *
 * @packageDocumentation
 */

import type {
  EmbeddingModel,
  DoEmbedOptions,
  DoEmbedResult,
} from '@localmode/core';
import { ModelLoadError, EmbeddingError } from '@localmode/core';
import type { WllamaEmbeddingSettings, WllamaLoadProgress } from './types.js';
import { WLLAMA_MODELS } from './models.js';
import { defaultThreadCount, rpcWorkersParam, resolveModelUrl } from './utils.js';
import { parseGGUFMetadata } from './gguf.js';
import { predictGpuAccelerated, resolveGpuLayers, resolveWasmPath } from './model.js';

import {
  createOffloadCapturingLogger,
  hookWasmBuild,
  importWllama,
  readLibllamaVersion,
  readThreadPool,
  type OffloadedLayers,
  type WllamaWasmBuild,
  type WllamaInstance,
} from './wllama-loader.js';

/**
 * wllama Embedding Model implementation.
 *
 * Uses wllama's createEmbedding() API with GGUF embedding models.
 *
 * @example
 * ```ts
 * import { WllamaEmbeddingModel } from '@localmode/wllama';
 * import { embed } from '@localmode/core';
 *
 * const model = new WllamaEmbeddingModel(
 *   'nomic-ai/nomic-embed-text-v1.5-GGUF:nomic-embed-text-v1.5.Q4_K_M.gguf'
 * );
 *
 * const { embedding } = await embed({ model, value: 'Hello world' });
 * ```
 */
export class WllamaEmbeddingModel implements EmbeddingModel {
  readonly modelId: string;
  readonly provider = 'wllama';
  readonly dimensions: number;
  readonly maxEmbeddingsPerCall = 1;
  readonly supportsParallelCalls = false;

  /** Layers llama.cpp reported offloading to the GPU at load (null before load or without the log line). */
  offloadedLayers: OffloadedLayers | null = null;

  /**
   * The thread pool wllama actually built once the model loaded (multi-thread
   * build or single-thread fallback, and the thread count); null before load
   * or when the runtime does not report it.
   */
  threadPool: { multithread: boolean; threads: number } | null = null;

  /**
   * The wllama WASM build the model's worker started on: `main` (wllama 4's
   * default build) or `compat` (the compatibility build, `@wllama/wllama-compat`).
   * Known as soon as wllama starts its worker, so a load that fails later
   * still reports it; null before that, or when the runtime does not expose
   * its worker resources.
   */
  get loadedBuild(): WllamaWasmBuild | null {
    return this.wasmBuildHandle?.used ?? null;
  }

  /** The llama.cpp build the loaded runtime bundles (`b13358-08c00f2`); null before load or when not reported. */
  libllamaVersion: string | null = null;

  /** Extra wasm instances (RPC workers) wllama 4 started for the model: 0 when it fit one instance, null before load. */
  rpcWorkers: number | null = null;

  private wasmBuildHandle: { readonly used: WllamaWasmBuild | null } | null = null;
  private wllamaInstance: WllamaInstance | null = null;
  private loadPromise: Promise<WllamaInstance> | null = null;
  private baseModelId: string;
  private settings: WllamaEmbeddingSettings;

  /** Whether embeddings run on WebGPU: what llama.cpp reported after load, the settings prediction before. */
  get gpuAccelerated(): boolean {
    if (this.offloadedLayers) return this.offloadedLayers.gpu > 0;
    return predictGpuAccelerated(this.settings);
  }

  constructor(baseModelId: string, settings: WllamaEmbeddingSettings = {}) {
    this.baseModelId = baseModelId;
    this.settings = settings;
    this.modelId = `wllama:${baseModelId}`;
    this.dimensions = settings.dimensions ?? 0;
  }

  /** @internal */
  private async loadModel(): Promise<WllamaInstance> {
    if (this.wllamaInstance) return this.wllamaInstance;
    if (this.loadPromise) return this.loadPromise;
    // Refused before anything loads.
    const rpcWorkers = rpcWorkersParam(this.settings.rpcWorkerCount);

    this.loadPromise = (async () => {
      try {
        const { Wllama } = await importWllama();

        const catalogEntry = (WLLAMA_MODELS as Record<string, { url: string; dimensions?: number }>)[this.baseModelId];
        const modelUrl = resolveModelUrl(
          catalogEntry ? catalogEntry.url : this.baseModelId,
          this.settings.modelUrl
        );

        // Auto-detect dimensions from GGUF metadata if not set
        if (!this.settings.dimensions && !this.dimensions) {
          try {
            if (catalogEntry?.dimensions) {
              (this as { dimensions: number }).dimensions = catalogEntry.dimensions;
            } else {
              const metadata = await parseGGUFMetadata(modelUrl);
              if (metadata.embeddingLength && metadata.embeddingLength > 0) {
                (this as { dimensions: number }).dimensions = metadata.embeddingLength;
              }
            }
          } catch { /* fall back to 0 — will be set after first embed */ }
        }

        const numThreads = this.settings.numThreads ?? defaultThreadCount();

        this.settings.onProgress?.({
          status: 'initiate',
          text: `Loading embedding model: ${this.baseModelId}`,
        });

        const offloadCapture = createOffloadCapturingLogger();
        const wllamaInstance = new Wllama(resolveWasmPath(), { logger: offloadCapture.logger });
        this.wasmBuildHandle = hookWasmBuild(wllamaInstance, this.settings.wasmBuild ?? 'auto');
        // A property of the runtime class, so a load that fails later still reports it.
        this.libllamaVersion = readLibllamaVersion(Wllama);

        const nGpuLayers = resolveGpuLayers(this.settings);

        await wllamaInstance.loadModelFromUrl(modelUrl, {
          n_threads: numThreads,
          n_ctx: this.settings.contextLength ?? 512,
          embeddings: true,
          ...rpcWorkers,
          ...(nGpuLayers !== undefined ? { n_gpu_layers: nGpuLayers } : {}),
          progressCallback: (opts: { loaded: number; total: number }) => {
            if (this.settings.onProgress) {
              const pct = opts.total > 0 ? (opts.loaded / opts.total) * 100 : 0;
              const progress: WllamaLoadProgress = {
                status: pct >= 100 ? 'done' : 'download',
                progress: Math.min(pct, 100),
                loaded: opts.loaded,
                total: opts.total,
              };
              this.settings.onProgress(progress);
            }
          },
        });

        this.settings.onProgress?.({
          status: 'ready',
          progress: 100,
          text: 'Embedding model ready',
        });

        this.offloadedLayers = offloadCapture.offloaded;
        this.threadPool = readThreadPool(wllamaInstance);
        this.rpcWorkers = offloadCapture.rpcWorkers;
        this.wllamaInstance = wllamaInstance;
        return wllamaInstance;
      } catch (error) {
        this.loadPromise = null;
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        if (error instanceof ModelLoadError) throw error;
        const cause = error instanceof Error ? error : undefined;
        throw new ModelLoadError(this.baseModelId, cause);
      }
    })();

    return this.loadPromise;
  }

  /**
   * Generate embeddings for the given text values.
   */
  async doEmbed(options: DoEmbedOptions): Promise<DoEmbedResult> {
    const { values, abortSignal } = options;

    abortSignal?.throwIfAborted();

    const wllamaInstance = await this.loadModel();

    abortSignal?.throwIfAborted();

    const embeddings: Float32Array[] = [];

    try {
      for (const value of values) {
        abortSignal?.throwIfAborted();

        const response = await wllamaInstance.createEmbedding({
          input: value,
        });

        const embeddingData = response.data?.[0]?.embedding;
        if (Array.isArray(embeddingData)) {
          const vec = new Float32Array(embeddingData as number[]);
          embeddings.push(vec);

          // Set dimensions from first result if not already set
          if (!this.dimensions && vec.length > 0) {
            (this as { dimensions: number }).dimensions = vec.length;
          }
        } else {
          embeddings.push(new Float32Array(0));
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      if (error instanceof Error && error.name === 'AbortError') throw error;

      const cause = error instanceof Error ? error : undefined;
      throw new EmbeddingError(
        `Embedding failed with model ${this.modelId}: ${cause?.message ?? String(error)}`,
        { cause }
      );
    }

    return {
      embeddings,
      usage: { tokens: values.reduce((sum, v) => sum + Math.ceil(v.length / 4), 0) },
      response: { modelId: this.modelId, timestamp: new Date() },
    };
  }

  /**
   * Unload the model and free WASM memory.
   */
  async unload(): Promise<void> {
    if (this.wllamaInstance) {
      try { await this.wllamaInstance.exit(); } catch { /* ignore */ }
      this.wllamaInstance = null;
      this.loadPromise = null;
    }
  }
}
