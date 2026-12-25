/**
 * Metadata filtering logic.
 */

import type { TypedFilterQuery } from '../types.js';
import { ValidationError } from '../errors/index.js';
import { isEncryptionEnvelope } from '../security/encryption-middleware.js';

type Operator = (value: unknown, operand: unknown) => boolean;

const OPERATORS: Record<string, Operator> = {
  $eq: (value, operand) => isEqual(value, operand),
  $ne: (value, operand) => !isEqual(value, operand),
  $gt: (value, operand) => typeof value === 'number' && value > (operand as number),
  $gte: (value, operand) => typeof value === 'number' && value >= (operand as number),
  $lt: (value, operand) => typeof value === 'number' && value < (operand as number),
  $lte: (value, operand) => typeof value === 'number' && value <= (operand as number),
  $in: (value, operand) => isIn(value, operand as unknown[]),
  $nin: (value, operand) => !isIn(value, operand as unknown[]),
  $exists: (value, operand) => (value !== undefined) === Boolean(operand),
  $contains: (value, operand) => typeof value === 'string' && value.includes(operand as string),
  $startsWith: (value, operand) => typeof value === 'string' && value.startsWith(operand as string),
};

const LOGICAL = ['$and', '$or'];

/** Equal primitives, or objects with the same JSON. */
function isEqual(value: unknown, expected: unknown): boolean {
  if (typeof expected === 'object' && expected !== null) {
    return JSON.stringify(value) === JSON.stringify(expected);
  }
  return value === expected;
}

/** The value is in the list; for an array field, any of its elements is. */
function isIn(value: unknown, list: unknown[]): boolean {
  return list.includes(value) || (Array.isArray(value) && value.some((element) => list.includes(element)));
}

/** An object whose keys are operators, as opposed to a nested object to compare by value. */
function isOperatorObject(condition: unknown): condition is Record<string, unknown> {
  return (
    typeof condition === 'object' &&
    condition !== null &&
    !Array.isArray(condition) &&
    Object.keys(condition).some((key) => key.startsWith('$'))
  );
}

function isExistenceCheck(condition: unknown): boolean {
  return isOperatorObject(condition) && Object.keys(condition).every((operator) => operator === '$exists');
}

/**
 * Check that every part of a filter can be evaluated.
 *
 * A misspelled operator or an empty `$and`/`$or` must stop the operation: ignoring
 * it would widen the filter, and `deleteWhere()` would delete too much.
 *
 * @param filter - The filter to check.
 * @throws {ValidationError} If the filter has an unknown operator or a malformed operand.
 */
export function validateFilter(filter: object | undefined): void {
  for (const [key, condition] of Object.entries(filter ?? {})) {
    if (LOGICAL.includes(key)) {
      if (!Array.isArray(condition) || condition.length === 0) {
        throw new ValidationError(
          `Filter operator "${key}" needs a non-empty array of filters`,
          `Write { ${key}: [{ field: value }, { otherField: value }] }`
        );
      }
      condition.forEach(validateFilter);
    } else if (key.startsWith('$')) {
      throw new ValidationError(
        `Unknown filter operator "${key}"`,
        `At the top level of a filter, use a metadata field or one of: ${LOGICAL.join(', ')}`
      );
    } else if (isOperatorObject(condition)) {
      for (const [operator, operand] of Object.entries(condition)) {
        if (!Object.hasOwn(OPERATORS, operator)) {
          throw new ValidationError(
            `Unknown filter operator "${operator}" for field "${key}"`,
            `Use one of: ${Object.keys(OPERATORS).join(', ')}`
          );
        }
        if ((operator === '$in' || operator === '$nin') && !Array.isArray(operand)) {
          throw new ValidationError(
            `Filter operator "${operator}" for field "${key}" needs an array`,
            `Write { ${key}: { ${operator}: [value] } }`
          );
        }
      }
    }
  }
}

/**
 * Check if a document's metadata matches a filter query.
 *
 * Every field and every operator of a field must match, so
 * `{ year: { $gte: 2020, $lt: 2023 } }` is a range.
 *
 * @typeParam TMetadata - Shape of the metadata object.
 * @param metadata - The document's metadata.
 * @param filter - The filter; an empty one matches everything.
 * @returns `true` if the metadata matches.
 * @throws {ValidationError} If the filter has an unknown operator or a malformed operand, or compares an encrypted field.
 *
 * @example
 * ```ts
 * matchesFilter({ year: 2021 }, { year: { $gte: 2020, $lt: 2023 } }); // true
 * ```
 */
export function matchesFilter<TMetadata extends Record<string, unknown> = Record<string, unknown>>(
  metadata: Record<string, unknown> | undefined,
  filter: TypedFilterQuery<TMetadata>
): boolean {
  validateFilter(filter);
  return evaluate(metadata, filter);
}

function evaluate(metadata: Record<string, unknown> | undefined, filter: object | undefined): boolean {
  if (!filter || Object.keys(filter).length === 0) {
    return true;
  }

  if (!metadata) {
    return false;
  }

  return Object.entries(filter).every(([key, condition]) => {
    if (key === '$and') return (condition as object[]).every((part) => evaluate(metadata, part));
    if (key === '$or') return (condition as object[]).some((part) => evaluate(metadata, part));

    const value = metadata[key];
    if (isEncryptionEnvelope(value) && !isExistenceCheck(condition)) {
      // Ciphertext differs from every value, so `$ne` would match every record.
      throw new ValidationError(
        `Cannot filter on "${key}": the stored value is encrypted`,
        `Add "${key}" to excludeFields of encryptionMiddleware() to keep it filterable (in plaintext), or filter after reading.`
      );
    }
    if (!isOperatorObject(condition)) return isEqual(value, condition);
    return Object.entries(condition).every(([operator, operand]) => OPERATORS[operator](value, operand));
  });
}

/**
 * Apply a filter to an array of items.
 */
export function applyFilter<T extends { metadata?: Record<string, unknown> }>(
  items: T[],
  filter: TypedFilterQuery | undefined
): T[] {
  if (!filter || Object.keys(filter).length === 0) {
    return items;
  }

  return items.filter((item) => matchesFilter(item.metadata, filter));
}
