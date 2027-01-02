# @localmode/transformers

## 4.2.6

### Patch Changes

- fix: `captioner()` and `documentQA()` load Florence-2. They asked Transformers.js for an `image-text-to-text` pipeline, which it does not have; they now call the model and its processor directly. `captionImage({ maxLength })` also limits Florence-2 captions.
- fix: `textToSpeech('Xenova/speecht5_tts')` works. The speech pipeline of Transformers.js 4.2 leaves out the speaker and drops the audio, so the provider now calls the model directly. `quantized: true` uses the 8-bit encoder with the full-precision decoder, because the 8-bit decoder says other words. The speaker file is downloaded once instead of on every call, and is stored with the model.
- fix: Kokoro voice files are stored in the model cache, so a voice that was used before works offline after a page reload.

## 4.2.5

### Patch Changes

- fix: `quantized: true` loads Whisper, Moonshine, Opus-MT, DistilBART, ViT-GPT2 and Donut on WebAssembly. The ONNX Runtime build of Transformers.js 4.2 stopped with "TransposeDQWeightsForMatMulNBits Missing required scale", because these models use one word table for input and output. The optimization that fails is now off for the 8-bit files of encoder-decoder models. Results on WebGPU do not change.

## 4.2.4

### Patch Changes

- feat: constants for three models. All need `quantized: true`, because their repositories have no full-precision ONNX file.
  - `EMBEDDING_MODELS.PARAPHRASE_MULTILINGUAL_MINILM_COMPACT`: matches short sentences in 12 languages (50 MB)
  - `MULTIMODAL_EMBEDDING_MODELS.MULTILINGUAL_CLIP_VIT_B_32_TEXT_COMPACT`: the text side of CLIP ViT-B/32 in 12 languages (50 MB)
  - `RERANKER_MODELS.HS_RERANK_1_COMPACT`: a reranker for 8 languages (60 MB)
- fix: `embedImage()` and `embedManyImages()` accept a `File`, `Blob`, `ArrayBuffer` or `ImageData`. Only URLs and data URIs worked, because other inputs reached the image processor undecoded.
- fix: image classification, zero-shot image classification, captioning, object detection, segmentation, depth estimation, image features, image-to-image, TrOCR and document question answering accept `ImageData`.

## 4.2.3

### Patch Changes

- fix: a failed model download can be tried again without reloading the page. 22 models kept the failed load and answered every later call with the same error.
- fix: `ner()` returns whole words with their exact positions, and reads texts of any length. It searched the text for pieces of words, so an entity could cover part of a name or the wrong word, and text after the token limit was ignored.
- docs: model sizes are those of the files that load by default.

## 4.2.2

### Patch Changes

- feat: `EMBEDDING_MODELS.MULTILINGUAL_E5_SMALL_COMPACT` (`LocalMode-AI/multilingual-e5-small-compact`, 50 MB, 12 languages). Load it with `quantized: true`; the repository has no full-precision ONNX file.
- fix: language models and `preloadModel()` load in Safari 26. They and document OCR chose WebGPU because the browser has it, but Transformers.js 4.2 loads an ONNX Runtime build without WebGPU in Safari, so the load failed with `webgpuInit is not a function`. All three now choose WASM there, and `isWebGPUAvailable()` and `getOptimalDevice()` report what the loaded engine can use. An explicit `device` is passed on unchanged.

## 4.2.1

### Patch Changes

- fix: zero-shot classification of a text longer than the model's token limit no longer fails or gives every candidate label the same score. A tokenizer that declares no real limit (a placeholder near 1e30, as in `Xenova/mobilebert-uncased-mnli`) made Transformers.js pass the whole text, and ONNX Runtime threw on any text over the model's 512 positions. With a real limit, Transformers.js cut the text and the label sentence as one sequence at its end, which removed the label. The text is now shortened first, to the smaller of the tokenizer's limit and the model's `max_position_embeddings`, so that the longest label always fits; only the beginning of a long text is classified.

## 4.2.0

### Minor Changes

- feat: the translator gives multi-target Opus-MT models their sentence-initial target token as a single vocabulary id (`Xenova/opus-mt-en-zh` → `>>cmn_Hans<<`, `Xenova/opus-mt-en-ar` → `>>ara<<`). `targetLanguageToken` on `translator()` settings or per call in `providerOptions.transformers` picks another token or disables it with `false`; a `>>id<<` already at the start of the text is read the same way (Transformers.js 4.2 would split it into sub-word pieces). New exports `OPUS_MT_TARGET_LANGUAGE_TOKENS`, `resolveTargetLanguageToken()` and the `TranslatorSettings` type.
- feat: `revision` on provider and model settings, passed to Transformers.js as the `revision` load option by every factory (default `'main'`).

### Patch Changes

- docs: `quantized` defaults to `false` (fp32 weights), matching the code; the JSDoc and README said `true`.
- fix: Granite 4.0 350M's catalog size is its q4 file set, 580,070,509 bytes (was ~120MB).

## 4.1.5

### Patch Changes

- feat: `sessionOptions` on `languageModel()` settings, passed to Transformers.js as `session_options` on every load path (text-generation pipeline, split vision-language models, image-text-to-text), for example `{ enableProfiling: true }`. `TransformersLanguageModel.getInferenceSessions()` returns the loaded model's ONNX Runtime sessions (empty before load and after `unload()`), and `preload()` loads the model without running it. Used by the bench's `ort-profile` control kind to end and read an ONNX Runtime Web session profile.

## 4.1.4

### Patch Changes

- fix: the declared download sizes of four catalog language models now match the files the provider fetches, summed from the Hugging Face tree API. The catalog carried the q4f16 file sizes (or less) while the provider loads `dtype: 'q4'`: Qwen3 0.6B is 928,224,461 bytes (declared 570 MiB), Llama 3.2 1B Instruct 1,704,451,656 (declared 380 MiB; the q4 decoder keeps its weights in a 1,692,672,000-byte external data file), Gemma 4 E2B 5,163,395,208 (declared 1,500 MiB) and Gemma 4 E4B 7,160,140,415 (declared 3,000 MiB). Each count covers `config.json`, `generation_config.json`, `tokenizer.json`, `tokenizer_config.json` and the q4 decoder with its external data; the Gemma 4 counts also cover the q4 `embed_tokens`, the fp16 vision encoder and the fp32 audio encoder (the multimodal load creates every encoder session and passes no dtype for the audio one), `processor_config.json` and `chat_template.jinja`. The Llama 3.2 1B and Gemma 4 descriptions now say q4 instead of q4f16. `sizeBytes` and the `size` labels feed download estimates; no runtime behavior changes.

## 4.1.3

### Patch Changes

- fix: `@huggingface/transformers` is pinned to `~4.2.0`. Transformers.js 4.3.0 pins onnxruntime-web `1.31.0-dev.20260914`, whose WebGPU 4-bit `MatMulNBits` kernel fails on Apple Silicon Chrome 145 with `No cached or pending pipeline for deferred dispatch: SubgroupMatrixMatMulNBits`, so every language model on WebGPU (the default `dtype: 'q4'` path) died in `OrtRun` while encoders and the WASM path kept working. A fresh install under the previous `^4.2.0` range already picked 4.3.0 up. Verified by A/B in real Chrome: 4.2.0 answers, 4.3.0 fails, 4.3.0 on WASM or fp32 works. The runtime is unchanged from 4.1.2 (onnxruntime-web 1.26.0-dev, onnxruntime-node 1.24.3).
- chore: `test:validate` (the model-downloading integration suite) runs through a dedicated `vitest.integration.config.ts`; vitest 4 removed the `--include` flag the script used, and the suite's source scan resolved its directory from the working directory instead of the test file, so it could not pass under `pnpm --filter`.

## 4.1.2

### Patch Changes

- fix: `preloadModel()` no longer leaks a resident ONNX session. It builds a pipeline only to populate the model-file cache, but never disposed it; ONNX Runtime's WASM heap never shrinks, so every preloaded model stayed resident for the page lifetime and, after a few large models, later session creations failed with `std::bad_alloc` (ORT error code 6). The throwaway pipeline/model is now disposed once the download completes (both the `text-generation` path and the Qwen3.5 `AutoModelForCausalLM` path, and the non-LLM pipeline path). Also honors a new `device` option (`'webgpu' | 'wasm'`) instead of hard-coding WebGPU for LLMs, language-model preloads default to WebGPU only when `navigator.gpu` is present (else WASM), so a preload never fails on a WebGPU-less browser; other pipelines forward the device only when one is given (their default is unchanged); the cached artifacts match the device the model will run on. Surfaced by the LocalMode Bench thorough suite. Regression tests: `tests/preload.test.ts`.

## 4.1.1

### Patch Changes

- docs: replace the README "Demo" badge with "UI Components" (localmode.ai) and add a "Blocks & Apps" badge linking to the localmode.ai/blocks gallery

## 4.1.0

### Added

- **Resilient model-file cache (default on).** Installs a custom Transformers.js cache (`env.useCustomCache` + `env.customCache`) over the same browser Cache API storage the provider already uses (`transformers-cache`, honoring `env.cacheKey`, so previously cached models keep hitting) whose write path can never fail a model load: a failed write serves the fetched network response, warns once per URL per session, and retries next load — killing the intermittent `NetworkError: Cache.add() encountered a network error` failure class. Installed idempotently; no-ops when `caches` is undefined (Node/SSR keeps the stock `FileCache`) and never overwrites a user-supplied `env.customCache`. Opt out with `createTransformers({ resilientCache: false })`. New exports: `createResilientModelCache`, `installResilientModelCache`, `setResilientModelCacheEnabled`, and the `TransformersProviderSettings.resilientCache` setting (default `true`).

### Changed

- `ModelLoadProgress.status` JSDoc now documents that `'progress_total'` is never emitted — Transformers.js only reports `initiate`/`download`/`progress`/`done`/`ready`; the value stays in the union for backward type compatibility only.

### Fixed

- Cross-encoder reranking produced no ranking signal. `doRerank` fed `pipe([query, doc])` to the text-classification pipeline, which scores the two texts independently — the document never influenced the score, and single-logit models (e.g. `Xenova/ms-marco-MiniLM-L-6-v2`) collapsed to a constant `0`. Reranking now encodes real (query, document) pairs via `AutoTokenizer` (`text_pair`) + `AutoModelForSequenceClassification`, applying sigmoid to single-logit heads and softmax to multi-class heads, and observes `abortSignal` between batches.
- Vision-language and generative-OCR models (Qwen3.5/Qwen-VL/Gemma 4, GLM-OCR, LightOnOCR-2) failed to load on the WASM device with `Could not find an implementation for GatherBlockQuantized` — the hardcoded q4/fp16 default dtype uses ops onnxruntime-web only implements on the WebGPU EP. The default is now device-aware: WebGPU keeps the q4/fp16 mix; WASM uses fp32 `embed_tokens` + `vision_encoder` with the q4 decoder. An explicit `settings.dtype` still overrides.
- English-only Whisper checkpoints (e.g. `whisper-tiny.en`) no longer fail every transcription with "Cannot specify `task` or `language` for an English-only model." The `language: 'en'` / `task: 'transcribe'` defaults now apply only to multilingual checkpoints; English-only models drop redundant values and pass anything else through.

## 4.0.0

### Breaking Changes

- Migrated from `@huggingface/transformers@^3.8.1` to `@huggingface/transformers@^4.2.0`
- Removed the `@huggingface/transformers-v4` npm alias
- Removed `TransformersV4EmbeddingModel` and `createV4EmbeddingModel` exports

### Changes

- All implementations now use unified `@huggingface/transformers` import
- Explicit `dtype: 'fp32'` default across all pipeline-based implementations
- Removed "Experimental" labels from language model and vision features
- Deleted `embedding-v4.ts` benchmark file
- Cleaned up `utils.ts` conditional v3/v4 import branching
- Kokoro model registry entry updated: 29 English voices, phonemizer-backed, speed control

### New Features

- **Kokoro TTS** — `TransformersTextToSpeechModel` now routes Kokoro model IDs to a dedicated `kokoro-tts.ts` implementation using `StyleTextToSpeech2Model` and the `phonemizer` package (eSpeak-NG WASM) for text-to-phoneme conversion. Exports `KOKORO_VOICES` (29 English voices), `KOKORO_DEFAULT_VOICE`, `KOKORO_LANG_MAP`, and the `KokoroVoice` type. Supports `speed` parameter (0.5–2.0) and `providerOptions.kokoro.dtype` for quantization control (q8/fp16/fp32/q4/q4f16). New `phonemizer` runtime dependency.
- **Silero VAD** — New `TransformersSileroVAD` class and `createSileroVAD` factory implement the core `VADProvider` interface using the `onnx-community/silero-vad` model via `AutoModel`. Also exports `SileroVADSettings` type and adds `VAD_MODELS` to the model catalog.
- **Generative OCR** — New `TransformersGenerativeOCRModel` class and `createGenerativeOCRModel` factory implement `OCRModel` using `AutoModelForImageTextToText` for document-level OCR (GLM-OCR, LightOnOCR-2). Also exports `isGenerativeOCRModel`, `isGlmOcrModel`, and `isLightOnOCRModel` helpers. `OCR_MODELS` catalog updated with `GLM_OCR` and `LIGHTONOCR_2_1B` entries.
- **Gemma 4 ONNX models** — Added Gemma 4 E2B and E4B to the LLM catalog (16 total). Vision-capable, bringing total to 5 vision-capable ONNX models.
- **`vad()` factory method** — `transformers.vad(modelId)` creates a `VADProvider` for use with `createLiveTranscriber()`.

### Fixed

- `loadImageTextToText` (GLM-OCR, LightOnOCR-2) now loads an `AutoTokenizer` alongside the processor, fixing a `TypeError` with text-only prompts
- Kokoro TTS `kokoroLoadPromise` is now cleared on load failure, allowing retry after transient network errors

## 2.0.0

### Major Changes

- Language model implementation with 14 curated ONNX text generation models via Transformers.js v4 (including 3 vision-capable models)
- CLIP multimodal embedding implementation for cross-modal image+text search
- Audio classifier implementation
- Depth estimator implementation
- npm alias `@huggingface/transformers-v4` for v3/v4 coexistence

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
