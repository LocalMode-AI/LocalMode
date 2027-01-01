/**
 * Transformers Summarization Model Implementation
 *
 * Implements SummarizationModel interface using Transformers.js (BART, T5, etc.)
 *
 * @packageDocumentation
 */

import type {
  SummarizationModel,
  SummarizationUsage,
} from '@localmode/core';
import type { ModelSettings, TransformersDevice, ModelLoadProgress } from '../types.js';
import { encoderDecoderWeights } from '../quantized-options.js';
import { installResilientModelCache } from '../resilient-cache.js';
import { retryableLoad } from '../retryable-load.js';

// Dynamic import types
type SummarizationPipeline = Awaited<
  ReturnType<typeof import('@huggingface/transformers').pipeline<'summarization'>>
>;

/**
 * Summarization model implementation using Transformers.js
 */
export class TransformersSummarizationModel implements SummarizationModel {
  readonly modelId: string;
  readonly provider = 'transformers';

  private pipeline: SummarizationPipeline | null = null;
  private loadPromise: Promise<SummarizationPipeline> | null = null;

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

  private async loadPipeline(): Promise<SummarizationPipeline> {
    if (this.pipeline) {
      return this.pipeline;
    }

    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = retryableLoad(async () => {
      const { pipeline, env } = await import('@huggingface/transformers');

      // Suppress ONNX runtime warnings about node execution providers
      env.backends.onnx.logLevel = 'error';
      installResilientModelCache(env);

      const pipe = await pipeline('summarization', this.baseModelId, {
        device: this.settings.device ?? 'auto',
        ...encoderDecoderWeights(this.settings.quantized),
        revision: this.settings.revision ?? 'main',
        progress_callback: this.settings.onProgress,
      });

      this.pipeline = pipe;
      return pipe;
    }, () => {
      this.loadPromise = null;
    });

    return this.loadPromise;
  }

  async doSummarize(options: {
    texts: string[];
    maxLength?: number;
    minLength?: number;
    mode?: 'extractive' | 'abstractive';
    abortSignal?: AbortSignal;
    providerOptions?: Record<string, Record<string, unknown>>;
  }): Promise<{
    summaries: string[];
    usage: SummarizationUsage;
  }> {
    const { texts, maxLength, minLength, abortSignal } = options;
    const startTime = Date.now();

    abortSignal?.throwIfAborted();

    const pipe = await this.loadPipeline();

    abortSignal?.throwIfAborted();

    const pipelineOptions: Record<string, unknown> = {};
    if (maxLength !== undefined) {
      pipelineOptions.max_length = maxLength;
    }
    if (minLength !== undefined) {
      pipelineOptions.min_length = minLength;
    }

    const summaries: string[] = [];
    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    for (const text of texts) {
      abortSignal?.throwIfAborted();

      // Summarization pipeline returns { summary_text: string }
      const output = await pipe(text, pipelineOptions as unknown as Parameters<typeof pipe>[1]);

      let summaryText: string;
      if (Array.isArray(output)) {
        summaryText = (output[0] as { summary_text: string }).summary_text;
      } else {
        summaryText = (output as { summary_text: string }).summary_text;
      }

      summaries.push(summaryText);
      totalInputTokens += text.split(/\s+/).length;
      totalOutputTokens += summaryText.split(/\s+/).length;
    }

    return {
      summaries,
      usage: {
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        durationMs: Date.now() - startTime,
      },
    };
  }
}

/**
 * Create a summarization model using Transformers.js
 */
export function createSummarizationModel(
  modelId: string,
  settings?: ModelSettings
): TransformersSummarizationModel {
  return new TransformersSummarizationModel(modelId, settings);
}

