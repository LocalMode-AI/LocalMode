/**
 * Semantic Cache Context Key
 *
 * Reduces everything besides the prompt that can change an answer to one
 * string, so that two calls share a cache entry only when it is equal.
 *
 * @packageDocumentation
 */

import type { ChatMessage } from '../generation/types.js';
import type { SemanticCacheContext } from './types.js';

/** IDs for values that can only be compared by reference. */
const referenceIds = new WeakMap<object, number>();
let nextReferenceId = 1;

function referenceId(value: object): string {
  let id = referenceIds.get(value);
  if (id === undefined) {
    id = nextReferenceId++;
    referenceIds.set(value, id);
  }
  return `ref:${id}`;
}

/**
 * Serialize a value so that equal values give equal strings. Object keys are
 * sorted and undefined properties dropped. Functions and class instances are
 * compared by reference: two that may differ never serialize the same.
 */
function serialize(value: unknown, ancestors: object[] = []): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return String(value);
  }
  if (typeof value === 'function') return referenceId(value);
  if (ancestors.includes(value)) return `cycle:${ancestors.indexOf(value)}`;

  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return `${value.constructor.name}:${bytes.join()}`;
  }
  if (value instanceof ArrayBuffer) return `ArrayBuffer:${new Uint8Array(value).join()}`;
  if (value instanceof Date) return `Date:${value.getTime()}`;

  const path = [...ancestors, value];
  if (Array.isArray(value)) return `[${value.map((item) => serialize(item, path)).join()}]`;

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return referenceId(value);

  const fields = value as Record<string, unknown>;
  return `{${Object.keys(fields)
    .filter((key) => fields[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${serialize(fields[key], path)}`)
    .join()}}`;
}

/** Whether the last message is the prompt itself, repeated as a user turn. */
function endsWithPrompt(messages: ChatMessage[], prompt: string): boolean {
  const last = messages[messages.length - 1];
  if (last?.role !== 'user') return false;
  if (typeof last.content === 'string') return last.content === prompt;
  return last.content.length === 1 && last.content[0].type === 'text' && last.content[0].text === prompt;
}

/**
 * Compute the key of a context. Returns an empty string for an empty context.
 *
 * The key is a SHA-256 digest where the Web Crypto API is available, so system
 * prompts and messages are not written to the cache's storage. Elsewhere it is
 * the serialized context itself.
 */
export async function createContextKey(
  prompt: string,
  context: SemanticCacheContext = {}
): Promise<string> {
  const { messages = [], ...settings } = context;
  const promptInMessages = endsWithPrompt(messages, prompt);

  const parts: Record<string, unknown> = {
    ...settings,
    messages: promptInMessages ? messages.slice(0, -1) : messages,
    promptInMessages: promptInMessages || undefined,
  };
  for (const [name, part] of Object.entries(parts)) {
    if (part !== null && typeof part === 'object' && Object.keys(part).length === 0) {
      delete parts[name];
    }
  }

  const serialized = serialize(parts);
  if (serialized === '{}') return '';
  if (typeof crypto === 'undefined' || !crypto.subtle) return serialized;

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
