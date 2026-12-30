// @vitest-environment jsdom
/**
 * @file block-load-retry.test.ts
 * @description A block whose model download fails must say so, let the user
 * dismiss the message, and load the model on the next try without a page
 * reload. The real blocks, primitives, hooks and core functions run here; only
 * the model providers are doubles, with a network that can be switched off.
 */
import { act, createElement, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { click, mount, typeInto, type Mounted } from './_equivalence-dom';

/** The one switch of these tests: while `down`, every model call fails like a lost connection. */
const network = vi.hoisted(() => ({ down: true }));

const models = vi.hoisted(() => {
  const online = () => {
    if (network.down) throw new Error('Failed to fetch model.onnx');
  };
  const usage = { tokens: 1, durationMs: 1 };
  const response = (modelId: string) => ({ modelId, timestamp: new Date() });
  const vectors = (count: number) => Array.from({ length: count }, (_, i) => new Float32Array([1, i, 0]));
  const embedding = (id: string) => ({
    modelId: `transformers:${id}`,
    provider: 'transformers',
    dimensions: 3,
    maxEmbeddingsPerCall: 100,
    supportsParallelCalls: false,
    supportedModalities: ['text', 'image'],
    doEmbed: async ({ values }: { values: string[] }) => {
      online();
      return { embeddings: vectors(values.length), usage, response: response(id) };
    },
    doEmbedImage: async ({ images }: { images: unknown[] }) => {
      online();
      return { embeddings: vectors(images.length), usage, response: response(id) };
    },
  });
  const classifier = (id: string) => ({
    modelId: `transformers:${id}`,
    provider: 'transformers',
    labels: ['POSITIVE', 'NEGATIVE'],
    doClassify: async ({ texts }: { texts: string[] }) => {
      online();
      return { results: texts.map(() => ({ label: 'POSITIVE', score: 0.9 })), usage, response: response(id) };
    },
  });
  const zeroShot = (id: string) => ({
    modelId: `transformers:${id}`,
    provider: 'transformers',
    doClassifyZeroShot: async ({ texts, candidateLabels }: { texts: string[]; candidateLabels: string[] }) => {
      online();
      return {
        results: texts.map(() => ({ labels: candidateLabels, scores: candidateLabels.map((_, i) => 0.9 - i / 10) })),
        usage,
        response: response(id),
      };
    },
  });
  const languageModel = (id: string) => ({
    modelId: `webllm:${id}`,
    provider: 'webllm',
    contextLength: 4096,
    doGenerate: async () => {
      online();
      return { text: 'Hi', finishReason: 'stop', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, durationMs: 1 } };
    },
  });
  return { embedding, classifier, zeroShot, languageModel };
});

vi.mock('@localmode/transformers', () => ({
  isModelCached: async () => false,
  transformers: {
    embedding: models.embedding,
    multimodalEmbedding: models.embedding,
    classifier: models.classifier,
    zeroShot: models.zeroShot,
    zeroShotImageClassifier: models.zeroShot,
    languageModel: models.languageModel,
    questionAnswering: (id: string) => ({ modelId: id, provider: 'transformers' }),
    documentQA: (id: string) => ({ modelId: id, provider: 'transformers' }),
    ocr: (id: string) => ({ modelId: id, provider: 'transformers' }),
    reranker: (id: string) => ({ modelId: id, provider: 'transformers' }),
  },
}));
vi.mock('@localmode/wllama', () => ({ wllama: { reranker: (id: string) => ({ modelId: id, provider: 'wllama' }) } }));
vi.mock('@localmode/pdfjs', () => ({ extractPDFText: async () => ({ pages: [], pageCount: 0, text: '' }) }));
vi.mock('@localmode/webllm', async () => ({
  ...(await import('../../../packages/webllm/src/models')),
  isModelCached: async () => false,
  webllm: { languageModel: models.languageModel },
}));

vi.setConfig({ testTimeout: 30_000 });

let view: Mounted | undefined;

const container = () => {
  if (!view) throw new Error('no block is mounted');
  return view.container;
};
const text = () => container().textContent ?? '';
/** What the block tells the user went wrong; an empty string when it shows no error. */
const alertText = () =>
  [...container().querySelectorAll('[role="alert"]')].map((alert) => alert.textContent).join(' ');
const button = (name: string | RegExp) =>
  [...container().querySelectorAll('button')].find((b) => {
    const label = b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '';
    return typeof name === 'string' ? label === name : name.test(label);
  });
const press = async (name: string | RegExp) => {
  const target = button(name);
  if (!target) throw new Error(`no button ${name} in: ${text()}`);
  expect(target.disabled, `${name} is enabled`).toBe(false);
  await click(target);
};
/** Let effects, model calls and re-renders run until `check` stops throwing. */
const until = (check: () => void) =>
  vi.waitFor(
    async () => {
      await act(async () => {});
      check();
    },
    { timeout: 4000, interval: 20 },
  );

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);

beforeEach(() => {
  network.down = true;
  unhandled.length = 0;
  process.on('unhandledRejection', onUnhandled);
  // jsdom has no layout, so it ships none of these.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
  window.matchMedia = vi.fn(() => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { requestAdapter: async () => ({ features: new Set(), limits: {}, info: {} }) },
  });
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  process.off('unhandledRejection', onUnhandled);
  expect(unhandled).toEqual([]);
});

/** `embed()` tries three times and then reports this, with the network error as its cause. */
const EMBEDDING_FAILED = 'Embedding failed after 3 attempts';

describe('photo blocks', () => {
  const cases: Array<[string, () => Promise<ComponentType>]> = [
    ['duplicate-finder', async () => (await import('@/app/blocks/photo/duplicate-finder/duplicate-finder')).DuplicateFinderBlock],
    ['smart-gallery', async () => (await import('@/app/blocks/photo/smart-gallery/smart-gallery')).SmartGalleryBlock],
    ['image-search', async () => (await import('@/app/blocks/photo/image-search/image-search')).ImageSearchBlock],
    ['photo-categorizer', async () => (await import('@/app/blocks/photo/photo-categorizer/photo-categorizer')).PhotoCategorizerBlock],
  ];
  // The blocks of the photo category share one loaded model per page, so each
  // test needs its own copy of the hook module that holds the load state.
  beforeEach(() => vi.resetModules());

  it.each(cases)('%s: a failed load keeps a button to try again, and Dismiss clears the message', async (_, load) => {
    view = await mount(createElement(await load()));
    await until(() => expect(button(/^Load /)).toBeDefined());

    await press(/^Load /);
    await until(() => expect(text()).toContain(EMBEDDING_FAILED));
    expect(text()).not.toContain('Model ready');
    expect(button('Try again')).toBeDefined();

    await press('Dismiss');
    expect(text()).not.toContain(EMBEDDING_FAILED);
    expect(button(/^Load /)).toBeDefined();

    network.down = false;
    await press(/^Load /);
    await until(() => expect(text()).toContain('Model ready'));
  });
});

describe('text blocks', () => {
  beforeEach(() => vi.resetModules());

  const cases: Array<[string, () => Promise<ComponentType>, string | null, string, string, () => void]> = [
    [
      'text-classifier',
      async () => (await import('@/app/blocks/text-insights/text-classifier/text-classifier')).TextClassifierBlock,
      'Load sample',
      'Classify',
      'Zero-shot classification failed after 3 attempts',
      () => expect(text()).toContain('Routed to'),
    ],
    [
      'sentiment-analyzer',
      async () => (await import('@/app/blocks/text-insights/sentiment-analyzer/sentiment-analyzer')).SentimentAnalyzerBlock,
      'Load samples',
      'Analyze',
      'Classification failed after 3 attempts',
      () => expect(text()).toContain('POSITIVE'),
    ],
    [
      'model-evaluator',
      async () => (await import('@/app/blocks/text-insights/model-evaluator/model-evaluator')).ModelEvaluatorBlock,
      null,
      'Evaluate',
      'Classification failed after 3 attempts',
      () => expect(button('Export JSON')).toBeDefined(),
    ],
  ];

  it.each(cases)('%s: Dismiss clears a failed download and the next try works', async (_, load, sample, start, message, done) => {
    view = await mount(createElement(await load()));
    await until(() => expect(button(start)).toBeDefined());
    if (sample) await press(sample);

    await press(start);
    await until(() => expect(alertText()).toContain(message));
    await press('Dismiss error');
    expect(alertText()).toBe('');

    network.down = false;
    await press(start);
    await until(done);
    expect(alertText()).toBe('');
  });

  it('threshold-calibrator: Dismiss clears a failed download', async () => {
    const { ThresholdCalibratorBlock } = await import(
      '@/app/blocks/text-insights/threshold-calibrator/threshold-calibrator'
    );
    view = await mount(createElement(ThresholdCalibratorBlock));
    await until(() => expect(button('Calibrate')).toBeDefined());
    await press('Calibrate');
    await until(() => expect(alertText()).toContain(EMBEDDING_FAILED));
    await press('Dismiss error');
    expect(alertText()).toBe('');
  });
});

describe('knowledge blocks', () => {
  beforeEach(() => vi.resetModules());

  const NOTE = 'Lighthouse keepers wrote the weather down every hour.';
  const cases: Array<[string, () => Promise<ComponentType>, string, string]> = [
    ['rag-chat', async () => (await import('@/app/blocks/knowledge/rag-chat/rag-chat')).RagChatBlock, 'Text to index', 'Add to corpus'],
    ['semantic-search', async () => (await import('@/app/blocks/knowledge/semantic-search/semantic-search')).SemanticSearchBlock, 'Text to index', 'Add to corpus'],
    ['vector-data-manager', async () => (await import('@/app/blocks/knowledge/vector-data-manager/vector-data-manager')).VectorDataManagerBlock, 'Seed text', 'Add note'],
  ];

  it.each(cases)('%s: a failed load keeps the text, offers "Try again", and then indexes it', async (_, load, field, add) => {
    view = await mount(createElement(await load()));
    const input = () => container().querySelector<HTMLTextAreaElement>(`textarea[aria-label="${field}"]`)!;
    await until(() => expect(button(add)).toBeDefined());
    await typeInto(input(), NOTE);

    await press(add);
    await until(() => expect(text()).toContain(EMBEDDING_FAILED));
    await until(() => expect(button('Try again')).toBeDefined());
    expect(input().value).toBe(NOTE);
    expect(text()).not.toContain('Model ready');

    network.down = false;
    await press('Try again');
    await until(() => expect(text()).toContain('Model ready'));
    expect(text()).not.toContain(EMBEDDING_FAILED);

    await press(add);
    await until(() => expect(text()).toContain('ready - 1 docs'));
    expect(input().value).toBe('');
  });
});

describe('agent blocks', () => {
  beforeEach(() => vi.resetModules());

  const cases: Array<[string, () => Promise<ComponentType>]> = [
    ['research-agent', async () => (await import('@/app/blocks/agents/research-agent/research-agent')).ResearchAgentBlock],
    ['data-extractor', async () => (await import('@/app/blocks/agents/data-extractor/data-extractor')).DataExtractorBlock],
  ];

  it.each(cases)('%s: a failed load offers "Try again"', async (_, load) => {
    view = await mount(createElement(await load()));
    await until(() => expect(button('Load model')).toBeDefined());
    await press('Load model');
    await until(() => expect(text()).toContain('Failed to fetch model.onnx'));
    expect(text()).not.toContain('Model ready');

    network.down = false;
    await press('Try again');
    await until(() => expect(text()).toContain('Model ready'));
    expect(text()).not.toContain('Failed to fetch model.onnx');
  });
});
