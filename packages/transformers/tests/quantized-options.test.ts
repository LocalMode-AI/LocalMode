/**
 * Loading the 8-bit files of encoder-decoder models.
 *
 * These models use one word table for input and output. The ONNX Runtime build of
 * Transformers.js 4.2 cannot start their 8-bit files on WebAssembly unless its QDQ
 * optimizations are off, so every loader of such models has to turn them off. The
 * failure needs that browser engine and the real files: here Transformers.js is mocked
 * at its module boundary, and the mock refuses to load as the engine does.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

interface LoadOptions {
  dtype?: string;
  session_options?: { extra?: { session?: { disable_quant_qdq?: string } } };
}

const hub = vi.hoisted(() => ({ loads: [] as Array<Record<string, unknown>> }));

vi.mock('@huggingface/transformers', () => ({
  env: { backends: { onnx: { wasm: {} } }, useCustomCache: false },
  pipeline: async (_task: string, _id: string, options: LoadOptions) => {
    hub.loads.push(options as Record<string, unknown>);
    if (
      options.dtype === 'q8' &&
      options.session_options?.extra?.session?.disable_quant_qdq !== '1'
    ) {
      throw new Error('TransposeDQWeightsForMatMulNBits Missing required scale');
    }
    const answer = { generated_text: 'x', translation_text: 'x', summary_text: 'x', text: 'x', answer: 'x' };
    // Pipelines answer with a list, the speech pipeline with one object.
    return Object.assign(async () => Object.assign([answer], answer), { tokenizer: {}, model: { config: {} } });
  },
}));

import { transformers as t } from '../src/index.js';

const IMAGE = 'https://example.com/photo.png';
type Settings = { quantized?: boolean };
const cases: Array<[name: string, run: (settings: Settings) => Promise<unknown>]> = [
  ['captioner', (s) => t.captioner('m', s).doCaption({ images: [IMAGE] })],
  ['ocr', (s) => t.ocr('m', s).doOCR({ images: [IMAGE] })],
  ['documentQA', (s) => t.documentQA('m', s).doAskDocument({ document: IMAGE, questions: ['q'] })],
  ['translator', (s) => t.translator('m', s).doTranslate({ texts: ['x'] })],
  ['summarizer', (s) => t.summarizer('m', s).doSummarize({ texts: ['x'] })],
  ['speechToText', (s) => t.speechToText('m', s).doTranscribe({ audio: new Float32Array(1600) })],
];

describe('8-bit files of encoder-decoder models', () => {
  beforeEach(() => {
    hub.loads.length = 0;
  });

  it.each(cases)('%s loads with `quantized: true`', async (_name, run) => {
    await run({ quantized: true });
    expect(hub.loads).toHaveLength(1);
    expect(hub.loads[0]).toMatchObject({
      dtype: 'q8',
      session_options: { extra: { session: { disable_quant_qdq: '1' } } },
    });
  });

  it.each(cases)('%s sends no session options for the full-precision files', async (_name, run) => {
    await run({});
    expect(hub.loads).toHaveLength(1);
    expect(hub.loads[0]!.dtype).toBe('fp32');
    expect(hub.loads[0]).not.toHaveProperty('session_options');
  });
});
