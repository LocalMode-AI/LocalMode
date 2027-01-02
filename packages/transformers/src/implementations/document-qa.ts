/**
 * Transformers Document QA Model Implementation
 *
 * Implements DocumentQAModel interface using Transformers.js (Donut, LayoutLM, etc.)
 *
 * @packageDocumentation
 */

import type {
  DocumentQAModel,
  TableQAModel,
  DocumentQAUsage,
  DocInput,
  TableData,
} from '@localmode/core';

// Alias for internal use
type DocumentInput = DocInput;
import type { ModelSettings, TransformersDevice, ModelLoadProgress } from '../types.js';
import { toReadableImage } from '../image-input.js';
import { isFlorenceModel, loadFlorence } from '../florence.js';
import { encoderDecoderWeights } from '../quantized-options.js';
import { installResilientModelCache } from '../resilient-cache.js';
import { retryableLoad } from '../retryable-load.js';

/** Answers one question about one document image. */
type DocumentReader = (
  document: Awaited<ReturnType<typeof toReadableImage>>,
  question: string
) => Promise<{ answer: string; score: number }>;

/**
 * Document QA model implementation using Transformers.js
 *
 * Implements both DocumentQAModel and TableQAModel interfaces.
 */
export class TransformersDocumentQAModel implements DocumentQAModel, TableQAModel {
  readonly modelId: string;
  readonly provider = 'transformers';

  private reader: DocumentReader | null = null;
  private loadPromise: Promise<DocumentReader> | null = null;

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

  private async loadReader(): Promise<DocumentReader> {
    if (this.reader) {
      return this.reader;
    }

    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = retryableLoad(
      async () => (this.reader = await this.createReader()),
      () => {
        this.loadPromise = null;
      }
    );

    return this.loadPromise;
  }

  private async createReader(): Promise<DocumentReader> {
    if (isFlorenceModel(this.baseModelId)) {
      const run = await loadFlorence(this.baseModelId, this.settings);
      return async (document, question) => {
        const answer = await run(document, `<DocVQA>${question}`);
        return { answer: answer || 'No answer found', score: answer ? 0.5 : 0 };
      };
    }

    const { pipeline, env } = await import('@huggingface/transformers');

    // Suppress ONNX runtime warnings about node execution providers
    env.backends.onnx.logLevel = 'error';
    installResilientModelCache(env);

    const pipe = await pipeline('document-question-answering', this.baseModelId, {
      device: this.settings.device ?? 'auto',
      ...encoderDecoderWeights(this.settings.quantized),
      revision: this.settings.revision ?? 'main',
      progress_callback: this.settings.onProgress,
    });
    return async (document, question) => {
      const output = await pipe(document as string, question);
      const [result] = [output].flat(2) as Array<{ answer?: string; score?: number }>;
      return { answer: String(result?.answer ?? ''), score: Number(result?.score ?? 0) };
    };
  }

  async doAskDocument(options: {
    document: DocumentInput;
    questions: string[];
    abortSignal?: AbortSignal;
    providerOptions?: Record<string, Record<string, unknown>>;
  }): Promise<{
    answers: Array<{ answer: string; score: number }>;
    usage: DocumentQAUsage;
  }> {
    const { document, questions, abortSignal } = options;
    const startTime = Date.now();

    abortSignal?.throwIfAborted();

    const ask = await this.loadReader();

    abortSignal?.throwIfAborted();

    const preparedDoc = await toReadableImage(document);

    const answers: Array<{ answer: string; score: number }> = [];

    for (const question of questions) {
      abortSignal?.throwIfAborted();

      answers.push(await ask(preparedDoc, question));
    }

    return {
      answers,
      usage: {
        durationMs: Date.now() - startTime,
      },
    };
  }

  async doAskTable(options: {
    table: TableData;
    questions: string[];
    abortSignal?: AbortSignal;
    providerOptions?: Record<string, Record<string, unknown>>;
  }): Promise<{
    answers: Array<{ answer: string; cells?: string[]; aggregator?: string; score: number }>;
    usage: DocumentQAUsage;
  }> {
    const { table, questions, abortSignal } = options;
    const startTime = Date.now();

    abortSignal?.throwIfAborted();

    // For table QA, we use the question-answering approach with table context
    // Transformers.js doesn't have a dedicated table-qa pipeline,
    // so we convert the table to text and use it as context

    // Convert table to text representation (currently unused, for future implementation)
    // const _tableContext = [table.headers.join(' | '), ...table.rows.map((row) => row.join(' | '))].join('\n');
    void table; // Acknowledge table parameter is received for future use

    // Use standard QA pipeline with table as context
    await this.loadReader();

    abortSignal?.throwIfAborted();

    // For table QA, we need to find a way to process it
    // This is a simplified implementation - real table QA would use TAPAS
    const answers: Array<{ answer: string; cells?: string[]; aggregator?: string; score: number }> = questions.map(() => ({
      answer: 'Table QA requires TAPAS model. Please use a dedicated table QA model.',
      score: 0.5,
    }));

    return {
      answers,
      usage: {
        durationMs: Date.now() - startTime,
      },
    };
  }
}

/**
 * Create a document QA model using Transformers.js
 */
export function createDocumentQAModel(
  modelId: string,
  settings?: ModelSettings
): TransformersDocumentQAModel {
  return new TransformersDocumentQAModel(modelId, settings);
}

