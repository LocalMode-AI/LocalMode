/**
 * @fileoverview What the Keystore writes to IndexedDB, and that records written
 * by earlier versions still unlock. The Keystore runs unmodified over
 * fake-indexeddb; the records are read back through IndexedDB itself.
 */

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createKeystore, hashPassphrase, verifyPassphrase } from '../src/index.js';

const PASSPHRASE = 'hunter2';

/** Base64 SHA-256 of a passphrase: what earlier versions stored. */
async function sha256(passphrase: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(passphrase));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

function openRaw(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('vectordb_keystore', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys', { keyPath: 'dbName' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readRecord(dbName: string): Promise<Record<string, unknown>> {
  const db = await openRaw();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('keys').objectStore('keys').get(dbName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function writeLegacyRecord(dbName: string, passphrase: string): Promise<void> {
  const db = await openRaw();
  const passphraseHash = await sha256(passphrase);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite');
      tx.objectStore('keys').put({
        dbName,
        passphraseHash,
        createdAt: 1,
        lastUsedAt: 1,
        iterations: 100000,
        enabled: true,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

describe('Keystore records', () => {
  let dbName: string;
  beforeEach(() => {
    dbName = `db-${Math.random().toString(36).slice(2)}`;
  });

  it('stores no fast unsalted hash of the passphrase', async () => {
    await createKeystore().initialize(dbName, PASSPHRASE);
    const record = await readRecord(dbName);
    expect(JSON.stringify(record)).not.toContain(await sha256(PASSPHRASE));
    expect(JSON.stringify(record)).not.toContain(PASSPHRASE);
    expect(record.passphraseHash).toMatch(/^pbkdf2-sha256\$600000\$/);
  });

  it('salts: the same passphrase gives a different record each time', async () => {
    await createKeystore().initialize(dbName, PASSPHRASE);
    await createKeystore().initialize(`${dbName}-2`, PASSPHRASE);
    const [a, b] = [await readRecord(dbName), await readRecord(`${dbName}-2`)];
    expect(a.passphraseHash).not.toBe(b.passphraseHash);
  });

  it('is never cheaper to check than the data key is to derive', async () => {
    await createKeystore().initialize(dbName, PASSPHRASE, 700000);
    expect((await readRecord(dbName)).passphraseHash).toMatch(/^pbkdf2-sha256\$700000\$/);
    expect(await createKeystore().unlock(dbName, PASSPHRASE)).toBe(true);
  });

  it('unlocks an earlier record once and replaces its hash', async () => {
    await writeLegacyRecord(dbName, PASSPHRASE);
    const legacyHash = (await readRecord(dbName)).passphraseHash;

    const keystore = createKeystore();
    expect(await keystore.unlock(dbName, PASSPHRASE)).toBe(true);
    expect(keystore.getPassphrase()).toBe(PASSPHRASE);
    expect(keystore.getIterations()).toBe(100000);

    const upgraded = await readRecord(dbName);
    expect(JSON.stringify(upgraded)).not.toContain(legacyHash);
    expect(upgraded.passphraseHash).toMatch(/^pbkdf2-sha256\$/);
    expect(upgraded.createdAt).toBe(1);

    expect(await createKeystore().unlock(dbName, PASSPHRASE)).toBe(true);
    expect((await readRecord(dbName)).passphraseHash).toBe(upgraded.passphraseHash);
    expect(await createKeystore().unlock(dbName, 'wrong')).toBe(false);
  });

  it('a wrong passphrase neither unlocks nor changes an earlier record', async () => {
    await writeLegacyRecord(dbName, PASSPHRASE);
    const before = await readRecord(dbName);
    const keystore = createKeystore();
    expect(await keystore.unlock(dbName, 'wrong')).toBe(false);
    expect(keystore.isUnlocked()).toBe(false);
    expect(await readRecord(dbName)).toEqual(before);
  });

  it('changePassphrase() works from an earlier record', async () => {
    await writeLegacyRecord(dbName, PASSPHRASE);
    expect(await createKeystore().changePassphrase(dbName, PASSPHRASE, 'new one')).toBe(true);
    expect(await createKeystore().unlock(dbName, PASSPHRASE)).toBe(false);
    expect(await createKeystore().unlock(dbName, 'new one')).toBe(true);
    expect((await readRecord(dbName)).passphraseHash).toMatch(/^pbkdf2-sha256\$/);
  });
});

describe('hashPassphrase() / verifyPassphrase()', () => {
  it('hashes with a salt and verifies', async () => {
    const hash = await hashPassphrase(PASSPHRASE);
    expect(hash).not.toBe(await hashPassphrase(PASSPHRASE));
    expect(await verifyPassphrase(PASSPHRASE, hash)).toBe(true);
    expect(await verifyPassphrase('wrong', hash)).toBe(false);
  });

  it('still verifies hashes from earlier versions', async () => {
    expect(await verifyPassphrase(PASSPHRASE, await sha256(PASSPHRASE))).toBe(true);
    expect(await verifyPassphrase('wrong', await sha256(PASSPHRASE))).toBe(false);
  });

  it('rejects a malformed hash', async () => {
    expect(await verifyPassphrase(PASSPHRASE, 'pbkdf2-sha256$0$AAAA$AAAA')).toBe(false);
    expect(await verifyPassphrase(PASSPHRASE, 'pbkdf2-sha256$1000$AAAA')).toBe(false);
  });
});
