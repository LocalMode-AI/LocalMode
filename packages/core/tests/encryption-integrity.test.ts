/**
 * @fileoverview What a wrapped database answers when its stored records were
 * changed, moved, or written with another key, and what a filter may do with
 * encrypted fields. Records are changed in the storage adapter below the public
 * API, as someone with access to the browser profile would.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import {
  createVectorDB,
  deriveEncryptionKey,
  encryptionMiddleware,
  MemoryStorage,
  piiRedactionVectorDBMiddleware,
  ValidationError,
  wrapVectorDB,
} from '../src/index.js';
import type { EncryptionMiddlewareOptions, VectorDBMiddleware } from '../src/index.js';

const vector = (...values: number[]) => new Float32Array(values);
let counter = 0;
let key: CryptoKey;
let otherKey: CryptoKey;

beforeAll(async () => {
  ({ key } = await deriveEncryptionKey('right', undefined, 1000));
  ({ key: otherKey } = await deriveEncryptionKey('wrong', undefined, 1000));
});

async function setup(options: Partial<EncryptionMiddlewareOptions> = {}, before: VectorDBMiddleware[] = []) {
  const storage = new MemoryStorage();
  const raw = await createVectorDB({
    name: `encryption-integrity-${counter++}`,
    dimensions: 3,
    storage,
    sync: { enableLocking: false, enableBroadcast: false },
  });
  const wrap = (extra: Partial<EncryptionMiddlewareOptions> = {}) =>
    wrapVectorDB({ db: raw, middleware: [...before, encryptionMiddleware({ key, ...options, ...extra })] });
  /** Replace one stored field, below the wrapper. */
  const tamper = async (id: string, field: string, value: unknown) => {
    const doc = (await storage.getDocument(id))!;
    await storage.addDocument({ ...doc, metadata: { ...doc.metadata, [field]: value } });
  };
  const stored = async (id: string) => (await storage.getDocument(id))!.metadata as Record<string, unknown>;
  return { raw, db: wrap(), wrap, tamper, stored };
}

/** The format written up to core 2.8: no version, no binding to the record. */
async function oldEnvelope(text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  return { __encrypted: true, ciphertext: base64(new Uint8Array(data)), iv: base64(iv) };
}

const query = vector(1, 0, 0);

describe('encryptionMiddleware(): values come back as they were written', () => {
  it('keeps the type and every digit of strings that look like JSON', async () => {
    const metadata = {
      account: '12345678901234567890',
      pin: '42',
      flag: 'true',
      none: 'null',
      quoted: '"x"',
      list: '[1]',
      empty: '',
      count: 42,
      nested: { pin: '42', on: false },
    };
    const { db } = await setup();
    await db.add({ id: 'a', vector: query, metadata });
    expect((await db.get('a'))!.metadata).toEqual(metadata);
    expect((await db.search(query, { k: 1 }))[0].metadata).toEqual(metadata);
  });

  it('still reads values written by earlier versions, without losing digits', async () => {
    const { db, raw } = await setup();
    await raw.add({
      id: 'old',
      vector: query,
      metadata: {
        text: await oldEnvelope('plain words'),
        account: await oldEnvelope('12345678901234567890'),
        tags: await oldEnvelope('["a","b"]'),
      },
    });
    expect((await db.get('old'))!.metadata).toEqual({
      text: 'plain words',
      account: '12345678901234567890',
      tags: ['a', 'b'],
    });
  });
});

describe('encryptionMiddleware(): changed or unreadable records', () => {
  it('get() and search() with a wrong key throw instead of returning ciphertext', async () => {
    const { db, wrap } = await setup();
    await db.add({ id: 'a', vector: query, metadata: { note: 'private' } });
    const wrong = wrap({ key: otherKey });
    await expect(wrong.get('a')).rejects.toThrow(ValidationError);
    await expect(wrong.get('a')).rejects.toThrow(/document "a".*field "note"/);
    await expect(wrong.search(query, { k: 1 })).rejects.toThrow(ValidationError);
  });

  it('rejects ciphertext moved to another record or another field', async () => {
    const { db, tamper, stored } = await setup();
    await db.add({ id: 'a', vector: query, metadata: { dose: '5 mg', name: 'Ana' } });
    await db.add({ id: 'b', vector: vector(0, 1, 0), metadata: { dose: '500 mg', name: 'Ben' } });
    await tamper('a', 'dose', (await stored('b')).dose);
    await expect(db.get('a')).rejects.toThrow(ValidationError);
    expect((await db.get('b'))!.metadata).toEqual({ dose: '500 mg', name: 'Ben' });
    await tamper('b', 'dose', (await stored('b')).name);
    await expect(db.get('b')).rejects.toThrow(ValidationError);
  });

  it('rejects ciphertext whose stored type or version was changed', async () => {
    const { db, tamper, stored } = await setup();
    await db.add({ id: 'a', vector: query, metadata: { pin: '42' } });
    const pin = (await stored('a')).pin as Record<string, unknown>;
    for (const change of [{ type: 'json' }, { v: 3 }, { v: undefined }]) {
      await tamper('a', 'pin', { ...pin, ...change });
      await expect(db.get('a'), JSON.stringify(change)).rejects.toThrow(ValidationError);
    }
  });

  it('import() keeps valid ciphertext, upgrades old ciphertext, and rejects moved ciphertext', async () => {
    const { db, raw, tamper, stored } = await setup();
    await db.add({ id: 'a', vector: query, metadata: { note: 'private' } });
    await raw.add({ id: 'old', vector: vector(0, 1, 0), metadata: { note: await oldEnvelope('older') } });
    const before = await stored('a');
    await db.import(await db.export());
    expect(await stored('a')).toEqual(before);
    expect((await stored('old')).note).toMatchObject({ v: 2 });
    expect((await db.get('old'))!.metadata).toEqual({ note: 'older' });

    await tamper('old', 'note', before.note);
    await expect(db.import(await db.export())).rejects.toThrow(/document "old".*field "note"/);
  });

  it('strict: true refuses plaintext and old ciphertext until the database is re-imported', async () => {
    const { db, raw, wrap } = await setup({ excludeFields: ['kind'] });
    await db.add({ id: 'new', vector: query, metadata: { note: 'private', kind: 'x', gone: undefined } });
    await raw.add({ id: 'plain', vector: vector(0, 1, 0), metadata: { note: 'replaced', kind: 'x' } });
    await raw.add({ id: 'old', vector: vector(0, 0, 1), metadata: { note: await oldEnvelope('older'), kind: 'x' } });
    expect((await db.get('plain'))!.metadata).toEqual({ note: 'replaced', kind: 'x' });

    const strict = wrap({ strict: true });
    expect((await strict.get('new'))!.metadata).toMatchObject({ note: 'private', kind: 'x' });
    await expect(strict.get('plain')).rejects.toThrow(ValidationError);
    await expect(strict.get('old')).rejects.toThrow(ValidationError);
    await expect(strict.search(query, { k: 3 })).rejects.toThrow(ValidationError);

    await db.import(await db.export());
    expect((await strict.get('plain'))!.metadata).toEqual({ note: 'replaced', kind: 'x' });
    expect((await strict.get('old'))!.metadata).toEqual({ note: 'older', kind: 'x' });
  });

  it('strict: true allows plaintext strings when encryptText is false', async () => {
    const { db } = await setup({ strict: true, encryptText: false });
    await db.add({ id: 'a', vector: query, metadata: { title: 'open', count: 3 } });
    expect((await db.get('a'))!.metadata).toEqual({ title: 'open', count: 3 });
  });

  it('PII redaction in front leaves ciphertext alone when an export is imported', async () => {
    const { db } = await setup({}, [piiRedactionVectorDBMiddleware()]);
    await db.add({ id: 'a', vector: query, metadata: { note: 'mail ana@example.com' } });
    await db.import(await db.export());
    expect((await db.get('a'))!.metadata!.note).not.toContain('ana@example.com');
  });
});

describe('filters on encrypted fields', () => {
  async function filled(options: Partial<EncryptionMiddlewareOptions> = {}) {
    const context = await setup({ excludeFields: ['kind'], ...options });
    await context.db.addMany([
      { id: 'a', vector: query, metadata: { status: 'keep', year: 2020, kind: 'x' } },
      { id: 'b', vector: vector(0, 1, 0), metadata: { status: 'old', year: 2024, kind: 'y' } },
    ]);
    return context;
  }

  it.each([
    [{ status: { $ne: 'keep' } }],
    [{ status: { $nin: ['keep'] } }],
    [{ status: 'keep' }],
    [{ $or: [{ kind: 'z' }, { status: { $ne: 'keep' } }] }],
  ])('deleteWhere(%j) throws and deletes nothing', async (filter) => {
    const { db } = await filled();
    await expect(db.deleteWhere(filter)).rejects.toThrow(/"status".*encrypted/);
    expect((await db.stats()).count).toBe(2);
  });

  it('deletes nothing even when an earlier record matched without its encrypted field', async () => {
    const { db } = await filled();
    await db.add({ id: 'c', vector: vector(0, 0, 1), metadata: { kind: 'y' } });
    await db.delete('a');
    await db.add({ id: 'a', vector: query, metadata: { status: 'keep', kind: 'x' } });
    await expect(db.deleteWhere({ status: { $ne: 'keep' } })).rejects.toThrow(ValidationError);
    expect((await db.stats()).count).toBe(3);
  });

  it('search() with a filter on an encrypted field throws instead of finding nothing', async () => {
    const { db } = await filled();
    await expect(db.search(query, { filter: { status: 'keep' } })).rejects.toMatchObject({
      name: 'ValidationError',
      message: expect.stringMatching(/"status".*encrypted/),
      hint: expect.stringContaining('excludeFields'),
    });
  });

  it('plaintext fields still filter, and $exists works on encrypted ones', async () => {
    const { db } = await filled({ encryptText: false });
    expect((await db.search(query, { filter: { status: 'keep' } })).map((hit) => hit.id)).toEqual(['a']);
    await expect(db.deleteWhere({ year: { $lt: 2022 } })).rejects.toThrow(/"year".*encrypted/);
    expect(await db.deleteWhere({ kind: 'x', year: { $exists: true } })).toBe(1);
    expect((await db.stats()).count).toBe(1);
  });
});
