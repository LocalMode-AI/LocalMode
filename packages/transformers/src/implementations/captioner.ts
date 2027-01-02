/**
 * Transformers Image Captioning Model Implementation
 *
 * Implements ImageCaptionModel interface using Transformers.js (BLIP)
 *
 * @packageDocumentation
 */

import type { ImageCaptionModel, ImageInput, VisionUsage } from '@localmode/core';
import type { ModelSettings, TransformersDevice, ModelLoadProgress } from '../types.js';
import { toReadableImage } from '../image-input.js';
import { isFlorenceModel, loadFlorence } from '../florence.js';
import { encoderDecoderWeights } from '../quantized-options.js';
import { installResilientModelCache } from '../resilient-cache.js';
import { retryableLoad } from '../retryable-load.js';

/** Writes the caption of one image. */
type Captioner = (
  image: Awaited<ReturnType<typeof toReadableImage>>,
  maxLength?: number
) => Promise<string>;

/**
 * Image captioning model implementation using Transformers.js (BLIP, Florence-2)
 */
export class TransformersCaptionModel implements ImageCaptionModel {
  readonly modelId: string;
  readonly provider = 'transformers';

  private captioner: Captioner | null = null;
  private loadPromise: Promise<Captioner> | null = null;

  constructor(
    private baseModelId: string,
    private settings: {
      device?: TransformersDevice;
      revision?: string;
      quantized?: boolean;
      onProgress?: (progress: ModelLoadProgress) => void;
    } = {}
  ) {
    this.modelId = `transformers:${baseModelId}`;
  }

  private async loadCaptioner(): Promise<Captioner> {
    if (this.captioner) {
      return this.captioner;
    }

    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = retryableLoad(
      async () => (this.captioner = await this.createCaptioner()),
      () => {
        this.loadPromise = null;
      }
    );

    return this.loadPromise;
  }

  private async createCaptioner(): Promise<Captioner> {
    if (isFlorenceModel(this.baseModelId)) {
      const run = await loadFlorence(this.baseModelId, this.settings);
      return (image, maxLength) => run(image, '<MORE_DETAILED_CAPTION>', maxLength);
    }

    const { pipeline, env } = await import('@huggingface/transformers');

    // Suppress ONNX runtime warnings about node execution providers
    env.backends.onnx.logLevel = 'error';
    installResilientModelCache(env);

    const pipe = await pipeline('image-to-text', this.baseModelId, {
      device: this.settings.device ?? 'auto',
      ...encoderDecoderWeights(this.settings.quantized),
      revision: this.settings.revision ?? 'main',
      progress_callback: this.settings.onProgress,
    });
    return async (image, maxLength) => {
      const output = await pipe(image as string, maxLength ? { max_length: maxLength } : {});
      const [result] = [output].flat(2) as Array<{ generated_text: string }>;
      return result!.generated_text.trim();
    };
  }

  async doCaption(options: {
    images: ImageInput[];
    maxLength?: number;
    abortSignal?: AbortSignal;
    providerOptions?: Record<string, Record<string, unknown>>;
  }): Promise<{
    captions: string[];
    usage: VisionUsage;
  }> {
    const { images, maxLength, abortSignal } = options;
    const startTime = Date.now();

    abortSignal?.throwIfAborted();

    const caption = await this.loadCaptioner();

    abortSignal?.throwIfAborted();

    const captions: string[] = [];

    for (const image of images) {
      abortSignal?.throwIfAborted();

      captions.push(await caption(await toReadableImage(image), maxLength));
    }

    return {
      captions,
      usage: {
        durationMs: Date.now() - startTime,
      },
    };
  }
}

/**
 * Create an image captioning model using Transformers.js
 */
export function createCaptionModel(
  modelId: string,
  settings?: ModelSettings
): TransformersCaptionModel {
  return new TransformersCaptionModel(modelId, settings);
}
