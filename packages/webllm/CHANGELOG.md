# @localmode/webllm

## 2.2.2

### Patch Changes

- fix: model sizes in the catalog are those of the downloaded files.

## 2.2.1

### Patch Changes

- fix: the declared size of `SmolLM2-135M-Instruct-q0f16-MLC` is now 271,206,869 bytes (was 78 MiB): the q0f16 build keeps unquantized fp16 weights, 269,030,016 bytes over 8 shards, plus `mlc-chat-config.json`, `tensor-cache.json` and `tokenizer.json`, summed from the Hugging Face tree API (the model library `.wasm`, about 5.6 MB, is not counted). `sizeBytes` and the `size` label feed download estimates; no runtime behavior changes.

## 2.2.0

### Minor Changes

- **Schema-constrained JSON via `providerOptions.webllm.response_format`.** `doGenerate`/`doStream` forward MLC's OpenAI-compatible `response_format` (`{ type: 'json_object', schema }`) to enable XGrammar-constrained decoding that forces schema-conforming JSON — which small models can't produce reliably from a prompt alone. Mirrors the wllama provider.

## 2.1.1

### Patch Changes

- docs: replace the README "Demo" badge with "UI Components" (localmode.ai) and add a "Blocks & Apps" badge linking to the localmode.ai/blocks gallery

## 2.1.0

### Minor Changes

- Added Qwen 3.5 models — `Qwen3.5-4B-q4f16_1-MLC` (2.39 GB, 32K context) and `Qwen3.5-9B-q4f16_1-MLC` (5.06 GB, 32K context), bringing catalog to 32 curated models
- Added `useIndexedDBCache` model setting for Chrome MV3 extension compatibility (avoids `Cache.add()` failures on large downloads)
- Added `cacheBackend` model setting for explicit cache backend selection (`'cache'`, `'indexeddb'`, or `'cross-origin'`)
- Added `appConfig` model setting to pass custom WebLLM `AppConfig` to `CreateMLCEngine()`
- Engine reload fallback — automatically retries via `engine.reload()` when initial load progress doesn't reach completion

### Fixed

- `loadPromise` is now cleared on load failure so transient errors don't permanently brick the model instance
- `AudioPart` content no longer routed through the image preprocessor — only `ImagePart` is processed as vision input

### Changed

- Bumped `@mlc-ai/web-llm` from `^0.2.82` to `^0.2.83`

## 2.0.0

### Major Changes

- Curated model list with 30 models including Phi 3.5 Vision
- Enhanced provider, model, and type definitions for improved model management

### Patch Changes

- Updated dependencies
  - @localmode/core@2.0.0

## 1.0.2

### Patch Changes

- bump to v1.0.2
- Updated dependencies
  - @localmode/core@1.0.2

## 1.0.1

### Patch Changes

- d311bd7: update package metadata and readme files
- Updated dependencies [d311bd7]
  - @localmode/core@1.0.1
