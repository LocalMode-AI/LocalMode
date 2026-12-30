/**
 * @file model-load-retry.test.ts
 * @description A failed model load is recoverable without reloading the page:
 * the same hook instance can dismiss the error, start a new load, and finish
 * the work the failed load interrupted. Only the injected model is a double;
 * its first inference rejects the way a dropped download does.
 */

import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type {
  EmbeddingModel,
  KnowledgeBaseEngine,
  MultimodalEmbeddingModel,
  RawDocument,
  ZeroShotImageClassificationModel,
} from '@localmode/core';
import { useModelLoad } from '../src/utilities/use-model-load.js';
import { usePhotoLibrary } from '../src/hooks/use-photo-library.js';
import { useKnowledgeBase } from '../src/hooks/use-knowledge-base.js';

let counter = 0;
/** The load registry is module-level, so each test uses its own ids. */
function uniqueId(label: string): string {
  counter += 1;
  return `model-load-retry:${label}:${counter}`;
}

/** Swallow a rejection that the hook also reports through `error`. */
const ignore = () => {};

/** An embedding model whose first `failures` calls reject like a lost connection. */
function flakyEmbeddingModel(id: string, failures: number) {
  let remaining = failures;
  const embeddings = (count: number) => {
    if (remaining > 0) {
      remaining -= 1;
      throw new Error(`Failed to fetch ${id}`);
    }
    return {
      embeddings: Array.from({ length: count }, () => new Float32Array([1, 0, 0, 0])),
      usage: { tokens: count },
      response: { modelId: id, timestamp: new Date() },
    };
  };
  const model = {
    modelId: id,
    provider: 'mock',
    dimensions: 4,
    maxEmbeddingsPerCall: 100,
    supportsParallelCalls: true,
    supportedModalities: ['text', 'image'],
    doEmbed: vi.fn(async ({ values }: { values: string[] }) => embeddings(values.length)),
    doEmbedImage: vi.fn(async ({ images }: { images: unknown[] }) => embeddings(images.length)),
  };
  return model;
}

/** `embed()` retries a failed call twice by default, so one failed load is three calls. */
const ONE_FAILED_LOAD = 3;

describe('useModelLoad after a failed load', () => {
  it('clearError() returns to idle with no error, and load() then succeeds', async () => {
    const key = uniqueId('clear-error');
    const warmup = vi.fn().mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValue(1);
    const { result } = renderHook(() =>
      useModelLoad({ key, create: () => ({ modelId: key }), warmup })
    );

    await act(async () => {
      await result.current.load().catch(ignore);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('Failed to fetch');

    act(() => result.current.clearError());
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();

    await act(async () => {
      await result.current.load();
    });
    expect(result.current.status).toBe('ready');
    expect(warmup).toHaveBeenCalledTimes(2);
  });

  it('clearError() leaves a load in progress and a loaded model alone', async () => {
    const key = uniqueId('clear-error-noop');
    let finish!: () => void;
    const warmup = () => new Promise<void>((resolve) => (finish = resolve));
    const { result } = renderHook(() =>
      useModelLoad({ key, create: () => ({ modelId: key }), warmup })
    );

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.load();
    });
    act(() => result.current.clearError());
    expect(result.current.status).toBe('loading');

    await act(async () => {
      finish();
      await pending;
    });
    act(() => result.current.clearError());
    expect(result.current.status).toBe('ready');
  });

  it('calls a factory again on load() when it threw the first time', async () => {
    const key = uniqueId('factory');
    const model = { modelId: key };
    const create = vi
      .fn(() => model)
      .mockImplementationOnce(() => {
        throw new Error('no adapter');
      });
    const warmup = vi.fn(async () => {});
    const { result } = renderHook(() => useModelLoad({ key, create, warmup }));

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('no adapter');

    await act(async () => {
      await result.current.load();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.model).toBe(model);
    expect(warmup).toHaveBeenCalledWith(model);
  });
});

describe('usePhotoLibrary after a failed load', () => {
  const classifier = {
    modelId: 'mock-zero-shot',
    provider: 'mock',
    async doClassifyZeroShot({ images, candidateLabels }: { images: unknown[]; candidateLabels: string[] }) {
      return {
        results: images.map(() => ({ labels: candidateLabels, scores: candidateLabels.map(() => 0.5) })),
        usage: { durationMs: 1 },
        response: { modelId: 'mock-zero-shot', timestamp: new Date() },
      };
    },
  } as unknown as ZeroShotImageClassificationModel;

  const library = (modelId: string, models: Record<string, ReturnType<typeof flakyEmbeddingModel>>) =>
    renderHook(() =>
      usePhotoLibrary({
        modelId,
        createEmbeddingModel: (id) => models[id] as unknown as MultimodalEmbeddingModel,
        createZeroShotClassifier: () => classifier,
        labelPresets: { photo: { labels: ['animal', 'food'] } },
      })
    );

  const photo = (name: string) => new File([name], name, { type: 'image/png' });

  it('clearError() dismisses the load error and loadModel() loads again', async () => {
    const id = uniqueId('photo');
    const { result } = library(id, { [id]: flakyEmbeddingModel(id, ONE_FAILED_LOAD) });

    await act(async () => {
      await result.current.loadModel().catch(ignore);
    });
    expect(result.current.modelStatus).toBe('error');
    expect(result.current.error).toBe('Embedding failed after 3 attempts');

    act(() => result.current.clearError());
    expect(result.current.error).toBeNull();
    expect(result.current.modelStatus).toBe('idle');

    await act(async () => {
      await result.current.loadModel();
    });
    expect(result.current.modelReady).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('a second library with the same model can ingest once the model is ready', async () => {
    const id = uniqueId('photo-shared');
    const models = { [id]: flakyEmbeddingModel(id, 0) };
    const first = library(id, models);
    await act(async () => {
      await first.result.current.loadModel();
    });

    const second = library(id, models);
    expect(second.result.current.modelReady).toBe(true);
    await act(async () => {
      await second.result.current.ingest([photo('cat.png')]);
    });
    expect(second.result.current.error).toBeNull();
    expect(second.result.current.photos.map((p) => [p.processing, p.category])).toEqual([
      [false, 'animal'],
    ]);
  });

  it('loadModel() finishes the re-index that a failed model switch interrupted', async () => {
    const a = uniqueId('photo-a');
    const b = uniqueId('photo-b');
    const { result } = library(a, {
      [a]: flakyEmbeddingModel(a, 0),
      [b]: flakyEmbeddingModel(b, ONE_FAILED_LOAD),
    });
    await act(async () => {
      await result.current.loadModel();
      await result.current.ingest([photo('cat.png'), photo('pizza.png')]);
    });
    expect(result.current.photos.every((p) => !p.processing)).toBe(true);

    act(() => result.current.requestModel(b));
    act(() => result.current.confirmModelSwitch());
    await waitFor(() => expect(result.current.modelStatus).toBe('error'), { timeout: 15_000 });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.photos.every((p) => p.processing)).toBe(true);

    await act(async () => {
      await result.current.loadModel();
    });
    await waitFor(() => expect(result.current.photos.every((p) => !p.processing)).toBe(true));
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.modelReady).toBe(true);
  }, 30_000);
});

describe('useKnowledgeBase after a failed load', () => {
  function makeEngine(): KnowledgeBaseEngine {
    const docs: RawDocument[] = [];
    return {
      kind: 'core',
      ingest: async (incoming: RawDocument[]) => {
        docs.push(...incoming);
        return { chunks: incoming.length };
      },
      search: async () => [],
      ask: async () => ({ answer: '', sources: [], durationMs: 0 }),
      removeDocument: async () => {},
      clear: async () => {
        docs.length = 0;
      },
      stats: async () => ({ documents: docs.length, chunks: docs.length, dimensions: 4 }),
    } as unknown as KnowledgeBaseEngine;
  }

  const session = (
    embeddingModelId: string,
    models: Record<string, ReturnType<typeof flakyEmbeddingModel>>
  ) =>
    renderHook(() =>
      useKnowledgeBase({
        createEngine: async () => makeEngine(),
        createEmbeddingModel: (id) => models[id] as unknown as EmbeddingModel,
        embeddingModelId,
      })
    );

  const note = { title: 'Note', text: 'Water the plants.', source: 'text' as const };

  it('clearError() dismisses the load error and the same documents can be added again', async () => {
    const id = uniqueId('kb');
    const { result } = session(id, { [id]: flakyEmbeddingModel(id, ONE_FAILED_LOAD) });
    await waitFor(() => expect(result.current.engine).not.toBeNull());

    let added: boolean | undefined;
    await act(async () => {
      added = await result.current.addDocuments([note]);
    });
    expect(added).toBe(false);
    expect(result.current.modelStatus).toBe('error');
    expect(result.current.error).toBe('Embedding failed after 3 attempts');
    expect(result.current.documents).toHaveLength(0);

    act(() => result.current.clearError());
    expect(result.current.error).toBeNull();
    expect(result.current.modelStatus).toBe('idle');

    await act(async () => {
      added = await result.current.addDocuments([note]);
    });
    expect(added).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.documents.map((d) => d.title)).toEqual(['Note']);
  });

  it('loadModel() finishes the re-ingest that a failed model switch interrupted', async () => {
    const a = uniqueId('kb-a');
    const b = uniqueId('kb-b');
    const { result } = session(a, {
      [a]: flakyEmbeddingModel(a, 0),
      [b]: flakyEmbeddingModel(b, ONE_FAILED_LOAD),
    });
    await waitFor(() => expect(result.current.engine).not.toBeNull());
    await act(async () => {
      await result.current.addDocuments([note]);
    });

    act(() => result.current.setEmbeddingModelId(b));
    await waitFor(() => expect(result.current.modelStatus).toBe('error'), { timeout: 15_000 });
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.engine).toBeNull();

    await act(async () => {
      await result.current.loadModel();
    });
    await waitFor(() => expect(result.current.engine).not.toBeNull());
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.stats).toEqual({ documents: 1, chunks: 1, dimensions: 4 });
  }, 30_000);
});
