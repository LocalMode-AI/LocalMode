/**
 * Middleware Types
 *
 * Type definitions for model and VectorDB middleware systems.
 * Part of the production-essential extensibility system.
 *
 * @packageDocumentation
 */

import type { Document, SearchOptions, SearchResult } from '../types.js';

// ============================================================================
// VectorDB Middleware Types
// ============================================================================

/**
 * A document inside an `import()` payload. The vector is missing when the
 * export was made with `includeVectors: false`.
 */
export type ImportedDocument = Omit<Document, 'vector'> & { vector?: Float32Array };

/**
 * Context passed to `beforeUpdate`.
 */
export interface BeforeUpdateContext {
  /** ID of the document being updated */
  id: string;

  /**
   * Read the stored document as `get()` on the wrapped database returns it
   * (after `afterGet`), or `null` when there is none. Nothing is read unless
   * this is called.
   */
  getDocument: () => Promise<Document | null>;
}

/**
 * Middleware for VectorDB operations.
 *
 * A middleware that must see every write implements `beforeAdd`,
 * `beforeUpdate` and `beforeImport`: each hook covers only its own write path.
 * Hooks also run on databases returned by `collection()`.
 *
 * Allows intercepting and modifying VectorDB operations for:
 * - Encryption/decryption of vectors and metadata
 * - Audit logging
 * - Data transformation
 * - Access control
 * - Caching
 *
 * @example
 * ```typescript
 * import { wrapVectorDB, VectorDBMiddleware } from '@localmode/core';
 *
 * const loggingMiddleware: VectorDBMiddleware = {
 *   beforeAdd: async (doc) => {
 *     console.log('Adding:', doc.id);
 *     return doc;
 *   },
 *   afterSearch: async (results) => {
 *     console.log('Found:', results.length, 'results');
 *     return results;
 *   },
 * };
 *
 * const db = wrapVectorDB({ db: originalDb, middleware: loggingMiddleware });
 * ```
 */
export interface VectorDBMiddleware {
  /**
   * Transform document before adding to the database (`add`, `addMany`).
   * Return modified document or throw to reject. Does not run for `update()`
   * or `import()`; see `beforeUpdate` and `beforeImport`.
   */
  beforeAdd?: (document: Document) => Document | Promise<Document>;

  /**
   * Called after document is added to the database.
   */
  afterAdd?: (document: Document) => void | Promise<void>;

  /**
   * Wrap document retrieval. Call `doGet()` to read from the database (through
   * any inner middleware), or return a document without calling it to answer
   * from elsewhere. Runs before `afterGet`.
   */
  wrapGet?: (options: {
    doGet: () => Promise<Document | null>;
    id: string;
  }) => Promise<Document | null>;

  /**
   * Transform document after retrieval from the database.
   * Return modified document or undefined to filter out.
   */
  afterGet?: (document: Document | undefined) => Document | undefined | Promise<Document | undefined>;

  /**
   * Called before document deletion.
   * Return false to prevent deletion.
   */
  beforeDelete?: (id: string) => boolean | Promise<boolean>;

  /**
   * Called after document deletion.
   */
  afterDelete?: (id: string) => void | Promise<void>;

  /**
   * Transform search options before search execution.
   */
  beforeSearch?: (
    query: Float32Array,
    options: SearchOptions
  ) => { query: Float32Array; options: SearchOptions } | Promise<{ query: Float32Array; options: SearchOptions }>;

  /**
   * Wrap the search itself. Call `doSearch()` to run it (through any inner
   * middleware), or return results without calling it to answer from
   * elsewhere, e.g. a cache. Runs after `beforeSearch` and before `afterSearch`.
   */
  wrapSearch?: (options: {
    doSearch: () => Promise<SearchResult[]>;
    query: Float32Array;
    options: SearchOptions;
  }) => Promise<SearchResult[]>;

  /**
   * Transform search results after search execution.
   */
  afterSearch?: (results: SearchResult[]) => SearchResult[] | Promise<SearchResult[]>;

  /**
   * Transform the changed fields before `update()` writes them. Only the fields
   * passed to `update()` are present; `metadata` replaces the stored metadata as
   * a whole. Return modified updates or throw to reject.
   */
  beforeUpdate?: (
    updates: Partial<Omit<Document, 'id'>>,
    context: BeforeUpdateContext
  ) => Partial<Omit<Document, 'id'>> | Promise<Partial<Omit<Document, 'id'>>>;

  /**
   * Called after a document is updated.
   */
  afterUpdate?: (id: string) => void | Promise<void>;

  /**
   * Called after `deleteWhere()` with the number of documents it deleted.
   */
  afterDeleteWhere?: (deletedCount: number) => void | Promise<void>;

  /**
   * Transform each document of an `import()` payload, in every collection it
   * contains. Runs for the whole payload before anything is written (or, with
   * `mode: 'replace'`, cleared), so throwing leaves the database unchanged.
   *
   * `export()` returns documents as stored, so a payload can already carry this
   * middleware's own output: transform only what still needs it.
   */
  beforeImport?: (document: ImportedDocument) => ImportedDocument | Promise<ImportedDocument>;

  /**
   * Called after `import()` completes.
   */
  afterImport?: () => void | Promise<void>;

  /**
   * Called before database clear operation.
   * Return false to prevent clear.
   */
  beforeClear?: () => boolean | Promise<boolean>;

  /**
   * Called after database clear operation.
   */
  afterClear?: () => void | Promise<void>;

  /**
   * Return the middleware to use for the database `collection(name)` returns.
   * Without it, this same middleware object serves every collection. Implement
   * it when the middleware keeps state by document ID or by query (a cache, for
   * example), so that one collection is never answered from another.
   */
  forCollection?: (name: string) => VectorDBMiddleware;

  /**
   * Error handler for any wrapped operation (`add`, `addMany`, `get`, `update`,
   * `delete`, `deleteMany`, `deleteWhere`, `search`, `clear`, `import`).
   *
   * Return `true` to suppress the error: the operation then resolves with a
   * neutral value instead of rejecting (`get` → `null`, `search` → `[]`,
   * `deleteWhere` → `0`, every other operation → `undefined`). Return `false`
   * or nothing to let the original error propagate.
   */
  onError?: (error: Error, operation: string) => boolean | void | Promise<boolean | void>;
}

// ============================================================================
// Built-in Middleware Options Types
// ============================================================================

/**
 * Options for caching middleware.
 */
export interface CachingMiddlewareOptions {
  /** Maximum number of cached search results (default: 100) */
  maxSearchResults?: number;

  /** Cache TTL in milliseconds (default: 60000 = 1 minute) */
  ttlMs?: number;

  /**
   * Maximum number of cached documents returned by `get()`, each held with its
   * embedding vector (default: 1000). The least recently used entry is evicted
   * once the bound is exceeded.
   */
  maxEmbeddings?: number;

  /** Whether to cache search results (default: true) */
  cacheSearchResults?: boolean;

  /** Whether to cache document retrievals (default: true) */
  cacheDocuments?: boolean;
}

/**
 * Options for logging middleware.
 */
export interface LoggingMiddlewareOptions {
  /** Logger function (default: console.log) */
  logger?: (...args: unknown[]) => void;

  /** Log level (default: 'info') */
  level?: 'debug' | 'info' | 'warn' | 'error';

  /** Whether to log timing information (default: true) */
  timing?: boolean;

  /** Operations to log (default: all) */
  operations?: Array<'add' | 'get' | 'delete' | 'search' | 'clear'>;

  /** Custom formatter for log messages */
  formatter?: (operation: string, data: Record<string, unknown>) => string;
}

/**
 * Options for retry middleware.
 */
export interface RetryMiddlewareOptions {
  /** Maximum number of retries (default: 3) */
  maxRetries?: number;

  /** Initial delay in milliseconds (default: 100) */
  initialDelayMs?: number;

  /** Maximum delay in milliseconds (default: 5000) */
  maxDelayMs?: number;

  /** Backoff multiplier (default: 2) */
  backoffMultiplier?: number;

  /** Whether to use jitter (default: true) */
  jitter?: boolean;

  /** Error filter - return true to retry (default: retry all) */
  shouldRetry?: (error: Error, attempt: number) => boolean;
}

/**
 * Options for rate limiting middleware.
 */
export interface RateLimitMiddlewareOptions {
  /** Maximum requests per window (default: 100) */
  maxRequests?: number;

  /** Window size in milliseconds (default: 1000) */
  windowMs?: number;

  /** Whether to queue requests when limit is reached (default: false) */
  queue?: boolean;

  /** Maximum queue size (default: 1000) */
  maxQueueSize?: number;

  /** Callback when rate limit is reached */
  onRateLimit?: (waitMs: number) => void;
}

/**
 * Options for validation middleware.
 */
export interface ValidationMiddlewareOptions {
  /** Validate vector dimensions */
  dimensions?: number;

  /** Validate vector values (no NaN/Infinity) (default: true) */
  validateValues?: boolean;

  /** Validate metadata (default: true) */
  validateMetadata?: boolean;

  /** Maximum metadata size in bytes (default: 1MB) */
  maxMetadataSize?: number;

  /** Maximum text content length (default: 100KB) */
  maxTextLength?: number;

  /**
   * Custom validator function. Runs on `add()`, `addMany()`, `update()` (on the
   * stored document with the changes applied) and `import()`.
   */
  customValidator?: (document: Document) => boolean | string;
}

/**
 * Options for encryption middleware.
 */
export interface EncryptionMiddlewareOptions {
  /** Encryption key (CryptoKey) */
  key: CryptoKey;

  /**
   * Must be omitted or `false`. Vectors stay in plaintext because the index
   * computes distances over them; passing `true` throws a `ValidationError`.
   */
  encryptVectors?: boolean;

  /** Whether to encrypt metadata (default: true) */
  encryptMetadata?: boolean;

  /**
   * Whether to encrypt string metadata values (default: true). When `false`,
   * string fields are stored in plaintext (and stay filterable) while numbers,
   * booleans, and objects are still encrypted.
   */
  encryptText?: boolean;

  /** Fields to exclude from encryption */
  excludeFields?: string[];

  /**
   * Refuse to read values this middleware did not write for that record and
   * field: plaintext in a field that should be encrypted, and ciphertext from
   * before `@localmode/core` 2.9.0, which is not bound to its record
   * (default: false). Set it once everything stored is encrypted, so that
   * replacing a value with plaintext is noticed.
   */
  strict?: boolean;
}

/**
 * Options for PII redaction middleware.
 */
export interface PIIRedactionMiddlewareOptions {
  /** Redact email addresses (default: true) */
  emails?: boolean;

  /** Redact phone numbers (default: true) */
  phones?: boolean;

  /** Redact SSN patterns (default: true) */
  ssn?: boolean;

  /** Redact credit card numbers (default: true) */
  creditCards?: boolean;

  /** Redact IP addresses (default: false) */
  ipAddresses?: boolean;

  /** Custom patterns to redact */
  customPatterns?: Array<{ pattern: RegExp; replacement: string }>;

  /** Replacement text for redacted content (default: '[REDACTED]') */
  replacement?: string;
}

