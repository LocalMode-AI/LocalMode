# @localmode/transformers

HuggingFace Transformers.js provider for LocalMode — run ML models locally in the browser.

[![npm](https://img.shields.io/npm/v/@localmode/transformers)](https://www.npmjs.com/package/@localmode/transformers)
[![license](https://img.shields.io/npm/l/@localmode/transformers)](../../LICENSE)

[![Docs](https://img.shields.io/badge/Docs-LocalMode.dev-red)](https://localmode.dev/docs/transformers)
[![UI Components](https://img.shields.io/badge/UI_Components-LocalMode.ai-green)](https://localmode.ai)
[![Blocks & Apps](https://img.shields.io/badge/Blocks_&_Apps-LocalMode.ai-purple)](https://localmode.ai/blocks)

## Features

- **Browser-Native** - Run ML models directly in the browser with WebGPU/WASM
- **Privacy-First** - All processing happens locally, no data leaves the device
- **Model Caching** - Model files are cached in the browser Cache API (`transformers-cache`) for instant subsequent loads, with a resilient write path that never fails a model load (opt out: `createTransformers({ resilientCache: false })`)
- **Optimized** - Opt into int8-quantized (`q8`) weights with `quantized: true` for smaller downloads and faster inference

## Installation

```bash
pnpm install @localmode/transformers @localmode/core
```

### Dependencies

| Package | Purpose |
| ------- | ------- |
| `@huggingface/transformers` (~4.2.0) | ML inference via ONNX Runtime (WebGPU/WASM) |
| `phonemizer` | eSpeak-NG WASM for Kokoro TTS text-to-phoneme conversion |

`@huggingface/transformers` is pinned to the 4.2.x line (patch updates only). Transformers.js 4.3.0 ships an onnxruntime-web build whose WebGPU 4-bit `MatMulNBits` kernel fails on Apple Silicon Chrome, which breaks every language model on WebGPU (the default `q4` path) while encoders and WASM keep working.

## Overview

`@localmode/transformers` provides model implementations for the interfaces defined in `@localmode/core`. It wraps HuggingFace Transformers.js to enable local ML inference in the browser.

---

## Provider API

All models are created via the `transformers` provider object. Each factory method returns a model implementing a `@localmode/core` interface.

### Embeddings — [Docs](https://localmode.dev/docs/transformers/embeddings)

```typescript
import { embed, embedMany } from '@localmode/core';
import { transformers } from '@localmode/transformers';

const embeddingModel = transformers.embedding('Xenova/bge-small-en-v1.5');

const { embedding } = await embed({ model: embeddingModel, value: 'Hello world' });
const { embeddings } = await embedMany({ model: embeddingModel, values: ['Hello', 'World'] });
```

| Method | Interface | Description |
| ------ | --------- | ----------- |
| `transformers.embedding(modelId)` | `EmbeddingModel` | Text embeddings |

**Recommended Models:**

- `Xenova/all-MiniLM-L6-v2` - Fast, general-purpose (~91MB)
- `Xenova/paraphrase-multilingual-MiniLM-L12-v2` - 50+ languages

### Multimodal Embeddings (CLIP/SigLIP) — [Docs](https://localmode.dev/docs/transformers/multimodal-embeddings)

Embed both text and images into the same vector space for cross-modal search.

```typescript
import { embed, embedImage, cosineSimilarity } from '@localmode/core';
import { transformers } from '@localmode/transformers';

const model = transformers.multimodalEmbedding('Xenova/clip-vit-base-patch32');

// Text embedding
const { embedding: textVec } = await embed({ model, value: 'a photo of a cat' });

// Image embedding (same vector space)
const { embedding: imgVec } = await embedImage({ model, image: catImageBlob });

// Cross-modal similarity
const similarity = cosineSimilarity(textVec, imgVec);
```

| Method                                       | Interface                    | Description              |
| -------------------------------------------- | ---------------------------- | ------------------------ |
| `transformers.multimodalEmbedding(modelId)`  | `MultimodalEmbeddingModel`   | Text + image embeddings  |

**Recommended Models:**

- `Xenova/clip-vit-base-patch32` - Fast, 512 dimensions
- `Xenova/clip-vit-base-patch16` - Better accuracy, 512 dimensions
- `LocalMode-AI/multilingual-clip-vit-b-32-text-compact` - Text side only: searches `clip-vit-base-patch32` photo vectors in 12 languages, 512 dimensions, ~50MB with `quantized: true`

### Reranking — [Docs](https://localmode.dev/docs/transformers/reranking)

```typescript
import { rerank } from '@localmode/core';
import { transformers } from '@localmode/transformers';

const rerankerModel = transformers.reranker('Xenova/ms-marco-MiniLM-L-6-v2');

const { results } = await rerank({
  model: rerankerModel,
  query: 'What is machine learning?',
  documents: ['ML is a subset of AI...', 'Python is a language...'],
  topK: 5,
});
```

| Method | Interface | Description |
| ------ | --------- | ----------- |
| `transformers.reranker(modelId)` | `RerankerModel` | Document reranking |

### Classification & NLP — [Docs](https://localmode.dev/docs/transformers/classification)

```typescript
import { classify, extractEntities } from '@localmode/core';
import { transformers } from '@localmode/transformers';

const sentiment = await classify({
  model: transformers.classifier('Xenova/distilbert-base-uncased-finetuned-sst-2-english'),
  text: 'I love this product!',
});

const entities = await extractEntities({
  model: transformers.ner('Xenova/bert-base-NER'),
  text: 'John works at Microsoft in Seattle',
});
```

| Method | Interface | Description |
| ------ | --------- | ----------- |
| `transformers.classifier(modelId)` | `ClassificationModel` | Text classification |
| `transformers.zeroShot(modelId)` | `ZeroShotClassificationModel` | Zero-shot text classification |
| `transformers.ner(modelId)` | `NERModel` | Named Entity Recognition |

### Translation & Summarization

| Method | Interface | Description | Docs |
| ------ | --------- | ----------- | ---- |
| `transformers.translator(modelId)` | `TranslationModel` | Text translation | [Docs](https://localmode.dev/docs/transformers/translation) |
| `transformers.summarizer(modelId)` | `SummarizationModel` | Text summarization | [Docs](https://localmode.dev/docs/transformers/summarization) |
| `transformers.fillMask(modelId)` | `FillMaskModel` | Masked token prediction | [Docs](https://localmode.dev/docs/transformers/fill-mask) |
| `transformers.questionAnswering(modelId)` | `QuestionAnsweringModel` | Extractive QA | [Docs](https://localmode.dev/docs/transformers/question-answering) |

### Audio

```typescript
import { transcribe, synthesizeSpeech } from '@localmode/core';
import { transformers } from '@localmode/transformers';

const transcription = await transcribe({
  model: transformers.speechToText('onnx-community/moonshine-tiny-ONNX'),
  audio: audioBlob,
  returnTimestamps: true,
});

const { audio, sampleRate } = await synthesizeSpeech({
  model: transformers.textToSpeech('onnx-community/Kokoro-82M-v1.0-ONNX'),
  text: 'Hello, how are you?',
  voice: 'af_heart', // 29 English voices (see KOKORO_VOICES)
  speed: 1.0,        // 0.5 – 2.0
});
```

| Method | Interface | Description | Docs |
| ------ | --------- | ----------- | ---- |
| `transformers.speechToText(modelId)` | `SpeechToTextModel` | Speech-to-text transcription | [Docs](https://localmode.dev/docs/transformers/speech-to-text) |
| `transformers.textToSpeech(modelId)` | `TextToSpeechModel` | Text-to-speech synthesis | [Docs](https://localmode.dev/docs/transformers/text-to-speech) |
| `transformers.audioClassifier(modelId)` | `AudioClassificationModel` | Audio classification | |
| `transformers.zeroShotAudioClassifier(modelId)` | `ZeroShotAudioClassificationModel` | Zero-shot audio classification | |
| `transformers.vad(modelId)` | `VADProvider` | Voice Activity Detection (Silero) | |

### Voice Activity Detection (VAD)

Detect speech segments in real-time audio streams. Used with `createLiveTranscriber()` for open-mic and push-to-talk transcription.

```typescript
import { createLiveTranscriber } from '@localmode/core';
import { transformers } from '@localmode/transformers';

const vad = transformers.vad('onnx-community/silero-vad');
const transcriber = await createLiveTranscriber({
  model: transformers.speechToText('onnx-community/moonshine-tiny-ONNX'),
  mode: 'open-mic',
  vad,
});
```

| Method | Interface | Description |
| ------ | --------- | ----------- |
| `transformers.vad(modelId)` | `VADProvider` | Voice Activity Detection (Silero VAD) |

**Recommended Models:**

| Model | Description |
| ----- | ----------- |
| `onnx-community/silero-vad` | Silero VAD v5 — recommended browser VAD (~0.6MB, 512-sample frames at 16 kHz) |

**Options:** `threshold` (speech probability, default `0.5`), `silenceTimeoutMs` (end-of-utterance timeout, default `700`).

### Vision

```typescript
import { classifyImage, captionImage } from '@localmode/core';
import { transformers } from '@localmode/transformers';

const classification = await classifyImage({
  model: transformers.imageClassifier('Xenova/vit-base-patch16-224'),
  image: imageBlob,
});

const caption = await captionImage({
  model: transformers.captioner('onnx-community/Florence-2-base-ft'),
  image: imageBlob,
});
```

| Method | Interface | Description | Docs |
| ------ | --------- | ----------- | ---- |
| `transformers.imageClassifier(modelId)` | `ImageClassificationModel` | Image classification | [Docs](https://localmode.dev/docs/transformers/image-classification) |
| `transformers.zeroShotImageClassifier(modelId)` | `ZeroShotImageClassificationModel` | Zero-shot image classification | [Docs](https://localmode.dev/docs/transformers/zero-shot-image) |
| `transformers.captioner(modelId)` | `ImageCaptionModel` | Image captioning | [Docs](https://localmode.dev/docs/transformers/image-captioning) |
| `transformers.segmenter(modelId)` | `SegmentationModel` | Image segmentation | [Docs](https://localmode.dev/docs/transformers/image-segmentation) |
| `transformers.objectDetector(modelId)` | `ObjectDetectionModel` | Object detection | [Docs](https://localmode.dev/docs/transformers/object-detection) |
| `transformers.imageFeatures(modelId)` | `ImageFeatureModel` | Image feature extraction | [Docs](https://localmode.dev/docs/transformers/image-features) |
| `transformers.imageToImage(modelId)` | `ImageToImageModel` | Image super resolution | [Docs](https://localmode.dev/docs/transformers/image-to-image) |
| `transformers.depthEstimator(modelId)` | `DepthEstimationModel` | Monocular depth estimation | |

### OCR & Document QA

| Method | Interface | Description | Docs |
| ------ | --------- | ----------- | ---- |
| `transformers.ocr(modelId)` | `OCRModel` | OCR (TrOCR, GLM-OCR, LightOnOCR-2) | [Docs](https://localmode.dev/docs/transformers/ocr) |
| `transformers.documentQA(modelId)` | `DocumentQAModel` | Document/Table question answering | [Docs](https://localmode.dev/docs/transformers/document-qa) |

### Text Generation — [Docs](https://localmode.dev/docs/transformers/text-generation)

Run ONNX-format language models in the browser with WebGPU acceleration:

```typescript
import { generateText, streamText } from '@localmode/core';
import { transformers } from '@localmode/transformers';

const model = transformers.languageModel('onnx-community/Qwen3.5-0.8B-ONNX');

// Single-shot generation
const { text } = await generateText({ model, prompt: 'What is 2+2?' });

// Streaming generation
const result = await streamText({ model, prompt: 'Write a haiku' });
for await (const chunk of result.stream) {
  process.stdout.write(chunk.text);
}
```

| Method | Interface | Description |
| ------ | --------- | ----------- |
| `transformers.languageModel(modelId)` | `LanguageModel` | Text generation (ONNX, WebGPU/WASM) |

**Recommended ONNX LLMs (16 curated models):**

| Model | Size | Context | Vision |
| ----- | ---- | ------- | ------ |
| `onnx-community/granite-4.0-350m-ONNX-web` | ~580MB | 4K | No |
| `onnx-community/Qwen3-0.6B-ONNX` | ~930MB | 4K | No |
| `onnx-community/Qwen3.5-0.8B-ONNX` | ~870MB | 32K | Yes |
| `onnx-community/granite-4.0-1b-ONNX-web` | ~1.8GB | 4K | No |
| `onnx-community/Llama-3.2-1B-Instruct-ONNX` | ~1.7GB | 8K | No |
| `onnx-community/TinyLlama-1.1B-Chat-v1.0-ONNX` | ~910MB | 2K | No |
| `onnx-community/Qwen2.5-Coder-1.5B-Instruct` | ~1.9GB | 4K | No |
| `onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX` | ~2.0GB | 4K | No |
| `onnx-community/Llama-3.2-3B-Instruct-ONNX` | ~3.4GB | 8K | No |
| `onnx-community/Qwen3-4B-ONNX` | ~2.8GB | 4K | No |
| `microsoft/Phi-3-mini-4k-instruct-onnx-web` | ~2.7GB | 4K | No |
| `onnx-community/Qwen3.5-2B-ONNX` | ~2.2GB | 32K | Yes |
| `onnx-community/gemma-4-E2B-it-ONNX` | ~5.2GB | 128K | Yes |
| `onnx-community/Phi-4-mini-instruct-web-q4f16` | ~3.4GB | 4K | No |
| `onnx-community/Qwen3.5-4B-ONNX` | ~3.8GB | 32K | Yes |
| `onnx-community/gemma-4-E4B-it-ONNX` | ~7.2GB | 128K | Yes |

**Vision support**: Qwen3.5, Qwen2.5-VL, Qwen3-VL, and Gemma 4 models support image input via their built-in vision encoder. Check `model.supportsVision` for feature detection. See [Vision docs](https://localmode.dev/docs/transformers#vision-image-input) for usage.

---

## Model Utilities

```typescript
import { preloadModel, isModelCached, getModelStorageUsage } from '@localmode/transformers';

const cached = await isModelCached('Xenova/bge-small-en-v1.5');

await preloadModel('Xenova/bge-small-en-v1.5', {
  onProgress: (p) => console.log(`${p.progress}% loaded`),
  device: 'wasm', // 'webgpu' | 'wasm'; optional. Language models default to 'webgpu' when navigator.gpu is present (else 'wasm'); other pipelines keep Transformers.js's own default unless you pass one
});

const usage = await getModelStorageUsage();
```

`preloadModel()` builds a throwaway session on `device` only to populate the model-file cache and disposes it as soon as the download completes, so a preload leaves no ONNX session resident (ONNX Runtime's WASM heap never shrinks, so a leaked session would stay for the page lifetime). The model you create afterwards builds its own session from the cached files. Pass `device` so the cached artifacts match the device the model will actually run on. Language-model preloads default to WebGPU when `navigator.gpu` is present and WASM otherwise, so a preload never fails on a browser without WebGPU; other pipelines keep Transformers.js's own default unless you pass one.

### Resilient Model-File Cache

Model files are cached in the browser **Cache API** (cache name `transformers-cache`, honoring a user-set `env.cacheKey`) — not IndexedDB. The provider installs a resilient wrapper by default so a failing cache write (e.g. the intermittent `NetworkError` some browsers throw mid-write, or `QuotaExceededError`) never fails a model load: the model still loads from the network response, and one warning per URL per session is logged. Environments without `caches` (Node/SSR) skip installation and keep Transformers.js's own file cache.

```typescript
import { createTransformers } from '@localmode/transformers';

// Opt out of the resilient cache (global — the transformers.js env is a singleton)
const provider = createTransformers({ resilientCache: false });

// Manual control (advanced)
import {
  createResilientModelCache,   // build a Cache-API-backed cache implementing match/put/delete
  installResilientModelCache,  // idempotently configure env.useCustomCache + env.customCache
  setResilientModelCacheEnabled, // enable/disable installation globally
} from '@localmode/transformers';
```

---

## Recommended Models

### Embeddings

| Model | Description |
| ----- | ----------- |
| `Xenova/bge-small-en-v1.5` | Fast, general-purpose (~134MB, 384d) |
| `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | 50+ languages (~487MB, 384d) |
| `Xenova/all-mpnet-base-v2` | Higher quality (~437MB, 768d) |
| `Snowflake/snowflake-arctic-embed-xs` | Tiny retrieval embeddings (~91MB, 384d) |
| `LocalMode-AI/multilingual-e5-small-compact` | Search in 12 languages (~50MB with `quantized: true`, 384d) |
| `LocalMode-AI/paraphrase-multilingual-MiniLM-L12-v2-compact` | Match short sentences in 12 languages, not for search (~50MB with `quantized: true`, 384d) |

### Reranking

| Model | Description |
| ----- | ----------- |
| `Xenova/ms-marco-MiniLM-L-6-v2` | Fast, small (~92MB, recommended) |
| `LocalMode-AI/hs-rerank-1-compact` | 8 languages: en, es, fr, de, pt, ja, ko, zh (~60MB with `quantized: true`) |

### Text Classification

| Model | Description |
| ----- | ----------- |
| `Xenova/distilbert-base-uncased-finetuned-sst-2-english` | Sentiment analysis |
| `Xenova/twitter-roberta-base-sentiment-latest` | Twitter sentiment |

### Zero-Shot Classification

| Model | Description |
| ----- | ----------- |
| `Xenova/mobilebert-uncased-mnli` | Fast, mobile-friendly (~100MB) |
| `Xenova/nli-deberta-v3-xsmall` | Mid-tier accuracy (~293MB) |

### Named Entity Recognition

| Model | Description |
| ----- | ----------- |
| `Xenova/bert-base-NER` | Standard NER (PER, ORG, LOC, MISC) |

### Translation

| Model | Description |
| ----- | ----------- |
| `Xenova/opus-mt-en-de` | English to German |
| `Xenova/opus-mt-en-fr` | English to French |
| `Xenova/opus-mt-en-es` | English to Spanish |

### Summarization

| Model | Description |
| ----- | ----------- |
| `Xenova/distilbart-cnn-6-6` | Best quality browser summarizer (~1.1GB) |

### Fill-Mask

| Model | Description |
| ----- | ----------- |
| `onnx-community/ModernBERT-base-ONNX` | General purpose (mask: `[MASK]`) |

### Question Answering

| Model | Description |
| ----- | ----------- |
| `Xenova/distilbert-base-cased-distilled-squad` | SQuAD trained (~262MB) |

### Speech-to-Text

| Model | Description |
| ----- | ----------- |
| `onnx-community/moonshine-tiny-ONNX` | Fast, edge-optimized (~113MB) |
| `onnx-community/moonshine-base-ONNX` | Best quality/size ratio (~251MB) |

### Text-to-Speech

| Model | Description |
| ----- | ----------- |
| `onnx-community/Kokoro-82M-v1.0-ONNX` | Natural speech, 29 English voices (~93MB) |

### Image Classification

| Model | Description |
| ----- | ----------- |
| `Xenova/vit-base-patch16-224` | General image classification |
| `Xenova/siglip-base-patch16-224` | Zero-shot image classification (~816MB) |

### Image Captioning

| Model | Description |
| ----- | ----------- |
| `onnx-community/Florence-2-base-ft` | High-quality captions (~1.1GB) |

### Image Segmentation

| Model | Description |
| ----- | ----------- |
| `Xenova/segformer-b0-finetuned-ade-512-512` | Semantic segmentation (ADE20K) |

### Object Detection

| Model | Description |
| ----- | ----------- |
| `onnx-community/dfine_n_coco-ONNX` | State-of-the-art, tiny (~15MB) |
| `Xenova/detr-resnet-50` | Classic transformer-based detection |

### Image Features

| Model | Description |
| ----- | ----------- |
| `Xenova/siglip-base-patch16-224` | Image embeddings (768d) |
| `onnx-community/dinov2-base-ONNX` | Self-supervised features |

### Image Super Resolution

| Model | Description |
| ----- | ----------- |
| `Xenova/swin2SR-lightweight-x2-64` | 2x upscale, fast |
| `Xenova/swin2SR-classical-sr-x4-64` | 4x upscale |

### OCR

| Model | Description |
| ----- | ----------- |
| `Xenova/trocr-small-printed` | Printed text, line-level (~251MB) |
| `Xenova/trocr-small-handwritten` | Handwritten text, line-level (~251MB) |
| `onnx-community/GLM-OCR-ONNX` | Document-level OCR with table/formula recognition (~1.3GB) |
| `onnx-community/LightOnOCR-2-1B-ONNX` | Fast document OCR, 11 languages (~1.3GB) |

### Document QA

| Model | Description |
| ----- | ----------- |
| `onnx-community/Florence-2-base-ft` | Document QA (~1.1GB) |
| `Xenova/donut-base-finetuned-docvqa` | Donut (~821MB) |

---

## Model Constants

All recommended models are exported as constants for easy reference:

```typescript
import {
  MODELS,                      // All models organized by task
  EMBEDDING_MODELS,
  CLASSIFICATION_MODELS,
  ZERO_SHOT_MODELS,
  NER_MODELS,
  RERANKER_MODELS,
  SPEECH_TO_TEXT_MODELS,
  TEXT_TO_SPEECH_MODELS,
  IMAGE_CLASSIFICATION_MODELS,
  ZERO_SHOT_IMAGE_MODELS,
  IMAGE_CAPTION_MODELS,
  TRANSLATION_MODELS,
  SUMMARIZATION_MODELS,
  FILL_MASK_MODELS,
  QUESTION_ANSWERING_MODELS,
  OBJECT_DETECTION_MODELS,
  SEGMENTATION_MODELS,
  OCR_MODELS,
  DOCUMENT_QA_MODELS,
  IMAGE_TO_IMAGE_MODELS,
  IMAGE_FEATURE_MODELS,
  VAD_MODELS,
  TRANSFORMERS_LLM_MODELS,
  MULTIMODAL_EMBEDDING_MODELS,
  KOKORO_LANG_MAP,
} from '@localmode/transformers';

// Use with provider
const model = transformers.embedding(EMBEDDING_MODELS.BGE_SMALL_EN);
```

### Kokoro Voice Catalog

The `KOKORO_VOICES` export provides a catalog of 29 English voices with metadata for UI display:

```typescript
import { KOKORO_VOICES, KOKORO_DEFAULT_VOICE } from '@localmode/transformers';
import type { KokoroVoice } from '@localmode/transformers';

// Each voice has: id, name, language, languageLabel, gender
const english = KOKORO_VOICES.filter((v) => v.language === 'en-US');
const females = KOKORO_VOICES.filter((v) => v.gender === 'female');

console.log(KOKORO_DEFAULT_VOICE); // 'af_heart'
```

Languages: American English, British English.

---

## Advanced Usage

### Custom Model Options

```typescript
const model = transformers.embedding('Xenova/bge-small-en-v1.5', {
  quantized: true, // Load q8 weights (default: false, which loads fp32)
  device: 'webgpu', // Use WebGPU for acceleration (falls back to WASM)
  revision: 'main', // Hugging Face branch, tag, or commit hash (default: 'main')
});
```

`revision` pins the model files every factory downloads; set it per model or for all models with `createTransformers({ revision })`.

### Multi-Target Translation Models

`Xenova/opus-mt-en-zh` and `Xenova/opus-mt-en-ar` translate into several languages or scripts and need a sentence-initial target token. The translator adds `>>cmn_Hans<<` and `>>ara<<` respectively, as a single vocabulary id. Choose another target with `targetLanguageToken` (for example `'>>cmn_Hant<<'`), or send the text unchanged with `targetLanguageToken: false`:

```typescript
const zhHant = transformers.translator('Xenova/opus-mt-en-zh', { targetLanguageToken: '>>cmn_Hant<<' });
```

### Language Model Options

Language models accept additional settings via `LanguageModelSettings`:

```typescript
const model = transformers.languageModel('onnx-community/Qwen3.5-0.8B-ONNX', {
  contextLength: 32768,
  maxTokens: 1024,
  temperature: 0.7,
  device: 'webgpu',
  // dtype accepts a string or a per-component config object
  dtype: 'q4f16',
  // For multimodal models, use per-component dtype:
  // dtype: { embed_tokens: 'q4', vision_encoder: 'q4', decoder_model_merged: 'q4' },
});
```

### Provider Options

Pass provider-specific options to core functions:

```typescript
const { embedding } = await embed({
  model: transformers.embedding('Xenova/bge-small-en-v1.5'),
  value: 'Hello world',
  providerOptions: {
    transformers: {
      // Any Transformers.js specific options
    },
  },
});
```

### Preloading Models

For better UX, preload models before use:

```typescript
import { preloadModel, isModelCached } from '@localmode/transformers';
import { embed } from '@localmode/core';

if (!(await isModelCached('Xenova/bge-small-en-v1.5'))) {
  await preloadModel('Xenova/bge-small-en-v1.5', {
    onProgress: (p) => console.log(`Loading: ${p.progress}%`),
    device: 'wasm', // optional; see Model Utilities for the defaults
  });
}

// The preload session is released after the download; this model builds its own
// session from the cached files, so no network round-trip is needed
const embeddingModel = transformers.embedding('Xenova/bge-small-en-v1.5');
const { embedding } = await embed({ model: embeddingModel, value: 'Hello' });
```

## Exported Implementation Classes

For advanced use cases, implementation classes are available:

```typescript
import {
  TransformersEmbeddingModel,
  TransformersClassificationModel,
  TransformersZeroShotModel,
  TransformersNERModel,
  TransformersRerankerModel,
  TransformersSpeechToTextModel,
  TransformersImageClassificationModel,
  TransformersZeroShotImageModel,
  TransformersCaptionModel,
  TransformersCLIPEmbeddingModel,
  TransformersLanguageModel,
  TransformersGenerativeOCRModel,
  isGenerativeOCRModel,
  TransformersSileroVAD,
  createSileroVAD,
} from '@localmode/transformers';
```

## Browser Compatibility

| Browser     | WebGPU | WASM | Notes                        |
| ----------- | ------ | ---- | ---------------------------- |
| Chrome 113+ | ✅     | ✅   | Best performance with WebGPU |
| Edge 113+   | ✅     | ✅   | Same as Chrome               |
| Firefox     | ❌     | ✅   | WASM only                    |
| Safari      | —      | ✅   | Models run on WASM (see below) |
| iOS Safari  | —      | ✅   | Models run on WASM (see below) |

Safari 26 has WebGPU, but Transformers.js 4.2 loads an ONNX Runtime build without it there. LocalMode picks WASM in that case, and `isWebGPUAvailable()` and `getOptimalDevice()` report it. An explicit `device: 'webgpu'` fails to load in Safari, so take the device from `getOptimalDevice()`.

## Performance Tips

1. **Use quantized models** (`quantized: true`) - Smaller and faster with minimal quality loss; the default loads fp32
2. **Preload models** - Load during app init for instant inference
3. **Use WebGPU when available** - 3-5x faster than WASM
4. **Batch operations** - Process multiple inputs together

## Acknowledgments

This package is built on [Transformers.js](https://github.com/huggingface/transformers.js) by [HuggingFace](https://huggingface.co/) — state-of-the-art ML models running in the browser via ONNX Runtime.

## License

[MIT](../../LICENSE)
