/**
 * Florence-2, one model for captions and for questions about documents
 *
 * @packageDocumentation
 */

import type { RawImage, Tensor } from '@huggingface/transformers';
import { installResilientModelCache } from './resilient-cache.js';
import { encoderDecoderWeights } from './quantized-options.js';
import type { ModelSettings } from './types.js';

/** Longest answer, in tokens, when the caller sets no limit. */
const DEFAULT_MAX_NEW_TOKENS = 256;

/** Runs one Florence-2 task, such as `<CAPTION>`, and returns the text it writes. */
export type FlorenceRunner = (
  image: string | Blob | RawImage,
  prompt: string,
  maxNewTokens?: number
) => Promise<string>;

/**
 * Detect if a model ID refers to a Florence-2 model.
 *
 * @param modelId - Model ID on Hugging Face
 */
export function isFlorenceModel(modelId: string): boolean {
  return modelId.toLowerCase().includes('florence');
}

/**
 * Load a Florence-2 model.
 *
 * Transformers.js has the model and its processor but no pipeline for them, so this
 * calls both directly.
 *
 * @param modelId - Model ID on Hugging Face
 * @param settings - Model settings
 * @returns A function that runs one task on one image
 */
export async function loadFlorence(
  modelId: string,
  settings: ModelSettings
): Promise<FlorenceRunner> {
  const { AutoProcessor, Florence2ForConditionalGeneration, RawImage, env } = await import(
    '@huggingface/transformers'
  );
  env.backends.onnx.logLevel = 'error';
  installResilientModelCache(env);

  const source = {
    revision: settings.revision ?? 'main',
    progress_callback: settings.onProgress,
  };
  const [processor, model] = await Promise.all([
    AutoProcessor.from_pretrained(modelId, source),
    Florence2ForConditionalGeneration.from_pretrained(modelId, {
      device: settings.device ?? 'auto',
      ...encoderDecoderWeights(settings.quantized),
      ...source,
    }),
  ]);

  return async (image, prompt, maxNewTokens = DEFAULT_MAX_NEW_TOKENS) => {
    const inputs = await processor(await RawImage.read(image), prompt);
    const output = await model.generate({ ...inputs, max_new_tokens: maxNewTokens });
    const [text] = processor.batch_decode(output as Tensor, { skip_special_tokens: true });
    return text.trim();
  };
}
