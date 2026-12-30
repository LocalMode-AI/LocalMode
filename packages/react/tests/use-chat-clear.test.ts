/**
 * @file use-chat-clear.test.ts
 * @description Clearing chats: nothing that was deleted may be written back.
 *
 * BOUNDARY NOTE: jsdom ships no IndexedDB. fake-indexeddb (a spec-conformant
 * in-memory engine, installed with @localmode/core) stands in for the browser's
 * database, and the assertions read its raw records rather than the hook's
 * state. BroadcastChannel is the platform's own.
 */

import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createMockLanguageModel } from '@localmode/core';
import type { LanguageModel, StreamChunk } from '@localmode/core';
import { clearSavedChats, useChat } from '../src/index.js';

const requireFromCore = createRequire(
  createRequire(import.meta.url).resolve('../../core/package.json')
);
const { IDBFactory, IDBKeyRange } = requireFromCore('fake-indexeddb') as {
  IDBFactory: new () => IDBFactory;
  IDBKeyRange: typeof globalThis.IDBKeyRange;
};

const PREFIX = 'app:messages:';
const KEY_A = `${PREFIX}model-a`;
const KEY_B = `${PREFIX}model-b`;

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function settle(ms = 50) {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

/** Every record of the chat store, read straight from the database. */
async function readRecords(): Promise<Record<string, unknown>> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('localmode-react', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('chat');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const records: Record<string, unknown> = {};
      const cursor = db.transaction('chat', 'readonly').objectStore('chat').openCursor();
      cursor.onerror = () => reject(cursor.error);
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at) return resolve(records);
        records[String(at.key)] = at.value;
        at.continue();
      };
    });
  } finally {
    db.close();
  }
}

/** Hold one short conversation through the hook, so its own code writes the record. */
async function saveConversation(persistKey: string, text: string) {
  const model = createMockLanguageModel({ mockResponse: `answer to ${text}` });
  const { result, unmount } = renderHook(() => useChat({ model, persistKey }));
  await settle();
  await act(async () => {
    await result.current.send(text);
  });
  await settle();
  unmount();
}

/**
 * A model that ignores its AbortSignal: it streams one chunk, waits for the
 * test, then streams the rest.
 */
function createStubbornModel() {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let signal: AbortSignal | undefined;
  const model: LanguageModel = {
    modelId: 'mock:stubborn',
    provider: 'mock',
    contextLength: 4096,
    async doGenerate() {
      throw new Error('not used');
    },
    async *doStream({ abortSignal }): AsyncIterable<StreamChunk> {
      signal = abortSignal;
      yield { text: 'secret start', done: false };
      await released;
      yield { text: ' secret middle', done: false };
      yield {
        text: ' secret end',
        done: true,
        finishReason: 'stop',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, durationMs: 1 },
      };
    },
  };
  return { model, release, signal: () => signal };
}

describe('clearSavedChats()', () => {
  it('deletes the chats of every key with the prefix and nothing else', async () => {
    await saveConversation(KEY_A, 'secret for a');
    await saveConversation(KEY_B, 'secret for b');
    await saveConversation('other-app', 'unrelated');
    expect(Object.keys(await readRecords()).sort()).toEqual([KEY_A, KEY_B, 'other-app']);

    await clearSavedChats({ keyPrefix: PREFIX });

    const records = await readRecords();
    expect(Object.keys(records)).toEqual(['other-app']);
    expect(records['other-app']).toHaveLength(2);
  });

  it('empties a mounted chat, stops its reply, and nothing is written back', async () => {
    const { model, release, signal } = createStubbornModel();
    const { result, unmount } = renderHook(() => useChat({ model, persistKey: KEY_A }));
    await settle();
    let sent!: Promise<void>;
    act(() => {
      sent = result.current.send('secret question');
    });
    await settle();
    expect(result.current.messages[1].content).toBe('secret start');

    // Called from outside the hook, as another tab would.
    await act(async () => {
      await clearSavedChats({ keyPrefix: PREFIX });
    });
    await settle();
    expect(result.current.messages).toEqual([]);
    expect(signal()?.aborted).toBe(true);

    release();
    await act(async () => {
      await sent;
    });
    await settle();
    expect(result.current.messages).toEqual([]);
    unmount();
    await settle();
    expect(await readRecords()).toEqual({});
  });

  it('leaves a mounted chat with another key alone', async () => {
    const model = createMockLanguageModel({ mockResponse: 'kept answer' });
    const { result } = renderHook(() => useChat({ model, persistKey: 'other-app' }));
    await settle();
    await act(async () => {
      await result.current.send('kept');
    });
    await act(async () => {
      await clearSavedChats({ keyPrefix: PREFIX });
    });
    await settle();

    expect(result.current.messages).toHaveLength(2);
    expect(Object.keys(await readRecords())).toEqual(['other-app']);
  });

  it('wins over a save that is still in flight when the chat is closed', async () => {
    const model = createMockLanguageModel();
    const { result, unmount } = renderHook(() => useChat({ model, persistKey: KEY_A }));
    await settle();

    act(() => {
      result.current.setMessages([
        { id: '1', role: 'user', content: 'secret', timestamp: new Date() },
      ]);
    });
    unmount();
    await clearSavedChats({ keyPrefix: PREFIX });
    await settle();

    expect(await readRecords()).toEqual({});
  });

  it('rejects when the database cannot be opened, so an app never reports a false success', async () => {
    vi.stubGlobal('indexedDB', {
      open() {
        const request = {
          error: new DOMException('disk problem', 'UnknownError'),
          onerror: null as (() => void) | null,
        };
        queueMicrotask(() => request.onerror?.());
        return request;
      },
    });
    await expect(clearSavedChats({ keyPrefix: PREFIX })).rejects.toThrow('disk problem');
  });
});

describe('useChat clearMessages()', () => {
  it('leaves no record behind', async () => {
    const model = createMockLanguageModel({ mockResponse: 'secret answer' });
    const { result } = renderHook(() => useChat({ model, persistKey: KEY_A }));
    await settle();
    await act(async () => {
      await result.current.send('secret');
    });
    await settle();
    expect(Object.keys(await readRecords())).toEqual([KEY_A]);

    act(() => result.current.clearMessages());
    await settle();

    expect(await readRecords()).toEqual({});
  });

  it('stops a reply that is still streaming', async () => {
    const { model, release, signal } = createStubbornModel();
    const { result } = renderHook(() => useChat({ model, persistKey: KEY_A }));
    await settle();
    let sent!: Promise<void>;
    act(() => {
      sent = result.current.send('secret question');
    });
    await settle();

    act(() => result.current.clearMessages());
    expect(signal()?.aborted).toBe(true);
    release();
    await act(async () => {
      await sent;
    });
    await settle();

    expect(result.current.messages).toEqual([]);
    expect(result.current.status).toBe('ready');
    expect(await readRecords()).toEqual({});
  });

  it('is not undone by saved messages that finish loading afterwards', async () => {
    await saveConversation(KEY_A, 'secret');
    const model = createMockLanguageModel();
    const { result } = renderHook(() => useChat({ model, persistKey: KEY_A }));

    act(() => result.current.clearMessages());
    await settle();

    expect(result.current.messages).toEqual([]);
    expect(await readRecords()).toEqual({});
  });

  it('only touches its own key; chats survive when nobody clears them', async () => {
    await saveConversation(KEY_A, 'first');
    await saveConversation(KEY_B, 'second');
    const model = createMockLanguageModel();
    const { result } = renderHook(() => useChat({ model, persistKey: KEY_B }));
    await settle();
    expect(result.current.messages).toHaveLength(2);

    act(() => result.current.clearMessages());
    await settle();

    const records = await readRecords();
    expect(Object.keys(records)).toEqual([KEY_A]);
    expect(records[KEY_A]).toHaveLength(2);
  });
});
