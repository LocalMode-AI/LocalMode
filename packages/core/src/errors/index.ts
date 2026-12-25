/**
 * Error Classes
 *
 * Comprehensive error classes with helpful hints for debugging.
 *
 * @packageDocumentation
 */

// Re-export formatting utilities
export {
  formatErrorForUser,
  formatErrorForConsole,
  formatErrorAsHTML,
  logError,
  type FormattedError,
} from './format.js';

// ============================================================================
// Base Error
// ============================================================================

/**
 * Base error class for all @localmode errors.
 *
 * Provides structured error information with:
 * - Error code for programmatic handling
 * - User-actionable hint for resolution
 * - Additional context for debugging
 * - Original cause error
 */
export class LocalModeError extends Error {
  /** Error code for programmatic handling */
  readonly code: string;

  /** User-actionable hint to resolve the error */
  readonly hint?: string;

  /** Additional context for debugging */
  readonly context?: Record<string, unknown>;

  /** Original error that caused this one */
  readonly cause?: Error;

  constructor(
    message: string,
    code: string,
    options?: {
      hint?: string;
      context?: Record<string, unknown>;
      cause?: Error;
    }
  ) {
    super(message, { cause: options?.cause });
    this.name = 'LocalModeError';
    this.code = code;
    this.hint = options?.hint;
    this.context = options?.context;
    this.cause = options?.cause;
  }

  /** Format error for console output */
  toString(): string {
    let msg = `[${this.code}] ${this.message}`;
    if (this.hint) {
      msg += `\n\n💡 Hint: ${this.hint}`;
    }
    return msg;
  }

  /** Convert to JSON-serializable object */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      hint: this.hint,
      context: this.context,
      cause: this.cause?.message,
    };
  }
}

// ============================================================================
// Configuration Errors
// ============================================================================

/**
 * Error for invalid configuration.
 */
export class ConfigError extends LocalModeError {
  constructor(message: string, hint?: string) {
    super(message, 'CONFIG_ERROR', { hint });
    this.name = 'ConfigError';
  }
}

// ============================================================================
// Validation Errors
// ============================================================================

/**
 * Error for validation failures.
 */
export class ValidationError extends LocalModeError {
  constructor(message: string, hint?: string) {
    super(message, 'VALIDATION_ERROR', { hint });
    this.name = 'ValidationError';
  }
}

/**
 * Decide whether a failed operation is worth retrying.
 *
 * Returns `false` for a {@link ValidationError} (the same input fails the same way)
 * and for any error carrying `retryable: false` — the marker a provider sets on an
 * error that a retry cannot fix, such as a browser API that is missing, a model that
 * must first be downloaded from a user activation, or a refused permission. Every
 * other value is treated as transient and returns `true`.
 *
 * Core functions with a retry loop (for example `detectLanguage()`) rethrow a
 * non-retryable error at once instead of waiting through their backoff.
 *
 * @param error - The thrown value
 * @returns `true` if a retry may succeed, `false` otherwise
 *
 * @example
 * ```ts
 * import { isRetryableError } from '@localmode/core';
 *
 * const err = Object.assign(new Error('download required'), { retryable: false });
 * isRetryableError(err); // false
 * ```
 *
 * @see detectLanguage
 */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof ValidationError) return false;
  if (
    typeof error === 'object' &&
    error !== null &&
    (error as { retryable?: unknown }).retryable === false
  ) {
    return false;
  }
  return true;
}

/**
 * Error for vector dimension mismatches.
 */
export class DimensionMismatchError extends ValidationError {
  readonly expected: number;
  readonly received: number;

  constructor(expected: number, received: number) {
    super(
      `Vector dimension mismatch: expected ${expected}, got ${received}`,
      `Ensure all vectors have ${expected} dimensions. Check that you're using the same embedding model.`
    );
    this.name = 'DimensionMismatchError';
    this.expected = expected;
    this.received = received;
  }
}

/**
 * Error for invalid options.
 */
export class InvalidOptionsError extends ValidationError {
  readonly option: string;

  constructor(option: string, received: unknown, expected: string) {
    super(
      `Invalid option '${option}': expected ${expected}, got ${typeof received}`,
      `Check the API documentation for correct option types.`
    );
    this.name = 'InvalidOptionsError';
    this.option = option;
  }
}

// ============================================================================
// Embedding Errors
// ============================================================================

/**
 * Base error for embedding operations.
 */
export class EmbeddingError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'EMBEDDING_ERROR', options);
    this.name = 'EmbeddingError';
  }
}

/**
 * Error when a model is not found.
 */
export class ModelNotFoundError extends EmbeddingError {
  readonly modelId: string;

  constructor(modelId: string) {
    super(`Embedding model not found: ${modelId}`, {
      hint: `Check that the model ID is correct. Popular models include:
• Snowflake/snowflake-arctic-embed-xs (384 dimensions, ~23MB)
• Xenova/bge-small-en-v1.5 (384 dimensions, ~33MB)
• Xenova/bge-base-en-v1.5 (768 dimensions, ~110MB)

See https://huggingface.co/models?library=transformers.js for available models.`,
    });
    this.name = 'ModelNotFoundError';
    this.modelId = modelId;
  }
}

/**
 * Error when model fails to load.
 */
export class ModelLoadError extends EmbeddingError {
  readonly modelId: string;

  constructor(modelId: string, cause?: Error) {
    super(`Failed to load model: ${modelId}`, {
      hint: `Model loading failed. Try:
1. Check your network connection (first load downloads the model)
2. Ensure sufficient storage space for model cache
3. Try a smaller model: Xenova/bge-small-en-v1.5
4. Check browser console for detailed error messages`,
      cause,
    });
    this.name = 'ModelLoadError';
    this.modelId = modelId;
  }
}

/**
 * Error for embedding dimension issues.
 */
export class EmbeddingDimensionError extends EmbeddingError {
  readonly expected: number;
  readonly received: number;

  constructor(expected: number, received: number, modelId?: string) {
    super(`Embedding dimension mismatch: expected ${expected}, got ${received}`, {
      hint: modelId
        ? `Model '${modelId}' produces ${received}-dimensional embeddings, but database expects ${expected}. Either use a different model or create a new database with the correct dimensions.`
        : `Ensure your embedding model outputs ${expected}-dimensional vectors.`,
    });
    this.name = 'EmbeddingDimensionError';
    this.expected = expected;
    this.received = received;
  }
}

// ============================================================================
// Model Errors
// ============================================================================

/**
 * Base error for model operations.
 */
export class ModelError extends LocalModeError {
  readonly modelId?: string;

  constructor(message: string, options?: { modelId?: string; hint?: string; cause?: Error }) {
    super(message, 'MODEL_ERROR', options);
    this.name = 'ModelError';
    this.modelId = options?.modelId;
  }
}

/**
 * Error when model inference fails.
 */
export class InferenceError extends ModelError {
  constructor(message: string, options?: { modelId?: string; hint?: string; cause?: Error }) {
    super(message, { ...options, hint: options?.hint ?? 'Check input data and model compatibility.' });
    this.name = 'InferenceError';
  }
}

// ============================================================================
// Storage Errors
// ============================================================================

/**
 * Base error for storage operations.
 */
export class StorageError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'STORAGE_ERROR', options);
    this.name = 'StorageError';
  }
}

/**
 * Error when storage quota is exceeded.
 */
export class QuotaExceededError extends StorageError {
  readonly usedBytes?: number;
  readonly quotaBytes?: number;

  constructor(options?: { usedBytes?: number; quotaBytes?: number }) {
    super('Storage quota exceeded', {
      hint: `Your browser storage is full. Try:
1. Clear old data: await db.cleanup({ maxAge: '30d' })
2. Request persistent storage: await navigator.storage.persist()
3. Export and delete old collections
4. Use smaller models to reduce cache size`,
    });
    this.name = 'QuotaExceededError';
    this.usedBytes = options?.usedBytes;
    this.quotaBytes = options?.quotaBytes;
  }
}

/**
 * Error when IndexedDB access is blocked.
 */
export class IndexedDBBlockedError extends StorageError {
  constructor() {
    super('IndexedDB access is blocked', {
      hint: `IndexedDB may be blocked because:
• You're in Safari/Firefox Private Browsing mode
• IndexedDB is disabled in browser settings
• Another tab has an outdated version open (refresh all tabs)

Solution: Use in-memory storage for private browsing:
  createVectorDB({ storage: new MemoryStorage() })`,
    });
    this.name = 'IndexedDBBlockedError';
  }
}

/**
 * Error when a document is not found.
 */
export class DocumentNotFoundError extends StorageError {
  readonly documentId: string;

  constructor(documentId: string) {
    super(`Document not found: ${documentId}`, {
      hint: 'Check that the document ID is correct and the document exists in the database.',
    });
    this.name = 'DocumentNotFoundError';
    this.documentId = documentId;
  }
}

/**
 * Error for migration failures.
 */
export class MigrationError extends StorageError {
  readonly fromVersion: number;
  readonly toVersion: number;

  constructor(fromVersion: number, toVersion: number, cause?: Error) {
    super(`Migration failed from version ${fromVersion} to ${toVersion}`, {
      hint: 'Database migration failed. You may need to export data and recreate the database.',
      cause,
    });
    this.name = 'MigrationError';
    this.fromVersion = fromVersion;
    this.toVersion = toVersion;
  }
}

// ============================================================================
// Middleware Errors
// ============================================================================

/**
 * Error in middleware execution.
 */
export class MiddlewareError extends LocalModeError {
  readonly middlewareName?: string;

  constructor(message: string, options?: { middlewareName?: string; hint?: string; cause?: Error }) {
    super(message, 'MIDDLEWARE_ERROR', options);
    this.name = 'MiddlewareError';
    this.middlewareName = options?.middlewareName;
  }
}

// ============================================================================
// Loader Errors
// ============================================================================

/**
 * Error in document loading.
 */
export class LoaderError extends LocalModeError {
  readonly source?: string;

  constructor(message: string, options?: { source?: string; hint?: string; cause?: Error }) {
    super(message, 'LOADER_ERROR', options);
    this.name = 'LoaderError';
    this.source = options?.source;
  }
}

// ============================================================================
// Filter Errors
// ============================================================================

/**
 * Error in filter evaluation.
 */
export class FilterError extends LocalModeError {
  readonly operator?: string;

  constructor(message: string, options?: { operator?: string; hint?: string }) {
    super(message, 'FILTER_ERROR', options);
    this.name = 'FilterError';
    this.operator = options?.operator;
  }
}

// ============================================================================
// Sync Errors
// ============================================================================

/**
 * Error in synchronization.
 */
export class SyncError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'SYNC_ERROR', options);
    this.name = 'SyncError';
  }
}

/**
 * Error when a lock cannot be acquired.
 */
export class LockError extends SyncError {
  readonly lockName: string;

  constructor(lockName: string) {
    super(`Failed to acquire lock: ${lockName}`, {
      hint: 'Another tab or process may be holding this lock. Try again later.',
    });
    this.name = 'LockError';
    this.lockName = lockName;
  }
}

// ============================================================================
// Audio/Vision Errors
// ============================================================================

/**
 * Error in audio processing.
 */
export class AudioError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'AUDIO_ERROR', options);
    this.name = 'AudioError';
  }
}

/**
 * Error when microphone capture / `getUserMedia` is unavailable.
 *
 * Thrown by {@link createLiveTranscriber} when running in an insecure
 * context (no `getUserMedia`), when the browser blocks microphone access,
 * or when the active `MediaStream` track ends unexpectedly mid-session.
 *
 * The error code is `'media-not-supported'`.
 */
export class MediaNotSupportedError extends AudioError {
  constructor(message?: string, options?: { hint?: string; cause?: Error }) {
    super(message ?? 'Microphone capture is not supported in this environment', {
      hint:
        options?.hint ??
        'Live transcription requires `navigator.mediaDevices.getUserMedia`. Serve the page over HTTPS (or `localhost`), and ensure the user has granted microphone permission.',
      cause: options?.cause,
    });
    this.name = 'MediaNotSupportedError';
    (this as { code: string }).code = 'media-not-supported';
  }
}

/**
 * Error in vision/image processing.
 */
export class VisionError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'VISION_ERROR', options);
    this.name = 'VisionError';
  }
}

// ============================================================================
// Extended Domain Errors
// ============================================================================

/**
 * Error in text generation.
 */
export class GenerationError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'GENERATION_ERROR', options);
    this.name = 'GenerationError';
  }
}

/**
 * Error in semantic cache operations.
 *
 * Extends {@link GenerationError} since the semantic cache
 * is used to cache language model generation results.
 *
 * @example
 * ```ts
 * try {
 *   await cache.lookup({ prompt: 'test', modelId: 'model' });
 * } catch (error) {
 *   if (error instanceof SemanticCacheError) {
 *     console.log(error.code); // 'CACHE_DESTROYED' | 'CACHE_LOOKUP_FAILED' | 'CACHE_STORE_FAILED'
 *   }
 * }
 * ```
 */
export class SemanticCacheError extends GenerationError {
  constructor(
    message: string,
    code: 'CACHE_DESTROYED' | 'CACHE_LOOKUP_FAILED' | 'CACHE_STORE_FAILED',
    options?: { hint?: string; cause?: Error }
  ) {
    super(message, options);
    this.name = 'SemanticCacheError';
    // Override the code set by GenerationError
    (this as { code: string }).code = code;
  }
}

/**
 * Error when context length is exceeded.
 */
export class ContextLengthExceededError extends GenerationError {
  readonly maxLength: number;
  readonly actualLength: number;

  constructor(maxLength: number, actualLength: number) {
    super(`Context length exceeded: ${actualLength} tokens (max: ${maxLength})`, {
      hint: `Your prompt is too long. Try:
1. Shorten your prompt or system prompt
2. Use a model with longer context (e.g., Llama-3.2)
3. Summarize or chunk your input text`,
    });
    this.name = 'ContextLengthExceededError';
    this.maxLength = maxLength;
    this.actualLength = actualLength;
  }
}

/**
 * Error in structured output generation (schema validation failures).
 */
export class StructuredOutputError extends GenerationError {
  /** Number of attempts made before failure */
  readonly attempts: number;

  constructor(
    message: string,
    options?: { hint?: string; cause?: Error; attempts?: number }
  ) {
    super(message, { hint: options?.hint, cause: options?.cause });
    this.name = 'StructuredOutputError';
    this.attempts = options?.attempts ?? 0;
  }
}

/**
 * Error in translation.
 */
export class TranslationError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'TRANSLATION_ERROR', options);
    this.name = 'TranslationError';
  }
}

/**
 * Error when a language is not supported.
 */
export class UnsupportedLanguageError extends TranslationError {
  readonly language: string;
  readonly supportedLanguages?: string[];

  constructor(language: string, supportedLanguages?: string[]) {
    const hint = supportedLanguages
      ? `Supported languages: ${supportedLanguages.slice(0, 10).join(', ')}${supportedLanguages.length > 10 ? '...' : ''}`
      : 'Check the model documentation for supported language pairs.';
    super(`Language not supported: ${language}`, { hint });
    this.name = 'UnsupportedLanguageError';
    this.language = language;
    this.supportedLanguages = supportedLanguages;
  }
}

/**
 * Error in summarization.
 */
export class SummarizationError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'SUMMARIZATION_ERROR', options);
    this.name = 'SummarizationError';
  }
}

/**
 * Error in fill-mask operations.
 */
export class FillMaskError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'FILL_MASK_ERROR', options);
    this.name = 'FillMaskError';
  }
}

/**
 * Error when mask token is missing.
 */
export class MissingMaskTokenError extends FillMaskError {
  readonly expectedToken: string;

  constructor(expectedToken: string) {
    super(`No mask token found in input. Expected: ${expectedToken}`, {
      hint: `Add the mask token to your text where you want predictions. Example: "The capital of France is ${expectedToken}."`,
    });
    this.name = 'MissingMaskTokenError';
    this.expectedToken = expectedToken;
  }
}

/**
 * Error in question answering.
 */
export class QuestionAnsweringError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'QUESTION_ANSWERING_ERROR', options);
    this.name = 'QuestionAnsweringError';
  }
}

/**
 * Error in OCR.
 */
export class OCRError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'OCR_ERROR', options);
    this.name = 'OCRError';
  }
}

/**
 * Error when image format is unsupported.
 */
export class ImageFormatError extends VisionError {
  readonly format?: string;

  constructor(format?: string) {
    super(`Unsupported image format${format ? `: ${format}` : ''}`, {
      hint: 'Supported formats: JPEG, PNG, WebP, GIF. Ensure the image is not corrupted.',
    });
    this.name = 'ImageFormatError';
    this.format = format;
  }
}

/**
 * Error in document QA.
 */
export class DocumentQAError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'DOCUMENT_QA_ERROR', options);
    this.name = 'DocumentQAError';
  }
}

/**
 * Error in table QA.
 */
export class TableQAError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, 'TABLE_QA_ERROR', options);
    this.name = 'TableQAError';
  }
}

/**
 * Error when table format is invalid.
 */
export class InvalidTableFormatError extends TableQAError {
  constructor(reason: string) {
    super(`Invalid table format: ${reason}`, {
      hint: 'Table must have headers and rows arrays. Example: { headers: ["Name", "Age"], rows: [["John", "30"]] }',
    });
    this.name = 'InvalidTableFormatError';
  }
}

/**
 * Error in image segmentation.
 */
export class SegmentationError extends VisionError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, options);
    this.name = 'SegmentationError';
  }
}

/**
 * Error in object detection.
 */
export class ObjectDetectionError extends VisionError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, options);
    this.name = 'ObjectDetectionError';
  }
}

/**
 * Error in image upscaling.
 */
export class ImageUpscaleError extends VisionError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, options);
    this.name = 'ImageUpscaleError';
  }
}

/**
 * Error in text-to-speech synthesis.
 */
export class SpeechSynthesisError extends AudioError {
  constructor(message: string, options?: { hint?: string; cause?: Error }) {
    super(message, options);
    this.name = 'SpeechSynthesisError';
  }
}

// ============================================================================
// Multimodal Embedding Errors
// ============================================================================

/**
 * Error in multimodal embedding operations (e.g., CLIP text+image embeddings).
 */
export class MultimodalEmbeddingError extends EmbeddingError {
  readonly modality?: string;

  constructor(message: string, options?: { modality?: string; hint?: string; cause?: Error }) {
    super(message, {
      hint: options?.hint ?? 'Check that the model supports the requested modality and that the input is valid.',
      cause: options?.cause,
    });
    this.name = 'MultimodalEmbeddingError';
    this.modality = options?.modality;
  }
}

/**
 * Error when a modality is not supported by the model.
 */
export class UnsupportedModalityError extends MultimodalEmbeddingError {
  readonly supportedModalities: string[];

  constructor(modality: string, supportedModalities: string[]) {
    super(`Modality "${modality}" is not supported by this model`, {
      modality,
      hint: `This model supports: ${supportedModalities.join(', ')}. Use a model that supports "${modality}" embeddings.`,
    });
    this.name = 'UnsupportedModalityError';
    this.supportedModalities = supportedModalities;
  }
}

// ============================================================================
// Network Errors
// ============================================================================

/**
 * Error in network operations.
 */
export class NetworkError extends LocalModeError {
  readonly url?: string;
  readonly status?: number;

  constructor(message: string, options?: { url?: string; status?: number; hint?: string; cause?: Error }) {
    super(message, 'NETWORK_ERROR', options);
    this.name = 'NetworkError';
    this.url = options?.url;
    this.status = options?.status;
  }
}

/**
 * Error when offline and network is required.
 */
export class OfflineError extends NetworkError {
  constructor(operation: string) {
    super(`Cannot ${operation}: offline`, {
      hint: 'This operation requires network access. Check your connection and try again.',
    });
    this.name = 'OfflineError';
  }
}

// ============================================================================
// Capability Errors
// ============================================================================

/**
 * Error when a required feature is not supported.
 */
export class FeatureNotSupportedError extends LocalModeError {
  readonly feature: string;

  constructor(feature: string, hint?: string) {
    super(`Feature not supported: ${feature}`, 'FEATURE_NOT_SUPPORTED', {
      hint: hint ?? `This browser does not support ${feature}. Try using a modern browser like Chrome or Firefox.`,
    });
    this.name = 'FeatureNotSupportedError';
    this.feature = feature;
  }
}

/**
 * Error when trying to use a feature in wrong environment.
 */
export class EnvironmentError extends LocalModeError {
  constructor(message: string, hint?: string) {
    super(message, 'ENVIRONMENT_ERROR', { hint });
    this.name = 'EnvironmentError';
  }
}

/**
 * Error that occurs during pipeline execution.
 * Wraps the original error with step context (name and index).
 */
export class PipelineError extends LocalModeError {
  constructor(
    message: string,
    options: { stepName: string; stepIndex: number; cause?: Error }
  ) {
    super(message, 'PIPELINE_ERROR', {
      hint: `Pipeline failed at step "${options.stepName}" (index ${options.stepIndex}). Check the cause for details.`,
      context: { stepName: options.stepName, stepIndex: options.stepIndex },
      cause: options.cause,
    });
    this.name = 'PipelineError';
  }
}

// ============================================================================
// Model Cache Errors
// ============================================================================

/**
 * Error class for model cache operations.
 *
 * Codes:
 * - `MODEL_CACHE_QUOTA_EXCEEDED` — Storage full, eviction failed to free enough space
 * - `MODEL_CACHE_DOWNLOAD_FAILED` — Fetch error after all retries exhausted
 * - `MODEL_CACHE_CHUNK_CORRUPTED` — Reassembled data size doesn't match expected total
 * - `MODEL_CACHE_INDEXEDDB_BLOCKED` — IndexedDB unavailable (Safari Private Browsing)
 */
export class ModelCacheError extends LocalModeError {
  constructor(
    message: string,
    code:
      | 'MODEL_CACHE_QUOTA_EXCEEDED'
      | 'MODEL_CACHE_DOWNLOAD_FAILED'
      | 'MODEL_CACHE_CHUNK_CORRUPTED'
      | 'MODEL_CACHE_INDEXEDDB_BLOCKED',
    options?: { hint?: string; context?: Record<string, unknown>; cause?: Error }
  ) {
    const defaultHints: Record<string, string> = {
      MODEL_CACHE_QUOTA_EXCEEDED:
        'Storage is full. Try evicting unused models with loader.evict(modelId) or increase maxCacheSize.',
      MODEL_CACHE_DOWNLOAD_FAILED:
        'Model download failed after retries. Check your network connection and try again.',
      MODEL_CACHE_CHUNK_CORRUPTED:
        'Cached model data is corrupted. Evict the model with loader.evict(modelId) and re-download.',
      MODEL_CACHE_INDEXEDDB_BLOCKED:
        'IndexedDB is unavailable (Safari Private Browsing?). Model caching is disabled; downloads will not be persisted.',
    };

    super(message, code, {
      hint: options?.hint ?? defaultHints[code],
      context: options?.context,
      cause: options?.cause,
    });
    this.name = 'ModelCacheError';
  }
}

// ============================================================================
// Privacy Errors
// ============================================================================

/**
 * Error when the differential privacy budget is exhausted.
 *
 * Thrown when the cumulative epsilon consumed exceeds the configured
 * maximum and the exhaustion policy is set to 'block'.
 */
export class PrivacyBudgetExhaustedError extends LocalModeError {
  /** Maximum epsilon allowed */
  readonly maxEpsilon: number;

  /** Current cumulative epsilon consumed */
  readonly consumedEpsilon: number;

  constructor(maxEpsilon: number, consumedEpsilon: number) {
    super(
      `Privacy budget exhausted: consumed ${consumedEpsilon.toFixed(2)} of ${maxEpsilon.toFixed(2)} epsilon`,
      'PRIVACY_BUDGET_EXHAUSTED',
      {
        hint: `Your differential privacy budget has been fully consumed. Options:
1. Reset the budget: budget.reset()
2. Increase maxEpsilon (reduces overall privacy guarantees)
3. Use fewer queries or batch operations to consume less budget
4. Switch to 'warn' exhaustion policy to continue with degraded privacy`,
        context: { maxEpsilon, consumedEpsilon },
      }
    );
    this.name = 'PrivacyBudgetExhaustedError';
    this.maxEpsilon = maxEpsilon;
    this.consumedEpsilon = consumedEpsilon;
  }
}

// ============================================================================
// Import/Export Errors
// ============================================================================

/**
 * Base error for import/export operations.
 */
export class ImportExportError extends LocalModeError {
  constructor(message: string, options?: { hint?: string; context?: Record<string, unknown>; cause?: Error }) {
    super(message, 'IMPORT_EXPORT_ERROR', options);
    this.name = 'ImportExportError';
  }
}

/**
 * Error for malformed input during parsing.
 *
 * Includes context about the format being parsed and optionally
 * the line number where parsing failed (for JSONL and CSV).
 */
export class ParseError extends ImportExportError {
  constructor(message: string, options?: { hint?: string; context?: Record<string, unknown>; cause?: Error }) {
    super(message, {
      hint: options?.hint ?? 'Check that the input matches the expected format (Pinecone JSON, ChromaDB JSON, CSV, or JSONL).',
      context: options?.context,
      cause: options?.cause,
    });
    this.name = 'ParseError';
    (this as { code: string }).code = 'PARSE_ERROR';
  }
}

/**
 * Error when imported vector dimensions do not match the target VectorDB.
 *
 * Includes the expected and actual dimensions, and optionally the record ID
 * of the first mismatched record.
 */
export class DimensionMismatchOnImportError extends ImportExportError {
  /** Expected dimensions (target VectorDB) */
  readonly expected: number;
  /** Actual dimensions (imported vector) */
  readonly actual: number;
  /** ID of the first mismatched record */
  readonly recordId?: string;

  constructor(expected: number, actual: number, recordId?: string) {
    super(
      `Vector dimension mismatch on import: expected ${expected}, got ${actual}${recordId ? ` (record "${recordId}")` : ''}`,
      {
        hint: `The imported vectors have ${actual} dimensions but the target VectorDB expects ${expected}. Either use a VectorDB with ${actual} dimensions, re-embed with a model that produces ${expected}-dimensional vectors, or use skipDimensionCheck to bypass this validation.`,
        context: { expected, actual, recordId },
      }
    );
    this.name = 'DimensionMismatchOnImportError';
    (this as { code: string }).code = 'DIMENSION_MISMATCH_ON_IMPORT';
    this.expected = expected;
    this.actual = actual;
    this.recordId = recordId;
  }
}

// ============================================================================
// Agent Errors
// ============================================================================

// ============================================================================
// Audit Log Errors
// ============================================================================

/**
 * Audit log error code values.
 *
 * - `duplicate_id` — `append()` called with an `id` that already exists in the chain.
 * - `non_monotonic_timestamp` — explicit `timestamp` is strictly less than the tail's.
 * - `chain_broken` — generic chain integrity failure (used by `verifyChain()`).
 * - `signature_mismatch` — a signature failed to verify against the configured key.
 * - `unsupported_signature_algorithm` — the supplied `CryptoKey` is neither HMAC-SHA-256 nor Ed25519.
 * - `unusable_key` — half of an Ed25519 pair was asked to do the other half's work (sign with the public key, verify with the private one).
 * - `crypto_unsupported` — Web Crypto (`crypto.subtle`) is not available in the runtime.
 * - `decryption_failed` — `list()` could not decrypt a payload (wrong AES-GCM key or corrupted ciphertext).
 * - `aborted` — operation was cancelled via `AbortSignal`.
 * - `storage_error` — underlying storage adapter threw during read/write.
 */
export type AuditLogErrorCode =
  | 'duplicate_id'
  | 'non_monotonic_timestamp'
  | 'chain_broken'
  | 'signature_mismatch'
  | 'unsupported_signature_algorithm'
  | 'unusable_key'
  | 'crypto_unsupported'
  | 'decryption_failed'
  | 'aborted'
  | 'storage_error';

/**
 * Error class for audit log operations.
 *
 * @example
 * ```ts
 * try {
 *   await log.append('event', {}, { id: 'fixed' });
 *   await log.append('event', {}, { id: 'fixed' }); // throws
 * } catch (error) {
 *   if (error instanceof AuditLogError && error.code === 'duplicate_id') {
 *     // handle idempotency
 *   }
 * }
 * ```
 */
export class AuditLogError extends LocalModeError {
  constructor(
    message: string,
    code: AuditLogErrorCode,
    options?: { hint?: string; context?: Record<string, unknown>; cause?: Error }
  ) {
    const defaultHints: Record<AuditLogErrorCode, string> = {
      duplicate_id:
        'Each audit entry must have a unique id. Use a fresh id, or omit the id option to auto-generate one.',
      non_monotonic_timestamp:
        'Audit entry timestamps must be monotonically non-decreasing. Either omit the timestamp (it will be clamped automatically) or pass a timestamp >= tail.timestamp.',
      chain_broken:
        'The audit chain is broken. Inspect VerifyResult.brokenAt and reason for diagnostics.',
      signature_mismatch:
        'The signature does not verify under the supplied key. Check that the verification key matches the key used to sign the chain.',
      unsupported_signature_algorithm:
        'Supported signature algorithms are HMAC-SHA-256 (default) and Ed25519. Pass a CryptoKey of one of those types.',
      unusable_key:
        'Pass the whole Ed25519 key pair as signatureKey. The public key alone can verify a chain; the private key alone can only sign entries.',
      crypto_unsupported:
        'Web Crypto API (crypto.subtle) is required for the audit log. This typically means the runtime is not a modern browser or Node 18+.',
      decryption_failed:
        'Could not decrypt an audit entry payload. Verify that the encryption CryptoKey matches the one used for writes.',
      aborted: 'The audit log operation was aborted via AbortSignal.',
      storage_error:
        'The underlying storage adapter rejected an operation. Check the cause for details.',
    };

    super(message, code, {
      hint: options?.hint ?? defaultHints[code],
      context: options?.context,
      cause: options?.cause,
    });
    this.name = 'AuditLogError';
  }
}

/**
 * Error in agent execution.
 *
 * Thrown when the agent encounters an unrecoverable error (not a tool
 * execution error, which becomes an observation). Includes all steps
 * completed before the error for debugging.
 *
 * @example
 * ```ts
 * try {
 *   await runAgent({ model, tools, prompt: 'Research X' });
 * } catch (error) {
 *   if (error instanceof AgentError) {
 *     console.log('Steps completed:', error.steps.length);
 *     console.log(error.hint);
 *   }
 * }
 * ```
 */
export class AgentError extends LocalModeError {
  /** All steps completed before the error */
  readonly steps: Array<{
    index: number;
    type: 'tool_call' | 'finish';
    toolName?: string;
    toolArgs?: Record<string, unknown>;
    observation?: string;
    result?: string;
    durationMs: number;
  }>;

  constructor(
    message: string,
    options?: {
      steps?: Array<{
        index: number;
        type: 'tool_call' | 'finish';
        toolName?: string;
        toolArgs?: Record<string, unknown>;
        observation?: string;
        result?: string;
        durationMs: number;
      }>;
      hint?: string;
      cause?: Error;
    }
  ) {
    super(message, 'AGENT_ERROR', {
      hint: options?.hint ?? 'Try a more capable model or simplify the tool definitions.',
      cause: options?.cause,
    });
    this.name = 'AgentError';
    this.steps = options?.steps ?? [];
  }
}

