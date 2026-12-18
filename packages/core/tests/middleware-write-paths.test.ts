/**
 * @fileoverview Every write path of a wrapped VectorDB runs the write hooks.
 *
 * Each case writes through the public API of a database from `wrapVectorDB()`
 * and then reads the storage adapter underneath, so the assertion is about what
 * is actually stored, not about what the wrapper returns.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import {
  cachingMiddleware,
  createVectorDB,
  deriveEncryptionKey,
  encryptionMiddleware,
  importFrom,
  ingest,
  createMockEmbeddingModel,
  MemoryStorage,
  piiRedactionVectorDBMiddleware,
  ValidationError,
  validationMiddleware,
  wrapVectorDB,
} from '../src/index.js';
import type { VectorDB, VectorDBMiddleware } from '../src/index.js';

const SYNC = { enableLocking: false, enableBroadcast: false };
const SECRET = 'the diagnosis is confidential';
const vector = (...values: number[]) => new Float32Array(values);

let dbCounter = 0;

/** A raw database plus the storage below it and a wrapped view of it. */
async function setup(middleware: VectorDBMiddleware | VectorDBMiddleware[]) {
  const storage = new MemoryStorage();
  const raw = await createVectorDB({
    name: `write-paths-${dbCounter++}`,
    dimensions: 3,
    storage,
    sync: SYNC,
  });
  return { storage, raw, db: wrapVectorDB({ db: raw, middleware }) };
}

/** Everything the storage holds for one document, as text. */
async function storedText(storage: MemoryStorage, id: string): Promise<string> {
  const doc = await storage.getDocument(id);
  expect(doc, `document ${id} is stored`).not.toBeNull();
  return JSON.stringify(doc!.metadata);
}

/** An export payload of a plain database holding one document per collection. */
async function plainExport(collections: Record<string, { id: string; text: string }>) {
  const plain = await createVectorDB({
    name: `plain-${dbCounter++}`,
    dimensions: 3,
    storage: new MemoryStorage(),
    sync: SYNC,
  });
  for (const [name, { id, text }] of Object.entries(collections)) {
    const target = name === 'default' ? plain : plain.collection(name);
    await target.add({ id, vector: vector(1, 0, 0), metadata: { text } });
  }
  return plain.export();
}

describe('encryptionMiddleware() on every write path', () => {
  let key: CryptoKey;
  let otherKey: CryptoKey;

  beforeAll(async () => {
    ({ key } = await deriveEncryptionKey('correct horse', undefined, 1000));
    ({ key: otherKey } = await deriveEncryptionKey('battery staple', undefined, 1000));
  });

  const writes: Record<string, (db: VectorDB) => Promise<string>> = {
    'add()': async (db) => {
      await db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { text: SECRET } });
      return 'a';
    },
    'addMany()': async (db) => {
      await db.addMany([{ id: 'a', vector: vector(1, 0, 0), metadata: { text: SECRET } }]);
      return 'a';
    },
    'update()': async (db) => {
      await db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { text: 'old' } });
      await db.update('a', { metadata: { text: SECRET } });
      return 'a';
    },
    'import()': async (db) => {
      await db.import(await plainExport({ default: { id: 'a', text: SECRET } }));
      return 'a';
    },
    'ingest()': async (db) => {
      const model = createMockEmbeddingModel({ dimensions: 3 });
      await ingest({ db, documents: [{ id: 'a', text: SECRET }], model });
      const payload = JSON.parse(await (await db.export()).text());
      return payload.collections.flatMap((c: { documents: Array<{ id: string }> }) => c.documents)[0].id;
    },
    'importFrom()': async (db) => {
      await importFrom({
        db,
        content: JSON.stringify({ id: 'a', vector: [1, 0, 0], metadata: { text: SECRET } }),
        format: 'jsonl',
      });
      return 'a';
    },
  };

  for (const [name, write] of Object.entries(writes)) {
    for (const where of ['the database', 'a collection']) {
      it(`${name} on ${where} stores no plaintext and reads back decrypted`, async () => {
        const { storage, db } = await setup(encryptionMiddleware({ key }));
        // import() restores the collections named in the payload, so it is
        // read back from the database it was called on
        const target = where === 'a collection' && name !== 'import()' ? db.collection('private') : db;
        const id = await write(where === 'a collection' && name === 'import()' ? db.collection('default') : target);

        const stored = await storedText(storage, id);
        expect(stored).not.toContain(SECRET);
        expect(stored).toContain('__encrypted');

        const read = await (where === 'a collection' && name === 'import()' ? db.collection('default') : target).get(id);
        expect(JSON.stringify(read!.metadata)).toContain(SECRET);
        const [hit] = await (where === 'a collection' && name === 'import()' ? db.collection('default') : target).search(
          read!.vector,
          { k: 1 }
        );
        expect(hit.id).toBe(id);
        expect(JSON.stringify(hit.metadata)).toContain(SECRET);
      });
    }
  }

  it('encrypts documents of every collection in an import payload', async () => {
    const { storage, db } = await setup(encryptionMiddleware({ key }));
    await db.import(
      await plainExport({ default: { id: 'a', text: SECRET }, notes: { id: 'b', text: SECRET } })
    );
    expect(await storedText(storage, 'a')).not.toContain(SECRET);
    expect(await storedText(storage, 'b')).not.toContain(SECRET);
    expect((await db.collection('notes').get('b'))!.metadata).toEqual({ text: SECRET });
  });

  it('reaches collections of collections', async () => {
    const { storage, db } = await setup(encryptionMiddleware({ key }));
    await db
      .collection('outer')
      .collection('inner')
      .add({ id: 'a', vector: vector(1, 0, 0), metadata: { text: SECRET } });
    expect(await storedText(storage, 'a')).not.toContain(SECRET);
  });

  it('does not encrypt twice when importing its own export', async () => {
    const source = await setup(encryptionMiddleware({ key }));
    const metadata = { text: SECRET, count: 3, tags: ['x', 'y'] };
    await source.db.add({ id: 'a', vector: vector(0.25, 0.5, 0.1), metadata });
    const payload = await source.db.export();
    expect(await payload.text()).not.toContain(SECRET);

    const target = await setup(encryptionMiddleware({ key }));
    await target.db.import(payload);

    const before = (await source.storage.getDocument('a'))!.metadata;
    expect((await target.storage.getDocument('a'))!.metadata).toEqual(before);
    const read = await target.db.get('a');
    expect(read!.metadata).toEqual(metadata);
    expect(read!.vector).toEqual(vector(0.25, 0.5, 0.1));
  });

  it('rejects an export made with another key and leaves the database unchanged', async () => {
    const source = await setup(encryptionMiddleware({ key: otherKey }));
    await source.db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { text: SECRET } });
    const payload = await source.db.export();

    const { db } = await setup(encryptionMiddleware({ key }));
    await db.add({ id: 'kept', vector: vector(0, 1, 0), metadata: { text: 'kept' } });
    await expect(db.import(payload, { mode: 'replace' })).rejects.toThrow(ValidationError);
    expect((await db.get('kept'))!.metadata).toEqual({ text: 'kept' });
    expect(await db.get('a')).toBeNull();
  });

  it('rejects a forged envelope instead of storing its content as plaintext', async () => {
    const payload = new Blob([
      JSON.stringify({
        version: 1,
        collections: [
          {
            name: 'default',
            dimensions: 3,
            documents: [
              {
                id: 'a',
                vector: [1, 0, 0],
                metadata: { text: { __encrypted: true, ciphertext: SECRET, iv: 'AAAA' } },
              },
            ],
          },
        ],
      }),
    ]);
    const { storage, db } = await setup(encryptionMiddleware({ key }));
    await expect(db.import(payload)).rejects.toThrow(/encrypted with a different key/);
    expect(await storage.getDocument('a')).toBeNull();
  });

  it('encrypts records stored in plaintext when its export is imported back', async () => {
    const { storage, raw, db } = await setup(encryptionMiddleware({ key, excludeFields: ['kind'] }));
    await raw.add({ id: 'old', vector: vector(1, 0, 0), metadata: { text: SECRET, kind: 'note' } });
    await raw
      .collection('notes')
      .add({ id: 'old2', vector: vector(0, 1, 0), metadata: { text: SECRET } });
    await db.add({ id: 'new', vector: vector(0, 0, 1), metadata: { text: SECRET } });

    await db.import(await db.export());

    for (const id of ['old', 'old2', 'new']) {
      expect(await storedText(storage, id), id).not.toContain(SECRET);
    }
    expect((await db.get('old'))!.metadata).toEqual({ text: SECRET, kind: 'note' });
    expect((await db.collection('notes').get('old2'))!.metadata).toEqual({ text: SECRET });
    expect((await db.get('new'))!.metadata).toEqual({ text: SECRET });
    expect((await db.stats()).count).toBe(3);
  });

  it('keeps excluded fields filterable after update() and import()', async () => {
    const { db } = await setup(encryptionMiddleware({ key, excludeFields: ['kind'] }));
    await db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { text: 'x', kind: 'draft' } });
    await db.update('a', { metadata: { text: SECRET, kind: 'final' } });
    await db.import(await db.export());

    const hits = await db.search(vector(1, 0, 0), { filter: { kind: 'final' } });
    expect(hits.map((h) => h.metadata)).toEqual([{ text: SECRET, kind: 'final' }]);
    expect(await db.deleteWhere({ kind: 'final' })).toBe(1);
  });

  it('a vector-only update leaves the stored metadata alone', async () => {
    const { storage, db } = await setup(encryptionMiddleware({ key }));
    await db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { text: SECRET } });
    const before = (await storage.getDocument('a'))!.metadata;
    await db.update('a', { vector: vector(0, 1, 0) });
    expect((await storage.getDocument('a'))!.metadata).toEqual(before);
    expect((await db.get('a'))!.vector).toEqual(vector(0, 1, 0));
  });
});

describe('piiRedactionVectorDBMiddleware()', () => {
  const EMAIL = 'ana@example.com';

  it('redacts nested strings on add, update, import and in collections', async () => {
    const { storage, db } = await setup(piiRedactionVectorDBMiddleware());
    const metadata = {
      text: `mail ${EMAIL}`,
      author: { contact: { email: EMAIL }, age: 41 },
      cc: ['nobody', { address: EMAIL }],
      at: new Date(0),
    };

    await db.add({ id: 'add', vector: vector(1, 0, 0), metadata });
    await db.add({ id: 'update', vector: vector(1, 0, 0), metadata: { text: 'old' } });
    await db.update('update', { metadata });
    await db.collection('inbox').add({ id: 'collection', vector: vector(1, 0, 0), metadata });
    await db.import(await plainExport({ default: { id: 'import', text: `mail ${EMAIL}` } }));

    for (const id of ['add', 'update', 'collection', 'import']) {
      const stored = await storedText(storage, id);
      expect(stored, id).not.toContain(EMAIL);
      expect(stored, id).toContain('[EMAIL_REDACTED]');
    }
    expect((await storage.getDocument('add'))!.metadata).toEqual({
      text: 'mail [EMAIL_REDACTED]',
      author: { contact: { email: '[EMAIL_REDACTED]' }, age: 41 },
      cc: ['nobody', { address: '[EMAIL_REDACTED]' }],
      at: new Date(0),
    });
    // The caller's object is not modified
    expect(metadata.author.contact.email).toBe(EMAIL);
  });

  it('works before encryption and leaves ciphertext intact on re-import', async () => {
    const { key } = await deriveEncryptionKey('pw', undefined, 1000);
    const { db } = await setup([piiRedactionVectorDBMiddleware(), encryptionMiddleware({ key })]);
    for (let i = 0; i < 50; i++) {
      await db.add({ id: `d${i}`, vector: vector(1, i, 0), metadata: { text: `${i} ${EMAIL}` } });
    }
    await db.import(await db.export());
    for (let i = 0; i < 50; i++) {
      expect((await db.get(`d${i}`))!.metadata).toEqual({ text: `${i} [EMAIL_REDACTED]` });
    }
  });
});

describe('validationMiddleware() on every write path', () => {
  it('rejects invalid updates and imports before anything is written', async () => {
    const { raw, db } = await setup(validationMiddleware({ maxTextLength: 10 }));
    await db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { __text: 'short' } });

    await expect(db.update('a', { vector: vector(NaN, 0, 0) })).rejects.toThrow('Invalid vector');
    await expect(
      db.update('a', { metadata: { __text: 'far too long for the limit' } })
    ).rejects.toThrow('exceeds maximum length');

    await raw.add({ id: 'b', vector: vector(1, 0, 0), metadata: { __text: 'not validated here' } });
    const payload = await raw.export();
    await raw.delete('b');
    await expect(db.import(payload)).rejects.toThrow('exceeds maximum length');
    expect(await raw.get('b')).toBeNull();
    expect((await raw.get('a'))!.metadata).toEqual({ __text: 'short' });
  });

  it('gives customValidator the complete document on a partial update', async () => {
    const seen: unknown[] = [];
    const { db } = await setup(
      validationMiddleware({
        customValidator: (doc) => {
          seen.push({ length: doc.vector.length, metadata: doc.metadata });
          return doc.metadata?.title ? true : 'title required';
        },
      })
    );
    await db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { title: 'one' } });
    await db.update('a', { vector: vector(0, 1, 0) });
    await db.update('a', { metadata: { title: 'two' } });
    expect(seen).toEqual([
      { length: 3, metadata: { title: 'one' } },
      { length: 3, metadata: { title: 'one' } },
      { length: 3, metadata: { title: 'two' } },
    ]);
    await expect(db.update('a', { metadata: {} })).rejects.toThrow('title required');
    await expect(db.update('missing', { metadata: {} })).rejects.toThrow('Document not found');
  });
});

describe('cachingMiddleware() with collections', () => {
  it('never answers one collection from another', async () => {
    const { db } = await setup(cachingMiddleware());
    const notes = db.collection('notes');
    await db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { where: 'root' } });
    await notes.add({ id: 'b', vector: vector(1, 0, 0), metadata: { where: 'notes' } });

    const query = vector(1, 0, 0);
    expect((await db.search(query)).map((r) => r.id)).toEqual(['a']);
    expect((await notes.search(query)).map((r) => r.id)).toEqual(['b']);
    expect((await db.get('a'))!.metadata).toEqual({ where: 'root' });
    expect(await notes.get('a')).toBeNull();
  });

  it('a write in a collection invalidates what the other views cached', async () => {
    const { db } = await setup(cachingMiddleware());
    const first = db.collection('notes');
    await first.add({ id: 'a', vector: vector(1, 0, 0), metadata: { v: 1 } });
    expect((await first.get('a'))!.metadata).toEqual({ v: 1 });
    expect((await first.search(vector(1, 0, 0)))[0].metadata).toEqual({ v: 1 });

    await db.collection('notes').update('a', { metadata: { v: 2 } });
    expect((await first.get('a'))!.metadata).toEqual({ v: 2 });
    expect((await first.search(vector(1, 0, 0)))[0].metadata).toEqual({ v: 2 });
  });

  it('still saves repeated reads inside a collection', async () => {
    let reads = 0;
    const counter: VectorDBMiddleware = {
      wrapGet: ({ doGet }) => {
        reads++;
        return doGet();
      },
    };
    const { db } = await setup([cachingMiddleware(), counter]);
    const notes = db.collection('notes');
    await notes.add({ id: 'a', vector: vector(1, 0, 0) });
    await notes.get('a');
    await notes.get('a');
    expect(reads).toBe(1);
  });
});

describe('custom middleware', () => {
  it('that only implements beforeAdd keeps its behavior on update() and import()', async () => {
    const added: string[] = [];
    const { db } = await setup({
      beforeAdd: (doc) => {
        added.push(doc.id);
        return doc;
      },
    });
    await db.add({ id: 'a', vector: vector(1, 0, 0), metadata: { n: 1 } });
    await db.update('a', { metadata: { n: 2 } });
    await db.import(await plainExport({ default: { id: 'b', text: 'x' } }));
    expect(added).toEqual(['a']);
    expect((await db.get('a'))!.metadata).toEqual({ n: 2 });
    expect((await db.get('b'))!.metadata).toEqual({ text: 'x' });
  });

  it('runs the new hooks in order when composed', async () => {
    const tag = (name: string): VectorDBMiddleware => ({
      beforeUpdate: (updates) => ({
        ...updates,
        metadata: { trail: `${updates.metadata?.trail ?? ''}${name}` },
      }),
      beforeImport: (doc) => ({
        ...doc,
        metadata: { trail: `${doc.metadata?.trail ?? ''}${name}` },
      }),
    });
    const { raw, db } = await setup([tag('1'), {}, tag('2')]);
    await raw.add({ id: 'a', vector: vector(1, 0, 0) });
    await db.update('a', { metadata: {} });
    expect((await raw.get('a'))!.metadata).toEqual({ trail: '12' });
    await db.import(await db.export());
    expect((await raw.get('a'))!.metadata).toEqual({ trail: '1212' });
  });
});
