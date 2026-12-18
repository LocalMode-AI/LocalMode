/**
 * Validation Middleware
 *
 * Validate documents before they are written to VectorDB.
 *
 * @packageDocumentation
 */

import type { Document } from '../types.js';
import type { ImportedDocument, VectorDBMiddleware, ValidationMiddlewareOptions } from './types.js';

/**
 * Create validation middleware for VectorDB.
 *
 * Checks documents on `add()`, `addMany()`, `update()` (the changed fields) and
 * `import()`, and on the same calls of databases from `collection()`.
 *
 * @example
 * ```typescript
 * import { createVectorDB, wrapVectorDB, validationMiddleware } from '@localmode/core';
 *
 * const db = await createVectorDB({ name: 'my-db', dimensions: 384 });
 *
 * const validatedDb = wrapVectorDB({
 *   db,
 *   middleware: validationMiddleware({
 *     dimensions: 384,
 *     validateValues: true,
 *     maxTextLength: 100000,
 *   }),
 * });
 * ```
 */
export function validationMiddleware(options: ValidationMiddlewareOptions = {}): VectorDBMiddleware {
  const {
    dimensions,
    validateValues = true,
    validateMetadata = true,
    maxMetadataSize = 1024 * 1024, // 1MB
    maxTextLength = 100 * 1024, // 100KB
    customValidator,
  } = options;

  const validateFields = (doc: ImportedDocument): void => {
    // Validate ID
    if (!doc.id || typeof doc.id !== 'string') {
      throw new Error('Document must have a valid string ID');
    }

    // Validate vector dimensions
    if (dimensions !== undefined && doc.vector) {
      if (doc.vector.length !== dimensions) {
        throw new Error(
          `Vector dimension mismatch: expected ${dimensions}, got ${doc.vector.length}`
        );
      }
    }

    // Validate vector values (no NaN or Infinity)
    if (validateValues && doc.vector) {
      for (let i = 0; i < doc.vector.length; i++) {
        const value = doc.vector[i];
        if (!Number.isFinite(value)) {
          throw new Error(`Invalid vector value at index ${i}: ${value}`);
        }
      }
    }

    // Validate text length (if metadata contains __text field)
    const textContent = doc.metadata?.['__text'];
    if (typeof textContent === 'string' && textContent.length > maxTextLength) {
      throw new Error(
        `Text content exceeds maximum length: ${textContent.length} > ${maxTextLength}`
      );
    }

    // Validate metadata size
    if (validateMetadata && doc.metadata) {
      const metadataSize = new Blob([JSON.stringify(doc.metadata)]).size;
      if (metadataSize > maxMetadataSize) {
        throw new Error(
          `Metadata exceeds maximum size: ${metadataSize} > ${maxMetadataSize}`
        );
      }
    }
  };

  const runCustomValidator = (doc: Document): void => {
    if (customValidator) {
      const result = customValidator(doc);
      if (typeof result === 'string') {
        throw new Error(`Custom validation failed: ${result}`);
      }
      if (result === false) {
        throw new Error('Custom validation failed');
      }
    }
  };

  return {
    beforeAdd: async (doc: Document) => {
      validateFields(doc);
      runCustomValidator(doc);
      return doc;
    },

    beforeUpdate: async (updates, { id, getDocument }) => {
      validateFields({ id, ...updates });
      if (customValidator) {
        const stored = await getDocument();
        // update() itself rejects an unknown ID
        if (stored) {
          runCustomValidator({
            id,
            vector: updates.vector ?? stored.vector,
            metadata: updates.metadata ?? stored.metadata,
          });
        }
      }
      return updates;
    },

    beforeImport: async (doc) => {
      validateFields(doc);
      // import() skips documents without a vector
      if (doc.vector) {
        runCustomValidator({ ...doc, vector: doc.vector });
      }
      return doc;
    },
  };
}

/**
 * Alias for validationMiddleware.
 */
export const createValidationMiddleware = validationMiddleware;

