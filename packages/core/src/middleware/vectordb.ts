/**
 * VectorDB Middleware Wrapper
 *
 * Wrap a VectorDB instance with middleware for extensibility.
 *
 * @packageDocumentation
 */

import type {
  VectorDB,
  Document,
  SearchOptions,
  SearchResult,
  TypedFilterQuery,
  AddManyOptions,
  ExportOptions,
  ImportOptions,
  DBStats,
} from '../types.js';
import type { ImportedDocument, VectorDBMiddleware } from './types.js';

/**
 * Options for wrapping a VectorDB with middleware.
 *
 * @typeParam TMetadata - Shape of the metadata object.
 */
export interface WrapVectorDBOptions<TMetadata extends Record<string, unknown> = Record<string, unknown>> {
  /** The VectorDB instance to wrap */
  db: VectorDB<TMetadata>;

  /** Middleware to apply */
  middleware: VectorDBMiddleware | VectorDBMiddleware[];
}

/**
 * Run `transform` over every document of an export payload and return the
 * re-serialized payload. A payload without a collection list is returned as is,
 * for the database to reject.
 */
async function transformImport(
  data: Blob,
  transform: NonNullable<VectorDBMiddleware['beforeImport']>
): Promise<Blob> {
  const payload = JSON.parse(await data.text()) as {
    collections?: Array<{
      documents: Array<{ id: string; metadata?: Record<string, unknown>; vector?: number[] }>;
    }>;
  };
  if (!Array.isArray(payload?.collections)) return data;

  for (const collection of payload.collections) {
    for (let i = 0; i < collection.documents.length; i++) {
      const { id, metadata, vector, ...rest } = collection.documents[i];
      const document: ImportedDocument = {
        id,
        metadata,
        ...(vector ? { vector: new Float32Array(vector) } : {}),
      };
      const result = await transform(document);
      collection.documents[i] = {
        ...rest,
        id: result.id,
        metadata: result.metadata,
        vector: result.vector ? Array.from(result.vector) : undefined,
      };
    }
  }

  return new Blob([JSON.stringify(payload)], { type: data.type });
}

/**
 * Compose multiple middleware into a single middleware.
 *
 * @example
 * ```typescript
 * import { composeVectorDBMiddleware, loggingMiddleware, cachingMiddleware } from '@localmode/core';
 *
 * const middleware = composeVectorDBMiddleware([
 *   loggingMiddleware({ level: 'info' }),
 *   cachingMiddleware({ ttlMs: 60000 }),
 * ]);
 * ```
 */
export function composeVectorDBMiddleware(
  middlewares: VectorDBMiddleware[]
): VectorDBMiddleware {
  const updaters = middlewares.filter((mw) => mw.beforeUpdate);
  const importers = middlewares.filter((mw) => mw.beforeImport);

  return {
    beforeAdd: async (doc: Document) => {
      let result = doc;
      for (const mw of middlewares) {
        if (mw.beforeAdd) {
          result = await mw.beforeAdd(result);
        }
      }
      return result;
    },

    afterAdd: async (doc: Document) => {
      for (const mw of middlewares) {
        if (mw.afterAdd) {
          await mw.afterAdd(doc);
        }
      }
    },

    wrapGet: async ({ doGet, id }) => {
      let run = doGet;
      for (let i = middlewares.length - 1; i >= 0; i--) {
        const wrapGet = middlewares[i].wrapGet;
        if (wrapGet) {
          const next = run;
          run = () => wrapGet({ doGet: next, id });
        }
      }
      return run();
    },

    afterGet: async (doc: Document | undefined) => {
      let result = doc;
      for (const mw of middlewares) {
        if (mw.afterGet) {
          result = await mw.afterGet(result);
        }
      }
      return result;
    },

    beforeDelete: async (id: string) => {
      for (const mw of middlewares) {
        if (mw.beforeDelete) {
          const allowed = await mw.beforeDelete(id);
          if (!allowed) return false;
        }
      }
      return true;
    },

    afterDelete: async (id: string) => {
      for (const mw of middlewares) {
        if (mw.afterDelete) {
          await mw.afterDelete(id);
        }
      }
    },

    beforeSearch: async (query: Float32Array, options: SearchOptions) => {
      let q = query;
      let opts = options;
      for (const mw of middlewares) {
        if (mw.beforeSearch) {
          const result = await mw.beforeSearch(q, opts);
          q = result.query;
          opts = result.options;
        }
      }
      return { query: q, options: opts };
    },

    wrapSearch: async ({ doSearch, query, options }) => {
      let run = doSearch;
      for (let i = middlewares.length - 1; i >= 0; i--) {
        const wrapSearch = middlewares[i].wrapSearch;
        if (wrapSearch) {
          const next = run;
          run = () => wrapSearch({ doSearch: next, query, options });
        }
      }
      return run();
    },

    afterSearch: async (results: SearchResult[]) => {
      let r = results;
      for (const mw of middlewares) {
        if (mw.afterSearch) {
          r = await mw.afterSearch(r);
        }
      }
      return r;
    },

    beforeUpdate:
      updaters.length === 0
        ? undefined
        : async (updates, context) => {
            let result = updates;
            for (const mw of updaters) {
              result = await mw.beforeUpdate!(result, context);
            }
            return result;
          },

    // Unset when no member needs it, because import() parses its payload for it
    beforeImport:
      importers.length === 0
        ? undefined
        : async (document) => {
            let result = document;
            for (const mw of importers) {
              result = await mw.beforeImport!(result);
            }
            return result;
          },

    forCollection: (name: string) =>
      composeVectorDBMiddleware(middlewares.map((mw) => mw.forCollection?.(name) ?? mw)),

    afterUpdate: async (id: string) => {
      for (const mw of middlewares) {
        if (mw.afterUpdate) {
          await mw.afterUpdate(id);
        }
      }
    },

    afterDeleteWhere: async (deletedCount: number) => {
      for (const mw of middlewares) {
        if (mw.afterDeleteWhere) {
          await mw.afterDeleteWhere(deletedCount);
        }
      }
    },

    afterImport: async () => {
      for (const mw of middlewares) {
        if (mw.afterImport) {
          await mw.afterImport();
        }
      }
    },

    beforeClear: async () => {
      for (const mw of middlewares) {
        if (mw.beforeClear) {
          const allowed = await mw.beforeClear();
          if (!allowed) return false;
        }
      }
      return true;
    },

    afterClear: async () => {
      for (const mw of middlewares) {
        if (mw.afterClear) {
          await mw.afterClear();
        }
      }
    },

    onError: async (error: Error, operation: string) => {
      for (const mw of middlewares) {
        if (mw.onError) {
          const suppress = await mw.onError(error, operation);
          if (suppress) return true;
        }
      }
      return false;
    },
  };
}

/**
 * Wrap a VectorDB with middleware.
 *
 * Creates a proxy that intercepts operations and applies middleware. Databases
 * returned by `collection()` are wrapped with the same middleware.
 *
 * `export()` is not intercepted: it returns documents as stored, so an
 * encrypted database exports ciphertext.
 *
 * @example
 * ```typescript
 * import { createVectorDB, wrapVectorDB } from '@localmode/core';
 *
 * const db = await createVectorDB({ name: 'my-db', dimensions: 384 });
 *
 * const wrappedDb = wrapVectorDB({
 *   db,
 *   middleware: {
 *     beforeAdd: (doc) => {
 *       console.log('Adding document:', doc.id);
 *       return doc;
 *     },
 *     afterSearch: (results) => {
 *       console.log('Found', results.length, 'results');
 *       return results;
 *     },
 *   },
 * });
 * ```
 */
export function wrapVectorDB<TMetadata extends Record<string, unknown> = Record<string, unknown>>(
  options: WrapVectorDBOptions<TMetadata>
): VectorDB<TMetadata> {
  const { db } = options;
  const middleware = Array.isArray(options.middleware)
    ? composeVectorDBMiddleware(options.middleware)
    : options.middleware;

  // Reports the error to onError; returns `fallback` when the handler
  // suppresses it (returns true), otherwise rethrows the original error.
  const handleError = async <T>(error: Error, operation: string, fallback: T): Promise<T> => {
    if (middleware.onError && (await middleware.onError(error, operation)) === true) {
      return fallback;
    }
    throw error;
  };

  // Create wrapped DB object
  const wrapped: VectorDB<TMetadata> = {
    // Wrap add with middleware
    async add(document: Document<TMetadata>): Promise<void> {
      try {
        let doc = document;
        if (middleware.beforeAdd) {
          doc = await middleware.beforeAdd(doc as Document) as Document<TMetadata>;
        }
        await db.add(doc);
        if (middleware.afterAdd) {
          await middleware.afterAdd(doc as Document);
        }
      } catch (error) {
        await handleError(error as Error, 'add', undefined);
      }
    },

    // Wrap addMany with middleware
    async addMany(documents: Document<TMetadata>[], addOptions?: AddManyOptions): Promise<void> {
      try {
        let docs = documents;
        if (middleware.beforeAdd) {
          docs = [];
          for (const d of documents) {
            docs.push(await middleware.beforeAdd(d as Document) as Document<TMetadata>);
          }
        }
        await db.addMany(docs, addOptions);
        if (middleware.afterAdd) {
          for (const d of docs) {
            await middleware.afterAdd(d as Document);
          }
        }
      } catch (error) {
        await handleError(error as Error, 'addMany', undefined);
      }
    },

    // Wrap get with middleware
    async get(id: string): Promise<(Document<TMetadata> & { metadata?: TMetadata }) | null> {
      try {
        const doGet = () => db.get(id) as Promise<Document | null>;
        const result = middleware.wrapGet
          ? ((await middleware.wrapGet({ doGet, id })) as Document<TMetadata> | null)
          : await db.get(id);
        if (middleware.afterGet && result) {
          const processed = await middleware.afterGet(result as Document);
          return (processed as (Document<TMetadata> & { metadata?: TMetadata })) ?? null;
        }
        return result;
      } catch (error) {
        return handleError(error as Error, 'get', null);
      }
    },

    // Wrap update
    async update(id: string, updates: Partial<Omit<Document<TMetadata>, 'id'>>): Promise<void> {
      try {
        let changes = updates;
        if (middleware.beforeUpdate) {
          changes = (await middleware.beforeUpdate(updates as Partial<Omit<Document, 'id'>>, {
            id,
            getDocument: async () => {
              const stored = (await db.get(id)) as Document | null;
              if (!stored || !middleware.afterGet) return stored;
              return (await middleware.afterGet(stored)) ?? null;
            },
          })) as Partial<Omit<Document<TMetadata>, 'id'>>;
        }
        await db.update(id, changes);
        if (middleware.afterUpdate) {
          await middleware.afterUpdate(id);
        }
      } catch (error) {
        await handleError(error as Error, 'update', undefined);
      }
    },

    // Wrap delete with middleware
    async delete(id: string): Promise<void> {
      try {
        if (middleware.beforeDelete) {
          const allowed = await middleware.beforeDelete(id);
          if (!allowed) return;
        }
        await db.delete(id);
        if (middleware.afterDelete) {
          await middleware.afterDelete(id);
        }
      } catch (error) {
        await handleError(error as Error, 'delete', undefined);
      }
    },

    // Wrap deleteMany (pass-through)
    async deleteMany(ids: string[]): Promise<void> {
      try {
        if (middleware.beforeDelete) {
          for (const id of ids) {
            const allowed = await middleware.beforeDelete(id);
            if (!allowed) {
              // Skip this id - for simplicity we process all or none
              return;
            }
          }
        }
        await db.deleteMany(ids);
        if (middleware.afterDelete) {
          for (const id of ids) {
            await middleware.afterDelete(id);
          }
        }
      } catch (error) {
        await handleError(error as Error, 'deleteMany', undefined);
      }
    },

    // Wrap deleteWhere
    async deleteWhere(filter: TypedFilterQuery<TMetadata>): Promise<number> {
      try {
        const deletedCount = await db.deleteWhere(filter);
        if (middleware.afterDeleteWhere) {
          await middleware.afterDeleteWhere(deletedCount);
        }
        return deletedCount;
      } catch (error) {
        return handleError(error as Error, 'deleteWhere', 0);
      }
    },

    // Wrap search with middleware
    async search(query: Float32Array, searchOptions?: SearchOptions<TMetadata>): Promise<SearchResult<TMetadata>[]> {
      try {
        let q = query;
        let opts: SearchOptions = searchOptions ?? {};

        if (middleware.beforeSearch) {
          const result = await middleware.beforeSearch(q, opts);
          q = result.query;
          opts = result.options;
        }

        const doSearch = () => db.search(q, opts as SearchOptions<TMetadata>) as Promise<SearchResult[]>;
        let results = (
          middleware.wrapSearch
            ? await middleware.wrapSearch({ doSearch, query: q, options: opts })
            : await doSearch()
        ) as SearchResult<TMetadata>[];

        if (middleware.afterSearch) {
          results = await middleware.afterSearch(results as SearchResult[]) as SearchResult<TMetadata>[];
        }

        return results;
      } catch (error) {
        return handleError(error as Error, 'search', []);
      }
    },

    // Wrap collection: the same middleware applies inside it
    collection(name: string): VectorDB<TMetadata> {
      return wrapVectorDB({
        db: db.collection(name),
        middleware: middleware.forCollection?.(name) ?? middleware,
      });
    },

    // Wrap stats (pass-through)
    async stats(): Promise<DBStats> {
      return db.stats();
    },

    // Wrap clear with middleware
    async clear(): Promise<void> {
      try {
        if (middleware.beforeClear) {
          const allowed = await middleware.beforeClear();
          if (!allowed) return;
        }
        await db.clear();
        if (middleware.afterClear) {
          await middleware.afterClear();
        }
      } catch (error) {
        await handleError(error as Error, 'clear', undefined);
      }
    },

    // Wrap close (pass-through)
    async close(): Promise<void> {
      return db.close();
    },

    // Wrap export (pass-through)
    async export(exportOptions?: ExportOptions): Promise<Blob> {
      return db.export(exportOptions);
    },

    // Wrap import
    async import(data: Blob, importOptions?: ImportOptions): Promise<void> {
      try {
        const payload = middleware.beforeImport
          ? await transformImport(data, middleware.beforeImport)
          : data;
        await db.import(payload, importOptions);
        if (middleware.afterImport) {
          await middleware.afterImport();
        }
      } catch (error) {
        await handleError(error as Error, 'import', undefined);
      }
    },

    // Pass-through for recalibrate
    async recalibrate(recalibrateOptions?: Parameters<VectorDB['recalibrate']>[0]): Promise<void> {
      return db.recalibrate(recalibrateOptions);
    },

    // Pass-through for lock manager
    getLockManager() {
      return db.getLockManager();
    },

    // Pass-through for broadcaster
    getBroadcaster() {
      return db.getBroadcaster();
    },
  };

  // importFrom() reads `dimensions`, which the database keeps outside the
  // VectorDB interface; forward it so a wrapped database can be imported into.
  if ('dimensions' in db) {
    Object.defineProperty(wrapped, 'dimensions', {
      get: () => (db as unknown as { dimensions: number }).dimensions,
    });
  }

  return wrapped;
}
