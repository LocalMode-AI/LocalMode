# @localmode/core

## 2.7.0

### Minor Changes

- **`trainPQ()` takes a `seed` option**, and so does `quantization: { type: 'pq' }`. The same vectors and seed always give the same codebook and codes; without a seed, training draws from `Math.random` as before. The seeded generator behind `createSeededRandom()` now lives in core's utilities (still exported under the same name).
- **`isWithinCalibration(vector, calibration)`** reports whether every component lies inside an SQ8 range, that is, whether `scalarQuantize()` would encode it without clamping.
- **PQ codebook training in a VectorDB waits for enough vectors.** The codebook is trained once the collection holds `max(centroids, calibrationSamples)` vectors (1,000 by default; `centroids` when `calibrationSamples` is 0), on all of them; vectors written before that are stored losslessly and encoded when training runs. `recalibrate()` still retrains on demand at any size.
- **`calibrationSamples` on `quantization: { type: 'scalar' }` is deprecated and not read**: the SQ8 range always spans every stored vector. On `compression` it now only bounds the sample for the stored `deltaCalibration` record.

### Fixed

- **SQ8 and PQ stores filled by single `add()` calls decoded every vector as the first one after a reopen.** The first `add()` calibrated on its own vector, so SQ8 got a zero range in every dimension (every later code was 128) and PQ trained a one-centroid codebook (every later code was 0); in-session search hid it because the index keeps the originals. This affected `quantization` (`scalar`, `pq`) and `compression` (`sq8`, `delta-sq8`).
- **Later `addMany()` batches, `ingest()` batches, `importFrom()` batches, `update()` and `import()` (merge) clamped values outside the first batch's SQ8 range** to 0 or 255, and a single `addMany()` larger than `calibrationSamples` clamped the vectors its stride sample skipped (`recalibrate()` did the same). SQ8 now never stores a clamped code: a vector outside the range is stored losslessly as Float32, and once such vectors exceed 10% of the collection the range is recomputed over every stored vector and all of them are re-encoded. Each decoded component is within half a step (`(max - min) / 510`) of the value encoded. On-disk format unchanged: existing stores read as before, and a store holds Float32 and Uint8 payloads side by side, which earlier versions already decode.
- **With both `quantization: { type: 'pq' }` and `compression` set, every vector decoded to the wrong length** (the PQ codes were read as SQ8 codes). Quantization now encodes and decodes alone when both are set, as the existing warning said.
- **`addMany()` validates every document before writing any**, so a bad document no longer leaves the earlier ones of the call stored.
- `createStorageAdapterConformanceSuite()` gains two reopen cases (23 in all): SQ8- and PQ-quantized vectors written one `add()` at a time must decode within their bound after a close and reopen.

## 2.6.0

### Minor Changes

- **`isRetryableError(error)`** reports whether a failure is worth retrying: `false` for a `ValidationError` and for any error carrying `retryable: false`, `true` otherwise.
- **`detectLanguage()` rethrows a non-retryable error at once** instead of retrying it with 1 s and 2 s waits. A provider marks such an error with `retryable: false` (`@localmode/chrome-ai` does for a missing API, an unavailable model, a required download, a refused permission and an input over the quota).
- **`getLanguageName()` resolves BCP 47 tags with script or region subtags** to the base language (`'zh-Hans'` → `'Chinese'`, `'pt-BR'` → `'Portuguese'`), matching the primary subtag case-insensitively, and no longer returns an `Object.prototype` member for a code like `'constructor'`.

## 2.5.0

### Minor Changes

- **`VectorDBMiddleware` gains `wrapSearch`, `wrapGet`, `afterUpdate`, `afterDeleteWhere` and `afterImport`** (all optional; `wrapVectorDB` and `composeVectorDBMiddleware` wire them, first middleware outermost). The wrap hooks receive a `doSearch()` / `doGet()` continuation, so a middleware can answer without touching the database.
- **`TextLoader`, `JSONLoader`, `CSVLoader` and `HTMLLoader` accept constructor options**, and `createTextLoader(options)` and friends pass them through; per-call options still win. Before this the factories discarded their options and `new CSVLoader({ textColumn })` did nothing.

### Fixed

- **`cachingMiddleware` never cached.** It stored nothing, skipped no search, and wrote `__cacheHit` into the caller's options object. It now answers repeated `search()` and `get()` calls from its cache (the key covers the whole query vector plus `k`, `threshold`, `filter` and `includeVectors`; the old key used only the first 8 components) and invalidates on add, update, delete, `deleteWhere`, import and clear.
- **`loggingMiddleware`** never logged search timing and wrote `__searchId` into the caller's options; it now logs `durationMs` and leaves options alone.
- **`encryptionMiddleware` failed every `add()` with default options** ("Vector dimension mismatch") because `encryptVectors` defaulted to `true` and a vector index cannot store or search ciphertext. `encryptVectors` now defaults to `false`; passing `true` throws a `ValidationError` with a hint. Metadata encryption is unchanged.
- **`loadDocument()` auto-detection sent every string to the text loader** (the text loader was checked first and accepts any string). Detection now runs JSON → HTML → CSV → text; JSON must parse, CSV needs a consistent column count of two or more on every row, so prose with commas or a `[Note] …` line stays text. `loadDocument(src, { loader: 'csv', textColumn })` now type-checks.
- **HTML loaded in a browser merged adjacent blocks** (`<p>First</p><p>Second</p>` became `FirstSecond`); block boundaries are now line breaks.
- **`isOPFSSupported()` returned true for any `navigator.storage`**; it now requires `getDirectory()`.
- **`encryptionMiddleware({ encryptText: false })` did nothing**: string metadata was still encrypted. Strings now stay plaintext (and filterable) when `encryptText` is false; numbers, booleans and objects are encrypted as before.
- **`createVectorDB()`'s `encryption` option was never read**, so `encryption: { enabled: true, passphrase }` stored everything in plaintext while looking encrypted. The option is deprecated; `enabled: true` now throws a `ValidationError` whose hint shows the working path: `deriveEncryptionKey()` + `wrapVectorDB({ db, middleware: [encryptionMiddleware({ key })] })`. `enabled: false` or omitting it is unchanged.
- **`CachingMiddlewareOptions.maxEmbeddings` was never read**; the document cache now honours it (least-recently-used eviction, default 1000), independently of `maxSearchResults`.
- The `encryptionMiddleware` JSDoc example imported `deriveKey` but called `deriveEncryptionKey` and treated its `{ key, salt }` result as the key; it now compiles against the real signatures.
- **`wrapVectorDB`'s `onError` never suppressed**: its JSDoc, `composeVectorDBMiddleware` and `loggingMiddleware` all assumed "return `true` to suppress", but `handleError` always rethrew. A handler returning exactly `true` now makes the operation resolve with a neutral value (`get` → `null`, `search` → `[]`, `deleteWhere` → `0`, `undefined` for the writes); anything else rethrows.
- **Tests:** the 49 stale skipped tests in `tests/{loaders,middleware,capabilities,security}.test.ts` are rewritten as real tests against the public exports (the fixes above came out of that), the retry and rate-limit tests apply those middleware to an embedding model as designed, and `tests/security.test.fixed.ts` (a duplicate that never ran) is removed.

## 2.4.2

### Patch Changes

- **`jsonSchema()` / `generateObject` now accept Zod 4 schemas.** The duck-typed Zod reader in `generation/schema.ts` only understood Zod 3's `_def` layout, so every Zod 4 scalar collapsed to `{ type: 'object' }`. It now normalizes both layouts (Zod 3 `_def.typeName` ⇄ Zod 4 `_def.type`, and the moved array/enum/literal fields `element`/`entries`), plus `bigint`.
- **`buildStructuredPrompt()` produces a filled example.** The structured-output prompt now includes a concrete example instance and, in object mode, an explicit "exactly these top-level keys" line, so a small model returns data instead of echoing the schema back.

## 2.4.0

### Minor Changes

- **Fixed: Chrome Built-in AI capability detection never fired on modern Chrome.** `isChromeAISupported()` was literally `'ai' in self`, and `isSummarizerAPISupported()` / `isTranslatorAPISupported()` / `isLanguageModelAPISupported()` all read the `self.ai.*` namespace that Chrome has removed. They therefore returned `false` on exactly the browsers where the APIs exist, and `detectCapabilities().features.chromeAI` was always `false`. All four now read the modern top-level `self.Summarizer` / `self.Translator` / `self.LanguageModel` globals, with the legacy `self.ai.*` namespace as a fallback, and `isChromeAISupported()` reports whether _any_ of the three APIs is present.
- docs: replace the README "Demo" badge with "UI Components" (localmode.ai) and add a "Blocks & Apps" badge linking to the localmode.ai/blocks gallery

## 2.3.0

### Added

- **Knowledge base engine** — `createKnowledgeBaseEngine({ embeddingModel, getLanguageModel, storage?, chunkDefaults?, askConfig? })` returns a `kind: 'core'` engine implementing the new frozen `KnowledgeBaseEngine` contract: chunk (off/recursive/semantic) → embed → typed-metadata VectorDB, vector `search`, and grounded streaming `ask` with reasoning stripped and PDF page attribution. Models are **injected**, so core gains a RAG engine with no new runtime dependency; a result-equivalent LangChain engine ships in `@localmode/langchain`. New exports: `RawDocument`, `KBSearchResult`, `AskOptions`, `AskResult`, `EngineStats`, `ChunkingMode`, `DocumentSource`, `CreateKnowledgeBaseEngineOptions`, `KnowledgeBaseAskConfig`, `KnowledgeBaseChunkDefaults`, plus the contract's `ChunkMetadata`/`IngestOptions`/`SearchOptions` under `KnowledgeBase*` aliases.
- **Agent tool approval** — opt-in human-in-the-loop gate for the ReAct loop. `ToolDefinition.requiresApproval` flags a tool; an `onToolApproval` callback (`AgentConfig`, per-run override on `AgentRunOptions`) approves or denies each gated call. Denials feed a reason back to the model as the step observation and are recorded on `AgentStep.approval`; a pending decision races the run's `abortSignal`, approval wait is excluded from `maxDurationMs`, and a flagged tool with no callback fails fast with `AgentError`. New types: `ToolApprovalRequest`, `ToolApprovalDecision`. Fully backward compatible.
- **`defineTool()`** — identity helper that anchors `ToolDefinition<TParams, TResult>` generics so `parameters` (e.g. from `jsonSchema(zodSchema)`) and `execute(params)` are type-checked against each other, letting typed tools fit `ToolDefinition[]` without `as ToolDefinition` casts.
- **`ingest()` object call form + `abortSignal`** — `ingest({ db, documents, model?, embedder?, ...options })` joins the positional `ingest(db, documents, options?)` as an overload. Passing an `EmbeddingModel` as `model` generates chunk embeddings via `embedMany()` and defaults `generateEmbeddings` to `true`; `model` and `embedder` are mutually exclusive. `IngestOptions` gains `abortSignal` (checked before chunking and between batches), and both forms throw actionable errors on a missing `db` or non-array `documents`. New type: `IngestObjectOptions`.
- **`TEXT_METADATA_FIELD` export** — the metadata key (`'_text'`) under which `ingest()`/`ingestChunks()`/`HybridSearch` store chunk text, now a single shared constant consumed by both the write side and `semanticSearch()`'s read side so the two cannot drift.
- **`streamEmbedManyImages()`** — streaming batch image embedding mirroring `streamEmbedMany()`: yields `{ embedding, index }` per image, an `onBatch` progress callback, `batchSize` (default 32) with opt-in `adaptiveBatching`, and per-batch `abortSignal` checks + retry. New types: `StreamEmbedManyImagesOptions`, `StreamEmbedImageResult`.
- **`createStorageAdapterConformanceSuite()`** — a framework-agnostic StorageAdapter contract suite returned as `Array<{ name, run }>` with dependency-free assertions. Its 21 cases cover full-`Collection` fidelity (including the extended quantization/compression/fingerprint fields), document/vector/index ops, `Uint8Array` payload fidelity, and — via a factory-supplied `reopen()` handle — close→reopen persistence and SQ8 cross-session fidelity, so it catches adapters that look fine in-session and corrupt on reopen. Adopted by `@localmode/dexie`, `@localmode/idb`, and `@localmode/localforage`. New types: `StorageAdapterConformanceCase`, `StorageAdapterConformanceContext`, `StorageAdapterConformanceFactory`.
- **`createMockRerankerModel()`** — deterministic mock `RerankerModel` for tests: configurable `scores`/`scoreFn`, honors `topK`, abortable `delayMs`, and recorded `calls`. New types: `MockRerankerModelOptions`, `MockRerankerModel`.
- **`KMeansOptions.random`** — injectable random source for `kMeansCluster()` centroid init; pass a seeded generator for deterministic clustering. Defaults to `Math.random` (behavior unchanged).

### Changed

- `ModelLoadError` default message generalized from `Failed to load embedding model: {modelId}` to `Failed to load model: {modelId}` — the error class is shared by every model domain (generation, audio, vision, …), not just embeddings.

### Fixed

- `semanticSearch()` now round-trips text stored by `ingest()`. `extractText()` checked `__text` but never the `_text` key that ingestion writes, so every ingested chunk returned `text: undefined` and RAG flows building context from `results[].text` injected empty strings. Extraction precedence is now `text`, `content`, `body`, `_text` (`TEXT_METADATA_FIELD`), `__text`, `pageContent`; explicit `text` metadata still wins, and `streamSemanticSearch()` inherits the fix.
- `jsonSchema()` type inference fixed — it now actually infers `T` from the Zod schema's `parse` return type (previously the result collapsed to `ObjectSchema<unknown>`), and `ToolDefinition.execute` is declared with method syntax so a tool typed via `defineTool()`/`jsonSchema()` is assignable to `ToolDefinition[]` without casts.
- `semanticCacheMiddleware()` now caches on the streaming path. It previously stored the response only after the `for await` loop, which never runs for consumers that stop at the `done` chunk (every `streamText()`/`useChat` turn), so streaming lookups always missed. The store now fires once when `done` is observed; a turn cancelled mid-stream still stores nothing.
- Agent runs on reasoning/thinking models no longer fail with `Failed to generate valid object after 3 attempts`. `generateObject()` now appends the Qwen3 `/no_think` switch to the user prompt as well as the system prompt (baked-template engines only see user messages), ReAct action generations get an explicit 2048-token budget so long `<think>` blocks no longer truncate before the JSON, and the action parser unwraps a schema-parroted single-element `oneOf`/`anyOf` wrapper.

### Backward Compatibility

- `StorageAdapter.getVector()` / `getAllVectors()` return types widened to `Float32Array | Uint8Array`. The implementations (MemoryStorage, IndexedDBStorage) have always returned `Uint8Array` for SQ8/PQ-compressed payloads, so this is a type-only correction with no runtime change; callers assigning the result to `Float32Array` may need to narrow (decompress compressed payloads with `decompressVectors()` / `pqDequantize()`).
- `jsonSchema<T, S>` simplified to `jsonSchema<T>` — the redundant second type parameter (which never inferred) is gone. Inferred calls (`jsonSchema(zodSchema)`) and explicit single-type-arg calls (`jsonSchema<MyType>(...)`) still compile; only code that passed the second type argument explicitly needs to drop it.

## 2.2.0

### Minor Changes

- Audit log with append-only, hash-chained, signed entries (`createAuditLog`, `verifyChain`, `exportAuditLog`, `deriveAuditKey`, `generateEphemeralAuditKey`)
- Live transcription with VAD integration (`createLiveTranscriber`, `createTurnTaker`, `EnergyVADProvider`, `SileroVADProvider`)
- Streaming speech synthesis with clause splitting and playback (`streamSynthesizeSpeech`, `splitIntoClauses`, `playStreamedSpeech`)
- Generative OCR prompt support for document-level OCR
- `AudioPart` content type for multimodal generation
- Capability detection helpers (`isLiveTranscribeSupported`)
- `MediaNotSupportedError` error class

## 2.0.0

### Major Changes

- Agent framework with ReAct loop, tool registry, and VectorDB-backed memory
- Evaluation SDK with accuracy, F1, ROUGE, BLEU, NDCG, MRR metrics
- Pipeline builder with composable multi-step workflows and pre-built step factories
- Inference queue with priority-based scheduling and concurrency control
- Model cache with chunked IndexedDB downloads, LRU eviction, and cross-tab coordination
- WebGPU-accelerated vector distance via WGSL compute shaders
- Import/export adapters for Pinecone, ChromaDB, CSV, and JSONL formats
- Structured output with `generateObject()`, `streamObject()`, and Zod schema support
- Language model middleware with `wrapLanguageModel()` and `composeLanguageModelMiddleware()`
- Semantic cache middleware for LLM response caching via embedding similarity
- Scalar (SQ8) and product quantization (PQ) for 4-32x vector compression
- Storage compression with `compressVectors()` and `decompressVectors()`
- Differential privacy middleware for embeddings and classification
- Multimodal embeddings with `embedImage()` and CLIP support
- Embedding drift detection with model fingerprinting and automatic reindexing
- Threshold calibration from corpus sampling with per-model presets
- Adaptive batch sizing via `computeOptimalBatchSize()`
- Model registry with device-aware recommendations via `recommendModels()`
- Semantic chunking via embedding cosine similarity for topic-boundary detection
- Typed VectorDB metadata with generic type parameter and Zod schema validation
- Audio classification and depth estimation functions
- **Breaking**: `ChatMessage.content` is now `string | ContentPart[]`
- **Breaking**: `StorageAdapter` requires new `updateCollection()` method
- **Breaking**: `jsonSchema()` signature updated for Zod 4 compatibility

## 1.0.2

### Patch Changes

- bump to v1.0.2

## 1.0.1

### Patch Changes

- d311bd7: update package metadata and readme files
