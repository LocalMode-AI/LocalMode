/**
 * Main VectorDB implementation.
 */

import type {
  VectorDB,
  VectorDBConfig,
  Document,
  SearchOptions,
  SearchResult,
  AddManyOptions,
  ExportOptions,
  ImportOptions,
  RecalibrateOptions,
  DBStats,
  TypedFilterQuery,
  StoredDocument,
  Collection,
} from './types.js';
import type { ObjectSchema } from './generation/types.js';
import { DEFAULT_CONFIG } from './types.js';
import { HNSWIndex } from './hnsw/index.js';
import { createStorage, type Storage } from './storage/index.js';
import type { StorageAdapter } from './storage/types.js';
import { matchesFilter } from './query/filter.js';
import { LockManager } from './sync/locks.js';
import { Broadcaster } from './sync/broadcast.js';
import type { QuantizationConfig, ScalarCalibrationData, PQCodebook } from './quantization/types.js';
import {
  calibrate,
  scalarQuantize,
  scalarDequantize,
  isWithinCalibration,
} from './quantization/scalar.js';
import { trainPQ, pqQuantize, pqDequantize } from './quantization/pq.js';
import type { CompressionConfig } from './storage/compression.js';
import type { EmbeddingModel, ModelFingerprint } from './embeddings/types.js';
import { globalEventBus } from './events/index.js';
import { ValidationError } from './errors/index.js';

/**
 * Share of stored vectors that may be kept as lossless Float32 because they
 * fall outside the SQ8 range. Past it, the range is recomputed over every
 * stored vector and all codes are re-encoded. Bounding the share keeps the
 * collection close to 1 byte per dimension while making each widening rare
 * enough that its O(n) re-encode is amortized over many writes.
 */
const UNCOVERED_FRACTION = 0.1;

/** The codec that encodes stored vectors, if any. */
type VectorCodec = 'scalar' | 'pq' | 'compression';

/** A vector about to be written, or already stored, under an id. */
interface VectorEntry {
  id: string;
  vector: Float32Array;
}

/** Stride-sample at most `maxSamples` vectors (all of them when `maxSamples` is 0). */
function sampleStrided(vectors: Float32Array[], maxSamples: number): Float32Array[] {
  if (maxSamples <= 0 || vectors.length <= maxSamples) {
    return vectors;
  }
  const sampled: Float32Array[] = [];
  const step = vectors.length / maxSamples;
  for (let i = 0; i < maxSamples; i++) {
    sampled.push(vectors[Math.floor(i * step)]);
  }
  return sampled;
}

/**
 * Internal VectorDB implementation.
 */
export class VectorDBImpl<TMetadata extends Record<string, unknown> = Record<string, unknown>> implements VectorDB<TMetadata> {
  private storage: Storage | StorageAdapter;
  private index: HNSWIndex | null = null;
  private collectionId: string;
  private collectionName: string;
  private dimensions: number;
  private config: VectorDBConfig<TMetadata>;
  private initialized = false;
  private lockManager: LockManager | null = null;
  private broadcaster: Broadcaster | null = null;
  private schema: ObjectSchema<TMetadata> | undefined;

  /** Quantization config (if enabled) */
  private quantizationConfig: QuantizationConfig | undefined;
  /** Calibration data for scalar quantization */
  private calibration: ScalarCalibrationData | null = null;
  /** Trained codebook for product quantization */
  private pqCodebook: PQCodebook | null = null;
  /** Embedding model reference for drift detection */
  private model: EmbeddingModel | undefined;

  /** Storage compression config (if enabled) */
  compressionConfig: CompressionConfig | undefined;
  /** Calibration data for storage compression (separate from quantization calibration) */
  private compressionCalibration: ScalarCalibrationData | null = null;
  /** Delta calibration for delta-sq8 compression mode */
  private deltaCalibration: ScalarCalibrationData | null = null;
  /**
   * Ids whose stored vector is a lossless Float32Array although a codec is
   * active: outside the SQ8 range when written, or written before the PQ
   * codebook was trained.
   */
  private uncoveredIds = new Set<string>();

  constructor(
    config: VectorDBConfig<TMetadata>,
    collectionName = 'default',
    existingStorage?: Storage | StorageAdapter,
  ) {
    this.config = config;
    this.dimensions = config.dimensions;
    this.collectionName = collectionName;
    this.collectionId = collectionName; // Use name as ID for simplicity
    this.schema = config.schema;
    this.quantizationConfig = config.quantization;
    this.model = config.model;

    // Storage compression config (independent of quantization)
    const rawCompression = config.compression;
    this.compressionConfig = rawCompression && rawCompression.type !== 'none'
      ? rawCompression
      : undefined;

    if (existingStorage) {
      this.storage = existingStorage;
    } else if (typeof config.storage === 'object') {
      // Custom StorageAdapter instance passed via config
      this.storage = config.storage;
    } else {
      this.storage = createStorage(config.storage ?? 'indexeddb', config.name);
    }

    // Initialize sync features
    const syncConfig = { ...DEFAULT_CONFIG.sync, ...config.sync };
    if (syncConfig.enableLocking && config.storage !== 'memory') {
      this.lockManager = new LockManager(config.name);
    }
    if (syncConfig.enableBroadcast && config.storage !== 'memory') {
      this.broadcaster = new Broadcaster(config.name);
    }
  }

  /**
   * Initialize the database and load the index.
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    await this.storage.open();

    // Check if collection exists, create if not
    let collection = await this.storage.getCollectionByName(this.collectionName);
    if (!collection) {
      collection = {
        id: this.collectionId,
        name: this.collectionName,
        dimensions: this.dimensions,
        createdAt: Date.now(),
      };

      // Store model fingerprint on new collections if model is provided
      if (this.model) {
        collection.modelFingerprint = {
          modelId: this.model.modelId,
          provider: this.model.provider,
          dimensions: this.model.dimensions,
        };
      }

      await this.storage.createCollection(collection);
    } else {
      this.collectionId = collection.id;
      // Validate dimensions match
      if (collection.dimensions !== this.dimensions) {
        throw new Error(
          `Dimension mismatch: expected ${this.dimensions}, stored collection has ${collection.dimensions}`
        );
      }
    }

    // Restore calibration data from collection if present
    if (collection.calibration) {
      this.calibration = collection.calibration;
    }

    // Restore PQ codebook from collection if present
    if (collection.pqCodebook) {
      this.pqCodebook = collection.pqCodebook;
    }

    // Restore storage compression calibration from collection if present
    if (collection.compressionCalibration) {
      this.compressionCalibration = collection.compressionCalibration;
    }
    if (collection.deltaCalibration) {
      this.deltaCalibration = collection.deltaCalibration;
    }

    // Warn if both compression and quantization are enabled
    if (this.compressionConfig && this.quantizationConfig) {
      console.warn(
        'Storage compression has no effect when vector quantization is already enabled. ' +
        'Quantization already stores vectors as Uint8Array (1 byte/dim). ' +
        'Compression is most useful when quantization is NOT enabled.'
      );
    }

    // Model fingerprint drift detection
    if (this.model) {
      const currentFingerprint: ModelFingerprint = {
        modelId: this.model.modelId,
        provider: this.model.provider,
        dimensions: this.model.dimensions,
      };

      if (collection.modelFingerprint) {
        // Compare stored fingerprint with current model
        const stored = collection.modelFingerprint;
        if (
          stored.modelId !== currentFingerprint.modelId ||
          stored.provider !== currentFingerprint.provider
        ) {
          // Same dimensions but different model — emit drift event
          if (stored.dimensions === currentFingerprint.dimensions) {
            const docCount = await this.storage.countDocuments(this.collectionId);
            globalEventBus.emit('modelDriftDetected', {
              collection: this.collectionName,
              storedModel: stored,
              currentModel: currentFingerprint,
              documentCount: docCount,
            });
          }
          // Dimension mismatch is already caught above by the dimension check
        }
      } else {
        // No stored fingerprint — first use, save current model's fingerprint
        collection.modelFingerprint = currentFingerprint;
        await this.storage.updateCollection(collection);
      }
    }

    // Load or create index
    const savedIndex = await this.storage.loadIndex(this.collectionId);
    const vectors = await this.loadAllVectorsForIndex();

    if (savedIndex) {
      this.index = HNSWIndex.deserialize(savedIndex, vectors, this.config.indexOptions);
    } else {
      this.index = new HNSWIndex(this.dimensions, this.config.indexOptions);
      // Add any existing vectors to the index
      for (const [id, vector] of vectors) {
        this.index.add(id, vector);
      }
    }

    this.initialized = true;
  }

  /**
   * Load all vectors from storage, decompressing/dequantizing as necessary.
   * Returns Float32Array vectors for the HNSW index (which always uses Float32).
   */
  private async loadAllVectorsForIndex(): Promise<Map<string, Float32Array>> {
    const raw = await this.storage.getAllVectors(this.collectionId);
    const codec = this.codec();

    // Decompress/dequantize any Uint8Array vectors for the HNSW index
    const result = new Map<string, Float32Array>();
    this.uncoveredIds.clear();
    for (const [id, stored] of raw) {
      result.set(id, this.decompressFromStorage(stored));
      if (codec && stored instanceof Float32Array) {
        this.uncoveredIds.add(id);
      }
    }
    return result;
  }

  /**
   * Ensure the database is initialized.
   */
  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error('Database not initialized. Call initialize() or use createVectorDB().');
    }
  }

  /**
   * Save the index to storage.
   */
  private async saveIndex(): Promise<void> {
    if (!this.index) return;
    const serialized = this.index.serialize();
    await this.storage.saveIndex(this.collectionId, serialized);
  }

  /**
   * Persist calibration data (scalar) or codebook (PQ) to the collection record.
   */
  private async saveCalibration(): Promise<void> {
    const collection = await this.storage.getCollectionByName(this.collectionName);
    if (!collection) return;

    if (this.calibration) {
      collection.calibration = this.calibration;
    }

    if (this.pqCodebook) {
      collection.pqCodebook = this.pqCodebook;
    }

    await this.storage.updateCollection(collection);
  }

  /**
   * The codec that encodes stored vectors. Quantization takes precedence:
   * with both `quantization` and `compression` set, the vectors are already
   * one byte per code, so compression is not applied (and not used to decode).
   */
  private codec(): VectorCodec | null {
    if (this.quantizationConfig) {
      return this.quantizationConfig.type === 'pq' ? 'pq' : 'scalar';
    }
    return this.compressionConfig ? 'compression' : null;
  }

  /** The SQ8 range of the active codec, or null when it has none (yet). */
  private scalarCalibration(): ScalarCalibrationData | null {
    const codec = this.codec();
    if (codec === 'scalar') return this.calibration;
    if (codec === 'compression') return this.compressionCalibration;
    return null;
  }

  /**
   * Set the SQ8 range of the active codec to span every given vector, so all
   * of them encode without clamping. No sampling: a range taken from a sample
   * would clamp the vectors outside it.
   */
  private applyScalarCalibration(vectors: Float32Array[]): void {
    const calibration = calibrate(vectors);
    if (this.codec() === 'scalar') {
      this.calibration = calibration;
      return;
    }

    this.compressionCalibration = calibration;

    // The delta-sq8 record is kept for the shape of the stored collection;
    // stored vectors are encoded against the shared range above.
    if (this.compressionConfig?.type === 'delta-sq8' && vectors.length > 1) {
      const maxSamples = this.compressionConfig.calibrationSamples ?? 1000;
      const sampled = sampleStrided(vectors, maxSamples);
      if (sampled.length > 1) {
        const dimensions = sampled[0].length;
        const deltas: Float32Array[] = [];
        for (let i = 1; i < sampled.length; i++) {
          const delta = new Float32Array(dimensions);
          for (let d = 0; d < dimensions; d++) {
            delta[d] = sampled[i][d] - sampled[i - 1][d];
          }
          deltas.push(delta);
        }
        this.deltaCalibration = calibrate(deltas);
      }
    }
  }

  /** Persist the SQ8 range of the active codec to the collection record. */
  private async saveScalarCalibration(): Promise<void> {
    if (this.codec() === 'scalar') {
      await this.saveCalibration();
    } else {
      await this.saveCompressionCalibration();
    }
  }

  /**
   * Train the PQ codebook from the given vectors, stride-sampled to
   * `calibrationSamples`.
   */
  private trainCodebook(vectors: Float32Array[]): void {
    const config = this.quantizationConfig;
    if (!config || config.type !== 'pq') return;

    const maxSamples = config.calibrationSamples ?? 1000;
    this.pqCodebook = trainPQ(sampleStrided(vectors, maxSamples), {
      subvectors: config.subvectors,
      centroids: config.centroids,
      maxIterations: config.maxIterations,
      seed: config.seed,
      calibrationSamples: 0, // Already sampled above
    });
  }

  /**
   * Collection size at which the PQ codebook is trained:
   * `max(centroids, calibrationSamples)`, or `centroids` when
   * `calibrationSamples` is 0 (train on all vectors).
   */
  private pqTrainingThreshold(): number {
    const config = this.quantizationConfig;
    if (!config || config.type !== 'pq') return Infinity;
    const centroids = config.centroids ?? 256;
    const samples = config.calibrationSamples ?? 1000;
    return Math.max(1, centroids, samples > 0 ? samples : 0);
  }

  /**
   * Encode a vector for storage with the active codec.
   *
   * Returns the vector unchanged (stored losslessly) when there is no codec,
   * when the PQ codebook is not trained yet, or when the vector falls outside
   * the SQ8 range: SQ8 never stores a clamped code.
   */
  private encodeForStorage(vector: Float32Array): Float32Array | Uint8Array {
    const codec = this.codec();
    if (codec === 'pq') {
      return this.pqCodebook ? pqQuantize(vector, this.pqCodebook) : vector;
    }
    if (codec === 'scalar' || codec === 'compression') {
      const calibration = this.scalarCalibration();
      return calibration && isWithinCalibration(vector, calibration)
        ? scalarQuantize(vector, calibration)
        : vector;
    }
    return vector;
  }

  /** Record whether the vector stored under `id` is lossless while a codec is active. */
  private trackStored(id: string, stored: Float32Array | Uint8Array): void {
    if (this.codec() && stored instanceof Float32Array) {
      this.uncoveredIds.add(id);
    } else {
      this.uncoveredIds.delete(id);
    }
  }

  /** Encode, store and track one vector (the index is updated by the caller). */
  private async storeVector(id: string, collectionId: string, vector: Float32Array): Promise<void> {
    const stored = this.encodeForStorage(vector);
    await this.storage.addVector({ id, collectionId, vector: stored });
    this.trackStored(id, stored);
  }

  /**
   * The vectors of every stored document except `excludeIds`, read from the
   * in-memory index: the originals for vectors written in this session, the
   * decoded vectors for those loaded from storage.
   */
  private async indexedVectors(excludeIds: Set<string>): Promise<VectorEntry[]> {
    const entries: VectorEntry[] = [];
    const docs = await this.storage.getAllDocuments(this.collectionId);
    for (const doc of docs) {
      if (excludeIds.has(doc.id)) continue;
      const vector = this.index!.getVector(doc.id);
      if (vector) entries.push({ id: doc.id, vector });
    }
    return entries;
  }

  /** Re-encode stored vectors under the current codec state. */
  private async reencodeStored(
    entries: VectorEntry[],
    options?: RecalibrateOptions
  ): Promise<void> {
    const total = entries.length;
    for (let i = 0; i < total; i++) {
      options?.abortSignal?.throwIfAborted();
      await this.storeVector(entries[i].id, this.collectionId, entries[i].vector);
      options?.onProgress?.(i + 1, total);
    }
  }

  /**
   * Bring the active codec into a state that covers a batch about to be
   * written to the current collection. Called before any of the batch is
   * stored.
   *
   * - PQ: no codebook until the collection (after this write) holds
   *   {@link pqTrainingThreshold} vectors; until then vectors are stored
   *   losslessly. When the threshold is reached, the codebook is trained on
   *   every stored and incoming vector and the stored ones are re-encoded.
   * - SQ8 (scalar quantization or compression): the first write calibrates on
   *   its own vectors. Afterwards a vector outside the range is stored
   *   losslessly. When the lossless share would exceed
   *   {@link UNCOVERED_FRACTION}, the range is recomputed over every stored and
   *   incoming vector and the stored ones are re-encoded, so no code is ever
   *   clamped.
   */
  private async prepareCodecForWrite(incoming: VectorEntry[]): Promise<void> {
    const codec = this.codec();
    if (!codec || incoming.length === 0) return;

    const incomingIds = new Set(incoming.map((e) => e.id));
    let replaced = 0;
    for (const id of incomingIds) {
      if (this.index!.has(id)) replaced++;
    }
    const totalAfter = this.index!.size - replaced + incomingIds.size;

    if (codec === 'pq') {
      if (this.pqCodebook || totalAfter < this.pqTrainingThreshold()) return;
      const existing = await this.indexedVectors(incomingIds);
      this.trainCodebook([...existing.map((e) => e.vector), ...incoming.map((e) => e.vector)]);
      await this.saveCalibration();
      await this.reencodeStored(existing);
      return;
    }

    let calibration = this.scalarCalibration();
    if (!calibration) {
      this.applyScalarCalibration(incoming.map((e) => e.vector));
      await this.saveScalarCalibration();
      calibration = this.scalarCalibration()!;
    }

    let uncoveredAfter = 0;
    for (const id of this.uncoveredIds) {
      if (!incomingIds.has(id)) uncoveredAfter++;
    }
    for (const entry of incoming) {
      if (!isWithinCalibration(entry.vector, calibration)) uncoveredAfter++;
    }
    if (uncoveredAfter <= UNCOVERED_FRACTION * totalAfter) return;

    const existing = await this.indexedVectors(incomingIds);
    this.applyScalarCalibration([...existing.map((e) => e.vector), ...incoming.map((e) => e.vector)]);
    await this.saveScalarCalibration();
    await this.reencodeStored(existing);
  }

  /**
   * Persist storage compression calibration data to the collection record.
   */
  private async saveCompressionCalibration(): Promise<void> {
    const collection = await this.storage.getCollectionByName(this.collectionName);
    if (!collection) return;

    if (this.compressionCalibration) {
      collection.compressionCalibration = this.compressionCalibration;
    }

    if (this.deltaCalibration) {
      collection.deltaCalibration = this.deltaCalibration;
    }

    if (this.compressionConfig) {
      collection.compression = { type: this.compressionConfig.type };
    }

    await this.storage.updateCollection(collection);
  }

  /**
   * Decode a stored vector to Float32Array.
   *
   * Float32Array payloads (no codec, or stored losslessly) are returned as is.
   * Codes are decoded with the active codec; codes written under a different
   * configuration fall back to whichever codec state the collection carries.
   */
  private decompressFromStorage(stored: Float32Array | Uint8Array): Float32Array {
    if (stored instanceof Float32Array) {
      return stored;
    }

    const codec = this.codec();
    if (codec === 'pq' && this.pqCodebook) {
      return pqDequantize(stored, this.pqCodebook);
    }
    if (codec === 'scalar' && this.calibration) {
      return scalarDequantize(stored, this.calibration);
    }
    if (codec === 'compression' && this.compressionCalibration) {
      return scalarDequantize(stored, this.compressionCalibration);
    }

    if (this.pqCodebook && stored.length === this.pqCodebook.subvectors) {
      return pqDequantize(stored, this.pqCodebook);
    }
    if (this.calibration && stored.length === this.dimensions) {
      return scalarDequantize(stored, this.calibration);
    }
    if (this.compressionCalibration && stored.length === this.dimensions) {
      return scalarDequantize(stored, this.compressionCalibration);
    }

    // Last resort: reinterpret as Float32Array
    return new Float32Array(stored);
  }

  // ============================================
  // Public API
  // ============================================

  async add(doc: Document<TMetadata>): Promise<void> {
    this.ensureInitialized();

    if (!doc.id) {
      throw new Error('Document must have an id');
    }

    if (!doc.vector || !(doc.vector instanceof Float32Array)) {
      throw new Error('Document must have a Float32Array vector');
    }

    if (doc.vector.length !== this.dimensions) {
      throw new Error(
        `Vector dimension mismatch: expected ${this.dimensions}, got ${doc.vector.length}`
      );
    }

    // Validate metadata against schema if provided
    if (this.schema && doc.metadata !== undefined) {
      try {
        this.schema.parse(doc.metadata);
      } catch (err) {
        throw new Error(
          `Metadata validation failed for document "${doc.id}": ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    const operation = async (): Promise<void> => {
      const now = Date.now();

      // Make the codec cover this vector (calibrate, widen or train as needed)
      await this.prepareCodecForWrite([{ id: doc.id, vector: doc.vector }]);

      // Store document metadata (cast to storage layer's untyped format)
      const storedDoc: StoredDocument = {
        id: doc.id,
        collectionId: this.collectionId,
        metadata: doc.metadata as Record<string, unknown> | undefined,
        createdAt: now,
        updatedAt: now,
      };
      await this.storage.addDocument(storedDoc);

      // Store vector (encoded by the active codec, or lossless)
      await this.storeVector(doc.id, this.collectionId, doc.vector);

      // Add to HNSW index with original Float32Array
      this.index!.add(doc.id, doc.vector);

      // Save index periodically (could optimize with batching)
      await this.saveIndex();

      // Notify other tabs
      this.broadcaster?.notifyDocumentAdded(this.collectionId, doc.id);
    };

    // Use write lock if available
    if (this.lockManager) {
      await this.lockManager.withWriteLock(this.collectionId, operation);
    } else {
      await operation();
    }
  }

  async addMany(docs: Document<TMetadata>[], options?: AddManyOptions): Promise<void> {
    this.ensureInitialized();

    const batchSize = options?.batchSize ?? 100;
    const total = docs.length;
    let completed = 0;

    // Validate every document before anything is written, so the codec is
    // prepared from valid vectors only and a bad document writes nothing.
    for (const doc of docs) {
      if (!doc.id) {
        throw new Error('All documents must have an id');
      }

      if (!doc.vector || !(doc.vector instanceof Float32Array)) {
        throw new Error('All documents must have a Float32Array vector');
      }

      if (doc.vector.length !== this.dimensions) {
        throw new Error(
          `Vector dimension mismatch: expected ${this.dimensions}, got ${doc.vector.length}`
        );
      }

      // Validate metadata against schema if provided
      if (this.schema && doc.metadata !== undefined) {
        try {
          this.schema.parse(doc.metadata);
        } catch (err) {
          throw new Error(
            `Metadata validation failed for document "${doc.id}": ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    }

    // Make the codec cover the whole call (calibrate, widen or train as needed)
    await this.prepareCodecForWrite(docs.map((d) => ({ id: d.id, vector: d.vector })));

    for (let i = 0; i < docs.length; i += batchSize) {
      const batch = docs.slice(i, i + batchSize);

      for (const doc of batch) {
        const now = Date.now();

        // Store document metadata (cast to storage layer's untyped format)
        await this.storage.addDocument({
          id: doc.id,
          collectionId: this.collectionId,
          metadata: doc.metadata as Record<string, unknown> | undefined,
          createdAt: now,
          updatedAt: now,
        });

        // Store vector (encoded by the active codec, or lossless)
        await this.storeVector(doc.id, this.collectionId, doc.vector);

        // Add to HNSW index with original Float32Array
        this.index!.add(doc.id, doc.vector);
      }

      completed += batch.length;
      options?.onProgress?.(completed, total);
    }

    // Save index after all additions
    await this.saveIndex();
  }

  async search(vector: Float32Array, options?: SearchOptions<TMetadata>): Promise<SearchResult<TMetadata>[]> {
    this.ensureInitialized();

    if (vector.length !== this.dimensions) {
      throw new Error(
        `Query vector dimension mismatch: expected ${this.dimensions}, got ${vector.length}`
      );
    }

    const k = options?.k ?? 10;
    const threshold = options?.threshold;
    const filter = options?.filter;
    const includeVectors = options?.includeVectors ?? false;

    // If we have a filter, we need to search more candidates and filter
    const searchK = filter ? k * 10 : k;
    const rawResults = await this.index!.search(vector, searchK);

    const results: SearchResult<TMetadata>[] = [];

    for (const result of rawResults) {
      // Apply threshold
      if (threshold !== undefined && result.score < threshold) {
        continue;
      }

      // Get document metadata
      const doc = await this.storage.getDocument(result.id);
      if (!doc) continue;

      // Apply filter
      if (filter && !matchesFilter(doc.metadata, filter)) {
        continue;
      }

      const searchResult: SearchResult<TMetadata> = {
        id: result.id,
        score: result.score,
        metadata: doc.metadata as TMetadata | undefined,
      };

      if (includeVectors) {
        // Return decompressed/dequantized vector
        const stored = await this.storage.getVector(result.id);
        if (stored) {
          searchResult.vector = this.decompressFromStorage(stored);
        }
      }

      results.push(searchResult);

      // Stop if we have enough results
      if (results.length >= k) {
        break;
      }
    }

    return results;
  }

  async get(id: string): Promise<(Document<TMetadata> & { metadata?: TMetadata }) | null> {
    this.ensureInitialized();

    const doc = await this.storage.getDocument(id);
    if (!doc || doc.collectionId !== this.collectionId) {
      return null;
    }

    const stored = await this.storage.getVector(id);
    if (!stored) {
      return null;
    }

    // Decompress / dequantize as needed
    const vector = this.decompressFromStorage(stored);

    return {
      id: doc.id,
      vector,
      metadata: doc.metadata as TMetadata | undefined,
    };
  }

  async update(id: string, updates: Partial<Omit<Document<TMetadata>, 'id'>>): Promise<void> {
    this.ensureInitialized();

    const operation = async (): Promise<void> => {
      const existingDoc = await this.storage.getDocument(id);
      if (!existingDoc || existingDoc.collectionId !== this.collectionId) {
        throw new Error(`Document not found: ${id}`);
      }

      const now = Date.now();

      // Update metadata
      if (updates.metadata !== undefined) {
        await this.storage.addDocument({
          ...existingDoc,
          metadata: updates.metadata as Record<string, unknown> | undefined,
          updatedAt: now,
        });
      }

      // Update vector
      if (updates.vector !== undefined) {
        if (updates.vector.length !== this.dimensions) {
          throw new Error(
            `Vector dimension mismatch: expected ${this.dimensions}, got ${updates.vector.length}`
          );
        }

        // Make the codec cover the new vector, then store it encoded (or lossless)
        await this.prepareCodecForWrite([{ id, vector: updates.vector }]);
        await this.storeVector(id, this.collectionId, updates.vector);

        // Update HNSW index with original Float32Array
        this.index!.add(id, updates.vector);
        await this.saveIndex();
      }

      // Notify other tabs
      this.broadcaster?.notifyDocumentUpdated(this.collectionId, id);
    };

    if (this.lockManager) {
      await this.lockManager.withWriteLock(this.collectionId, operation);
    } else {
      await operation();
    }
  }

  async delete(id: string): Promise<void> {
    this.ensureInitialized();

    const operation = async (): Promise<void> => {
      await this.storage.deleteDocument(id);
      await this.storage.deleteVector(id);
      this.index!.delete(id);
      this.uncoveredIds.delete(id);
      await this.saveIndex();

      // Notify other tabs
      this.broadcaster?.notifyDocumentDeleted(this.collectionId, id);
    };

    if (this.lockManager) {
      await this.lockManager.withWriteLock(this.collectionId, operation);
    } else {
      await operation();
    }
  }

  async deleteMany(ids: string[]): Promise<void> {
    this.ensureInitialized();

    for (const id of ids) {
      await this.storage.deleteDocument(id);
      await this.storage.deleteVector(id);
      this.index!.delete(id);
      this.uncoveredIds.delete(id);
    }

    await this.saveIndex();
  }

  async deleteWhere(filter: TypedFilterQuery<TMetadata>): Promise<number> {
    this.ensureInitialized();

    const docs = await this.storage.getAllDocuments(this.collectionId);
    let deleted = 0;

    for (const doc of docs) {
      if (matchesFilter(doc.metadata, filter)) {
        await this.storage.deleteDocument(doc.id);
        await this.storage.deleteVector(doc.id);
        this.index!.delete(doc.id);
        this.uncoveredIds.delete(doc.id);
        deleted++;
      }
    }

    if (deleted > 0) {
      await this.saveIndex();
    }

    return deleted;
  }

  collection(name: string): VectorDB<TMetadata> {
    // Create a new VectorDB instance for the collection
    const collectionDb = new VectorDBImpl<TMetadata>(this.config, name, this.storage);
    // Note: The collection needs to be initialized before use
    // This is a sync method, so we return an uninitialized instance
    // The user should await operations which will trigger initialization
    return new Proxy(collectionDb as VectorDB<TMetadata>, {
      get: (target, prop: string | symbol) => {
        const targetAny = target as unknown as Record<string | symbol, unknown>;
        const value = targetAny[prop];
        if (typeof value === 'function' && prop !== 'collection') {
          return async (...args: unknown[]) => {
            await collectionDb.initialize();
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        return value;
      },
    });
  }

  async stats(): Promise<DBStats> {
    this.ensureInitialized();

    const collections = await this.storage.getAllCollections();
    let totalCount = 0;

    for (const col of collections) {
      totalCount += await this.storage.countDocuments(col.id);
    }

    const sizeBytes = await this.storage.estimateSize();

    return {
      count: totalCount,
      collections: collections.map((c) => c.name),
      sizeBytes,
      version: 1,
    };
  }

  async clear(): Promise<void> {
    this.ensureInitialized();

    const operation = async (): Promise<void> => {
      await this.storage.clearCollection(this.collectionId);
      // Destroy GPU on old index before creating new one
      this.index?.destroyGPU();
      this.index = new HNSWIndex(this.dimensions, this.config.indexOptions);
      this.calibration = null;
      this.pqCodebook = null;
      this.compressionCalibration = null;
      this.deltaCalibration = null;
      this.uncoveredIds.clear();

      // Clear calibration / codebook / compression metadata from stored collection
      const collection = await this.storage.getCollectionByName(this.collectionName);
      if (collection) {
        collection.calibration = undefined;
        collection.pqCodebook = undefined;
        collection.compressionCalibration = undefined;
        collection.deltaCalibration = undefined;
        collection.compression = undefined;
        await this.storage.updateCollection(collection);
      }

      // Notify other tabs
      this.broadcaster?.notifyCollectionCleared(this.collectionId);
    };

    if (this.lockManager) {
      await this.lockManager.withWriteLock(this.collectionId, operation);
    } else {
      await operation();
    }
  }

  async close(): Promise<void> {
    if (this.index) {
      await this.saveIndex();
      // Clean up GPU resources if initialized
      this.index.destroyGPU();
    }
    await this.storage.close();

    // Clean up sync resources
    this.broadcaster?.close();
    this.broadcaster = null;

    this.initialized = false;
  }

  /**
   * Recalibrate quantization from current vectors and re-quantize all stored vectors.
   *
   * SQ8 recomputes the range over every stored vector (no sampling, so no
   * stored component is clamped); PQ retrains the codebook on the stored
   * vectors, stride-sampled to `calibrationSamples`, even when the collection
   * is below the size at which training runs automatically. The source is the
   * in-memory index: the originals for vectors written in this session, the
   * decoded vectors for those loaded from storage.
   *
   * This is useful when the distribution of vectors has changed significantly
   * since the initial calibration (e.g., after many updates/deletes).
   *
   * @param options - Options including AbortSignal and progress callback.
   * @throws Error if quantization is not enabled on this VectorDB.
   */
  async recalibrate(options?: RecalibrateOptions): Promise<void> {
    this.ensureInitialized();

    if (!this.quantizationConfig) {
      throw new Error(
        'Cannot recalibrate: quantization is not enabled on this VectorDB. ' +
        'Create the database with quantization: { type: "scalar" } or { type: "pq" } to enable it.'
      );
    }

    options?.abortSignal?.throwIfAborted();

    // Step 1: Read all vectors from HNSW index (Float32Array, in-memory)
    const entries = await this.indexedVectors(new Set());
    if (entries.length === 0) {
      return; // Nothing to recalibrate
    }

    options?.abortSignal?.throwIfAborted();

    // Step 2: Recalibrate / retrain codebook
    const vectors = entries.map((e) => e.vector);
    if (this.quantizationConfig.type === 'pq') {
      this.trainCodebook(vectors);
    } else {
      this.applyScalarCalibration(vectors);
    }
    await this.saveCalibration();

    options?.abortSignal?.throwIfAborted();

    // Step 3: Re-quantize and update stored vectors
    await this.reencodeStored(entries, options);
  }

  /**
   * Get the collection name.
   */
  getCollectionName(): string {
    return this.collectionName;
  }

  /**
   * Get the collection ID.
   */
  getCollectionId(): string {
    return this.collectionId;
  }

  /**
   * Get the internal storage adapter (for advanced usage like reindexing).
   */
  getStorage(): Storage | StorageAdapter {
    return this.storage;
  }

  /**
   * Get the HNSW index (for advanced usage like reindexing).
   */
  getIndex(): HNSWIndex | null {
    return this.index;
  }

  /**
   * Get the database name from config.
   */
  getDBName(): string {
    return this.config.name;
  }

  /**
   * Get the lock manager (for advanced usage).
   */
  getLockManager(): LockManager | null {
    return this.lockManager;
  }

  /**
   * Get the broadcaster (for advanced usage).
   */
  getBroadcaster(): Broadcaster | null {
    return this.broadcaster;
  }

  async export(options?: ExportOptions): Promise<Blob> {
    this.ensureInitialized();

    const format = options?.format ?? 'json';
    const collections = options?.collections;
    const includeVectors = options?.includeVectors ?? true;

    const exportData: {
      version: number;
      collections: Array<{
        name: string;
        dimensions: number;
        documents: Array<{
          id: string;
          metadata?: Record<string, unknown>;
          vector?: number[];
        }>;
      }>;
    } = {
      version: 1,
      collections: [],
    };

    const allCollections = await this.storage.getAllCollections();
    const targetCollections = collections
      ? allCollections.filter((c) => collections.includes(c.name))
      : allCollections;

    for (const col of targetCollections) {
      const docs = await this.storage.getAllDocuments(col.id);
      const colData: (typeof exportData.collections)[0] = {
        name: col.name,
        dimensions: col.dimensions,
        documents: [],
      };

      for (const doc of docs) {
        const docData: (typeof colData.documents)[0] = {
          id: doc.id,
          metadata: doc.metadata,
        };

        if (includeVectors) {
          const stored = await this.storage.getVector(doc.id);
          if (stored) {
            // Decompress/dequantize for export to ensure portability (Float32 output)
            if (col.id === this.collectionId) {
              // Current collection — use instance helpers for decompression
              docData.vector = Array.from(this.decompressFromStorage(stored));
            } else if (col.pqCodebook && stored instanceof Uint8Array) {
              const dequantized = pqDequantize(stored, col.pqCodebook);
              docData.vector = Array.from(dequantized);
            } else if (col.compressionCalibration && stored instanceof Uint8Array) {
              const decompressed = scalarDequantize(stored, col.compressionCalibration);
              docData.vector = Array.from(decompressed);
            } else if (col.calibration && stored instanceof Uint8Array) {
              const dequantized = scalarDequantize(stored, col.calibration);
              docData.vector = Array.from(dequantized);
            } else {
              docData.vector = Array.from(stored);
            }
          }
        }

        colData.documents.push(docData);
      }

      exportData.collections.push(colData);
    }

    if (format === 'json') {
      return new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    } else {
      // Binary format (MessagePack or similar could be used here)
      // For now, just use JSON
      return new Blob([JSON.stringify(exportData)], { type: 'application/octet-stream' });
    }
  }

  async import(data: Blob, options?: ImportOptions): Promise<void> {
    this.ensureInitialized();

    const mode = options?.mode ?? 'merge';
    const text = await data.text();
    const importData = JSON.parse(text) as {
      version: number;
      collections: Array<{
        name: string;
        dimensions: number;
        documents: Array<{
          id: string;
          metadata?: Record<string, unknown>;
          vector?: number[];
        }>;
      }>;
    };

    if (mode === 'replace') {
      await this.storage.clear();
      this.index?.destroyGPU();
      this.index = new HNSWIndex(this.dimensions, this.config.indexOptions);
      this.calibration = null;
      this.pqCodebook = null;
      this.compressionCalibration = null;
      this.deltaCalibration = null;
      this.uncoveredIds.clear();
    }

    let completed = 0;
    let total = 0;
    for (const col of importData.collections) {
      total += col.documents.length;
    }

    for (const colData of importData.collections) {
      // Create collection if it doesn't exist
      let collection: Collection | null = await this.storage.getCollectionByName(colData.name);
      if (!collection) {
        collection = {
          id: colData.name,
          name: colData.name,
          dimensions: colData.dimensions,
          createdAt: Date.now(),
        };
        await this.storage.createCollection(collection);
      }

      // Vectors of the current collection go through the active codec; other
      // collections are stored as Float32.
      const isCurrentCollection = collection.id === this.collectionId;

      if (isCurrentCollection) {
        await this.prepareCodecForWrite(
          colData.documents
            .filter((d) => d.vector)
            .map((d) => ({ id: d.id, vector: new Float32Array(d.vector!) }))
        );
      }

      // Import documents
      for (const docData of colData.documents) {
        if (docData.vector) {
          const vector = new Float32Array(docData.vector);
          const now = Date.now();

          await this.storage.addDocument({
            id: docData.id,
            collectionId: collection.id,
            metadata: docData.metadata,
            createdAt: now,
            updatedAt: now,
          });

          if (isCurrentCollection) {
            await this.storeVector(docData.id, collection.id, vector);
          } else {
            await this.storage.addVector({
              id: docData.id,
              collectionId: collection.id,
              vector,
            });
          }

          // Add to index if this is the current collection
          if (isCurrentCollection) {
            this.index!.add(docData.id, vector);
          }
        }

        completed++;
        options?.onProgress?.(completed, total);
      }
    }

    await this.saveIndex();
  }
}

/**
 * Create a new VectorDB instance.
 *
 * @param config - Configuration options for the database.
 * @returns Initialized VectorDB instance ready for use.
 *
 * @example
 * ```typescript
 * // Standard VectorDB
 * const db = await createVectorDB({
 *   name: 'my-db',
 *   dimensions: 384,
 * });
 *
 * // With scalar quantization (4x storage reduction)
 * const quantizedDb = await createVectorDB({
 *   name: 'quantized-db',
 *   dimensions: 384,
 *   quantization: { type: 'scalar' },
 * });
 *
 * // With product quantization (32x storage reduction for 384-dim)
 * const pqDb = await createVectorDB({
 *   name: 'pq-db',
 *   dimensions: 384,
 *   quantization: { type: 'pq' },
 * });
 * ```
 *
 * @throws {ValidationError} If `encryption.enabled` is `true` — encryption at
 * rest is not implemented by `createVectorDB()`; use `encryptionMiddleware()`
 * via `wrapVectorDB()` instead.
 * @see {@link wrapVectorDB} and `encryptionMiddleware()` for metadata encryption.
 */
export async function createVectorDB<TMetadata extends Record<string, unknown> = Record<string, unknown>>(
  config: VectorDBConfig<TMetadata>
): Promise<VectorDB<TMetadata>> {
  // The deprecated `encryption` option was never wired to storage. Refuse it
  // rather than let callers believe their data is encrypted at rest.
  if (config.encryption?.enabled) {
    throw new ValidationError(
      'The createVectorDB() encryption option is not supported: data would be stored unencrypted',
      'Remove `encryption` from the config and wrap the database instead: ' +
        "const { key } = await deriveEncryptionKey(passphrase); " +
        'const secureDb = wrapVectorDB({ db, middleware: [encryptionMiddleware({ key })] }). ' +
        'This encrypts document metadata; vectors stay plaintext so the index can search them.'
    );
  }

  // Merge enableGPU convenience flag into indexOptions.gpu
  const indexOptions = {
    ...DEFAULT_CONFIG.indexOptions,
    ...config.indexOptions,
  };

  if (config.enableGPU) {
    indexOptions.gpu = {
      enabled: true,
      ...indexOptions.gpu,
    };
  }

  const db = new VectorDBImpl<TMetadata>({
    ...config,
    storage: config.storage ?? DEFAULT_CONFIG.storage,
    indexOptions,
  });

  await db.initialize();
  return db;
}
