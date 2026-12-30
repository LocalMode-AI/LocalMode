/**
 * A model load that fails must not be remembered: the next call starts a new
 * load, concurrent calls share one load, and a successful load stays cached.
 *
 * Transformers.js is mocked at its module boundary, one layer below the
 * provider: `pipeline()` / `from_pretrained()` reject for as long as `offline`
 * is set, the way a dropped connection makes them reject. The provider code
 * runs unmodified and is driven through `createTransformers()` and the model
 * interface methods the core functions call.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hub = vi.hoisted(() => ({
  offline: false,
  /** Name of every load Transformers.js was asked for, in order */
  loads: [] as string[],
  /** Name of the one loader that fails while the others succeed, if any */
  failOnly: null as string | null,
}));

vi.mock('@huggingface/transformers', () => {
  const load = async (name: string): Promise<void> => {
    hub.loads.push(name);
    // Settle on a later task, as a network request does.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (hub.offline || hub.failOnly === name) throw new TypeError('Failed to fetch');
  };

  const outputs: Record<string, unknown> = {
    'feature-extraction': { data: new Float32Array([0.6, 0.8]) },
    'image-feature-extraction': { data: new Float32Array([0.6, 0.8]), dims: [1, 2] },
    'text-classification': [{ label: 'POSITIVE', score: 0.9 }],
    'zero-shot-classification': { sequence: 'x', labels: ['a', 'b'], scores: [0.7, 0.3] },
    'token-classification': [],
    'automatic-speech-recognition': { text: 'hello', chunks: [] },
    'image-classification': [{ label: 'cat', score: 0.9 }],
    'zero-shot-image-classification': [{ label: 'cat', score: 0.9 }],
    'image-to-text': [{ generated_text: 'a cat' }],
    'image-segmentation': [],
    'object-detection': [],
    'image-to-image': { data: new Uint8ClampedArray(4), width: 1, height: 1, channels: 4 },
    'text-to-speech': { audio: new Float32Array(8), sampling_rate: 16000 },
    translation: [{ translation_text: 'Hallo' }],
    summarization: [{ summary_text: 'short' }],
    'fill-mask': [{ token_str: 'x', score: 0.9, sequence: 'x' }],
    'question-answering': { answer: 'x', score: 0.9, start: 0, end: 1 },
    'document-question-answering': [{ answer: 'x', score: 0.9 }],
    'audio-classification': [{ label: 'speech', score: 0.9 }],
    'zero-shot-audio-classification': [{ label: 'speech', score: 0.9 }],
    'depth-estimation': {
      depth: { data: new Uint8Array([1]), width: 1, height: 1 },
      predicted_depth: { data: new Float32Array([1]), dims: [1, 1] },
    },
    'text-generation': [{ generated_text: 'hi' }],
  };

  const pretrained = (name: string) => ({
    from_pretrained: async () => {
      await load(name);
      const tensor = { data: new Float32Array([0.6, 0.8]), dims: [1, 2] };
      return Object.assign(
        async () => ({ logits: tensor, text_embeds: tensor, image_embeds: tensor }),
        {
          config: {},
          apply_chat_template: () => 'hi',
          batch_decode: () => ['hi'],
          generate: async () => ({ tolist: () => [[1]] }),
        }
      );
    },
  });

  return {
    env: { backends: { onnx: { wasm: {} } }, useCustomCache: false },
    pipeline: async (task: string) => {
      await load(task);
      return Object.assign(async () => outputs[task], {
        dispose: async () => undefined,
        tokenizer: Object.assign(() => ({ input_ids: { dims: [1, 1] } }), {
          mask_token: '[MASK]',
          model_max_length: 512,
          apply_chat_template: () => 'hi',
        }),
        vocoder: {},
        model: { generation_config: { is_multilingual: false } },
      });
    },
    RawImage: class {
      static async read() {
        return new this();
      }
      static async fromURL() {
        return new this();
      }
      static async fromBlob() {
        return new this();
      }
      width = 1;
      height = 1;
    },
    AutoModel: pretrained('AutoModel'),
    AutoTokenizer: pretrained('AutoTokenizer'),
    AutoProcessor: pretrained('AutoProcessor'),
    AutoModelForCausalLM: pretrained('AutoModelForCausalLM'),
    AutoModelForImageTextToText: pretrained('AutoModelForImageTextToText'),
    AutoModelForSequenceClassification: pretrained('AutoModelForSequenceClassification'),
    CLIPTextModelWithProjection: pretrained('CLIPTextModelWithProjection'),
    CLIPVisionModelWithProjection: pretrained('CLIPVisionModelWithProjection'),
    StyleTextToSpeech2Model: pretrained('StyleTextToSpeech2Model'),
  };
});

import { createTransformers } from '../src/index.js';

const t = createTransformers({ device: 'wasm' });

const IMAGE = 'data:image/png;base64,iVBORw0KGgo=';
/** Passed on as it is, so concurrent calls do not each import the image reader. */
const IMAGE_BLOB = new Blob([new Uint8Array([1])], { type: 'image/png' });
const AUDIO = new Float32Array(1600);

/** Builds a fresh model and returns the call that makes it load. */
type Case = [name: string, build: () => () => Promise<unknown>];

const CASES: Case[] = [
  ['embedding', () => { const m = t.embedding('m'); return () => m.doEmbed({ values: ['x'] }); }],
  ['classifier', () => { const m = t.classifier('m'); return () => m.doClassify({ texts: ['x'] }); }],
  ['zeroShot', () => { const m = t.zeroShot('m'); return () => m.doClassifyZeroShot({ texts: ['x'], candidateLabels: ['a', 'b'] }); }],
  ['reranker', () => { const m = t.reranker('m'); return () => m.doRerank({ query: 'q', documents: ['d'] }); }],
  ['speechToText', () => { const m = t.speechToText('m'); return () => m.doTranscribe({ audio: AUDIO }); }],
  ['imageClassifier', () => { const m = t.imageClassifier('m'); return () => m.doClassify({ images: [IMAGE] }); }],
  ['zeroShotImageClassifier', () => { const m = t.zeroShotImageClassifier('m'); return () => m.doClassifyZeroShot({ images: [IMAGE], candidateLabels: ['cat'] }); }],
  ['captioner', () => { const m = t.captioner('m'); return () => m.doCaption({ images: [IMAGE] }); }],
  ['segmenter', () => { const m = t.segmenter('m'); return () => m.doSegment({ images: [IMAGE] }); }],
  ['objectDetector', () => { const m = t.objectDetector('m'); return () => m.doDetect({ images: [IMAGE] }); }],
  ['imageFeatures', () => { const m = t.imageFeatures('m'); return () => m.doExtract({ images: [IMAGE] }); }],
  ['imageToImage', () => { const m = t.imageToImage('m'); return () => m.doTransform({ images: [IMAGE] }); }],
  ['textToSpeech', () => { const m = t.textToSpeech('m'); return () => m.doSynthesize({ text: 'x' }); }],
  ['translator', () => { const m = t.translator('Xenova/opus-mt-en-de'); return () => m.doTranslate({ texts: ['x'] }); }],
  ['summarizer', () => { const m = t.summarizer('m'); return () => m.doSummarize({ texts: ['x'] }); }],
  ['fillMask', () => { const m = t.fillMask('m'); return () => m.doFillMask({ texts: ['a [MASK]'] }); }],
  ['questionAnswering', () => { const m = t.questionAnswering('m'); return () => m.doAnswer({ questions: [{ question: 'q', context: 'c' }] }); }],
  ['ocr', () => { const m = t.ocr('m'); return () => m.doOCR({ images: [IMAGE] }); }],
  ['documentQA', () => { const m = t.documentQA('m'); return () => m.doAskDocument({ document: IMAGE, questions: ['q'] }); }],
  ['multimodalEmbedding (text)', () => { const m = t.multimodalEmbedding('m'); return () => m.doEmbed({ values: ['x'] }); }],
  ['multimodalEmbedding (image)', () => { const m = t.multimodalEmbedding('m'); return () => m.doEmbedImage({ images: [IMAGE_BLOB] }); }],
  ['audioClassifier', () => { const m = t.audioClassifier('m'); return () => m.doClassify({ audio: [AUDIO] }); }],
  ['zeroShotAudioClassifier', () => { const m = t.zeroShotAudioClassifier('m'); return () => m.doClassifyZeroShot({ audio: [AUDIO], candidateLabels: ['speech'] }); }],
  ['depthEstimator', () => { const m = t.depthEstimator('m'); return () => m.doEstimate({ images: [IMAGE] }); }],
  ['languageModel', () => { const m = t.languageModel('m'); return () => m.preload(); }],
  // No images: every image is read through its own import of the library, and only the load matters here.
  ['generative ocr', () => { const m = t.ocr('onnx-community/GLM-OCR-ONNX'); return () => m.doOCR({ images: [] }); }],
  ['vad', () => { const m = t.vad('m'); return () => m.warmUp(); }],
];

describe('loading a model after a failed load', () => {
  beforeEach(() => {
    hub.offline = false;
    hub.failOnly = null;
    hub.loads.length = 0;
  });

  it.each(CASES)('%s starts a new load once the network is back', async (_name, build) => {
    const run = build();

    hub.offline = true;
    await expect(run()).rejects.toThrow();
    const firstAttempt = hub.loads.length;
    expect(firstAttempt).toBeGreaterThan(0);

    hub.offline = false;
    await run();
    expect(hub.loads.length).toBeGreaterThan(firstAttempt);
  });

  it.each(CASES)('%s shares one load between concurrent calls and keeps it', async (_name, build) => {
    const single = build();
    await single();
    const perLoad = [...hub.loads];
    expect(perLoad.length).toBeGreaterThan(0);

    hub.loads.length = 0;
    const run = build();
    await Promise.all([run(), run(), run()]);
    expect(hub.loads).toEqual(perLoad);

    await run();
    expect(hub.loads).toEqual(perLoad);
  });

  it('rejects every concurrent caller of a failed load, then recovers', async () => {
    const model = t.classifier('m');
    hub.offline = true;
    const results = await Promise.allSettled([
      model.doClassify({ texts: ['x'] }),
      model.doClassify({ texts: ['y'] }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(hub.loads).toEqual(['text-classification']);

    hub.offline = false;
    const { results: labels } = await model.doClassify({ texts: ['x'] });
    expect(labels[0].label).toBe('POSITIVE');
    expect(hub.loads).toEqual(['text-classification', 'text-classification']);
  });

  it('retries the CLIP image encoder without reloading the text encoder', async () => {
    const model = t.multimodalEmbedding('m');
    hub.failOnly = 'CLIPVisionModelWithProjection';
    await expect(model.doEmbedImage({ images: [IMAGE] })).rejects.toThrow('Failed to fetch');
    await model.doEmbed({ values: ['x'] });

    hub.failOnly = null;
    hub.loads.length = 0;
    await model.doEmbedImage({ images: [IMAGE] });
    expect([...hub.loads].sort()).toEqual(['AutoProcessor', 'CLIPVisionModelWithProjection']);
  });
});
