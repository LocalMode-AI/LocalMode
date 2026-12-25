/**
 * What useEncryptedVault does with records that were changed, moved or written
 * by an earlier version. Real Web Crypto and a real MemoryStorage; tampering
 * happens in the storage adapter, below the hook.
 */
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { deriveEncryptionKey, MemoryStorage } from '@localmode/core';
import { useEncryptedVault } from '../src/hooks/use-encrypted-vault.js';

const PASSPHRASE = 'correct horse';
const META_ID = '__vault_meta__';
const COLLECTION_ID = 'vault:test';
const ITERATIONS = 1000;

type Note = { note: string };

function open(storage: MemoryStorage) {
  return renderHook(() => useEncryptedVault<Note>({ name: 'test', storage, iterations: ITERATIONS }));
}

async function unlocked(storage: MemoryStorage, passphrase = PASSPHRASE) {
  const view = open(storage);
  let ok = false;
  await act(async () => {
    ok = await view.result.current.unlock(passphrase);
  });
  return { ...view, ok };
}

/** A locked vault with these notes; returns their ids in order. */
async function vaultWith(storage: MemoryStorage, notes: string[]) {
  const { result, unmount } = await unlocked(storage);
  const ids: string[] = [];
  for (const note of notes) {
    await act(async () => {
      ids.push((await result.current.createItem({ note }))!.id);
    });
  }
  unmount();
  return ids;
}

const notesOf = (view: { result: { current: { items: { data: Note }[] } } }) =>
  view.result.current.items.map((item) => item.data.note);

async function changeMetadata(storage: MemoryStorage, id: string, change: Record<string, unknown>) {
  const doc = (await storage.getDocument(id))!;
  await storage.addDocument({ ...doc, metadata: { ...doc.metadata, ...change } });
}

/** A vault as earlier versions wrote it: v1 items, not bound to their id. */
async function oldVault(storage: MemoryStorage, notes: Record<string, string>) {
  const { key, salt } = await deriveEncryptionKey(PASSPHRASE, undefined, ITERATIONS);
  const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  const encrypt = async (text: string) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
    return { ciphertext: base64(new Uint8Array(data)), iv: base64(iv) };
  };
  const times = { createdAt: 1, updatedAt: 1 };
  await storage.addDocument({
    id: META_ID,
    collectionId: COLLECTION_ID,
    metadata: { version: 1, salt, iterations: ITERATIONS, verifier: await encrypt('localmode-vault-verifier:v1') },
    ...times,
  });
  for (const [id, note] of Object.entries(notes)) {
    await storage.addDocument({
      id,
      collectionId: COLLECTION_ID,
      metadata: { v: 1, ...(await encrypt(JSON.stringify({ note }))), ...times },
      ...times,
    });
  }
}

describe('useEncryptedVault: damaged records', () => {
  it('one damaged record does not lock the rest away', async () => {
    const storage = new MemoryStorage();
    const [, second] = await vaultWith(storage, ['one', 'two', 'three']);
    await changeMetadata(storage, second!, { ciphertext: btoa('garbage garbage garbage') });

    const view = await unlocked(storage);
    expect(view.ok).toBe(true);
    expect(view.result.current.status).toBe('unlocked');
    expect(view.result.current.error).toBeNull();
    expect(notesOf(view)).toEqual(['one', 'three']);
    expect(view.result.current.damagedIds).toEqual([second]);

    await act(async () => {
      expect(await view.result.current.readItem(second!)).toBeNull();
    });
    expect(view.result.current.error?.message).toContain(second);

    // It stays in storage until it is deleted on purpose.
    expect(await storage.getDocument(second!)).not.toBeNull();
    await act(async () => {
      expect(await view.result.current.deleteItem(second!)).toBe(true);
    });
    expect(view.result.current.damagedIds).toEqual([]);
  });

  it('refresh() reports records damaged since the unlock', async () => {
    const storage = new MemoryStorage();
    const [first] = await vaultWith(storage, ['one', 'two']);
    const view = await unlocked(storage);
    expect(view.result.current.damagedIds).toEqual([]);
    await changeMetadata(storage, first!, { iv: null });
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(notesOf(view)).toEqual(['two']);
    expect(view.result.current.damagedIds).toEqual([first]);
    act(() => view.result.current.lock());
    expect(view.result.current.damagedIds).toEqual([]);
  });

  it('two records that changed places do not open under the wrong id', async () => {
    const storage = new MemoryStorage();
    const [first, second] = await vaultWith(storage, ['one', 'two']);
    const envelope = async (id: string) => {
      const { v, ciphertext, iv } = (await storage.getDocument(id))!.metadata!;
      return { v, ciphertext, iv };
    };
    const [a, b] = [await envelope(first!), await envelope(second!)];
    await changeMetadata(storage, first!, b);
    await changeMetadata(storage, second!, a);
    const view = await unlocked(storage);
    expect(view.ok).toBe(true);
    expect(notesOf(view)).toEqual([]);
    expect([...view.result.current.damagedIds].sort()).toEqual([first, second].sort());
  });
});

describe('useEncryptedVault: vaults of earlier versions', () => {
  it('open, are upgraded once, and then refuse records in the old format', async () => {
    const storage = new MemoryStorage();
    await oldVault(storage, { a: 'one', b: 'two' });
    const oldRecord = (await storage.getDocument('a'))!.metadata!;

    const wrong = await unlocked(storage, 'wrong');
    expect(wrong.ok).toBe(false);
    expect(wrong.result.current.error?.name).toBe('VaultPassphraseError');
    wrong.unmount();
    expect((await storage.getDocument('a'))!.metadata).toEqual(oldRecord);

    const first = await unlocked(storage);
    expect(notesOf(first)).toEqual(['one', 'two']);
    first.unmount();
    for (const id of ['a', 'b']) {
      expect((await storage.getDocument(id))!.metadata, id).toMatchObject({ v: 2, createdAt: 1, updatedAt: 1 });
    }

    // Putting an old, unbound record under another id is noticed from now on.
    await changeMetadata(storage, 'b', { v: 1, ciphertext: oldRecord.ciphertext, iv: oldRecord.iv });
    const second = await unlocked(storage);
    expect(notesOf(second)).toEqual(['one']);
    expect(second.result.current.damagedIds).toEqual(['b']);
  });

  it('an upgrade that stopped halfway continues at the next unlock', async () => {
    const storage = new MemoryStorage();
    await oldVault(storage, { a: 'one', b: 'two' });
    const meta = (await storage.getDocument(META_ID))!;
    const oldB = (await storage.getDocument('b'))!;
    (await unlocked(storage)).unmount();
    await storage.addDocument(meta);
    await storage.addDocument(oldB);

    const view = await unlocked(storage);
    expect(notesOf(view)).toEqual(['one', 'two']);
    expect(view.result.current.damagedIds).toEqual([]);
    expect((await storage.getDocument('b'))!.metadata).toMatchObject({ v: 2 });
  });
});
