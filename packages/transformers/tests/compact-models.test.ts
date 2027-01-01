/**
 * The compact models have only 8-bit weights, and one of them has no image side.
 * Checks which files the provider asks for. Transformers.js is mocked at its
 * module boundary; the provider code under test runs unmodified.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<{ fn: string; id: string; options: Record<string, unknown> }> = [];

vi.mock('@huggingface/transformers', () => {
  const record = (fn: string, result: unknown = {}) => ({
    from_pretrained: vi.fn(async (id: string, options: Record<string, unknown> = {}) => {
      calls.push({ fn, id, options });
      return result;
    }),
  });
  const textModel = async () => ({ text_embeds: { data: new Float32Array(512).fill(1), dims: [1, 512] } });
  return {
    env: { backends: { onnx: { wasm: {} } }, useCustomCache: false },
    pipeline: vi.fn(async (task: string, id: string, options: Record<string, unknown>) => {
      calls.push({ fn: `pipeline:${task}`, id, options });
      return Object.assign(async () => ({ data: new Float32Array(384), dims: [1, 384] }), { dispose: vi.fn() });
    }),
    AutoTokenizer: record('AutoTokenizer', () => ({})),
    AutoProcessor: record('AutoProcessor'),
    AutoModelForSequenceClassification: record('AutoModelForSequenceClassification'),
    CLIPTextModelWithProjection: record('CLIPTextModelWithProjection', textModel),
    CLIPVisionModelWithProjection: record('CLIPVisionModelWithProjection'),
  };
});

import {
  createTransformers,
  EMBEDDING_MODELS,
  MULTIMODAL_EMBEDDING_MODELS,
  RERANKER_MODELS,
} from '../src/index.js';

describe('compact models', () => {
  const settings = { quantized: true, device: 'wasm' } as const;

  beforeEach(() => {
    calls.length = 0;
  });

  it('loads the sentence-matching model from its 8-bit file', async () => {
    const id = EMBEDDING_MODELS.PARAPHRASE_MULTILINGUAL_MINILM_COMPACT;
    expect(id).toBe('LocalMode-AI/paraphrase-multilingual-MiniLM-L12-v2-compact');
    await createTransformers().embedding(id, settings).doEmbed({ values: ['Hola'] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ id, options: { dtype: 'q8', device: 'wasm' } });
  });

  it('searches with the CLIP text model without asking for an image model', async () => {
    const id = MULTIMODAL_EMBEDDING_MODELS.MULTILINGUAL_CLIP_VIT_B_32_TEXT_COMPACT;
    expect(id).toBe('LocalMode-AI/multilingual-clip-vit-b-32-text-compact');
    const model = createTransformers().multimodalEmbedding(id, settings);
    const { embeddings } = await model.doEmbed({ values: ['ein Hund'] });
    expect(embeddings[0]).toHaveLength(model.dimensions);
    expect(model.dimensions).toBe(512);
    expect(calls.map((call) => call.fn).sort()).toEqual(['AutoTokenizer', 'CLIPTextModelWithProjection']);
    expect(calls.find((call) => call.fn === 'CLIPTextModelWithProjection')).toMatchObject({
      id,
      options: { dtype: 'q8', device: 'wasm' },
    });
  });

  it('loads the 8-language reranker from its 8-bit file', async () => {
    const id = RERANKER_MODELS.HS_RERANK_1_COMPACT;
    expect(id).toBe('LocalMode-AI/hs-rerank-1-compact');
    // The mocked model returns no scores; only the load options matter here.
    await createTransformers().reranker(id, settings).doRerank({ query: 'q', documents: ['d'] }).catch(() => undefined);
    expect(calls.find((call) => call.fn === 'AutoModelForSequenceClassification')).toMatchObject({
      id,
      options: { dtype: 'q8', device: 'wasm' },
    });
  });
});
