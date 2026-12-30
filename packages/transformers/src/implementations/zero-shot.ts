/**
 * Transformers Zero-Shot Classification Model Implementation
 *
 * Implements ZeroShotClassificationModel interface using Transformers.js
 *
 * @packageDocumentation
 */

import type { ZeroShotClassificationModel, ClassificationUsage } from '@localmode/core';
import type { ModelSettings, TransformersDevice, ModelLoadProgress } from '../types.js';
import { installResilientModelCache } from '../resilient-cache.js';
import { retryableLoad } from '../retryable-load.js';

// Dynamic import types
type ZeroShotClassificationPipeline = Awaited<
  ReturnType<typeof import('@huggingface/transformers').pipeline<'zero-shot-classification'>>
>;

/** The sentence each candidate label is put into before it is compared with the text. */
const HYPOTHESIS_TEMPLATE = 'This example is {}.';

/** Tokenizer files without a real limit carry a placeholder near 1e30. */
const LARGEST_REAL_TOKEN_LIMIT = 1_000_000;

/**
 * The most tokens one sequence may hold: the tokenizer's declared limit, capped
 * by the model's position count when the config states one.
 */
function tokenLimit(pipe: ZeroShotClassificationPipeline): number | undefined {
  const declared = pipe.tokenizer.model_max_length;
  const positions = (pipe.model?.config as { max_position_embeddings?: unknown } | undefined)
    ?.max_position_embeddings;

  const limits: number[] = [];
  if (Number.isFinite(declared) && declared > 0 && declared <= LARGEST_REAL_TOKEN_LIMIT) {
    limits.push(declared);
  }
  if (typeof positions === 'number' && Number.isInteger(positions) && positions > 0) {
    limits.push(positions);
  }
  return limits.length > 0 ? Math.min(...limits) : undefined;
}

/**
 * Shorten `text` until it fits the model's token limit together with the
 * longest label sentence.
 *
 * The pipeline encodes text and label sentence as one sequence and truncates
 * that sequence at its end, so a text at the limit would push the label out and
 * every label would get the same score. A tokenizer that declares no real limit
 * does not truncate at all, and the model then fails on a sequence longer than
 * its positions; the model's position count is the limit in that case.
 */
function fitTextToModel(
  pipe: ZeroShotClassificationPipeline,
  text: string,
  candidateLabels: string[]
): string {
  const { tokenizer } = pipe;
  const limit = tokenLimit(pipe);
  if (limit === undefined) return text;

  const countTokens = (value: string, pair?: string): number =>
    tokenizer(value, { text_pair: pair ?? null, return_tensor: false }).input_ids.length;

  let longest = '';
  let longestTokens = -1;
  for (const label of candidateLabels) {
    const hypothesis = HYPOTHESIS_TEMPLATE.replace('{}', label);
    const tokens = countTokens(hypothesis);
    if (tokens > longestTokens) {
      longest = hypothesis;
      longestTokens = tokens;
    }
  }

  if (countTokens(text, longest) <= limit) return text;

  // Longest prefix known to fit; `high` is known not to
  let low = 0;
  let high = text.length;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (countTokens(text.slice(0, middle), longest) <= limit) low = middle;
    else high = middle;
  }

  // Do not split a surrogate pair
  const last = text.charCodeAt(low - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? low - 1 : low);
}

/**
 * Zero-shot classification model implementation using Transformers.js
 *
 * A text too long for the model is cut at its end, so only the beginning is
 * classified; the candidate labels are always kept whole.
 */
export class TransformersZeroShotModel implements ZeroShotClassificationModel {
  readonly modelId: string;
  readonly provider = 'transformers';

  private pipeline: ZeroShotClassificationPipeline | null = null;
  private loadPromise: Promise<ZeroShotClassificationPipeline> | null = null;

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

  private async loadPipeline(): Promise<ZeroShotClassificationPipeline> {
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

      const pipe = await pipeline('zero-shot-classification', this.baseModelId, {
        device: this.settings.device ?? 'auto',
        dtype: this.settings.quantized === true ? 'q8' : 'fp32',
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

  async doClassifyZeroShot(options: {
    texts: string[];
    candidateLabels: string[];
    multiLabel?: boolean;
    abortSignal?: AbortSignal;
    headers?: Record<string, string>;
    providerOptions?: Record<string, Record<string, unknown>>;
  }): Promise<{
    results: Array<{ labels: string[]; scores: number[] }>;
    usage: ClassificationUsage;
  }> {
    const { texts, candidateLabels, multiLabel, abortSignal } = options;
    const startTime = Date.now();

    abortSignal?.throwIfAborted();

    const pipe = await this.loadPipeline();

    abortSignal?.throwIfAborted();

    const results: Array<{ labels: string[]; scores: number[] }> = [];
    let totalTokens = 0;

    for (const text of texts) {
      abortSignal?.throwIfAborted();

      const output = await pipe(fitTextToModel(pipe, text, candidateLabels), candidateLabels, {
        hypothesis_template: HYPOTHESIS_TEMPLATE,
        multi_label: multiLabel ?? false,
      });

      // Output format: { sequence, labels: string[], scores: number[] }
      const result = output as { sequence: string; labels: string[]; scores: number[] };

      results.push({
        labels: result.labels,
        scores: result.scores,
      });

      totalTokens += Math.ceil(text.split(/\s+/).length * 1.3);
    }

    return {
      results,
      usage: {
        inputTokens: totalTokens,
        durationMs: Date.now() - startTime,
      },
    };
  }
}

/**
 * Create a zero-shot classification model using Transformers.js
 */
export function createZeroShotModel(
  modelId: string,
  settings?: ModelSettings
): TransformersZeroShotModel {
  return new TransformersZeroShotModel(modelId, settings);
}

