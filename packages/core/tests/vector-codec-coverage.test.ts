/**
 * @fileoverview Stored-vector fidelity for quantized and compressed VectorDBs.
 *
 * Every case writes through the public VectorDB API (add, addMany, update,
 * import, ingest, recalibrate), closes the database, reopens it over the same
 * storage adapter, and checks EVERY stored vector against its original:
 *
 * - SQ8 (quantization `scalar`, compression `sq8` / `delta-sq8`): each decoded
 *   component is within half a quantization step of the original, where the
 *   step is computed from the range of all vectors written (the widest range
 *   any calibration covering the stored data can have). A clamped component
 *   or a vector coded under a calibration that does not cover it breaks the
 *   bound.
 * - PQ: each decoded vector is the reconstruction of its own original under
 *   the persisted codebook (or the original itself while it is stored
 *   losslessly), and the reconstruction is close to the original.
 *
 * After a reopen the in-memory index is rebuilt from the decoded vectors, so
 * a search for an original must still rank that original's id first.
 */

import { describe, it, expect } from 'vitest';
import {
  createVectorDB,
  createSeededRandom,
  importFrom,
  ingest,
  MemoryStorage,
  pqDequantize,
  pqQuantize,
  trainPQ,
} from '../src/index.js';
import type { Document, PQCodebook, VectorDBConfig, VectorDB } from '../src/index.js';

// ============================================================================
// Helpers
// ============================================================================

const SYNC = { enableLocking: false, enableBroadcast: false };

/** Uniform vectors in [-scale, scale) from a seeded generator. */
function makeVectors(count: number, dimensions: number, seed: number, scale = 1): Float32Array[] {
  const random = createSeededRandom(seed);
  const vectors: Float32Array[] = [];
  for (let i = 0; i < count; i++) {
    const v = new Float32Array(dimensions);
    for (let d = 0; d < dimensions; d++) {
      v[d] = (random() * 2 - 1) * scale;
    }
    vectors.push(v);
  }
  return vectors;
}

function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

type Config = Omit<VectorDBConfig, 'name' | 'dimensions' | 'storage'>;

async function open(
  storage: MemoryStorage,
  name: string,
  dimensions: number,
  config: Config
): Promise<VectorDB> {
  return createVectorDB({ name, dimensions, storage, sync: SYNC, ...config });
}

/**
 * Assert that every original decodes within half an SQ8 step after reopen.
 * `everWritten` holds every vector the test wrote (including replaced ones),
 * which bounds the range of any calibration that covers the stored data.
 */
async function expectSq8Fidelity(
  db: VectorDB,
  originals: Map<string, Float32Array>,
  everWritten: Float32Array[]
): Promise<void> {
  const dimensions = everWritten[0].length;
  const halfStep = new Float64Array(dimensions);
  for (let d = 0; d < dimensions; d++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of everWritten) {
      if (v[d] < lo) lo = v[d];
      if (v[d] > hi) hi = v[d];
    }
    halfStep[d] = (hi - lo) / 510;
  }

  const failures: string[] = [];
  for (const [id, original] of originals) {
    const doc = await db.get(id);
    if (!doc) {
      failures.push(`${id}: missing after reopen`);
      continue;
    }
    let worst = 0;
    let worstDim = -1;
    for (let d = 0; d < dimensions; d++) {
      const excess = Math.abs(doc.vector[d] - original[d]) - halfStep[d] * (1 + 1e-4) - 1e-6;
      if (excess > worst) {
        worst = excess;
        worstDim = d;
      }
    }
    if (worstDim >= 0) {
      failures.push(
        `${id}: dim ${worstDim} decoded ${doc.vector[worstDim]} for original ${original[worstDim]} ` +
          `(allowed +/- ${halfStep[worstDim].toExponential(3)})`
      );
    }
  }
  expect(failures, `${failures.length} of ${originals.size} vectors outside the SQ8 bound`).toEqual([]);
}

/** After reopen, a search for each original ranks its own id first. */
async function expectSelfRetrieval(db: VectorDB, originals: Map<string, Float32Array>): Promise<void> {
  const misses: string[] = [];
  for (const [id, original] of originals) {
    const [top] = await db.search(original, { k: 1 });
    if (top?.id !== id) misses.push(`${id} -> ${top?.id}`);
  }
  expect(misses, `${misses.length} of ${originals.size} originals not retrieved first`).toEqual([]);
}

/** The codebook persisted on the database's default collection record. */
async function persistedCodebook(storage: MemoryStorage): Promise<PQCodebook | undefined> {
  return (await storage.getCollectionByName('default'))?.pqCodebook;
}

const SQ8_MODES: Array<{ label: string; config: Config }> = [
  { label: 'quantization scalar', config: { quantization: { type: 'scalar' } } },
  { label: 'compression sq8', config: { compression: { type: 'sq8' } } },
  { label: 'compression delta-sq8', config: { compression: { type: 'delta-sq8' } } },
];

// ============================================================================
// SQ8: single add(), addMany, update, import, recalibrate, ingest
// ============================================================================

describe.each(SQ8_MODES)('SQ8 stored-vector fidelity ($label)', ({ config }) => {
  const dimensions = 16;

  it('single add() calls: every vector decodes within half a step after reopen', async () => {
    const storage = new MemoryStorage();
    const vectors = makeVectors(120, dimensions, 11);
    const originals = new Map<string, Float32Array>();

    const db = await open(storage, 'single-add', dimensions, config);
    for (let i = 0; i < vectors.length; i++) {
      await db.add({ id: `v${i}`, vector: vectors[i] });
      originals.set(`v${i}`, vectors[i]);
    }
    await db.close();

    const reopened = await open(storage, 'single-add', dimensions, config);
    await expectSq8Fidelity(reopened, originals, vectors);
    await expectSelfRetrieval(reopened, originals);
    await reopened.close();
  });

  it('addMany calls whose later batches exceed the first batch range: no clamping', async () => {
    const storage = new MemoryStorage();
    const batches = [
      makeVectors(30, dimensions, 21, 0.5),
      makeVectors(30, dimensions, 22, 1.5),
      makeVectors(30, dimensions, 23, 3),
    ];
    const originals = new Map<string, Float32Array>();

    const db = await open(storage, 'add-many', dimensions, config);
    let n = 0;
    for (const batch of batches) {
      const docs: Document[] = batch.map((vector) => ({ id: `m${n++}`, vector }));
      await db.addMany(docs);
      for (const d of docs) originals.set(d.id, d.vector);
    }
    await db.close();

    const reopened = await open(storage, 'add-many', dimensions, config);
    await expectSq8Fidelity(reopened, originals, batches.flat());
    await expectSelfRetrieval(reopened, originals);
    await reopened.close();
  });

  it('a single addMany larger than calibrationSamples: unsampled vectors are not clamped', async () => {
    const storage = new MemoryStorage();
    const vectors = makeVectors(200, dimensions, 31);
    // Put the extreme values on vectors the stride sample skips.
    vectors[7] = makeVectors(1, dimensions, 32, 4)[0];
    vectors[13] = makeVectors(1, dimensions, 33, 4)[0];
    const originals = new Map(vectors.map((v, i) => [`s${i}`, v] as const));

    const sampled: Config = 'quantization' in config && config.quantization
      ? { quantization: { type: 'scalar', calibrationSamples: 10 } }
      : { compression: { ...config.compression!, calibrationSamples: 10 } };

    const db = await open(storage, 'sampled', dimensions, sampled);
    await db.addMany(vectors.map((vector, i) => ({ id: `s${i}`, vector })));
    await db.close();

    const reopened = await open(storage, 'sampled', dimensions, sampled);
    await expectSq8Fidelity(reopened, originals, vectors);
    await reopened.close();
  });

  it('update() with a vector outside the calibrated range: no clamping', async () => {
    const storage = new MemoryStorage();
    const vectors = makeVectors(40, dimensions, 41);
    const replacement = makeVectors(1, dimensions, 42, 5)[0];
    const originals = new Map(vectors.map((v, i) => [`u${i}`, v] as const));

    const db = await open(storage, 'update', dimensions, config);
    await db.addMany(vectors.map((vector, i) => ({ id: `u${i}`, vector })));
    await db.update('u3', { vector: replacement });
    originals.set('u3', replacement);
    await db.close();

    const reopened = await open(storage, 'update', dimensions, config);
    await expectSq8Fidelity(reopened, originals, [...vectors, replacement]);
    await reopened.close();
  });

  it('import (merge) of vectors outside the calibrated range: no clamping', async () => {
    const storage = new MemoryStorage();
    const first = makeVectors(40, dimensions, 51);
    const imported = makeVectors(40, dimensions, 52, 3);
    const originals = new Map<string, Float32Array>();

    const db = await open(storage, 'import', dimensions, config);
    await db.addMany(first.map((vector, i) => ({ id: `a${i}`, vector })));
    first.forEach((v, i) => originals.set(`a${i}`, v));

    const payload = {
      version: 1,
      collections: [
        {
          name: 'default',
          dimensions,
          documents: imported.map((v, i) => ({ id: `b${i}`, vector: Array.from(v) })),
        },
      ],
    };
    await db.import(new Blob([JSON.stringify(payload)]), { mode: 'merge' });
    imported.forEach((v, i) => originals.set(`b${i}`, v));
    await db.close();

    const reopened = await open(storage, 'import', dimensions, config);
    await expectSq8Fidelity(reopened, originals, [...first, ...imported]);
    await reopened.close();
  });

  it('importFrom() JSONL in batches whose later records exceed the first batch range: no clamping', async () => {
    const storage = new MemoryStorage();
    const vectors = Array.from({ length: 50 }, (_, i) => makeVectors(1, dimensions, 2000 + i, 0.25 + i / 10)[0]);
    const content = vectors
      .map((v, i) => JSON.stringify({ id: `j${i}`, vector: Array.from(v) }))
      .join('\n');

    const db = await open(storage, 'import-from', dimensions, config);
    const stats = await importFrom({ db, content, format: 'jsonl', batchSize: 10 });
    expect(stats.imported).toBe(vectors.length);
    await db.close();

    const originals = new Map(vectors.map((v, i) => [`j${i}`, v] as const));
    const reopened = await open(storage, 'import-from', dimensions, config);
    await expectSq8Fidelity(reopened, originals, vectors);
    await reopened.close();
  });

  it('ingest() across many batches with out-of-range later chunks: no clamping', async () => {
    const storage = new MemoryStorage();
    const chunkCount = 60;
    // The embedding scale grows with the chunk index, so every batch after the
    // first carries values outside the first batch's range.
    const vectorFor = (i: number): Float32Array =>
      makeVectors(1, dimensions, 1000 + i, 0.25 + i / 10)[0];
    const documents = Array.from({ length: chunkCount }, (_, i) => ({
      id: `doc${i}`,
      text: `Document number ${i}.`,
    }));
    const byText = new Map(documents.map((d, i) => [d.text, vectorFor(i)] as const));
    const embedder = async (texts: string[]): Promise<Float32Array[]> => texts.map((t) => byText.get(t)!);

    const db = await open(storage, 'ingest', dimensions, config);
    const result = await ingest(db, documents, { generateEmbeddings: true, embedder, batchSize: 10 });
    expect(result.chunkIds).toHaveLength(chunkCount);
    await db.close();

    const originals = new Map(result.chunkIds.map((id, i) => [id, vectorFor(i)] as const));
    const reopened = await open(storage, 'ingest', dimensions, config);
    await expectSq8Fidelity(reopened, originals, [...byText.values()]);
    await expectSelfRetrieval(reopened, originals);
    await reopened.close();
  });
});

describe('SQ8 quantization recalibrate()', () => {
  it('recalibrating with calibrationSamples below the collection size keeps every vector within the bound', async () => {
    const dimensions = 16;
    const storage = new MemoryStorage();
    const config: Config = { quantization: { type: 'scalar', calibrationSamples: 10 } };
    const vectors = makeVectors(100, dimensions, 61);
    vectors[5] = makeVectors(1, dimensions, 62, 4)[0];
    const originals = new Map(vectors.map((v, i) => [`r${i}`, v] as const));

    const db = await open(storage, 'recalibrate', dimensions, config);
    for (const [id, vector] of originals) {
      await db.add({ id, vector });
    }
    await db.recalibrate();
    await db.close();

    const reopened = await open(storage, 'recalibrate', dimensions, config);
    await expectSq8Fidelity(reopened, originals, vectors);
    await reopened.close();
  });
});

// ============================================================================
// PQ
// ============================================================================

describe('PQ stored-vector fidelity', () => {
  const dimensions = 16;
  const config: Config = {
    quantization: { type: 'pq', subvectors: 8, centroids: 16, calibrationSamples: 64, seed: 7 },
  };

  async function expectPqFidelity(
    storage: MemoryStorage,
    db: VectorDB,
    originals: Map<string, Float32Array>
  ): Promise<void> {
    const codebook = await persistedCodebook(storage);
    expect(codebook, 'a codebook is persisted once the training threshold is reached').toBeDefined();

    // The codebook must be trained on real data, not one vector: every
    // subspace has more than one distinct centroid.
    for (let p = 0; p < codebook!.subvectors; p++) {
      const distinct = new Set(codebook!.codebook[p].map((c) => Array.from(c).join(',')));
      expect(distinct.size, `subspace ${p} distinct centroids`).toBeGreaterThan(1);
    }

    // Per vector: the decoded vector is exactly the nearest-centroid
    // reconstruction of its own original (the PQ error bound), and close to
    // it. Random 16-d vectors have cosine ~0 to each other, so a vector
    // decoded as some other vector fails the floor; the mean is a quality
    // check on the codebook as a whole.
    const failures: string[] = [];
    let cosineSum = 0;
    for (const [id, original] of originals) {
      const doc = await db.get(id);
      if (!doc) {
        failures.push(`${id}: missing`);
        continue;
      }
      const own = pqDequantize(pqQuantize(original, codebook!), codebook!);
      const matchesOwnCode = own.every((x, d) => Math.abs(x - doc.vector[d]) < 1e-6);
      const lossless = original.every((x, d) => x === doc.vector[d]);
      if (!matchesOwnCode && !lossless) {
        failures.push(`${id}: decoded vector is neither its own PQ reconstruction nor the original`);
      }
      const similarity = cosine(original, doc.vector);
      cosineSum += similarity;
      if (similarity < 0.75) {
        failures.push(`${id}: cosine to original ${similarity.toFixed(3)} < 0.75`);
      }
    }
    expect(failures, `${failures.length} of ${originals.size} vectors failed`).toEqual([]);
    expect(cosineSum / originals.size, 'mean cosine to originals').toBeGreaterThan(0.93);
  }

  it('single add() calls: the codebook is trained on many vectors and each decodes to its own code', async () => {
    const storage = new MemoryStorage();
    const vectors = makeVectors(120, dimensions, 71);
    const originals = new Map(vectors.map((v, i) => [`p${i}`, v] as const));

    const db = await open(storage, 'pq-single', dimensions, config);
    for (const [id, vector] of originals) {
      await db.add({ id, vector });
    }
    await db.close();

    const reopened = await open(storage, 'pq-single', dimensions, config);
    await expectPqFidelity(storage, reopened, originals);
    await expectSelfRetrieval(reopened, originals);
    await reopened.close();
  });

  it('addMany calls below and then across the training threshold', async () => {
    const storage = new MemoryStorage();
    const vectors = makeVectors(100, dimensions, 72);
    const originals = new Map(vectors.map((v, i) => [`q${i}`, v] as const));
    const docs = [...originals].map(([id, vector]) => ({ id, vector }));

    const db = await open(storage, 'pq-many', dimensions, config);
    await db.addMany(docs.slice(0, 40));
    // Below the threshold nothing is trained yet: vectors are kept losslessly.
    expect(await persistedCodebook(storage)).toBeUndefined();
    expect((await db.get('q0'))!.vector).toEqual(vectors[0]);
    await db.addMany(docs.slice(40));
    await db.close();

    const reopened = await open(storage, 'pq-many', dimensions, config);
    await expectPqFidelity(storage, reopened, originals);
    await reopened.close();
  });

  it('the same seed gives the same codebook and codes in two databases', async () => {
    const vectors = makeVectors(80, dimensions, 73);
    const docs = vectors.map((vector, i) => ({ id: `s${i}`, vector }));

    const storageA = new MemoryStorage();
    const storageB = new MemoryStorage();
    const a = await open(storageA, 'seeded', dimensions, config);
    const b = await open(storageB, 'seeded', dimensions, config);
    await a.addMany(docs);
    await b.addMany(docs);
    await a.close();
    await b.close();

    const codebookA = await persistedCodebook(storageA);
    const codebookB = await persistedCodebook(storageB);
    expect(codebookA).toBeDefined();
    expect(codebookA).toEqual(codebookB);
    for (const { id } of docs) {
      expect(await storageA.getVector(id)).toEqual(await storageB.getVector(id));
    }
  });
});

// ============================================================================
// trainPQ seed
// ============================================================================

describe('trainPQ() seed', () => {
  const vectors = makeVectors(400, 32, 81);

  it('returns identical codebooks for the same seed', () => {
    const a = trainPQ(vectors, { subvectors: 8, centroids: 32, seed: 42 });
    const b = trainPQ(vectors, { subvectors: 8, centroids: 32, seed: 42 });
    expect(a).toEqual(b);
  });

  it('returns different codebooks for different seeds', () => {
    const a = trainPQ(vectors, { subvectors: 8, centroids: 32, seed: 1 });
    const b = trainPQ(vectors, { subvectors: 8, centroids: 32, seed: 2 });
    expect(a.codebook).not.toEqual(b.codebook);
  });

  it('seed 0 is a valid seed and is deterministic', () => {
    const a = trainPQ(vectors, { subvectors: 8, centroids: 32, seed: 0 });
    const b = trainPQ(vectors, { subvectors: 8, centroids: 32, seed: 0 });
    expect(a).toEqual(b);
  });
});

// ============================================================================
// Quantization and compression configured together
// ============================================================================

describe('quantization with compression also configured', () => {
  const dimensions = 16;

  it.each([
    { label: 'scalar', quantization: { type: 'scalar' as const } },
    {
      label: 'pq',
      quantization: { type: 'pq' as const, subvectors: 8, centroids: 16, calibrationSamples: 32, seed: 3 },
    },
  ])('$label quantization decodes with its own codec after reopen', async ({ quantization }) => {
    const storage = new MemoryStorage();
    const config: Config = { quantization, compression: { type: 'sq8' } };
    const vectors = makeVectors(60, dimensions, 91);
    const originals = new Map(vectors.map((v, i) => [`c${i}`, v] as const));

    const db = await open(storage, 'both', dimensions, config);
    await db.addMany([...originals].map(([id, vector]) => ({ id, vector })));
    await db.close();

    const reopened = await open(storage, 'both', dimensions, config);
    for (const [id, original] of originals) {
      const doc = await reopened.get(id);
      expect(doc!.vector.length).toBe(dimensions);
      expect(cosine(original, doc!.vector)).toBeGreaterThan(0.9);
    }
    await reopened.close();
  });
});
