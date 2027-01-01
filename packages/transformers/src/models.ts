/**
 * Popular Model Constants
 *
 * Pre-defined model IDs for commonly used models.
 *
 * Sizes are the files a default load downloads, tokenizer included: full
 * precision (fp32) weights unless a line names another format. With
 * `quantized: true` the 8-bit weights are about a quarter of that.
 *
 * @packageDocumentation
 */

/**
 * Popular embedding models.
 */
export const EMBEDDING_MODELS = {
  /** Small, fast, high-quality embeddings for RAG (384 dimensions, ~134MB) */
  BGE_SMALL_EN: 'Xenova/bge-small-en-v1.5',

  /** Multilingual embeddings for 50+ languages (384 dimensions, ~487MB) */
  PARAPHRASE_MULTILINGUAL_MINILM: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',

  /** Higher quality but larger (768 dimensions, ~437MB) */
  ALL_MPNET_BASE_V2: 'Xenova/all-mpnet-base-v2',

  /** BGE base model - better quality (768 dimensions, ~437MB) */
  BGE_BASE_EN: 'Xenova/bge-base-en-v1.5',

  /** Tiny, high-quality retrieval embeddings (384 dimensions, ~91MB) */
  ARCTIC_EMBED_XS: 'Snowflake/snowflake-arctic-embed-xs',

  /**
   * Multilingual search in 12 languages (384 dimensions, ~50MB). Load it with
   * `quantized: true` and start texts with `query: ` or `passage: `.
   */
  MULTILINGUAL_E5_SMALL_COMPACT: 'LocalMode-AI/multilingual-e5-small-compact',

  /**
   * Matches short sentences by meaning in 12 languages (384 dimensions, ~50MB).
   * Weak at search: use `MULTILINGUAL_E5_SMALL_COMPACT` for that. Load it with
   * `quantized: true`. Texts need no prefix and are cut after 128 tokens.
   */
  PARAPHRASE_MULTILINGUAL_MINILM_COMPACT:
    'LocalMode-AI/paraphrase-multilingual-MiniLM-L12-v2-compact',
} as const;

/**
 * Popular text classification models.
 */
export const CLASSIFICATION_MODELS = {
  /** Fast sentiment analysis (POSITIVE/NEGATIVE) */
  DISTILBERT_SST2: 'Xenova/distilbert-base-uncased-finetuned-sst-2-english',

  /** Twitter sentiment (positive/neutral/negative) */
  TWITTER_ROBERTA_SENTIMENT: 'Xenova/twitter-roberta-base-sentiment-latest',

  /** Toxicity detection (multi-label) */
  TOXIC_BERT: 'Xenova/toxic-bert',
} as const;

/**
 * Popular zero-shot classification models.
 */
export const ZERO_SHOT_MODELS = {
  /** Fast, mobile-friendly zero-shot model (~100MB, recommended for browser) */
  MOBILEBERT_MNLI: 'Xenova/mobilebert-uncased-mnli',

  /** Mid-tier: DeBERTa-v3 xsmall — good accuracy, browser-friendly (~293MB) */
  NLI_DEBERTA_V3_XSMALL: 'Xenova/nli-deberta-v3-xsmall',

  /** High accuracy but large download (~1.6GB). Consider MobileBERT or DeBERTa-v3-xsmall for browser use. */
  MODERNBERT_LARGE_ZEROSHOT: 'onnx-community/ModernBERT-large-zeroshot-v2.0-ONNX',
} as const;

/**
 * Popular NER (Named Entity Recognition) models.
 */
export const NER_MODELS = {
  /** Standard NER: PERSON, ORG, LOC, MISC */
  BERT_BASE_NER: 'Xenova/bert-base-NER',

  /** Multilingual NER */
  BERT_MULTILINGUAL_NER: 'Xenova/bert-base-multilingual-cased-ner-hrl',
} as const;

/**
 * Popular reranking models.
 */
export const RERANKER_MODELS = {
  /** Fast, small reranker (~92MB, recommended for browser) */
  MS_MARCO_MINILM_L6: 'Xenova/ms-marco-MiniLM-L-6-v2',

  /** Higher quality but large (~1.1GB). Prefer MiniLM-L-6-v2 for browser use. */
  BGE_RERANKER_BASE: 'Xenova/bge-reranker-base',

  /**
   * English, Spanish, French, German, Portuguese, Japanese, Korean and Chinese
   * (~60MB). Makes the order worse in Russian, Arabic and Hindi. Load it with
   * `quantized: true`; `device: 'wasm'` with threads was faster than WebGPU.
   */
  HS_RERANK_1_COMPACT: 'LocalMode-AI/hs-rerank-1-compact',
} as const;

/**
 * Popular Voice Activity Detection (VAD) models.
 *
 * Used with `transformers.vad(modelId)` for `createLiveTranscriber({ vad })`.
 */
export const VAD_MODELS = {
  /** Silero VAD v5 - recommended browser VAD (~0.6MB, 512-sample frames at 16 kHz) */
  SILERO_VAD: 'onnx-community/silero-vad',
} as const;

/**
 * Popular speech-to-text models.
 */
export const SPEECH_TO_TEXT_MODELS = {
  /** Moonshine tiny - fast, low error rate, edge-optimized (~113MB) */
  MOONSHINE_TINY: 'onnx-community/moonshine-tiny-ONNX',

  /** Moonshine base - best quality/size ratio for browser (~251MB) */
  MOONSHINE_BASE: 'onnx-community/moonshine-base-ONNX',

  /** Legacy: Smallest Whisper (~154MB) */
  WHISPER_TINY: 'Xenova/whisper-tiny',

  /** Legacy: Small Whisper (~971MB) */
  WHISPER_SMALL: 'Xenova/whisper-small',
} as const;

/**
 * Popular image classification models.
 */
export const IMAGE_CLASSIFICATION_MODELS = {
  /** ViT base model - ImageNet classes */
  VIT_BASE_PATCH16: 'Xenova/vit-base-patch16-224',

  /** DeiT small distilled model - lighter alternative */
  DEIT_SMALL: 'Xenova/deit-small-distilled-patch16-224',

  /** ResNet alternative */
  RESNET_50: 'Xenova/resnet-50',
} as const;

/**
 * Popular zero-shot image classification models.
 */
export const ZERO_SHOT_IMAGE_MODELS = {
  /** SigLIP - superior zero-shot image classification via sigmoid loss (768d, ~816MB) */
  SIGLIP_BASE_PATCH16: 'Xenova/siglip-base-patch16-224',

  /** Legacy: CLIP ViT-Base (512d, ~606MB) */
  CLIP_VIT_BASE_PATCH32: 'Xenova/clip-vit-base-patch32',

  /** Larger CLIP model with better accuracy */
  CLIP_VIT_LARGE_PATCH14: 'Xenova/clip-vit-large-patch14',
} as const;

/**
 * Popular image captioning models.
 */
export const IMAGE_CAPTION_MODELS = {
  /** Florence-2 - unified vision-language model for captioning, OCR, and detection (~1.1GB) */
  FLORENCE_2_BASE: 'onnx-community/Florence-2-base-ft',

  /** Legacy: ViT-GPT2 captioning (~961MB) */
  VIT_GPT2: 'Xenova/vit-gpt2-image-captioning',
} as const;

/**
 * Popular text-to-speech models.
 */
export const TEXT_TO_SPEECH_MODELS = {
  /** Kokoro 82M — 29 English voices, phonemizer-backed, 24kHz, speed control (~93MB q8) */
  KOKORO_82M: 'onnx-community/Kokoro-82M-v1.0-ONNX',

  /** Legacy: SpeechT5 TTS, 16kHz, requires separate vocoder */
  SPEECHT5_TTS: 'Xenova/speecht5_tts',
} as const;

/**
 * Popular translation models (Helsinki-NLP Opus-MT).
 */
export const TRANSLATION_MODELS = {
  /** English to German (~420MB; every pair is a separate download) */
  OPUS_MT_EN_DE: 'Xenova/opus-mt-en-de',

  /** English to French */
  OPUS_MT_EN_FR: 'Xenova/opus-mt-en-fr',

  /** English to Spanish */
  OPUS_MT_EN_ES: 'Xenova/opus-mt-en-es',

  /** German to English */
  OPUS_MT_DE_EN: 'Xenova/opus-mt-de-en',

  /** French to English */
  OPUS_MT_FR_EN: 'Xenova/opus-mt-fr-en',

  /** Spanish to English */
  OPUS_MT_ES_EN: 'Xenova/opus-mt-es-en',
} as const;

/**
 * Popular summarization models.
 */
export const SUMMARIZATION_MODELS = {
  /** DistilBART CNN 6-6 - best quality browser summarizer (~1.1GB) */
  DISTILBART_CNN_6_6: 'Xenova/distilbart-cnn-6-6',

  /** DistilBART CNN 12-6 - higher quality, larger */
  DISTILBART_CNN_12_6: 'Xenova/distilbart-cnn-12-6',
} as const;

/**
 * Popular fill-mask models.
 */
export const FILL_MASK_MODELS = {
  /** ModernBERT base - 8192 token context, fast (~603MB) */
  MODERNBERT_BASE: 'onnx-community/ModernBERT-base-ONNX',

  /** BERT base uncased - classic, lightweight (~439MB) */
  BERT_BASE_UNCASED: 'Xenova/bert-base-uncased',
} as const;

/**
 * Popular question answering models (extractive QA).
 */
export const QUESTION_ANSWERING_MODELS = {
  /** DistilBERT SQuAD - fast extractive QA (~262MB) */
  DISTILBERT_SQUAD: 'Xenova/distilbert-base-cased-distilled-squad',
} as const;

/**
 * Popular object detection models.
 */
export const OBJECT_DETECTION_MODELS = {
  /** D-FINE nano - state-of-the-art, tiny (~15MB) */
  DFINE_NANO_COCO: 'onnx-community/dfine_n_coco-ONNX',

  /** DETR ResNet-50 - classic transformer-based detection */
  DETR_RESNET_50: 'Xenova/detr-resnet-50',
} as const;

/**
 * Popular image segmentation models.
 */
export const SEGMENTATION_MODELS = {
  /** SegFormer B0 - lightweight semantic segmentation (ADE20K) */
  SEGFORMER_B0_ADE: 'Xenova/segformer-b0-finetuned-ade-512-512',
} as const;

/**
 * Popular OCR models.
 */
export const OCR_MODELS = {
  /** TrOCR small - printed text recognition */
  TROCR_SMALL_PRINTED: 'Xenova/trocr-small-printed',

  /** TrOCR small - handwritten text recognition */
  TROCR_SMALL_HANDWRITTEN: 'Xenova/trocr-small-handwritten',

  /** GLM-OCR - document-level OCR with table/formula recognition (~1.3GB) */
  GLM_OCR: 'onnx-community/GLM-OCR-ONNX',

  /** LightOnOCR-2 1B - fast end-to-end document OCR, 11 languages (~1.3GB q4) */
  LIGHTONOCR_2_1B: 'onnx-community/LightOnOCR-2-1B-ONNX',
} as const;

/**
 * Popular document QA models.
 */
export const DOCUMENT_QA_MODELS = {
  /** Florence-2 - unified vision-language, handles DocVQA via text prompt (~1.1GB) */
  FLORENCE_2_BASE: 'onnx-community/Florence-2-base-ft',

  /** Donut - OCR-free document understanding, fine-tuned on DocVQA (~821MB) */
  DONUT_DOCVQA: 'Xenova/donut-base-finetuned-docvqa',
} as const;

/**
 * Popular image-to-image (super resolution) models.
 */
export const IMAGE_TO_IMAGE_MODELS = {
  /** Swin2SR lightweight - 2x upscale, fast */
  SWIN2SR_LIGHTWEIGHT_X2: 'Xenova/swin2SR-lightweight-x2-64',

  /** Swin2SR classical - 4x upscale, higher quality */
  SWIN2SR_CLASSICAL_X4: 'Xenova/swin2SR-classical-sr-x4-64',
} as const;

/**
 * Popular image feature extraction models.
 *
 * Note: The `dinov3` in `onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX` is a
 * community naming convention on HuggingFace. Only DINOv1 and DINOv2 exist as official
 * Meta research models. The "v3" variant is a community-converted DINOv2-based model.
 */
export const IMAGE_FEATURE_MODELS = {
  /** SigLIP - vision + text embeddings (768d, ~816MB) */
  SIGLIP_BASE_PATCH16: 'Xenova/siglip-base-patch16-224',

  /** DINOv2 base - self-supervised image features (official Meta model) */
  DINOV2_BASE: 'onnx-community/dinov2-base-ONNX',

  /**
   * Community-converted DINOv2-based model for image similarity.
   * Note: "dinov3" is a community naming convention — only DINOv1/v2 are official Meta models.
   */
  DINOV3_VITS16: 'onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX',
} as const;

/**
 * Popular multimodal embedding models (CLIP/SigLIP).
 *
 * These models embed both text and images into the same vector space,
 * enabling cross-modal similarity search.
 */
export const MULTIMODAL_EMBEDDING_MODELS = {
  /** CLIP ViT-Base/32 - fast, 512 dimensions */
  CLIP_VIT_BASE_PATCH32: 'Xenova/clip-vit-base-patch32',

  /** CLIP ViT-Base/16 - better accuracy, 512 dimensions */
  CLIP_VIT_BASE_PATCH16: 'Xenova/clip-vit-base-patch16',

  /** SigLIP Base/16 - improved CLIP variant, 768 dimensions */
  SIGLIP_BASE_PATCH16: 'Xenova/siglip-base-patch16-224',

  /**
   * Text side only (512 dimensions, ~50MB): searches photos in 12 languages.
   * Embed the photos with `CLIP_VIT_BASE_PATCH32`; existing vectors of that
   * model work. Load it with `quantized: true`.
   */
  MULTILINGUAL_CLIP_VIT_B_32_TEXT_COMPACT: 'LocalMode-AI/multilingual-clip-vit-b-32-text-compact',
} as const;

/**
 * Curated ONNX LLM models verified to work with Transformers.js in the browser.
 *
 * Uses the `text-generation` pipeline with WebGPU/WASM acceleration.
 *
 * All models listed here are **public** (no HuggingFace login required).
 *
 * Users can pass any valid HuggingFace ONNX model ID to
 * `transformers.languageModel()` — this catalog provides curated,
 * browser-tested models as a starting point.
 *
 * `size` and `sizeBytes` are the files the default `dtype` downloads, tokenizer
 * included. For the vision models they are the WebGPU set; on WASM the vision
 * and embedding parts load in full precision, which about doubles the download.
 */
export const TRANSFORMERS_LLM_MODELS: Record<
  string,
  {
    name: string;
    contextLength: number;
    size: string;
    sizeBytes: number;
    description: string;
    vision?: boolean;
  }
> = {
  // ---------------------------------------------------------------------------
  // Compact (under 1GB)
  // ---------------------------------------------------------------------------

  /** Granite 4.0 350M — IBM's ultra-compact multilingual model, 12 languages (~580MB) */
  'onnx-community/granite-4.0-350m-ONNX-web': {
    name: 'Granite 4.0 350M (ONNX)',
    contextLength: 4096,
    size: '~580MB',
    sizeBytes: 580_070_509, // q4 file set (verified on HF)
    description:
      'IBM Granite 4.0 350M — ultra-compact, 12 languages, 4K context. Fastest download.',
  },

  // ---------------------------------------------------------------------------
  // Small (0.9–2GB)
  // ---------------------------------------------------------------------------

  /** Qwen3.5 0.8B — best quality sub-1B ONNX model, 32K context, multimodal (WebGPU recommended) */
  'onnx-community/Qwen3.5-0.8B-ONNX': {
    name: 'Qwen3.5 0.8B (ONNX)',
    contextLength: 32768,
    size: '~870MB',
    sizeBytes: 873_400_000, // WebGPU file set: q4 text, fp16 vision
    description:
      'Best quality sub-1B multimodal ONNX model with 32K context. WebGPU recommended.',
    vision: true,
  },
  /** Qwen3 0.6B — smallest Qwen text-only ONNX model, fast and lightweight */
  'onnx-community/Qwen3-0.6B-ONNX': {
    name: 'Qwen3 0.6B (ONNX)',
    contextLength: 4096,
    size: '~930MB',
    sizeBytes: 928_224_461, // q4 file set (verified on HF)
    description: 'Smallest Qwen3 text model. Fast, lightweight, WebGPU recommended.',
  },
  /** Granite 4.0 1B — IBM's small multilingual model, 12 languages (~1.8GB) */
  'onnx-community/granite-4.0-1b-ONNX-web': {
    name: 'Granite 4.0 1B (ONNX)',
    contextLength: 4096,
    size: '~1.8GB',
    sizeBytes: 1_785_700_000,
    description: 'IBM Granite 4.0 1B — 12 languages, 4K context. Good quality/size ratio.',
  },
  /** Llama 3.2 1B Instruct — Meta's small instruction-tuned model, 8K context */
  'onnx-community/Llama-3.2-1B-Instruct-ONNX': {
    name: 'Llama 3.2 1B Instruct (ONNX)',
    contextLength: 8192,
    size: '~1.7GB',
    sizeBytes: 1_704_451_656, // q4 file set (verified on HF)
    description: 'Meta Llama 3.2 1B instruction-tuned, q4. 8K context, good general quality.',
  },
  /** TinyLlama 1.1B Chat — small, fast, public access */
  'onnx-community/TinyLlama-1.1B-Chat-v1.0-ONNX': {
    name: 'TinyLlama 1.1B Chat (ONNX)',
    contextLength: 2048,
    size: '~910MB',
    sizeBytes: 911_600_000,
    description: 'Tiny but capable chat model, q4f16. Fast download, no login required.',
  },
  /** Qwen2.5 Coder 1.5B — code-specialized model, public, good for programming tasks */
  'onnx-community/Qwen2.5-Coder-1.5B-Instruct': {
    name: 'Qwen2.5 Coder 1.5B (ONNX)',
    contextLength: 4096,
    size: '~1.9GB',
    sizeBytes: 1_927_200_000,
    description: 'Code-specialized Qwen2.5, q4f16. Great for programming tasks, public.',
  },
  /** DeepSeek-R1-Distill-Qwen-1.5B — reasoning-focused distillation of DeepSeek-R1 */
  'onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX': {
    name: 'DeepSeek-R1 Distill 1.5B (ONNX)',
    contextLength: 4096,
    size: '~2.0GB',
    sizeBytes: 1_975_600_000,
    description:
      'DeepSeek-R1 distilled into Qwen 1.5B, q4f16. Strong reasoning for its size.',
  },

  // ---------------------------------------------------------------------------
  // Medium (2–3.5GB)
  // ---------------------------------------------------------------------------

  /** Qwen3.5 2B — high quality 2B multimodal ONNX model, needs 4GB+ RAM */
  'onnx-community/Qwen3.5-2B-ONNX': {
    name: 'Qwen3.5 2B (ONNX)',
    contextLength: 32768,
    size: '~2.2GB',
    sizeBytes: 2_223_100_000, // WebGPU file set: q4 text, fp16 vision
    description:
      'High quality 2B multimodal model with 32K context. Needs 4GB+ RAM, WebGPU recommended.',
    vision: true,
  },
  /** Llama 3.2 3B Instruct — Meta's best small instruction-tuned model, 8K context */
  'onnx-community/Llama-3.2-3B-Instruct-ONNX': {
    name: 'Llama 3.2 3B Instruct (ONNX)',
    contextLength: 8192,
    size: '~3.4GB',
    sizeBytes: 3_417_300_000,
    description: 'Meta Llama 3.2 3B instruction-tuned, q4f16. 8K context, strong quality.',
  },
  /** Phi-4 Mini Instruct — Microsoft Phi-4, strong reasoning and coding (web-optimized q4f16) */
  'onnx-community/Phi-4-mini-instruct-web-q4f16': {
    name: 'Phi-4 Mini (ONNX)',
    contextLength: 4096,
    size: '~3.4GB',
    sizeBytes: 3_429_000_000,
    description:
      'Microsoft Phi-4 Mini, strong reasoning and coding. Web-optimized q4f16, WebGPU recommended.',
  },
  /** Phi-3 Mini 4K — strong reasoning from Microsoft (official ONNX web build) */
  'microsoft/Phi-3-mini-4k-instruct-onnx-web': {
    name: 'Phi-3 Mini 4K (ONNX)',
    contextLength: 4096,
    size: '~2.7GB',
    sizeBytes: 2_723_100_000,
    description:
      'Strong reasoning from Microsoft, q4. Official ONNX web build, no login required.',
  },
  /** Qwen3 4B — high quality text-only ONNX, needs 4GB+ RAM */
  'onnx-community/Qwen3-4B-ONNX': {
    name: 'Qwen3 4B (ONNX)',
    contextLength: 4096,
    size: '~2.8GB',
    sizeBytes: 2_842_000_000,
    description:
      'High quality Qwen3 text model, q4f16. Needs 4GB+ RAM, WebGPU recommended.',
  },

  // ---------------------------------------------------------------------------
  // Large (3.8GB+)
  // ---------------------------------------------------------------------------

  /** Qwen3.5 4B — largest browser-viable Qwen3.5 ONNX, needs 8GB+ RAM */
  'onnx-community/Qwen3.5-4B-ONNX': {
    name: 'Qwen3.5 4B (ONNX)',
    contextLength: 32768,
    size: '~3.8GB',
    sizeBytes: 3_800_600_000, // WebGPU file set: q4 text, fp16 vision
    description:
      'Best quality Qwen3.5 ONNX for browser. 32K multimodal, needs 8GB+ RAM, WebGPU required.',
    vision: true,
  },

  /** Gemma 4 E2B — Google's 2.3B edge multimodal model, 128K context, vision support */
  'onnx-community/gemma-4-E2B-it-ONNX': {
    name: 'Gemma 4 E2B (ONNX)',
    contextLength: 131072,
    size: '~5.2GB',
    sizeBytes: 5_163_395_208, // WebGPU file set: q4 text, fp16 vision, fp32 audio (verified on HF)
    description:
      'Google Gemma 4 E2B, q4 multimodal with vision. 128K context. ~2 tok/s via WebGPU (use LiteRT for faster text-only). Needs 6GB+ VRAM.',
    vision: true,
  },

  /** Gemma 4 E4B — Google's 4.5B edge multimodal model, 128K context, vision support */
  'onnx-community/gemma-4-E4B-it-ONNX': {
    name: 'Gemma 4 E4B (ONNX)',
    contextLength: 131072,
    size: '~7.2GB',
    sizeBytes: 7_160_140_415, // WebGPU file set: q4 text, fp16 vision, fp32 audio (verified on HF)
    description:
      'Google Gemma 4 E4B, q4 multimodal with vision. 128K context. ~2 tok/s via WebGPU (use LiteRT for faster text-only). Needs 8GB+ VRAM.',
    vision: true,
  },
} as const;

/**
 * Get model category by size in bytes for ONNX LLM models.
 *
 * @param sizeBytes - Model size in bytes
 * @returns The model category
 */
export function getLLMModelCategory(sizeBytes: number): 'tiny' | 'small' | 'medium' | 'large' {
  if (sizeBytes < 500 * 1024 * 1024) return 'tiny';
  if (sizeBytes < 1024 * 1024 * 1024) return 'small';
  if (sizeBytes < 2048 * 1024 * 1024) return 'medium';
  return 'large';
}

/**
 * All popular models organized by task.
 */
export const MODELS = {
  embedding: EMBEDDING_MODELS,
  classification: CLASSIFICATION_MODELS,
  zeroShot: ZERO_SHOT_MODELS,
  ner: NER_MODELS,
  reranker: RERANKER_MODELS,
  speechToText: SPEECH_TO_TEXT_MODELS,
  textToSpeech: TEXT_TO_SPEECH_MODELS,
  imageClassification: IMAGE_CLASSIFICATION_MODELS,
  zeroShotImage: ZERO_SHOT_IMAGE_MODELS,
  imageCaption: IMAGE_CAPTION_MODELS,
  multimodalEmbedding: MULTIMODAL_EMBEDDING_MODELS,
  translation: TRANSLATION_MODELS,
  summarization: SUMMARIZATION_MODELS,
  fillMask: FILL_MASK_MODELS,
  questionAnswering: QUESTION_ANSWERING_MODELS,
  objectDetection: OBJECT_DETECTION_MODELS,
  segmentation: SEGMENTATION_MODELS,
  ocr: OCR_MODELS,
  documentQA: DOCUMENT_QA_MODELS,
  imageToImage: IMAGE_TO_IMAGE_MODELS,
  imageFeature: IMAGE_FEATURE_MODELS,
  vad: VAD_MODELS,
} as const;

