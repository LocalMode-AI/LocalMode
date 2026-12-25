/**
 * Encryption Middleware for VectorDB
 *
 * Provides encryption-at-rest for document metadata stored in VectorDB (vectors stay plaintext so the index can search them).
 *
 * @packageDocumentation
 */

import type { VectorDBMiddleware, EncryptionMiddlewareOptions } from '../middleware/types.js';
import type { Document } from '../types.js';
import { ValidationError } from '../errors/index.js';

// ============================================================================
// Encryption Middleware
// ============================================================================

/**
 * Create a VectorDB middleware that encrypts/decrypts documents.
 *
 * Uses AES-GCM encryption via the Web Crypto API. Metadata fields are
 * encrypted before they reach storage on every write path (`add`, `addMany`,
 * `update`, `import`, and the same calls on databases from `collection()`) and
 * decrypted on `get()` and in search results. Vectors stay in plaintext: the
 * index computes distances over them, so ciphertext vectors could be neither
 * stored (their length differs from the collection's dimensions) nor searched.
 *
 * Every value is bound to its document id and field. Reading a value that was
 * encrypted with another key, changed, or moved to another record or field
 * throws a `ValidationError`. Plaintext values, and values written before core
 * 2.9.0 (not bound to a record), are still read unless `strict` is set. Records
 * that were deleted, or put back to an earlier version, are not detected.
 *
 * Only plaintext fields can be filtered on: a filter that has to compare an
 * encrypted value throws.
 *
 * `export()` returns documents as stored, i.e. with encrypted metadata.
 * Importing such an export keeps the values that decrypt with `key` and
 * encrypts plaintext ones, so `db.import(await db.export())` on the wrapped
 * database encrypts records that were stored in plaintext and upgrades older
 * ciphertext. A value that does not decrypt rejects the whole import.
 *
 * @param options - Encryption options including the CryptoKey
 * @returns VectorDB middleware
 * @throws {ValidationError} If `encryptVectors: true` is passed, or when a stored value cannot be trusted
 *
 * @example
 * ```typescript
 * import {
 *   createVectorDB,
 *   wrapVectorDB,
 *   encryptionMiddleware,
 *   deriveEncryptionKey,
 * } from '@localmode/core';
 *
 * // Derive a key from the user's password. Persist `salt` (it is not secret)
 * // and pass it back on the next session to derive the same key.
 * const { key, salt } = await deriveEncryptionKey('user-password');
 *
 * // Wrap a database so metadata is encrypted at rest
 * const db = await createVectorDB({ name: 'encrypted-db', dimensions: 384 });
 * const encryptedDb = wrapVectorDB({
 *   db,
 *   middleware: [encryptionMiddleware({ key })],
 * });
 *
 * // Data is encrypted before storage, decrypted on retrieval
 * await encryptedDb.add({ id: '1', vector, metadata: { secret: 'data' } });
 * ```
 */
export function encryptionMiddleware(options: EncryptionMiddlewareOptions): VectorDBMiddleware {
  const {
    key,
    encryptVectors = false,
    encryptMetadata = true,
    encryptText = true,
    excludeFields = [],
    strict = false,
  } = options;

  if (encryptVectors) {
    throw new ValidationError(
      'encryptVectors is not supported: the vector index must read plaintext vectors to store and search them',
      'Omit encryptVectors (metadata is still encrypted). To protect vectors at rest, encrypt an exported snapshot with encryptVector() instead.'
    );
  }

  if (!encryptMetadata) return {};

  /** Encrypt one metadata value, bound to its document and field. */
  const encryptValue = async (value: unknown, id: string, field: string): Promise<unknown> => {
    if (typeof value === 'string') {
      // String fields stay plaintext when text encryption is disabled.
      return encryptText ? seal('text', value, key, id, field) : value;
    }
    const json = JSON.stringify(value);
    return json === undefined ? undefined : seal('json', json, key, id, field);
  };

  const encryptFields = async (
    metadata: Record<string, unknown>,
    id: string
  ): Promise<Record<string, unknown>> => {
    const encrypted: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(metadata)) {
      encrypted[field] = excludeFields.includes(field) ? value : await encryptValue(value, id, field);
    }
    return encrypted;
  };

  /** Read one stored value, or throw if it is not what this middleware wrote there. */
  const decryptValue = async (value: unknown, id: string, field: string): Promise<unknown> => {
    if (!isEncrypted(value)) {
      const expected = value === undefined || (typeof value === 'string' && !encryptText);
      if (strict && !expected) {
        throw new ValidationError(
          `Document "${id}": metadata field "${field}" is stored in plaintext`,
          'It was written without encryptionMiddleware(), or replaced. If you trust the stored data, encrypt it once: open the database without `strict` and run db.import(await db.export()).'
        );
      }
      return value;
    }
    if (strict && value.v === undefined) {
      throw new ValidationError(
        `Document "${id}": metadata field "${field}" is in the older format, which does not say which record it belongs to`,
        'If you trust the stored data, upgrade it once: open the database without `strict` and run db.import(await db.export()).'
      );
    }
    return open(value, key, id, field);
  };

  const decryptFields = async (
    metadata: Record<string, unknown>,
    id: string
  ): Promise<Record<string, unknown>> => {
    const decrypted: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(metadata)) {
      decrypted[field] = excludeFields.includes(field) ? value : await decryptValue(value, id, field);
    }
    return decrypted;
  };

  return {
    beforeAdd: async (document: Document): Promise<Document> => ({
      id: document.id,
      vector: document.vector,
      metadata: document.metadata ? await encryptFields(document.metadata, document.id) : undefined,
    }),

    beforeUpdate: async (updates, { id }) =>
      updates.metadata ? { ...updates, metadata: await encryptFields(updates.metadata, id) } : updates,

    beforeImport: async (document) => {
      if (!document.metadata) return document;

      const metadata: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(document.metadata)) {
        if (excludeFields.includes(field)) {
          metadata[field] = value;
        } else if (isEncrypted(value)) {
          // An export of an encrypted database carries ciphertext. Opening it
          // proves the key and the record; a current envelope is then kept as is.
          const plain = await open(value, key, document.id, field);
          metadata[field] = value.v === undefined ? await encryptValue(plain, document.id, field) : value;
        } else {
          metadata[field] = await encryptValue(value, document.id, field);
        }
      }
      return { ...document, metadata };
    },

    afterGet: async (document: Document | undefined): Promise<Document | undefined> => {
      if (!document) return undefined;
      return {
        id: document.id,
        vector: document.vector,
        metadata: document.metadata ? await decryptFields(document.metadata, document.id) : undefined,
      };
    },

    afterSearch: (results) =>
      Promise.all(
        results.map(async (result) =>
          result.metadata ? { ...result, metadata: await decryptFields(result.metadata, result.id) } : result
        )
      ),
  };
}

// ============================================================================
// Encryption Helpers
// ============================================================================

/**
 * How an encrypted metadata value is stored.
 */
interface EncryptedValue {
  __encrypted: true;
  /** Format version. Absent on values written before the record was authenticated. */
  v?: 2;
  /** Whether the plaintext is the string itself or the JSON of another value. */
  type?: 'text' | 'json';
  ciphertext: string;
  iv: string;
}

function isEncrypted(value: unknown): value is EncryptedValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    '__encrypted' in value &&
    (value as EncryptedValue).__encrypted === true
  );
}

/**
 * Check if a value has the exact shape this middleware writes, so that other
 * code can recognize ciphertext. It does not prove the value decrypts.
 */
export function isEncryptionEnvelope(value: unknown): boolean {
  if (!isEncrypted(value)) return false;
  const fields = Object.keys(value).length;
  const known =
    value.v === 2 ? fields === 5 && (value.type === 'text' || value.type === 'json') : fields === 3;
  const base64 = /^[A-Za-z0-9+/]+={0,2}$/;
  return (
    known &&
    typeof value.ciphertext === 'string' &&
    typeof value.iv === 'string' &&
    base64.test(value.ciphertext) &&
    base64.test(value.iv)
  );
}

/** What AES-GCM authenticates next to the ciphertext: its format and where it belongs. */
function boundTo(version: number, type: string | undefined, id: string, field: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(JSON.stringify(['localmode-metadata', version, type, id, field]));
}

async function seal(
  type: 'text' | 'json',
  text: string,
  key: CryptoKey,
  id: string,
  field: string
): Promise<EncryptedValue> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: boundTo(2, type, id, field) },
    key,
    new TextEncoder().encode(text)
  );
  return {
    __encrypted: true,
    v: 2,
    type,
    ciphertext: arrayBufferToBase64(ciphertext),
    iv: arrayBufferToBase64(iv.buffer),
  };
}

async function open(value: EncryptedValue, key: CryptoKey, id: string, field: string): Promise<unknown> {
  let text: string;
  try {
    const iv = new Uint8Array(base64ToArrayBuffer(value.iv));
    const additionalData = value.v === undefined ? undefined : boundTo(value.v, value.type, id, field);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, ...(additionalData ? { additionalData } : {}) },
      key,
      base64ToArrayBuffer(value.ciphertext)
    );
    text = new TextDecoder().decode(plaintext);
  } catch {
    throw new ValidationError(
      `Cannot decrypt document "${id}": metadata field "${field}" was encrypted with a different key, or was changed or moved after it was written`,
      'Use the key the data was written with: the same password and the same stored salt.'
    );
  }

  if (value.v !== undefined) return value.type === 'text' ? text : JSON.parse(text);

  // The older format did not record the type. Text that JSON would not write
  // back unchanged (a long number, "1.0") can only have been a string.
  try {
    const parsed: unknown = JSON.parse(text);
    return JSON.stringify(parsed) === text ? parsed : text;
  } catch {
    return text;
  }
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Convert ArrayBuffer to base64 string.
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Convert base64 string to ArrayBuffer.
 */
function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// ============================================================================
// Key Derivation
// ============================================================================

/**
 * Derive an AES-GCM encryption key from a password.
 *
 * @param password - The password to derive the key from
 * @param salt - Optional salt (will be generated if not provided)
 * @param iterations - PBKDF2 iterations (default: 100000)
 * @returns The derived CryptoKey and salt used
 *
 * @example
 * ```typescript
 * const { key, salt } = await deriveEncryptionKey('user-password');
 * // Store salt securely for later key derivation
 * localStorage.setItem('encryption-salt', salt);
 * ```
 */
export async function deriveEncryptionKey(
  password: string,
  salt?: string | Uint8Array,
  iterations: number = 100000
): Promise<{ key: CryptoKey; salt: string }> {
  const encoder = new TextEncoder();
  let saltBytes: Uint8Array;
  
  if (!salt) {
    saltBytes = crypto.getRandomValues(new Uint8Array(16));
  } else if (salt instanceof Uint8Array) {
    saltBytes = salt;
  } else {
    saltBytes = new Uint8Array(base64ToArrayBuffer(salt));
  }

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return {
    key,
    salt: arrayBufferToBase64(saltBytes.buffer as ArrayBuffer),
  };
}

/**
 * Alias for deriveEncryptionKey for backward compatibility.
 * 
 * @deprecated Use deriveEncryptionKey instead
 */
export const deriveKey = deriveEncryptionKey;

