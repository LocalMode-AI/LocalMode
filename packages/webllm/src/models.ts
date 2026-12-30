/**
 * Popular WebLLM Model Constants
 *
 * Pre-defined model IDs for commonly used WebLLM models.
 * 4-bit quantized for efficient browser-based inference.
 *
 * @packageDocumentation
 */

/**
 * Popular WebLLM models (4-bit quantized for browser use).
 * Model IDs must match exactly what @mlc-ai/web-llm supports.
 *
 * includes Qwen 3, DeepSeek R1, Mistral v0.3, Ministral 3,
 * Llama 3.1/3.2, Phi 3/3.5, Gemma 2, and SmolLM2 families.
 */
export const WEBLLM_MODELS = {
  // === TINY MODELS (< 500MB) - Fast loading, quick responses ===
  'SmolLM2-135M-Instruct-q0f16-MLC': {
    name: 'SmolLM2 135M',
    contextLength: 2048,
    sizeBytes: 271_206_869, // q0f16 weights + tokenizer (verified on HF)
    size: '271MB',
    description: 'Tiniest model, instant loading',
  },
  'SmolLM2-360M-Instruct-q4f16_1-MLC': {
    name: 'SmolLM2 360M',
    contextLength: 2048,
    sizeBytes: 206_000_000,
    size: '206MB',
    description: 'Very small, surprisingly capable',
  },
  'Qwen2.5-0.5B-Instruct-q4f16_1-MLC': {
    name: 'Qwen 2.5 0.5B',
    contextLength: 4096,
    sizeBytes: 285_200_000,
    size: '285MB',
    description: 'Tiny Qwen, great quality for size',
  },
  'Qwen3-0.6B-q4f16_1-MLC': {
    name: 'Qwen 3 0.6B',
    contextLength: 4096,
    sizeBytes: 350 * 1024 * 1024, // ~350MB
    size: '350MB',
    description: 'Qwen 3 0.6B, latest tiny model',
  },

  // === SMALL MODELS (500MB - 1GB) - Good balance ===
  'TinyLlama-1.1B-Chat-v1.0-q4f16_1-MLC': {
    name: 'TinyLlama 1.1B',
    contextLength: 2048,
    sizeBytes: 621_400_000,
    size: '621MB',
    description: 'TinyLlama 1.1B, fast and capable chat',
  },
  'Llama-3.2-1B-Instruct-q4f16_1-MLC': {
    name: 'Llama 3.2 1B',
    contextLength: 4096,
    sizeBytes: 712 * 1024 * 1024, // ~712MB
    size: '712MB',
    description: 'Llama 3.2 1B, great for simple tasks',
  },
  'Qwen2.5-1.5B-Instruct-q4f16_1-MLC': {
    name: 'Qwen 2.5 1.5B',
    contextLength: 4096,
    sizeBytes: 875_800_000,
    size: '876MB',
    description: 'Qwen 2.5 1.5B, multilingual',
  },
  'Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC': {
    name: 'Qwen 2.5 Coder 1.5B',
    contextLength: 4096,
    sizeBytes: 875_800_000,
    size: '876MB',
    description: 'Qwen 2.5 Coder 1.5B, code-specialized',
  },

  'Qwen3-1.7B-q4f16_1-MLC': {
    name: 'Qwen 3 1.7B',
    contextLength: 4096,
    sizeBytes: 979_700_000,
    size: '980MB',
    description: 'Qwen 3 1.7B, latest multilingual',
  },
  'SmolLM2-1.7B-Instruct-q4f16_1-MLC': {
    name: 'SmolLM2 1.7B',
    contextLength: 2048,
    sizeBytes: 965_100_000,
    size: '965MB',
    description: 'SmolLM 2 1.7B, best small model (requires shader-f16)',
  },

  // === MEDIUM MODELS (1GB - 2GB) - Better quality ===
  'gemma-2-2b-it-q4f16_1-MLC': {
    name: 'Gemma 2 2B',
    contextLength: 2048,
    sizeBytes: 1_492_900_000,
    size: '1.49GB',
    description: 'Google Gemma 2, instruction-tuned (requires shader-f16)',
  },
  'Qwen2.5-3B-Instruct-q4f16_1-MLC': {
    name: 'Qwen 2.5 3B',
    contextLength: 4096,
    sizeBytes: 1_743_600_000,
    size: '1.74GB',
    description: 'Qwen 2.5 3B, high quality',
  },
  'Qwen2.5-Coder-3B-Instruct-q4f16_1-MLC': {
    name: 'Qwen 2.5 Coder 3B',
    contextLength: 4096,
    sizeBytes: 1_743_600_000,
    size: '1.74GB',
    description: 'Qwen 2.5 Coder 3B, mid-range code model',
  },
  'Llama-3.2-3B-Instruct-q4f16_1-MLC': {
    name: 'Llama 3.2 3B',
    contextLength: 4096,
    sizeBytes: 1_816_800_000,
    size: '1.82GB',
    description: 'Llama 3.2 3B, excellent quality',
  },
  'Hermes-3-Llama-3.2-3B-q4f16_1-MLC': {
    name: 'Hermes 3 Llama 3.2 3B',
    contextLength: 4096,
    sizeBytes: 1_816_800_000,
    size: '1.82GB',
    description: 'Hermes Llama 3.2, enhanced chat',
  },
  'Ministral-3-3B-Instruct-2512-BF16-q4f16_1-MLC': {
    name: 'Ministral 3 3B',
    contextLength: 4096,
    sizeBytes: 1_946_200_000,
    size: '1.95GB',
    description: 'Mistral Ministral 3B, latest 3B architecture',
  },
  'Ministral-3-3B-Reasoning-2512-q4f16_1-MLC': {
    name: 'Ministral 3 3B Reasoning',
    contextLength: 4096,
    sizeBytes: 1_946_200_000,
    size: '1.95GB',
    description: 'Ministral 3B reasoning-tuned, strong logical tasks',
  },

  // === LARGE MODELS (> 2GB) - Best quality, requires dedicated GPU ===
  'Phi-3.5-mini-instruct-q4f16_1-MLC': {
    name: 'Phi 3.5 Mini',
    contextLength: 4096,
    sizeBytes: 2_152_300_000,
    size: '2.15GB',
    description: 'Microsoft Phi-3.5, excellent reasoning',
  },
  'Phi-3-mini-4k-instruct-q4f16_1-MLC': {
    name: 'Phi 3 Mini 4K',
    contextLength: 4096,
    sizeBytes: 2_152_300_000,
    size: '2.15GB',
    description: 'Microsoft Phi-3, reasoning and coding',
  },
  'Phi-3.5-vision-instruct-q4f16_1-MLC': {
    name: 'Phi 3.5 Vision',
    contextLength: 1024,
    sizeBytes: 2_771_500_000,
    size: '2.77GB',
    description: 'Microsoft Phi-3.5 Vision, multimodal (text + images)',
    vision: true,
  },
  'Qwen3-4B-q4f16_1-MLC': {
    name: 'Qwen 3 4B',
    contextLength: 4096,
    sizeBytes: 2_274_700_000,
    size: '2.27GB',
    description: 'Qwen 3 4B, best quality in medium range',
  },
  'Mistral-7B-Instruct-v0.3-q4f16_1-MLC': {
    name: 'Mistral 7B v0.3',
    contextLength: 4096,
    sizeBytes: 4_080_200_000,
    size: '4.08GB',
    description: 'Mistral 7B v0.3, strong general-purpose',
  },
  'Qwen2.5-7B-Instruct-q4f16_1-MLC': {
    name: 'Qwen 2.5 7B',
    contextLength: 4096,
    sizeBytes: 4_291_600_000,
    size: '4.29GB',
    description: 'Qwen 2.5 7B, excellent multilingual',
  },
  'Qwen2.5-Coder-7B-Instruct-q4f16_1-MLC': {
    name: 'Qwen 2.5 Coder 7B',
    contextLength: 4096,
    sizeBytes: 4_291_600_000,
    size: '4.29GB',
    description: 'Qwen 2.5 Coder 7B, best-in-class code model',
  },
  'DeepSeek-R1-Distill-Qwen-7B-q4f16_1-MLC': {
    name: 'DeepSeek R1 Distill Qwen 7B',
    contextLength: 4096,
    sizeBytes: 4_291_600_000,
    size: '4.29GB',
    description: 'DeepSeek R1, advanced reasoning',
  },
  'DeepSeek-R1-Distill-Llama-8B-q4f16_1-MLC': {
    name: 'DeepSeek R1 Distill Llama 8B',
    contextLength: 4096,
    sizeBytes: 4_526_800_000,
    size: '4.53GB',
    description: 'DeepSeek R1 Llama, best reasoning',
  },
  'Hermes-3-Llama-3.1-8B-q4f16_1-MLC': {
    name: 'Hermes 3 Llama 3.1 8B',
    contextLength: 4096,
    sizeBytes: 4_526_800_000,
    size: '4.53GB',
    description: 'Hermes 3 8B, DPO-optimized chat',
  },
  'Llama-3.1-8B-Instruct-q4f16_1-MLC': {
    name: 'Llama 3.1 8B',
    contextLength: 4096,
    sizeBytes: 4_526_800_000,
    size: '4.53GB',
    description: 'Llama 3.1 8B, strong general-purpose',
  },
  'Qwen3-8B-q4f16_1-MLC': {
    name: 'Qwen 3 8B',
    contextLength: 4096,
    sizeBytes: 4_619_500_000,
    size: '4.62GB',
    description: 'Qwen 3 8B, highest quality multilingual',
  },
  'gemma-2-9b-it-q4f16_1-MLC': {
    name: 'Gemma 2 9B',
    contextLength: 1024,
    sizeBytes: 5_221_500_000,
    size: '5.22GB',
    description: 'Google Gemma 2 9B, highest quality Google model',
  },
  'Qwen3.5-4B-q4f16_1-MLC': {
    name: 'Qwen 3.5 4B',
    contextLength: 32768,
    sizeBytes: 2_380_200_000,
    size: '2.38GB',
    description: 'Qwen 3.5 4B, latest high-quality multilingual generation, 32K context',
  },
  'Qwen3.5-9B-q4f16_1-MLC': {
    name: 'Qwen 3.5 9B',
    contextLength: 32768,
    sizeBytes: 5_051_100_000,
    size: '5.05GB',
    description:
      'Qwen 3.5 9B, highest-quality WebLLM preset, 32K context. Requires capable GPU and 8GB+ RAM.',
  },
} as const;

/** Size thresholds for model categories (in bytes) */
export const MODEL_SIZE_THRESHOLDS = {
  tiny: 500 * 1024 * 1024, // < 500MB
  small: 1024 * 1024 * 1024, // 500MB - 1GB
  medium: 2 * 1024 * 1024 * 1024, // 1GB - 2GB
  // large: > 2GB
} as const;

/** Get model category based on size */
export function getModelCategory(sizeBytes: number): 'tiny' | 'small' | 'medium' | 'large' {
  if (sizeBytes < MODEL_SIZE_THRESHOLDS.tiny) return 'tiny';
  if (sizeBytes < MODEL_SIZE_THRESHOLDS.small) return 'small';
  if (sizeBytes < MODEL_SIZE_THRESHOLDS.medium) return 'medium';
  return 'large';
}

export type WebLLMModelId = keyof typeof WEBLLM_MODELS;
