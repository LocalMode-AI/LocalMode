/**
 * @file chat-persistence.ts
 * @description Internal IndexedDB key-value helper for useChat message persistence
 */

import type { ReactChatMessage } from './types.js';

const DB_NAME = 'localmode-react';
const STORE_NAME = 'chat';
const DB_VERSION = 1;
const CLEARED_CHANNEL = 'localmode-react:chats-cleared';

/** Mounted chats of this tab, told which key prefix was cleared. */
const clearedListeners = new Set<(keyPrefix: string) => void>();
/** Carries clears between tabs; open while this tab has a mounted chat. */
let clearedChannel: BroadcastChannel | null = null;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Load persisted messages from IndexedDB */
export async function loadMessages(key: string): Promise<ReactChatMessage[] | null> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(key);
      request.onsuccess = () => {
        const data = request.result;
        if (Array.isArray(data)) {
          // Restore Date objects from serialized strings
          resolve(
            data.map((m: ReactChatMessage) => ({
              ...m,
              timestamp: new Date(m.timestamp),
            }))
          );
        } else {
          resolve(null);
        }
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

/** Save messages to IndexedDB. An empty conversation leaves no record. */
export async function saveMessages(key: string, messages: ReactChatMessage[]): Promise<void> {
  if (messages.length === 0) return clearMessages(key);
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(messages, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Silently fail — persistence is best-effort
  }
}

/** Clear persisted messages from IndexedDB */
export async function clearMessages(key: string): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Silently fail
  }
}

/**
 * Subscribe a mounted chat to clears made by `clearSavedChats()` in this tab
 * or in another one.
 *
 * @returns Unsubscribe function
 */
export function onChatsCleared(listener: (keyPrefix: string) => void): () => void {
  clearedListeners.add(listener);
  if (!clearedChannel && typeof BroadcastChannel !== 'undefined') {
    clearedChannel = new BroadcastChannel(CLEARED_CHANNEL);
    clearedChannel.onmessage = (event: MessageEvent<string>) => {
      for (const notify of clearedListeners) notify(event.data);
    };
  }
  return () => {
    clearedListeners.delete(listener);
    if (clearedListeners.size === 0) {
      clearedChannel?.close();
      clearedChannel = null;
    }
  };
}

/**
 * Delete every conversation that `useChat` saved in this browser under keys
 * starting with `keyPrefix`, also those no mounted chat has loaded.
 *
 * Mounted `useChat` instances with a matching `persistKey`, in this tab and in
 * other tabs, stop a running reply and empty themselves, so none of them saves
 * the deleted messages again.
 *
 * @param options - Which conversations to delete
 * @param options.keyPrefix - Prefix of the `persistKey`s to delete
 * @returns Resolves once the records are deleted
 * @throws {Error} If the browser cannot delete the records
 *
 * @example
 * ```ts
 * // One saved conversation per model: useChat({ model, persistKey: `my-app:chat:${modelId}` })
 * await clearSavedChats({ keyPrefix: 'my-app:chat:' });
 * ```
 *
 * @see {@link useChat}
 */
export async function clearSavedChats(options: { keyPrefix: string }): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const { keyPrefix } = options;

  // Mounted chats first: whatever they saved before this point is written
  // before the deletion below, and they save nothing old afterwards.
  for (const notify of clearedListeners) notify(keyPrefix);
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = clearedChannel ?? new BroadcastChannel(CLEARED_CHANNEL);
    channel.postMessage(keyPrefix);
    if (channel !== clearedChannel) channel.close();
  }

  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(IDBKeyRange.bound(keyPrefix, `${keyPrefix}\uffff`));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
