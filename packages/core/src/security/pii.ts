/**
 * PII (Personally Identifiable Information) Redaction Utilities
 *
 * Provides utilities for detecting and redacting PII from text data
 * before embedding or storing in the vector database.
 *
 * @packageDocumentation
 */

import type { EmbeddingModelMiddleware } from '../embeddings/types.js';
import type { VectorDBMiddleware } from '../middleware/types.js';
import { isEncryptionEnvelope } from './encryption-middleware.js';

// ============================================================================
// Types
// ============================================================================

/**
 * Options for PII redaction.
 */
export interface PIIRedactionOptions {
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

  /** Redact dates (default: false) */
  dates?: boolean;

  /**
   * Custom patterns to redact. They are matched against the original text, like
   * the built-in ones. A pattern without the `g` flag redacts its first match.
   */
  customPatterns?: Array<{ pattern: RegExp; replacement: string }>;

  /** One replacement for every category (default: a tag per category, such as '[EMAIL_REDACTED]') */
  replacement?: string;

  /** Category-specific replacements */
  replacements?: {
    email?: string;
    phone?: string;
    ssn?: string;
    creditCard?: string;
    ipAddress?: string;
    date?: string;
  };
}

/**
 * Result of PII detection.
 */
export interface PIIDetectionResult {
  /** Whether any PII was detected */
  hasPII: boolean;

  /** Detected PII types and their positions in the original text, in order and without overlaps */
  detections: PIIDetection[];

  /** Redacted text (if applicable) */
  redactedText?: string;
}

/**
 * A single PII detection.
 */
export interface PIIDetection {
  /** Type of PII detected */
  type: PIIType;

  /** Start position in the text */
  start: number;

  /** End position in the text */
  end: number;

  /** Original matched text (masked for security) */
  maskedMatch: string;
}

/**
 * Types of PII that can be detected.
 */
export type PIIType = 'email' | 'phone' | 'ssn' | 'creditCard' | 'ipAddress' | 'date' | 'custom';

// ============================================================================
// PII Patterns
// ============================================================================

/**
 * Regular expression patterns for common PII types.
 *
 * Between digits, the usual hyphens and dashes (U+2010 to U+2015, U+2212) count
 * the same as `-`.
 */
export const PII_PATTERNS = {
  /**
   * Email address pattern, for letters of any alphabet.
   * Matches: user@domain.com, first.last@company.co.uk, joão@example.com
   *
   * It also consumes runs of the same characters without an `@`, which are not
   * addresses, so that a long text is scanned once and not again from every letter.
   */
  email:
    /[\p{L}\p{N}_][\p{L}\p{M}\p{N}\p{Cf}._%+'’&!#$*^~-]*(?:@[\p{L}\p{M}\p{N}\p{Cf}_-]+(?:\.[\p{L}\p{M}\p{N}\p{Cf}_-]+)*\.(?:xn--[a-z0-9-]*[a-z0-9]|\p{L}[\p{L}\p{M}\p{N}\p{Cf}]+))?/giu,

  /**
   * Phone number patterns: US numbers, and any number that starts with `+` and a country code.
   * Matches: 555-123-4567, (555) 123-4567, +1-555-123-4567, 5551234567, +44 20 7946 0958
   */
  phone:
    /\B\+1[-.\s\u2010-\u2015\u2212]?(?:(?:\([0-9]{3}\)|[0-9]{3})[-.\s\u2010-\u2015\u2212]?)?[0-9]{3}[-.\s\u2010-\u2015\u2212]?[0-9]{4}\b|\B\+[1-9](?:[-. ()\u00A0\u202F\u2010-\u2015\u2212]{0,2}[0-9]){7,14}|(?:\([0-9]{3}\)|\b[0-9]{3})[-.\s\u2010-\u2015\u2212]?[0-9]{3}[-.\s\u2010-\u2015\u2212]?[0-9]{4}\b|\b[0-9]{3}[-.\s\u2010-\u2015\u2212]?[0-9]{4}\b/g,

  /**
   * Social Security Number pattern.
   * Matches: 123-45-6789
   */
  ssn: /\b\d{3}[-\u2010-\u2015\u2212]\d{2}[-\u2010-\u2015\u2212]\d{4}\b/g,

  /**
   * Credit card number patterns with 16 digits.
   * Matches: 1234 5678 9012 3456, 1234-5678-9012-3456, 1234567890123456
   */
  creditCard: /\b(?:\d{4}[-\s\u2010-\u2015\u2212]?){3}\d{4}\b/g,

  /**
   * Card numbers of other lengths, by the prefixes of their networks: American
   * Express (15 digits), Diners Club (14) and 19-digit cards. Many order and
   * serial numbers have these lengths, so the check digit must be right too.
   * Matches: 3782 822463 10005, 3056-930902-5904
   */
  otherCreditCard:
    /\b(?:3[47]\d{2}[-\s\u2010-\u2015\u2212]?(?:\d{6}[-\s\u2010-\u2015\u2212]?\d{5}|\d{4}[-\s\u2010-\u2015\u2212]?\d{4}[-\s\u2010-\u2015\u2212]?\d{3})|3(?:0[0-5]|[689]\d)\d[-\s\u2010-\u2015\u2212]?\d{6}[-\s\u2010-\u2015\u2212]?\d{4}|[46]\d{3}(?:[-\s\u2010-\u2015\u2212]?\d{4}){3}[-\s\u2010-\u2015\u2212]?\d{3})\b/g,

  /**
   * IPv4 address pattern.
   * Matches: 192.168.1.1
   */
  ipAddress: /\b(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\b/g,

  /**
   * Common date patterns.
   * Matches: 01/15/2024, 2024-01-15, January 15, 2024
   */
  date: /\b(?:\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b/gi,
} as const;

/**
 * Default replacement strings for different PII types.
 */
export const DEFAULT_PII_REPLACEMENTS = {
  email: '[EMAIL_REDACTED]',
  phone: '[PHONE_REDACTED]',
  ssn: '[SSN_REDACTED]',
  creditCard: '[CARD_REDACTED]',
  ipAddress: '[IP_REDACTED]',
  date: '[DATE_REDACTED]',
  custom: '[REDACTED]',
} as const;

// ============================================================================
// Matching
// ============================================================================

/** One stretch of text to replace. */
interface PIIMatch {
  type: PIIType;
  start: number;
  end: number;
  replacement: string;
}

/** Luhn check: whether the last digit of a card number fits the others. */
function hasValidCheckDigit(cardNumber: string): boolean {
  const digits = cardNumber.replace(/\D/g, '');
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]);
    const doubled = digit * 2;
    sum += i % 2 === 0 ? digit : doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
}

/** What `String.prototype.replace()` puts in place of one match, including `$1` and `$<name>`. */
function expandReplacement(
  text: string,
  pattern: RegExp,
  start: number,
  end: number,
  replacement: string
): string {
  if (!replacement.includes('$')) return replacement;
  const here = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, '') + 'y');
  here.lastIndex = start;
  const replaced = text.replace(here, replacement);
  return replaced.slice(start, replaced.length - (text.length - end));
}

/**
 * Find all PII in the original text. Matches that overlap become one, labeled
 * like the longest of them, so that replacing it leaves nothing of either.
 */
function findPII(text: string, options: PIIRedactionOptions): PIIMatch[] {
  const {
    emails = true,
    phones = true,
    ssn = true,
    creditCards = true,
    ipAddresses = false,
    dates = false,
    customPatterns = [],
    replacement,
    replacements = {},
  } = options;

  const matches: PIIMatch[] = [];

  const collect = (
    pattern: RegExp,
    type: PIIType,
    replacementFor: (match: RegExpMatchArray, start: number) => string,
    accept: (match: string) => boolean = () => true
  ) => {
    // A copy, because a global pattern keeps its position between calls
    const own = new RegExp(pattern.source, pattern.flags);
    const first = own.global ? undefined : own.exec(text);
    for (const match of own.global ? text.matchAll(own) : first ? [first] : []) {
      if (match[0].length === 0 || !accept(match[0])) continue;
      const start = match.index ?? 0;
      matches.push({
        type,
        start,
        end: start + match[0].length,
        replacement: replacementFor(match, start),
      });
    }
  };

  const tag = (type: Exclude<PIIType, 'custom'>) => () =>
    replacement || (replacements[type] ?? DEFAULT_PII_REPLACEMENTS[type]);

  if (emails) {
    collect(PII_PATTERNS.email, 'email', tag('email'), (match) => match.includes('@'));
  }
  if (phones) collect(PII_PATTERNS.phone, 'phone', tag('phone'));
  if (ssn) collect(PII_PATTERNS.ssn, 'ssn', tag('ssn'));
  if (creditCards) {
    collect(PII_PATTERNS.creditCard, 'creditCard', tag('creditCard'));
    collect(PII_PATTERNS.otherCreditCard, 'creditCard', tag('creditCard'), hasValidCheckDigit);
  }
  if (ipAddresses) collect(PII_PATTERNS.ipAddress, 'ipAddress', tag('ipAddress'));
  if (dates) collect(PII_PATTERNS.date, 'date', tag('date'));
  for (const { pattern, replacement: custom } of customPatterns) {
    collect(pattern, 'custom', (match, start) =>
      expandReplacement(text, pattern, start, start + match[0].length, custom)
    );
  }

  matches.sort((a, b) => a.start - b.start || b.end - a.end);

  const merged: PIIMatch[] = [];
  let longest = 0;
  for (const match of matches) {
    const length = match.end - match.start;
    const last = merged[merged.length - 1];
    if (!last || match.start >= last.end) {
      merged.push({ ...match });
      longest = length;
      continue;
    }
    last.end = Math.max(last.end, match.end);
    if (length > longest) {
      last.type = match.type;
      last.replacement = match.replacement;
      longest = length;
    }
  }
  return merged;
}

// ============================================================================
// Core Functions
// ============================================================================

/**
 * Redact PII from text.
 *
 * Finds PII with a fixed form, by regular expressions: email addresses, US phone
 * numbers and numbers with `+` and a country code, US social security numbers
 * and card numbers. It does not find names or addresses, or values written in
 * an unusual way, so check the result before you share it.
 *
 * @param text - The text to redact PII from
 * @param options - Redaction options
 * @returns Redacted text
 *
 * @example
 * ```typescript
 * import { redactPII } from '@localmode/core';
 *
 * const text = 'Contact john@example.com or call 555-123-4567';
 * const redacted = redactPII(text);
 * // 'Contact [EMAIL_REDACTED] or call [PHONE_REDACTED]'
 *
 * // Custom replacement
 * const masked = redactPII(text, { replacement: '***' });
 * // 'Contact *** or call ***'
 * ```
 */
export function redactPII(text: string, options: PIIRedactionOptions = {}): string {
  let result = '';
  let position = 0;
  for (const { start, end, replacement } of findPII(text, options)) {
    result += text.slice(position, start) + replacement;
    position = end;
  }
  return result + text.slice(position);
}

/**
 * Detect PII in text without redacting.
 *
 * Reports exactly the stretches that `redactPII()` replaces with the same
 * options, e.g. to combine them with the entities of a NER model.
 *
 * @param text - The text to scan for PII
 * @param options - Detection options (same as redaction options)
 * @returns Detection result with positions and types of PII found
 *
 * @example
 * ```typescript
 * import { detectPII } from '@localmode/core';
 *
 * const result = detectPII('Email: john@example.com');
 * console.log(result.hasPII); // true
 * console.log(result.detections[0].type); // 'email'
 * ```
 */
export function detectPII(text: string, options: PIIRedactionOptions = {}): PIIDetectionResult {
  const detections = findPII(text, options).map(({ type, start, end }) => ({
    type,
    start,
    end,
    maskedMatch: maskPII(text.slice(start, end), type),
  }));

  return {
    hasPII: detections.length > 0,
    detections,
    redactedText: redactPII(text, options),
  };
}

/**
 * Mask a PII match for safe logging/display.
 * Shows first and last characters with masked middle.
 */
function maskPII(match: string, type: PIIType): string {
  if (match.length <= 4) {
    return '*'.repeat(match.length);
  }

  switch (type) {
    case 'email': {
      const atIndex = match.indexOf('@');
      if (atIndex > 2) {
        return match[0] + '*'.repeat(atIndex - 2) + match.slice(atIndex - 1);
      }
      return '*'.repeat(match.length);
    }
    case 'creditCard':
      // Show last 4 digits
      return '*'.repeat(match.length - 4) + match.slice(-4);
    case 'phone':
      // Show last 4 digits
      return '*'.repeat(match.length - 4) + match.slice(-4);
    case 'ssn':
      // Show last 4 digits
      return '***-**-' + match.slice(-4);
    default:
      // Generic masking
      return match[0] + '*'.repeat(match.length - 2) + match[match.length - 1];
  }
}

// ============================================================================
// Middleware Functions
// ============================================================================

/**
 * Create an embedding model middleware that redacts PII before embedding.
 *
 * @param options - PII redaction options
 * @returns Embedding model middleware
 *
 * @example
 * ```typescript
 * import { embed, wrapEmbeddingModel, piiRedactionMiddleware } from '@localmode/core';
 *
 * const safeModel = wrapEmbeddingModel({
 *   model: transformers.embedding('Xenova/bge-small-en-v1.5'),
 *   middleware: piiRedactionMiddleware({ emails: true, phones: true }),
 * });
 *
 * await embed({
 *   model: safeModel,
 *   value: 'Contact john@example.com at 555-123-4567',
 * });
 * // Embeds: 'Contact [EMAIL_REDACTED] at [PHONE_REDACTED]'
 * ```
 */
export function piiRedactionMiddleware(
  options: PIIRedactionOptions = {}
): EmbeddingModelMiddleware {
  return {
    transformParams: ({ values }) => {
      return {
        values: values.map((v) => (typeof v === 'string' ? redactPII(v, options) : v)),
      };
    },
  };
}

/**
 * Whether an imported metadata value can be ciphertext of `encryptionMiddleware()`:
 * its exact fields, a 12-byte IV, and at least the 16-byte authentication tag.
 * Digits inside base64 ciphertext can look like a phone number, and replacing
 * them would destroy the value.
 */
function isStoredCiphertext(value: unknown): boolean {
  if (!isEncryptionEnvelope(value)) return false;
  const { ciphertext, iv } = value as { ciphertext: string; iv: string };
  return iv.length === 16 && ciphertext.length >= 24 && ciphertext.length % 4 === 0;
}

/**
 * Redact every string inside a metadata value: arrays, objects, `Map`s and
 * `Set`s are copied with their strings redacted, at any depth. Object keys and
 * other values (numbers, dates, binary data) are returned unchanged.
 */
function redactValue(
  value: unknown,
  options: PIIRedactionOptions,
  seen: Map<object, unknown>
): unknown {
  if (typeof value === 'string') return redactPII(value, options);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);

  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) copy.push(redactValue(item, options, seen));
    return copy;
  }
  if (value instanceof Map) {
    const copy = new Map<unknown, unknown>();
    seen.set(value, copy);
    for (const [key, item] of value) copy.set(key, redactValue(item, options, seen));
    return copy;
  }
  if (value instanceof Set) {
    const copy = new Set<unknown>();
    seen.set(value, copy);
    for (const item of value) copy.add(redactValue(item, options, seen));
    return copy;
  }
  if (Object.prototype.toString.call(value) === '[object Object]') {
    const copy: Record<string, unknown> = {};
    seen.set(value, copy);
    for (const [key, item] of Object.entries(value)) copy[key] = redactValue(item, options, seen);
    return copy;
  }
  return value;
}

/**
 * Create a VectorDB middleware that redacts PII from document metadata before storage.
 *
 * Redacts every string in the metadata, including strings nested in objects
 * and arrays, on `add()`, `addMany()`, `update()` and `import()`, and on the
 * same calls of databases from `collection()`. Document IDs, object keys and
 * numbers are not changed, and neither is the vector: use
 * `piiRedactionMiddleware()` on the embedding model for that. Place it before
 * `encryptionMiddleware()`, because it cannot read encrypted values.
 *
 * `import()` keeps a metadata field that has the form of a value encrypted by
 * `encryptionMiddleware()`, because redacting ciphertext would destroy it. Only
 * the key can tell a real one from an imitation, so do not import files from
 * people you do not trust without `encryptionMiddleware()` behind this one: it
 * rejects a field that does not decrypt.
 *
 * @param options - PII redaction options
 * @returns VectorDB middleware
 *
 * @example
 * ```typescript
 * import { createVectorDB, wrapVectorDB, piiRedactionVectorDBMiddleware } from '@localmode/core';
 *
 * const db = await createVectorDB({ name: 'safe-db', dimensions: 384 });
 * const safeDb = wrapVectorDB({
 *   db,
 *   middleware: piiRedactionVectorDBMiddleware({ emails: true }),
 * });
 * ```
 */
export function piiRedactionVectorDBMiddleware(
  options: PIIRedactionOptions = {}
): VectorDBMiddleware {
  const redactMetadata = <T extends { metadata?: Record<string, unknown> }>(target: T): T =>
    target.metadata
      ? {
          ...target,
          metadata: redactValue(target.metadata, options, new Map()) as Record<string, unknown>,
        }
      : target;

  return {
    beforeAdd: (document) => redactMetadata(document),
    beforeUpdate: (updates) => redactMetadata(updates),
    beforeImport: (document) => {
      if (!document.metadata) return document;
      const seen = new Map<object, unknown>();
      return {
        ...document,
        metadata: Object.fromEntries(
          Object.entries(document.metadata).map(([field, value]) => [
            field,
            isStoredCiphertext(value) ? value : redactValue(value, options, seen),
          ])
        ),
      };
    },
  };
}

/**
 * Check if text contains any PII.
 *
 * @param text - Text to check
 * @param options - Detection options
 * @returns true if PII is detected
 *
 * @example
 * ```typescript
 * if (hasPII(userInput)) {
 *   console.warn('Input contains PII');
 * }
 * ```
 */
export function hasPII(text: string, options: PIIRedactionOptions = {}): boolean {
  return findPII(text, options).length > 0;
}

