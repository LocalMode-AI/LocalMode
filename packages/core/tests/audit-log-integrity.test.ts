/**
 * @fileoverview Audit log guarantees that need more than one key, one writer or
 * one payload: Ed25519 pairs, encrypted payloads moved between entries, and
 * several appends or instances writing to the same chain. Tampering happens in
 * the storage adapter, below the public API.
 */
import { describe, it, expect } from 'vitest';
import {
  AuditLogError,
  createAuditLog,
  deriveAuditKey,
  exportAuditLog,
  generateEphemeralAuditKey,
  MemoryStorage,
  verifyChain,
} from '../src/index.js';

const aesKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

async function persisted(storage: MemoryStorage, name: string) {
  const docs = await storage.getAllDocuments(`audit_log:${name}`);
  return docs.sort((a, b) => (a.metadata!.seq as number) - (b.metadata!.seq as number));
}

async function replacePayload(storage: MemoryStorage, name: string, index: number, payload: unknown) {
  const doc = (await persisted(storage, name))[index]!;
  await storage.addDocument({ ...doc, metadata: { ...doc.metadata, payload } });
}

describe('Ed25519', () => {
  it('a generated pair signs, verifies, reopens, and detects tampering', async () => {
    const storage = new MemoryStorage();
    const signatureKey = await generateEphemeralAuditKey({ algorithm: 'Ed25519' });
    const log = await createAuditLog({ name: 'ed', storage, signatureKey });
    await log.append('a', { n: 1 });
    await log.append('b', { n: 2 });
    expect(await verifyChain(log)).toMatchObject({ ok: true, entriesChecked: 2 });

    const reopened = await createAuditLog({ name: 'ed', storage, signatureKey });
    await reopened.append('c', { n: 3 });
    expect(await verifyChain(reopened)).toMatchObject({ ok: true, entriesChecked: 3 });

    await replacePayload(storage, 'ed', 1, { n: 99 });
    expect(await verifyChain(reopened)).toMatchObject({ ok: false, brokenAt: 1, reason: 'hash_mismatch' });
  });

  it('another pair cannot open the chain', async () => {
    const storage = new MemoryStorage();
    const log = await createAuditLog({
      name: 'ed',
      storage,
      signatureKey: await generateEphemeralAuditKey({ algorithm: 'Ed25519' }),
    });
    await log.append('a', {});
    const other = await generateEphemeralAuditKey({ algorithm: 'Ed25519' });
    await expect(createAuditLog({ name: 'ed', storage, signatureKey: other })).rejects.toMatchObject({
      code: 'signature_mismatch',
    });
  });

  it('a passphrase derives the same pair every time', async () => {
    const storage = new MemoryStorage();
    const derive = (passphrase: string) =>
      deriveAuditKey({ algorithm: 'Ed25519', passphrase, salt: 'salt', iterations: 1000 });
    const log = await createAuditLog({ name: 'ed', storage, signatureKey: await derive('one') });
    await log.append('a', { n: 1 });
    const again = await derive('one');
    expect(again.privateKey.extractable).toBe(false);
    expect(await verifyChain(await createAuditLog({ name: 'ed', storage, signatureKey: again }))).toMatchObject({
      ok: true,
      entriesChecked: 1,
    });
    await expect(
      createAuditLog({ name: 'ed', storage, signatureKey: await derive('two') })
    ).rejects.toBeInstanceOf(AuditLogError);
  });

  it('half a pair says what it cannot do instead of reporting a broken chain', async () => {
    const storage = new MemoryStorage();
    const pair = await generateEphemeralAuditKey({ algorithm: 'Ed25519' });
    const writer = await createAuditLog({ name: 'ed', storage, signatureKey: pair.privateKey });
    await writer.append('a', {});
    await expect(verifyChain(writer)).rejects.toMatchObject({ code: 'unusable_key' });
    await expect(createAuditLog({ name: 'ed', storage, signatureKey: pair.privateKey })).rejects.toMatchObject({
      code: 'unusable_key',
    });

    const auditor = await createAuditLog({ name: 'ed', storage, signatureKey: pair.publicKey });
    expect(await verifyChain(auditor)).toMatchObject({ ok: true, entriesChecked: 1 });
    await expect(auditor.append('b', {})).rejects.toMatchObject({ code: 'unusable_key' });
  });
});

describe('encrypted payloads', () => {
  async function encryptedLog() {
    const storage = new MemoryStorage();
    const signatureKey = await generateEphemeralAuditKey();
    const encryption = { key: await aesKey() };
    const log = await createAuditLog({ name: 'enc', storage, signatureKey, encryption });
    await log.append('access', { patient: 'p1' });
    await log.append('access', { patient: 'p2' });
    return { storage, signatureKey, encryption, log };
  }

  it('verifyChain() with the encryption key detects payloads that changed places', async () => {
    const { storage, log } = await encryptedLog();
    expect(await verifyChain(log)).toEqual(expect.objectContaining({ ok: true, entriesChecked: 2 }));
    const [first, second] = (await persisted(storage, 'enc')).map((doc) => doc.metadata!.payload);
    await replacePayload(storage, 'enc', 0, second);
    await replacePayload(storage, 'enc', 1, first);
    expect(await verifyChain(log)).toMatchObject({ ok: false, brokenAt: 0, reason: 'payload_mismatch' });
    await expect(log.list()).rejects.toMatchObject({ code: 'decryption_failed' });
  });

  it('verifyChain() without the encryption key says how many payloads it could not check', async () => {
    const { storage, signatureKey, log } = await encryptedLog();
    const auditor = await createAuditLog({ name: 'enc', storage, signatureKey });
    expect(await verifyChain(auditor)).toMatchObject({ ok: true, entriesChecked: 2, payloadsNotChecked: 2 });
    expect((await verifyChain(log)).payloadsNotChecked).toBeUndefined();
  });

  it('accepts dates, undefined values and missing payloads', async () => {
    const { log } = await encryptedLog();
    await log.append('dated', { at: new Date(0), gone: undefined, list: [undefined, NaN] });
    await log.append('empty', undefined);
    expect(await verifyChain(log)).toMatchObject({ ok: true, entriesChecked: 4 });
    const [, , dated, empty] = await log.list();
    expect(dated!.payload).toEqual({ at: '1970-01-01T00:00:00.000Z', list: [null, null] });
    expect(empty!.payload).toBeUndefined();
  });

  it('payloads written by earlier versions open, and are checked when they can be', async () => {
    const { storage, encryption, log } = await encryptedLog();
    const oldBlob = async (payload: unknown) => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new TextEncoder().encode(JSON.stringify(payload));
      const bytes = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, encryption.key, data));
      return { __aesgcm: 1, ciphertext: btoa(String.fromCharCode(...bytes)), iv: btoa(String.fromCharCode(...iv)) };
    };
    await replacePayload(storage, 'enc', 0, await oldBlob({ patient: 'p1' }));
    expect((await verifyChain(log)).payloadsNotChecked).toBeUndefined();
    // Old payloads do not name their entry, so a mismatch is reported, not hidden.
    await replacePayload(storage, 'enc', 0, await oldBlob({ patient: 'someone else' }));
    expect(await verifyChain(log)).toMatchObject({ ok: true, payloadsNotChecked: 1 });
    expect((await log.list())[0]!.payload).toEqual({ patient: 'someone else' });
  });

  it('exports plaintext payloads on request', async () => {
    const { log } = await encryptedLog();
    const lines: string[] = [];
    for await (const line of exportAuditLog(log, { decryptPayloads: true })) lines.push(line);
    expect(lines.map((line) => JSON.parse(line).payload)).toEqual([{ patient: 'p1' }, { patient: 'p2' }]);
  });
});

describe('several writers', () => {
  it('appends that are not awaited one by one all land, in order', async () => {
    const storage = new MemoryStorage();
    const log = await createAuditLog({ name: 'many', storage });
    await Promise.all(Array.from({ length: 20 }, (_, n) => log.append('x', { n })));
    expect((await log.list()).map((entry) => (entry.payload as { n: number }).n)).toEqual([...Array(20).keys()]);
    expect(await verifyChain(log)).toMatchObject({ ok: true, entriesChecked: 20 });
  });

  it('a failed append does not stop the next one', async () => {
    const log = await createAuditLog({ name: 'many', storage: new MemoryStorage() });
    await log.append('x', {}, { id: 'same' });
    const [failed, next] = await Promise.allSettled([log.append('x', {}, { id: 'same' }), log.append('x', {})]);
    expect(failed.status).toBe('rejected');
    expect(next.status).toBe('fulfilled');
    expect(await verifyChain(log)).toMatchObject({ ok: true, entriesChecked: 2 });
  });

  it('two instances on one chain, as in two tabs, do not overwrite each other', async () => {
    const storage = new MemoryStorage();
    const signatureKey = await generateEphemeralAuditKey();
    const a = await createAuditLog({ name: 'tabs', storage, signatureKey });
    const b = await createAuditLog({ name: 'tabs', storage, signatureKey });
    await a.append('from-a', { n: 1 });
    await b.append('from-b', { n: 2 });
    await a.append('from-a', { n: 3 });
    expect((await b.list()).map((entry) => entry.kind)).toEqual(['from-a', 'from-b', 'from-a']);
    expect(await verifyChain(a)).toMatchObject({ ok: true, entriesChecked: 3 });
  });

  it('appending after a middle entry was removed keeps the last entry and the evidence', async () => {
    const storage = new MemoryStorage();
    const signatureKey = await generateEphemeralAuditKey();
    const log = await createAuditLog({ name: 'gap', storage, signatureKey });
    for (const kind of ['a', 'b', 'c']) await log.append(kind, {});
    await storage.deleteDocument((await persisted(storage, 'gap'))[1]!.id);
    const reopened = await createAuditLog({ name: 'gap', storage, signatureKey });
    await reopened.append('d', {});
    expect((await reopened.list()).map((entry) => entry.kind)).toEqual(['a', 'c', 'd']);
    expect(await verifyChain(reopened)).toMatchObject({ ok: false, brokenAt: 1, reason: 'prev_hash_mismatch' });
  });
});
