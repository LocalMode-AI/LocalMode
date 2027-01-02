/**
 * Speaking with Kokoro after a page reload without a network.
 *
 * Kokoro's voices are separate files that Transformers.js does not load. The model
 * and the phonemizer are mocked at their module boundaries; the voice download runs
 * through the real cache code over a stand-in for the browser's Cache API.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

vi.mock('phonemizer', () => ({ phonemize: async () => ['hɛlˈoʊ'] }));
vi.mock('@huggingface/transformers', () => ({
  env: { backends: { onnx: { wasm: {} } }, useCustomCache: false, customCache: null },
  Tensor: class {
    constructor(
      readonly type: string,
      readonly data: unknown,
      readonly dims: number[]
    ) {}
  },
  AutoTokenizer: { from_pretrained: async () => () => ({ input_ids: { dims: [1, 8] } }) },
  StyleTextToSpeech2Model: {
    from_pretrained: async () => async () => ({ waveform: { data: new Float32Array(240) } }),
  },
}));

const stored = new Map<string, Response>();
const download = vi.fn(async (_url: string) => new Response(new Float32Array(510 * 256).buffer));

beforeEach(() => {
  vi.stubGlobal('fetch', download);
  vi.stubGlobal('caches', {
    open: async () => ({
      match: async (key: string) => stored.get(key)?.clone(),
      put: async (key: string, response: Response) => void stored.set(key, response),
    }),
  });
});

afterEach(() => vi.unstubAllGlobals());

/** Speak in a page that has nothing in memory. */
async function speakAfterReload() {
  vi.resetModules();
  const { transformers } = await import('../src/index.js');
  return transformers.textToSpeech(ID).doSynthesize({ text: 'Hello', voice: 'af_heart' });
}

it('keeps the voice file with the model files, so a reloaded page speaks offline', async () => {
  await speakAfterReload();
  expect(download).toHaveBeenCalledTimes(1);
  expect([...stored.keys()]).toEqual([
    `https://huggingface.co/${ID}/resolve/main/voices/af_heart.bin`,
  ]);

  download.mockRejectedValue(new TypeError('offline'));
  const { audio, sampleRate } = await speakAfterReload();
  expect(audio.size).toBe(44 + 240 * 2);
  expect(sampleRate).toBe(24000);
});
