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
 * `export()` returns documents as stored, i.e. with encrypted metadata.
 * Importing such an export keeps the values that decrypt with `key` and
 * encrypts plaintext ones, so `db.import(await db.export())` on the wrapped
 * database encrypts records that were stored in plaintext. A value encrypted
 * with another key rejects the whole import.
 *
 * @param options - Encryption options including the CryptoKey
 * @returns VectorDB middleware
 * @throws {ValidationError} If `encryptVectors: true` is passed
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
  } = options;

  if (encryptVectors) {
    throw new ValidationError(
      'encryptVectors is not supported: the vector index must read plaintext vectors to store and search them',
      'Omit encryptVectors (metadata is still encrypted). To protect vectors at rest, encrypt an exported snapshot with encryptVector() instead.'
    );
  }

  if (!encryptMetadata) return {};

  /** Encrypt one metadata value (strings as text, everything else as JSON). */
  const encryptValue = async (value: unknown): Promise<unknown> => {
    if (typeof value === 'string') {
      // String fields stay plaintext when text encryption is disabled.
      return encryptText ? encryptString(value, key) : value;
    }
    return encryptJSON(value, key);
  };

  const encryptFields = async (
    metadata: Record<string, unknown>
  ): Promise<Record<string, unknown>> => {
    const encrypted: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(metadata)) {
      encrypted[field] = excludeFields.includes(field) ? value : await encryptValue(value);
    }
    return encrypted;
  };

  const decryptFields = async (
    metadata: Record<string, unknown>
  ): Promise<Record<string, unknown>> => {
    const decrypted: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(metadata)) {
      if (excludeFields.includes(field) || !isEncryptedString(value)) {
        decrypted[field] = value;
        continue;
      }
      try {
        const text = await decryptString(value, key);
        // Try to parse as JSON for complex types
        try {
          decrypted[field] = JSON.parse(text);
        } catch {
          decrypted[field] = text;
        }
      } catch {
        // Decryption failed, keep original
        decrypted[field] = value;
      }
    }
    return decrypted;
  };

  return {
    beforeAdd: async (document: Document): Promise<Document> => ({
      id: document.id,
      vector: document.vector,
      metadata: document.metadata ? await encryptFields(document.metadata) : undefined,
    }),

    beforeUpdate: async (updates) =>
      updates.metadata ? { ...updates, metadata: await encryptFields(updates.metadata) } : updates,

    beforeImport: async (document) => {
      if (!document.metadata) return document;

      const metadata: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(document.metadata)) {
        if (excludeFields.includes(field)) {
          metadata[field] = value;
        } else if (isEncryptedString(value)) {
          // An export of an encrypted database carries ciphertext. AES-GCM
          // authenticates it, so a value that opens with this key is kept.
          try {
            await decryptString(value, key);
          } catch {
            throw new ValidationError(
              `Cannot import document "${document.id}": metadata field "${field}" is encrypted with a different key`,
              'Wrap the database with encryptionMiddleware() using the key the export was made with. Nothing was imported.'
            );
          }
          metadata[field] = value;
        } else {
          metadata[field] = await encryptValue(value);
        }
      }
      return { ...document, metadata };
    },

    afterGet: async (document: Document | undefined): Promise<Document | undefined> => {
      if (!document) return undefined;
      return {
        id: document.id,
        vector: document.vector,
        metadata: document.metadata ? await decryptFields(document.metadata) : undefined,
      };
    },

    afterSearch: (results) =>
      Promise.all(
        results.map(async (result) =>
          result.metadata ? { ...result, metadata: await decryptFields(result.metadata) } : result
        )
      ),
  };
}

// ============================================================================
// Encryption Helpers
// ============================================================================

/**
 * Encrypted string format (stored as JSON string).
 */
interface EncryptedString {
  __encrypted: true;
  ciphertext: string;
  iv: string;
}

/**
 * Check if a value is an encrypted string.
 */
function isEncryptedString(value: unknown): value is EncryptedString {
  return (
    typeof value === 'object' &&
    value !== null &&
    '__encrypted' in value &&
    (value as EncryptedString).__encrypted === true
  );
}

/**
 * Check if a value has the exact shape this middleware writes, so that other
 * middleware can leave ciphertext alone. It does not prove the value decrypts.
 */
export function isEncryptionEnvelope(value: unknown): boolean {
  if (!isEncryptedString(value) || Object.keys(value).length !== 3) return false;
  const base64 = /^[A-Za-z0-9+/]+={0,2}$/;
  return (
    typeof value.ciphertext === 'string' &&
    typeof value.iv === 'string' &&
    base64.test(value.ciphertext) &&
    base64.test(value.iv)
  );
}

/**
 * Encrypt a string using AES-GCM.
 */
async function encryptString(text: string, key: CryptoKey): Promise<EncryptedString> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);

  return {
    __encrypted: true,
    ciphertext: arrayBufferToBase64(ciphertext),
    iv: arrayBufferToBase64(iv.buffer),
  };
}

/**
 * Decrypt an encrypted string.
 */
async function decryptString(encrypted: EncryptedString, key: CryptoKey): Promise<string> {
  const ciphertext = base64ToArrayBuffer(encrypted.ciphertext);
  const iv = base64ToArrayBuffer(encrypted.iv);

  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(iv) }, key, ciphertext);

  const decoder = new TextDecoder();
  return decoder.decode(decrypted);
}

/**
 * Encrypt a JSON object.
 */
async function encryptJSON(data: unknown, key: CryptoKey): Promise<EncryptedString> {
  return encryptString(JSON.stringify(data), key);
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

