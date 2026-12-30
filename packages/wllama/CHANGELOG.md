# @localmode/wllama

## 4.0.3

### Patch Changes

- fix: `parseGGUFMetadata()` computes the file size exactly from the tensor table; it used the wrong table for the tensor types. The names of the quantization types IQ1 to IQ4, Q5 and BF16 are right.
- docs: model sizes are those of the files. Reading the metadata takes requests of 2 MB, not about 4 KB.

## 4.0.2

### Patch Changes

- fix: a stream left before its end no longer leaves an unhandled rejection or a request running in the worker. `doStream()` read `@wllama/wllama` 4's own async iterator (`createChatCompletion({ stream: true })`), which keeps generating after its consumer stops; the next `unload()` rejected the request inside that iterator, where nothing awaited it, and the page logged "Error: The model was unloaded". The request now runs through wllama's callback form (`onData`), owned by the generator: a consumer that leaves early (a `break`, a return, a throw, or the `abortSignal`) makes the next `onData` throw, so wllama cancels the request and frees its slot, and the generator waits for the request to settle before it ends. A stream read to its end delivers the same chunks in the same order, the request body is unchanged, and an `unload()` while a consumer is still reading fails that stream with a `GenerationError` as before.

## 4.0.1

### Patch Changes

- fix: `temperature`, `topP` and the sampling options of `providerOptions.wllama` reach llama.cpp under the field names its server request parser reads. wllama forwards the request body verbatim to that parser, which ignores unknown fields, and the provider sent `temp`, `penalty_repeat`, `penalty_last_n`, `typ_p`, `penalty_freq`, `penalty_present` and `samplers_sequence`: every request since the move to `@wllama/wllama` 3 sampled at llama.cpp's default temperature 0.8 with a random seed whatever `temperature` asked for, and those options had no effect. The request now carries `temperature`, `repeat_penalty`, `repeat_last_n`, `typical_p`, `frequency_penalty`, `presence_penalty` and `samplers`; the documented option names are unchanged, so `temperature: 0` is greedy and repeatable again.

## 4.0.0

### Major Changes

- feat!: runs on `@wllama/wllama` 4.1.0 (llama.cpp `b13358-08c00f2`, was 3.5.1 on `b9640-dd4623a`). wllama 4 has no memory64 build: its main build uses 32-bit memory with JSPI and wasm SIMD and relaxed-SIMD kernels, and its compatibility build (`@wllama/wllama-compat`, 32-bit, no JSPI, no relaxed SIMD) starts only where the browser lacks JSPI or relaxed SIMD (on Firefox, only without relaxed SIMD). `WllamaWasmBuild` is now `'main' | 'memory64' | 'compat'` and `loadedBuild` reports `'main'` where it reported `'memory64'` (`'memory64'` remains only for a bundle built against a wllama 3 pin). `WLLAMA_COMPAT_CDN` has no `worker` URL any more: wllama 4's compatibility wasm embeds its worker script, so `wasmBuild: 'compat'` starts the worker with the compatibility wasm alone (and is refused in a bundle built against wllama 3). The CDN wasm moved to `esm/wasm/wllama.wasm` (`WLLAMA_CDN_WASM`, equal to wllama's own `WasmFromCDN`); a Chrome extension must bundle the wasm of the same release, since wllama 4 refuses a wasm built from another llama.cpp commit.
- fix!: the default thread count is half the logical processors the browser reports, `floor(navigator.hardwareConcurrency / 2)` and at least 1, on a cross-origin-isolated page (1 without isolation), for language, embedding and reranker models alike. It was every logical processor, and a llama.cpp thread pool over the second hardware threads of SMT cores or the efficiency cores of a hybrid CPU runs slower and less steadily. The new `defaultThreadCount()` returns the value; `numThreads` on the provider or on a model still sets any count.
- fix: `logit_bias` in the `{ token, bias }[]` shape is converted to the `[token, bias]` pairs wllama 4.1 reads (it silently ignores the old shape); the pair and `{ [token]: bias }` shapes, with `false` to ban a token, pass through. `normalizeLogitBias()` is exported.
- fix: `isModelCached()` and `listCachedModels()` count a model only once its download completed. wllama 4 keeps the bytes of an interrupted download under the final cache name (beside `__metadata____partial__<name>`) to resume it, so a file larger than 0 bytes is no longer proof of a cached model; the completed-download metadata (`__metadata__<name>`, with a matching `originalSize`) is. `deleteModelCache()` also removes the partial-download metadata. The cache names are those of wllama 3, so models cached by 3.x are reused.
- feat: `libllamaVersion` (the llama.cpp build the runtime reports, e.g. `b13358-08c00f2`) and `rpcWorkers` (the extra wasm instances wllama 4 started for a GGUF file of 2.5 GiB or more that did not fit one 4 GiB instance; 0 when it fit) on `WllamaLanguageModel` and `WllamaEmbeddingModel`; `WLLAMA_VERSION` (the pinned `@wllama/wllama` release) and `readLibllamaVersion()` are exported. `createOffloadCapturingLogger()` also captures the RPC worker count.
- feat: `rpcWorkerCount` on language and embedding model settings pins how many RPC workers wllama 4 may start (wllama's `rpc_workers`): `0` keeps the whole model in one wasm instance, and leaving it unset keeps wllama's own choice. A value that is not an integer from 0 throws a `ValidationError` before the load.
- docs: known issue on Firefox: unloading a model on the main build logs `uncaught exception: undefined` once per extra worker thread (Firefox reports a worker terminated while waiting inside a JSPI call, and wllama 4.1 leaves its thread pool waiting at unload); console output only, the compatibility build and Chrome log nothing.
- docs: the default context cap of 8192 is explained by the 4 GiB of one 32-bit wasm instance (both wllama 4 builds), with RPC workers only for files of 2.5 GiB or more; the README's thread-count, Safari and Chrome-extension sections.

## 3.4.4

### Patch Changes

- feat: `wasmBuild: 'auto' | 'compat'` on the `languageModel()` and `embedding()` settings. wllama 3.5.1 starts its compatibility build (`@wllama/wllama-compat`: 32-bit memory, no JSPI) only where the browser lacks JSPI or Memory64, and its constructor clears the compatibility resources on Firefox, so there was no way to run the compatibility build in Chrome or Firefox. `'compat'` starts the worker on it in every browser (from the jsDelivr CDN, pinned to 3.5.1; the URLs are exported as `WLLAMA_COMPAT_CDN`) by wrapping the instance's public `getWorkerResources()`; `'auto'`, the default, leaves the choice to wllama. A runtime without `getWorkerResources()` fails a `'compat'` load with `ModelLoadError` rather than run the default build.
- feat: `loadedBuild` on `WllamaLanguageModel` and `WllamaEmbeddingModel`: the build the worker started on (`'memory64'` or `'compat'`), known as soon as wllama starts its worker (so a load that fails later still reports it); null before that or when the runtime does not expose its worker resources. Types `WllamaWasmBuild` and `WllamaWasmBuildSetting` are exported. The README's Safari section documents both.

## 3.4.3

### Patch Changes

- fix: the catalog URLs of `Qwen3-0.6B-Q4_K_M`, `Llama-3.2-1B-Instruct-Q4_K_M`, `Gemma-4-E2B-IT-Q4_K_M`, `bge-small-en-v1.5-Q8_0` and `SmolLM2-135M-Instruct-Q4_K_M` are pinned to a repository revision (the commit that last changed each file; same bytes) instead of `resolve/main`, so an upstream replacement can no longer change the file a cached URL stands for.

## 3.4.2

### Patch Changes

- feat: `threadPool` on `WllamaLanguageModel` and `WllamaEmbeddingModel`: the thread pool wllama actually built once the model loaded, from the runtime's own `isMultithread()` / `getNumThreads()` (`{ multithread, threads }`; null before load or when the runtime does not report it). The requested `numThreads` was the only record so far, and a lane whose pool fell back to a single thread (Firefox ran llama.cpp at single-thread speed with 10 threads requested) could not be told from one that got what it asked for. `readThreadPool()` is exported from the loader module.

## 3.4.1

### Patch Changes

- fix: declared sizes of five catalog GGUFs now match the files on Hugging Face (measured by download and confirmed by `Content-Length`): SmolLM2 135M Q4_K_M 105,454,432 bytes (was declared 70 MB), Qwen3 0.6B Q4_K_M 396,705,472 (was 530 MB), Llama 3.2 1B Q4_K_M 807,694,464 (was 750 MB), Gemma 4 E2B Q4_K_M 3,462,680,032 (was 3.46 GiB), bge-small-en-v1.5 Q8_0 36,806,944 (was 35 MiB). `sizeBytes` and the `size` labels feed download estimates and storage checks; no runtime behavior changes.

## 3.4.0

### Minor Changes

- feat: `vision: false` loads a vision model as text-only. Catalog vision models (Gemma 4 E2B/E4B, Holo2) attach their projector automatically; the new setting skips it, so no projector is downloaded (557 MB for Gemma 4 E2B), the projector takes no memory, and wllama's model cache stays enabled (the provider turns it off for multi-file sources, which re-downloaded the weights on every load). `supportsVision` reports false. `resolveMmprojUrl()` is exported. Surfaced by the LocalMode Bench: Gemma 4 E2B's 3.46 GB GGUF plus its projector did not fit the CPU-only 4 GB wasm heap (`clip_model_loader::warmup` aborted with "insufficient memory"), and the WebGPU lane paid a second full download inside its warmup.

## 3.3.0

### Minor Changes

- fix: `useWebGPU: false` now actually keeps inference on the CPU. wllama 3.5 offloads every layer to WebGPU by default (`n_gpu_layers` 99999) whenever `navigator.gpu` exists, and the provider forwarded nothing for `false`, so the setting changed nothing; it now passes `n_gpu_layers: 0`. The documented default becomes `'auto'` (wllama's own behavior). Surfaced by the LocalMode Bench, whose wllama lane was documented and recorded as WASM/CPU while llama.cpp logged "offloaded 31/31 layers to GPU" on every WebGPU-capable browser.
- fix: `gpuAccelerated` reports the truth. Before the model loads it is the prediction from the settings and `navigator.gpu` (offload unless pinned off or no WebGPU); once loaded it follows llama.cpp's own `load_tensors: offloaded N/M layers to GPU` line, captured through a logger passed to wllama (`createOffloadCapturingLogger`, exported). New `offloadedLayers: { gpu, total } | null` on `WllamaLanguageModel` and `WllamaEmbeddingModel`; the embedding model gains `gpuAccelerated`; the reranker now honors `useWebGPU`/`nGpuLayers` too. `resolveGpuLayers()` and `predictGpuAccelerated()` are exported.

## 3.2.0

### Minor Changes

- fix: a bare `prompt` is now a user turn, exactly as the webllm, transformers, and litert providers treat it. Previously `doGenerate({ prompt })` / `doStream({ prompt })` with no `messages` or `systemPrompt` bypassed the GGUF chat template entirely (raw `createCompletion`) and delivered the whole generation as a single chunk. Instruct models fed an untemplated prompt often emit EOS immediately (SmolLM2-135M-Instruct produced 0 characters for a normal request), and callers got no token streaming. Both paths now route through `createChatCompletion` when the GGUF ships a chat template: templated input and real token-by-token streaming. Raw untemplated completion remains available via `providerOptions: { wllama: { raw: true } }`, and is still the automatic path for base GGUFs that carry no chat template (`getChatTemplate()` is null), where wrapping the prompt would be wrong. Surfaced by the LocalMode Bench pilots, where every wllama chat lane recorded a single terminal chunk. Regression tests: the "uniform user-turn contract" block in `tests/wllama.test.ts`.
- feat: `providerOptions.wllama.cache_prompt` (boolean) and `providerOptions.wllama.chat_template_kwargs` (object) pass through verbatim to `createChatCompletion` on both the generate and stream paths. `cache_prompt: false` disables llama.cpp's default prompt-KV reuse across requests, so a repeated prompt pays prefill every time (the bench's wllama lane pins it); `chat_template_kwargs` reach the Jinja chat template.

## 3.1.2

### Patch Changes

- fix: `preloadModel()` now downloads through wllama's `ModelManager` (cache-only, no inference context). The previous implementation preloaded via a full `loadModelFromUrl()`, which ran llama.cpp's causal-LLM init warmup — on encoder-only GGUFs (embedding and reranker models) that warmup aborts the WASM runtime in `llama_context::output_reserve`, so those models could never be preloaded; it also loaded full model weights into memory just to populate the cache. The new path caches without constructing an inference context. Regression tests: `tests/preload.test.ts`.

## 3.1.1

### Patch Changes

- docs: replace the README "Demo" badge with "UI Components" (localmode.ai) and add a "Blocks & Apps" badge linking to the localmode.ai/blocks gallery

## 3.1.0

### Added

- **GGUF model discovery** — `searchGGUFModels({ query, sort, cursor?, abortSignal? })` and `listGGUFFiles(repoId, { abortSignal? })` browse the 160,000+ GGUF repos on the anonymous HuggingFace API and list a repo's `.gguf` files with byte sizes and quantization labels. Both are `AbortSignal`-cancellable and run no code at import time; failures surface as a typed `HFApiError` (`kind: 'rate-limit' | 'network' | 'not-found'`). New exports: `searchGGUFModels`, `listGGUFFiles`, `HFApiError`, and the `HFSort`, `HFModelSearchResult`, `HFModelFile`, `HFApiErrorKind` types.

### Changed

- The CDN dynamic import of `@wllama/wllama` is centralized in a single internal loader module shared by the language-model, embedding, reranker, and cache-utils paths. No public API change.

### Fixed

- **Long-context models no longer abort the wasm32 load.** The default context length inferred from the catalog or GGUF metadata is now capped at 8192 before reaching `n_ctx`; models advertising native windows like 131072 tokens (e.g. the DeepSeek-R1 distills) requested a multi-GiB KV cache that overflowed the wasm32 4GiB heap. An explicit `settings.contextLength` is never capped.
- **Reranking works now.** The CDN pin and `@wllama/wllama` dependency were `3.2.3`, which ships no rerank API — every `WllamaRerankerModel` call failed with `createRerank is not a function` after the GGUF download. Both are bumped to `^3.5.1` (the first version with `createRerank`), and the reranker now loads in reranking mode.

## 3.0.0

### Major Changes

- **Upgraded to wllama v3** (`@wllama/wllama@^3.2.3`) — complete rewrite from v2's custom API to v3's OAI-compatible API (`createChatCompletion`, `createCompletion`, `createEmbedding`). The public `@localmode/wllama` API remains backward-compatible.

### Added

- **True streaming** — `doStream()` uses `createChatCompletion({ stream: true })` for real token-by-token streaming. Each token is yielded as it arrives from the WASM backend. Falls back to non-streaming `doGenerate()` for prompt-only input.
- **Structured output / JSON mode** — `response_format` supported via `providerOptions.wllama.response_format`. Three modes: `{ type: "text" }` (default), `{ type: "json_object" }` (free-form JSON), and `{ type: "json_schema", json_schema: { name, schema, strict } }` (schema-constrained output). Exported as `WllamaResponseFormat` type.
- **Reranking** — New `WllamaRerankerModel` class implementing `RerankerModel` from `@localmode/core`. Uses wllama v3's `createRerank()` API for cross-encoder relevance scoring. Factory method `wllama.reranker(modelId)` on the provider. New exports: `WllamaRerankerModel`, `createRerankerModel`, `WllamaRerankerSettings`.
- **Embedding models** — New `WllamaEmbeddingModel` class implementing `EmbeddingModel` from `@localmode/core`. Factory method `wllama.embedding(modelId)` on the provider. 3 curated GGUF embedding models: `nomic-embed-text-v1.5-Q4_K_M` (768d, 78MB), `mxbai-embed-large-v1-Q4_K_M` (1024d, 197MB), `bge-small-en-v1.5-Q8_0` (384d, 35MB). Dimensions auto-detected from GGUF metadata.
- **Reasoning mode** — `reasoning`, `reasoningFormat` (`'none' | 'deepseek-legacy' | 'deepseek'`), and `reasoningBudgetTokens` settings on `WllamaModelSettings` for DeepSeek-R1 style chain-of-thought thinking. Streaming surfaces `reasoning_content` chunks.
- **Performance config** — KV cache quantization via `cacheTypeK` / `cacheTypeV` (supports `f32`, `f16`, `q8_0`, `q5_1`, `q5_0`, `q4_1`, `q4_0`) for reduced memory on long contexts. `flashAttention` for faster inference. Speculative decoding via `specDraftModel`, `specDraftNgl`, `specDraftNMin`, `specDraftNMax`, `specDraftPMin` for 2-3x speedup with a draft model.
- **Grammar sampling** — GBNF grammar constraint via `providerOptions.wllama.grammar` for structured text output beyond JSON mode.
- **WebGPU acceleration** — `useWebGPU: boolean | 'auto'` and `nGpuLayers: number` settings on both `WllamaModelSettings` and `WllamaEmbeddingSettings`. Offloads transformer layers to GPU when WebGPU is available; falls back to WASM silently. `gpuAccelerated` readonly property on `WllamaLanguageModel`.
- **Tool calling** — Forward `tools` and `tool_choice` via `providerOptions.wllama` to v3's OAI-compatible `createChatCompletion()`. Tool call results returned as `toolCalls` array on the generation result.
- **Vision / multimodal input** — `mmprojUrl` setting loads a vision projection GGUF alongside the main model. `supportsVision` readonly property auto-detected from settings or catalog. Base64 `ImagePart` content converted to `ArrayBuffer` for v3's vision API; non-vision models silently drop image parts.
- **Jinja chat templates** — Enabled by default (`useJinja: true`). v3's Jinja engine handles chat formatting via `createChatCompletion()`. Opt-out with `useJinja: false`.
- **Model management** — `listCachedModels()` returns all cached GGUF models with name and size. `clearAllModelCache()` wipes the entire OPFS cache directory. `refreshModel()` re-downloads a model (deletes cache then preloads).
- **LoRA adapters** — `loraAdapters` setting accepts an array of `{ path, scale? }` for loading fine-tuned adapters alongside the base model. `loraInitWithoutApply` for manual LoRA control.
- **Extended sampling parameters** — `min_p`, `seed`, `penalty_freq`, `penalty_present`, `typ_p`, dynamic temperature (`dynatemp_range`, `dynatemp_exponent`), `logit_bias`, `samplers_sequence`, `n_probs` — all passable via `providerOptions.wllama`.
- **Audio input (experimental)** — `AudioPart` content parts are now handled (base64 to ArrayBuffer conversion), same pipeline as image parts.
- **Single WASM binary** — v3 unified single-thread and multi-thread into one binary. Constructor takes `{ default: url }` instead of dual paths. CDN URL: `@wllama/wllama@3.2.3/src/wasm/wllama.wasm`.
- **Gemma 4 GGUF models** — `Gemma-4-E2B-IT-Q4_K_M` (3.46GB, 131K context, 5.1B params / 2.3B effective PLE) and `Gemma-4-E4B-IT-Q4_K_M` (5.41GB, 131K context, 8B params / ~4B effective PLE). Vision + tool calling. Uses bartowski for main GGUF, ggml-org Q8_0 for mmproj vision projector files.
- **Qwen3** — `Qwen3-0.6B-Q4_K_M` (530MB, 40K context), `Qwen3-1.7B-Q4_K_M` (1.2GB, 40K context), `Qwen3-4B-Q4_K_M` (2.7GB, 40K context). Hybrid thinking, multilingual, tool calling.
- **DeepSeek R1 Distill** — `DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M` (1.1GB, 128K context), `DeepSeek-R1-Distill-Qwen-7B-Q4_K_M` (4.7GB, 128K context). Reasoning/thinking models with `supportsReasoning: true`.
- **Reranker models** — `jina-reranker-v2-base-multilingual-Q4_K_M` (163MB, multilingual), `bge-reranker-v2-m3-Q4_K_M` (218MB, long context). Cross-encoder reranking for search.
- New exports: `WllamaEmbeddingModel`, `WllamaEmbeddingSettings`, `WllamaRerankerModel`, `createRerankerModel`, `WllamaRerankerSettings`, `WllamaResponseFormat`, `listCachedModels`, `clearAllModelCache`, `refreshModel`
- New `WllamaModelEntry` fields: `supportsToolCalling`, `isEmbeddingModel`, `dimensions`, `mmprojUrl`, `nGpuLayers`, `isRerankerModel`, `supportsReasoning`
- Model catalog expanded from 18 to 30 models (25 language + 3 embedding + 2 reranker)

### Changed

- `doGenerate()` uses `createChatCompletion()` for message-based input (with Jinja templates) and `createCompletion()` for prompt-only input
- `doStream()` rewritten to use `createChatCompletion({ stream: true })` with real `AsyncIterable` token streaming
- `buildOAIMessages()` extracted as shared helper used by both `doGenerate()` and `doStream()`
- `buildSamplingParams()` extended with all new sampling parameters
- Token usage extracted from OAI response `usage` field instead of manual `tokenize()` counting
- Finish reason mapped from OAI `finish_reason` (`stop`, `length`, `tool_calls`)
- Chrome extension WASM path simplified to single `wllama-wasm/wllama.wasm`

### Removed

- `outputTokenIds` runtime extension — v3's OAI API does not expose per-token IDs
- Internal methods: `resolveStopTokens()`, `buildSamplingConfig()` (replaced by per-request OAI params)
- v2 API usage: `tokenize()`, `samplingInit()`, `lookupToken()` — all removed in `@wllama/wllama@3`

## 2.1.0

### Minor Changes

- Added Holo2 vision-language models — `Holo2-4B-Q4_K_M` (2.8 GB, 256K context) and `Holo2-8B-Q4_K_M` (5.1 GB, 256K context) from the Qwen3-VL family with `vision: true`, bringing catalog to 18 curated models
- Added `vision` field on `WllamaModelEntry` to mark models that support multimodal (image + text) input
- Chrome MV3 extension support: WASM binaries resolve via `chrome.runtime.getURL()` when running inside a bundled extension, avoiding CDN fetch restrictions
- Generation results expose `outputTokenIds: number[]` for cross-modal consumers (e.g., Orpheus TTS audio token extraction)

## 2.0.0

### Major Changes

- New package: GGUF model provider via llama.cpp compiled to WASM
- Access to 160K+ HuggingFace GGUF models with universal browser support (no WebGPU required)
- GGUF metadata parser for model introspection
- 16 curated default models with browser compatibility layer

### Patch Changes

- Updated dependencies
  - @localmode/core@2.0.0
