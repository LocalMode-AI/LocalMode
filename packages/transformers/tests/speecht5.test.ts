/**
 * Speech with SpeechT5.
 *
 * The speech pipeline of Transformers.js 4.2 cannot run SpeechT5: it leaves out the
 * speaker, and cuts the model's one-dimensional output to no samples. Transformers.js
 * is mocked at its module boundary, and the mocked pipeline fails as the library does.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hub = vi.hoisted(() => ({ loads: [] as string[], speakers: [] as unknown[], dtypes: [] as unknown[] }));

vi.mock('@huggingface/transformers', () => {
  class Tensor {
    constructor(
      readonly type: string,
      readonly data: Float32Array,
      readonly dims: number[]
    ) {}
  }
  const loader = (make: (options?: { dtype?: unknown }) => unknown) => ({
    from_pretrained: async (id: string, options?: { dtype?: unknown }) => {
      hub.loads.push(id);
      return make(options);
    },
  });
  return {
    Tensor,
    env: { backends: { onnx: { wasm: {} } }, useCustomCache: false, customCache: null },
    AutoTokenizer: loader(() => (text: string) => ({ input_ids: text })),
    SpeechT5HifiGan: loader(() => 'vocoder'),
    SpeechT5ForTextToSpeech: loader((options) => ({
      dtype: hub.dtypes.push(options?.dtype),
      generate_speech: async (ids: string, speaker: Tensor, options: { vocoder?: unknown }) => {
        if (!ids || options.vocoder !== 'vocoder') throw new Error('no text or no vocoder');
        hub.speakers.push(speaker);
        return { waveform: new Tensor('float32', new Float32Array(160), [160]) };
      },
    })),
    pipeline: async () => async () => {
      throw new Error('Missing the following inputs: speaker_embeddings, encoder_hidden_states, output_sequence.');
    },
  };
});

import { transformers as t } from '../src/index.js';

describe('SpeechT5', () => {
  const stored = new Map<string, Response>();
  const download = vi.fn(async () => new Response(new Float32Array(512).fill(0.25).buffer));

  beforeEach(() => {
    hub.loads.length = hub.speakers.length = hub.dtypes.length = 0;
    stored.clear();
    download.mockClear();
    vi.stubGlobal('fetch', download);
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (key: string) => stored.get(key)?.clone(),
        put: async (key: string, response: Response) => void stored.set(key, response),
      }),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('speaks with the voice of the speaker file', async () => {
    const { audio, sampleRate } = await t.textToSpeech('Xenova/speecht5_tts').doSynthesize({ text: 'Hello' });
    expect(audio.size).toBe(44 + 160 * 2);
    expect(sampleRate).toBe(16000);
    expect(new Set(hub.loads)).toEqual(new Set(['Xenova/speecht5_tts', 'Xenova/speecht5_hifigan']));
    expect(hub.speakers).toEqual([
      { type: 'float32', data: new Float32Array(512).fill(0.25), dims: [1, 512] },
    ]);
  });

  it('keeps the decoder at full precision, because the 8-bit one says other words', async () => {
    await t.textToSpeech('Xenova/speecht5_tts').doSynthesize({ text: 'Hello' });
    await t.textToSpeech('Xenova/speecht5_tts', { quantized: true }).doSynthesize({ text: 'Hello' });
    expect(hub.dtypes).toEqual([
      { encoder_model: 'fp32', decoder_model_merged: 'fp32' },
      { encoder_model: 'q8', decoder_model_merged: 'fp32' },
    ]);
  });

  it('downloads the speaker file once and then works offline', async () => {
    const model = t.textToSpeech('Xenova/speecht5_tts');
    await model.doSynthesize({ text: 'One' });
    await model.doSynthesize({ text: 'Two' });
    expect(download).toHaveBeenCalledTimes(1);

    download.mockRejectedValue(new TypeError('offline'));
    await t.textToSpeech('Xenova/speecht5_tts').doSynthesize({ text: 'Three' });
    expect(hub.speakers).toHaveLength(3);
    expect(download).toHaveBeenCalledTimes(1);
    download.mockReset();
    download.mockImplementation(async () => new Response(new Float32Array(512).fill(0.25).buffer));
  });

  it('reports a speaker file that cannot be downloaded, and stores nothing', async () => {
    download.mockResolvedValueOnce(new Response('gone', { status: 404 }));
    const model = t.textToSpeech('Xenova/speecht5_tts');
    await expect(model.doSynthesize({ text: 'Hello' })).rejects.toThrow(/404/);
    expect(stored.size).toBe(0);
    await expect(model.doSynthesize({ text: 'Hello' })).resolves.toBeDefined();
  });
});
