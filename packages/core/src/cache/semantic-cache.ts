/**
 * Semantic Cache
 *
 * Embedding-based similarity cache for LLM responses.
 * Uses an internal VectorDB with HNSW index for fast similarity search.
 *
 * @packageDocumentation
 */

import type {
  SemanticCacheConfig,
  SemanticCache,
  SemanticCacheContext,
} from './types.js';
import type {
  LanguageModelMiddleware,
  DoGenerateResult,
  StreamChunk,
  LanguageModel,
  LanguageModelCallParams,
} from '../generation/types.js';
import { createVectorDB } from '../db.js';
import type { VectorDB } from '../types.js';
import { embed } from '../embeddings/embed.js';
import { SemanticCacheError } from '../errors/index.js';
import { globalEventBus } from '../events/index.js';
import { isWrappedLanguageModel } from '../generation/middleware.js';
import { createContextKey } from './context-key.js';

/** Internal metadata stored alongside each cache entry in the VectorDB */
interface CacheEntryMetadata {
  /** The normalized prompt text */
  prompt: string;
  /** The cached response text */
  response: string;
  /** The model ID that generated this response */
  modelId: string;
  /** Key of the context the response was generated in ('' for none) */
  contextKey: string;
  /** Timestamp when the entry was created */
  createdAt: number;
  /** Timestamp of the most recent access (for LRU) */
  accessedAt: number;
}

/**
 * How often each cache was cleared for a model. The middleware reads it to
 * leave out a response whose generation began before the cache was cleared.
 */
const clearCounters = new WeakMap<SemanticCache, (modelId: string) => number>();

/**
 * Normalize a prompt for consistent caching.
 *
 * Trims leading/trailing whitespace, collapses consecutive
 * internal whitespace to single spaces, and converts to lowercase.
 *
 * @param prompt - The raw prompt text
 * @returns Normalized prompt text
 */
function normalizePrompt(prompt: string): string {
  return prompt.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Create a semantic cache for LLM responses.
 *
 * The cache embeds prompts using the provided embedding model, then uses
 * cosine similarity via HNSW index to find previously cached responses
 * for semantically similar prompts.
 *
 * @param config - Cache configuration
 * @returns A SemanticCache instance
 *
 * @example Basic usage
 * ```ts
 * import { createSemanticCache } from '@localmode/core';
 * import { transformers } from '@localmode/transformers';
 *
 * const cache = await createSemanticCache({
 *   embeddingModel: transformers.embedding('Xenova/bge-small-en-v1.5'),
 * });
 *
 * // Store a response
 * await cache.store({
 *   prompt: 'What is machine learning?',
 *   response: 'Machine learning is a subset of AI...',
 *   modelId: 'llama-3.2',
 * });
 *
 * // Lookup returns cached response for similar prompts
 * const result = await cache.lookup({
 *   prompt: 'Explain machine learning',
 *   modelId: 'llama-3.2',
 * });
 * console.log(result.hit); // true
 * console.log(result.response); // 'Machine learning is a subset of AI...'
 * ```
 *
 * @example With custom configuration
 * ```ts
 * const cache = await createSemanticCache({
 *   embeddingModel: transformers.embedding('Xenova/bge-small-en-v1.5'),
 *   threshold: 0.95,        // Stricter matching
 *   maxEntries: 50,          // Fewer cached entries
 *   ttlMs: 300000,           // 5 minute TTL
 *   storage: 'indexeddb',    // Persistent storage
 *   normalize: true,         // Normalize prompts (default)
 * });
 * ```
 *
 * @throws {SemanticCacheError} If cache creation fails
 *
 * @see {@link semanticCacheMiddleware} - Use with LanguageModelMiddleware
 */
export async function createSemanticCache(
  config: SemanticCacheConfig
): Promise<SemanticCache> {
  const {
    embeddingModel,
    threshold = 0.92,
    maxEntries = 100,
    ttlMs = 3600000,
    storage = 'memory',
    normalize = true,
  } = config;

  // Determine storage type for VectorDB
  let dbStorage: 'memory' | 'indexeddb' = 'memory';
  if (storage === 'indexeddb') {
    dbStorage = 'indexeddb';
  } else if (storage !== 'memory' && typeof storage === 'object') {
    // Custom storage — VectorDB doesn't directly accept a Storage object in config,
    // so we use memory and note: for custom storage, future enhancement needed.
    // For now, in-memory is used with custom storage object support.
    dbStorage = 'memory';
  }

  // Create internal VectorDB for storing prompt embeddings
  const db: VectorDB = await createVectorDB({
    name: `__semantic_cache_${Date.now()}`,
    dimensions: embeddingModel.dimensions,
    storage: dbStorage,
  });

  // Exact match map: model, context and normalized prompt -> entry ID
  const exactMatchMap = new Map<string, string>();

  // Entry metadata map: entry ID -> metadata (kept in memory for fast access)
  const entryMetadataMap = new Map<string, CacheEntryMetadata>();

  // Hit/miss counters
  let hits = 0;
  let misses = 0;
  let destroyed = false;

  // Clear counters: entries written by a store() that began before a clear()
  // of the same model must not outlive it.
  let fullClears = 0;
  const modelClears = new Map<string, number>();
  const countClears = (modelId: string): number => fullClears + (modelClears.get(modelId) ?? 0);

  /**
   * Check that the cache has not been destroyed.
   */
  function ensureNotDestroyed(): void {
    if (destroyed) {
      throw new SemanticCacheError(
        'Semantic cache has been destroyed',
        'CACHE_DESTROYED',
        {
          hint: 'Create a new cache instance with createSemanticCache() after destroying the previous one.',
        }
      );
    }
  }

  /**
   * Get the normalized prompt if normalization is enabled.
   */
  function getPromptKey(prompt: string): string {
    return normalize ? normalizePrompt(prompt) : prompt;
  }

  /**
   * Get the exact-match key of an entry.
   */
  function getExactKey(
    entry: Pick<CacheEntryMetadata, 'modelId' | 'contextKey' | 'prompt'>
  ): string {
    return JSON.stringify([entry.modelId, entry.contextKey, entry.prompt]);
  }

  /**
   * Whether any entry could answer for this model and context.
   */
  function hasCandidates(modelId: string, contextKey: string): boolean {
    for (const entry of entryMetadataMap.values()) {
      if (entry.modelId === modelId && entry.contextKey === contextKey) return true;
    }
    return false;
  }

  /**
   * Evict the least-recently-accessed entry.
   */
  async function evictLRU(): Promise<void> {
    let oldestId: string | null = null;
    let oldestAccessTime = Infinity;

    for (const [id, metadata] of entryMetadataMap) {
      if (metadata.accessedAt < oldestAccessTime) {
        oldestAccessTime = metadata.accessedAt;
        oldestId = id;
      }
    }

    if (oldestId) {
      const metadata = entryMetadataMap.get(oldestId);
      await db.delete(oldestId);
      entryMetadataMap.delete(oldestId);

      // Remove from exact match map
      if (metadata) {
        const key = getExactKey(metadata);
        if (exactMatchMap.get(key) === oldestId) {
          exactMatchMap.delete(key);
        }
      }

      globalEventBus.emit('cacheEvict' as never, {
        entryId: oldestId,
        reason: 'lru',
      } as never);
    }
  }

  /**
   * Remove an expired entry.
   */
  async function removeExpired(entryId: string): Promise<void> {
    const metadata = entryMetadataMap.get(entryId);
    await db.delete(entryId);
    entryMetadataMap.delete(entryId);

    if (metadata) {
      const key = getExactKey(metadata);
      if (exactMatchMap.get(key) === entryId) {
        exactMatchMap.delete(key);
      }
    }

    globalEventBus.emit('cacheEvict' as never, {
      entryId,
      reason: 'ttl',
    } as never);
  }

  const cache: SemanticCache = {
    async lookup(options) {
      ensureNotDestroyed();

      const { prompt, modelId, context, abortSignal } = options;
      const startTime = performance.now();

      abortSignal?.throwIfAborted();

      try {
        const promptKey = getPromptKey(prompt);
        const contextKey = await createContextKey(prompt, context);

        // Fast path: exact string match
        const exactEntryId = exactMatchMap.get(
          getExactKey({ modelId, contextKey, prompt: promptKey })
        );
        if (exactEntryId) {
          const metadata = entryMetadataMap.get(exactEntryId);
          if (metadata) {
            // Check TTL
            if (Date.now() - metadata.createdAt > ttlMs) {
              await removeExpired(exactEntryId);
              misses++;
              globalEventBus.emit('cacheMiss' as never, { prompt: promptKey, modelId } as never);
              return { hit: false, durationMs: performance.now() - startTime };
            }

            // Update access time for LRU
            metadata.accessedAt = Date.now();
            hits++;
            globalEventBus.emit('cacheHit' as never, {
              prompt: promptKey,
              score: 1.0,
              modelId,
              entryId: exactEntryId,
            } as never);
            return {
              hit: true,
              response: metadata.response,
              score: 1.0,
              entryId: exactEntryId,
              durationMs: performance.now() - startTime,
            };
          }
        }

        // If no entry can match, skip the embedding step
        if (!hasCandidates(modelId, contextKey)) {
          misses++;
          globalEventBus.emit('cacheMiss' as never, { prompt: promptKey, modelId } as never);
          return { hit: false, durationMs: performance.now() - startTime };
        }

        abortSignal?.throwIfAborted();

        // Embed the prompt
        const { embedding } = await embed({
          model: embeddingModel,
          value: promptKey,
          abortSignal,
        });

        abortSignal?.throwIfAborted();

        // Search entries of the same model and context. The filter applies to
        // the nearest 10 * k entries, so k leaves room for other contexts.
        const results = await db.search(embedding, {
          k: 10,
          filter: { modelId, contextKey },
        });

        if (results.length === 0) {
          misses++;
          globalEventBus.emit('cacheMiss' as never, { prompt: promptKey, modelId } as never);
          return { hit: false, durationMs: performance.now() - startTime };
        }

        const topResult = results[0];

        // Check threshold
        if (topResult.score < threshold) {
          misses++;
          globalEventBus.emit('cacheMiss' as never, { prompt: promptKey, modelId } as never);
          return { hit: false, durationMs: performance.now() - startTime };
        }

        // Check TTL
        const metadata = entryMetadataMap.get(topResult.id);
        if (!metadata) {
          misses++;
          globalEventBus.emit('cacheMiss' as never, { prompt: promptKey, modelId } as never);
          return { hit: false, durationMs: performance.now() - startTime };
        }

        if (Date.now() - metadata.createdAt > ttlMs) {
          await removeExpired(topResult.id);
          misses++;
          globalEventBus.emit('cacheMiss' as never, { prompt: promptKey, modelId } as never);
          return { hit: false, durationMs: performance.now() - startTime };
        }

        // Cache hit!
        metadata.accessedAt = Date.now();
        hits++;
        globalEventBus.emit('cacheHit' as never, {
          prompt: promptKey,
          score: topResult.score,
          modelId,
          entryId: topResult.id,
        } as never);

        return {
          hit: true,
          response: metadata.response,
          score: topResult.score,
          entryId: topResult.id,
          durationMs: performance.now() - startTime,
        };
      } catch (error) {
        // Re-throw abort errors as-is
        if (abortSignal?.aborted) {
          throw error;
        }

        throw new SemanticCacheError(
          'Cache lookup failed',
          'CACHE_LOOKUP_FAILED',
          {
            hint: 'Check that the embedding model is loaded and functioning correctly.',
            cause: error instanceof Error ? error : new Error(String(error)),
          }
        );
      }
    },

    async store(options) {
      ensureNotDestroyed();

      const { prompt, response, modelId, context, abortSignal } = options;
      const clearsAtStart = countClears(modelId);

      abortSignal?.throwIfAborted();

      try {
        const promptKey = getPromptKey(prompt);
        const contextKey = await createContextKey(prompt, context);

        // Evict LRU if at capacity
        if (entryMetadataMap.size >= maxEntries) {
          await evictLRU();
        }

        abortSignal?.throwIfAborted();

        // Embed the prompt
        const { embedding } = await embed({
          model: embeddingModel,
          value: promptKey,
          abortSignal,
        });

        abortSignal?.throwIfAborted();

        // Generate entry ID
        const entryId = `cache_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        const now = Date.now();
        const metadata: CacheEntryMetadata = {
          prompt: promptKey,
          response,
          modelId,
          contextKey,
          createdAt: now,
          accessedAt: now,
        };

        // Cleared while embedding: the entry is already gone
        if (countClears(modelId) !== clearsAtStart) return { entryId };

        // Store in VectorDB
        await db.add({
          id: entryId,
          vector: embedding,
          metadata: { modelId, contextKey, prompt: promptKey } as Record<string, unknown>,
        });

        if (countClears(modelId) !== clearsAtStart) {
          await db.delete(entryId);
          return { entryId };
        }

        // Store metadata in memory
        entryMetadataMap.set(entryId, metadata);

        // Update exact match map
        exactMatchMap.set(getExactKey(metadata), entryId);

        globalEventBus.emit('cacheStore' as never, {
          prompt: promptKey,
          modelId,
          entryId,
        } as never);

        return { entryId };
      } catch (error) {
        // Re-throw abort errors as-is
        if (abortSignal?.aborted) {
          throw error;
        }

        throw new SemanticCacheError(
          'Cache store failed',
          'CACHE_STORE_FAILED',
          {
            hint: 'Check that the embedding model is loaded and there is sufficient memory.',
            cause: error instanceof Error ? error : new Error(String(error)),
          }
        );
      }
    },

    async clear(filter?) {
      ensureNotDestroyed();

      const modelIdFilter = filter?.modelId;
      let entriesRemoved = 0;

      if (modelIdFilter) {
        modelClears.set(modelIdFilter, (modelClears.get(modelIdFilter) ?? 0) + 1);

        // Remove only entries matching the modelId
        const idsToRemove: string[] = [];
        for (const [id, metadata] of entryMetadataMap) {
          if (metadata.modelId === modelIdFilter) {
            idsToRemove.push(id);
          }
        }

        for (const id of idsToRemove) {
          const metadata = entryMetadataMap.get(id);
          await db.delete(id);
          entryMetadataMap.delete(id);

          if (metadata) {
            const key = getExactKey(metadata);
            if (exactMatchMap.get(key) === id) {
              exactMatchMap.delete(key);
            }
          }

          entriesRemoved++;
        }
      } else {
        fullClears++;

        // Clear all entries
        entriesRemoved = entryMetadataMap.size;
        await db.clear();
        entryMetadataMap.clear();
        exactMatchMap.clear();
      }

      globalEventBus.emit('cacheClear' as never, { entriesRemoved } as never);

      return { entriesRemoved };
    },

    stats() {
      ensureNotDestroyed();

      const entries = entryMetadataMap.size;
      const total = hits + misses;
      const hitRate = total > 0 ? hits / total : 0;

      let oldestEntryMs: number | null = null;
      let newestEntryMs: number | null = null;

      for (const metadata of entryMetadataMap.values()) {
        if (oldestEntryMs === null || metadata.createdAt < oldestEntryMs) {
          oldestEntryMs = metadata.createdAt;
        }
        if (newestEntryMs === null || metadata.createdAt > newestEntryMs) {
          newestEntryMs = metadata.createdAt;
        }
      }

      return {
        entries,
        hits,
        misses,
        hitRate,
        oldestEntryMs,
        newestEntryMs,
      };
    },

    async destroy() {
      if (destroyed) return;

      destroyed = true;
      await db.close();
      entryMetadataMap.clear();
      exactMatchMap.clear();
    },
  };

  clearCounters.set(cache, countClears);

  return cache;
}

/**
 * Collect everything besides the prompt that can change the answer of a call.
 */
function getCallContext(
  model: LanguageModel,
  params: LanguageModelCallParams
): SemanticCacheContext {
  return {
    systemPrompt: params.systemPrompt,
    // Copied: callers append to the same array while a response streams
    messages: params.messages?.map((message) => ({ ...message })),
    maxTokens: params.maxTokens,
    temperature: params.temperature,
    topP: params.topP,
    stopSequences: params.stopSequences,
    providerOptions: params.providerOptions,
    modelSettings: getModelSettings(model),
  };
}

/**
 * The settings a model was created with. Providers keep them on `settings`;
 * callbacks in them (progress handlers) do not affect answers and are left out.
 * Inner middleware can change a wrapped model in ways that cannot be read, so a
 * wrapped model stands for itself and shares no entries with another one.
 */
function getModelSettings(model: LanguageModel): object | undefined {
  if (isWrappedLanguageModel(model)) return model;

  const settings = (model as { settings?: unknown }).settings;
  if (settings === null || typeof settings !== 'object') return undefined;
  return Object.fromEntries(
    Object.entries(settings).filter(
      ([, value]) => value !== undefined && typeof value !== 'function'
    )
  );
}

/**
 * Create a LanguageModelMiddleware that uses a semantic cache.
 *
 * The middleware intercepts `doGenerate` and `doStream` calls:
 * - On cache hit: returns the cached response without calling the model
 * - On cache miss: calls the model normally and stores the result
 *
 * A cached response is reused only for a similar prompt to the same model with
 * an equal system prompt, equal earlier messages and equal settings (including
 * provider options and the settings the model was created with). In a chat,
 * every turn has its own history, so a question repeated later in the same
 * conversation is generated again.
 *
 * A response whose generation began before `cache.clear()` is not stored.
 *
 * Providers expose creation settings on a `settings` property. For a custom
 * model without one, give models that behave differently different `modelId`s.
 *
 * @param cache - The semantic cache instance to use
 * @returns A LanguageModelMiddleware
 *
 * @example
 * ```ts
 * import { createSemanticCache, semanticCacheMiddleware, wrapLanguageModel } from '@localmode/core';
 * import { transformers } from '@localmode/transformers';
 * import { webllm } from '@localmode/webllm';
 *
 * const cache = await createSemanticCache({
 *   embeddingModel: transformers.embedding('Xenova/bge-small-en-v1.5'),
 * });
 *
 * const cachedModel = wrapLanguageModel({
 *   model: webllm.languageModel('Llama-3.2-1B-Instruct-q4f16'),
 *   middleware: semanticCacheMiddleware(cache),
 * });
 *
 * // First call: model generates, result is cached
 * const result1 = await generateText({ model: cachedModel, prompt: 'What is AI?' });
 *
 * // Second call with similar prompt: returns cached response instantly
 * const result2 = await generateText({ model: cachedModel, prompt: 'Explain AI' });
 * ```
 *
 * @see {@link createSemanticCache} - Create a cache instance
 * @see {@link wrapLanguageModel} - Apply middleware to a model
 */
export function semanticCacheMiddleware(cache: SemanticCache): LanguageModelMiddleware {
  const countClears = (modelId: string) => clearCounters.get(cache)?.(modelId);

  return {
    wrapGenerate: async (options: {
      doGenerate: () => Promise<DoGenerateResult>;
      prompt: string;
      model: LanguageModel;
      params?: LanguageModelCallParams;
    }): Promise<DoGenerateResult> => {
      const { doGenerate, prompt, model, params } = options;
      const clearsAtStart = countClears(model.modelId);

      // Without the call parameters, equal prompts cannot be told apart
      if (!params) return doGenerate();

      const context = getCallContext(model, params);

      // Lookup in cache
      const lookupResult = await cache.lookup({
        prompt,
        modelId: model.modelId,
        context,
      });

      if (lookupResult.hit && lookupResult.response !== undefined) {
        // Cache hit — return cached response without calling the model
        return {
          text: lookupResult.response,
          finishReason: 'stop',
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            durationMs: lookupResult.durationMs,
          },
        };
      }

      // Cache miss — call the model
      const result = await doGenerate();
      if (countClears(model.modelId) !== clearsAtStart) return result;

      // Store the result in cache (fire-and-forget, don't block the response)
      cache.store({
        prompt,
        response: result.text,
        modelId: model.modelId,
        context,
      }).catch(() => {
        // Silently ignore cache store errors — caching is best-effort
      });

      return result;
    },

    wrapStream: (options: {
      doStream: () => AsyncIterable<StreamChunk>;
      prompt: string;
      model: LanguageModel;
      params?: LanguageModelCallParams;
    }): AsyncIterable<StreamChunk> => {
      const { doStream, prompt, model, params } = options;

      // Without the call parameters, equal prompts cannot be told apart
      if (!params) return doStream();

      const context = getCallContext(model, params);

      async function* cachedStream(): AsyncIterable<StreamChunk> {
        const clearsAtStart = countClears(model.modelId);

        // Lookup in cache
        const lookupResult = await cache.lookup({
          prompt,
          modelId: model.modelId,
          context,
        });

        if (lookupResult.hit && lookupResult.response !== undefined) {
          // Cache hit — yield full text as single chunk
          yield {
            text: lookupResult.response,
            done: true,
            finishReason: 'stop',
            usage: {
              inputTokens: 0,
              outputTokens: 0,
              totalTokens: 0,
              durationMs: lookupResult.durationMs,
            },
          };
          return;
        }

        // Cache miss — stream from model and buffer for caching
        let accumulatedText = '';
        let stored = false;

        /** Store the complete response (fire-and-forget, at most once). */
        const storeCompletedResponse = (): void => {
          if (stored || accumulatedText.length === 0) return;
          if (countClears(model.modelId) !== clearsAtStart) return;
          stored = true;
          cache.store({
            prompt,
            response: accumulatedText,
            modelId: model.modelId,
            context,
          }).catch(() => {
            // Silently ignore cache store errors — caching is best-effort
          });
        };

        for await (const chunk of doStream()) {
          accumulatedText += chunk.text;

          if (chunk.done) {
            // Store BEFORE yielding the final chunk: consumers commonly stop
            // iterating as soon as they see `done` (e.g. streamText breaks out
            // of its loop), which ends this generator with a return at the
            // yield below — code placed after the loop would never run and
            // the response would silently never be cached.
            storeCompletedResponse();
            yield chunk;
            break;
          }

          yield chunk;
        }

        // Provider ended the iterable without a done-marked final chunk.
        // (An early consumer break lands on the non-final yield above and
        // skips this on purpose — a truncated response must not be cached.)
        storeCompletedResponse();
      }

      return cachedStream();
    },
  };
}
