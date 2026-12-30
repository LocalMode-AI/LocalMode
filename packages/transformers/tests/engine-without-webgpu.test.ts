/**
 * Transformers.js 4.2 gives Safari an ONNX Runtime build without WebGPU, while
 * Safari 26 exposes `navigator.gpu`. Asking that build for WebGPU fails with
 * "webgpuInit is not a function", so the device that LocalMode picks by itself
 * has to be WebAssembly there. A device that the caller names is passed on.
 */

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DIST = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.0.0/dist/';
const PLAIN = 'ort-wasm-simd-threaded';
const ASYNCIFY = 'ort-wasm-simd-threaded.asyncify';

const { loads, onnx } = vi.hoisted(() => ({
  loads: [] as Array<{ modelId: string; options: Record<string, unknown> }>,
  onnx: { logLevel: 'error', wasm: {} as { wasmPaths?: unknown } },
}));

vi.mock('@huggingface/transformers', () => {
  const load = async (modelId: string, options: Record<string, unknown> = {}) => {
    loads.push({ modelId, options });
    return { dispose: async () => {} };
  };
  return {
    pipeline: (_task: string, modelId: string, options: Record<string, unknown>) => load(modelId, options),
    AutoTokenizer: { from_pretrained: async () => ({}) },
    AutoProcessor: { from_pretrained: async () => ({}) },
    AutoModelForCausalLM: { from_pretrained: load },
    AutoModelForImageTextToText: { from_pretrained: load },
    Qwen3_5ForConditionalGeneration: { from_pretrained: load },
    env: { backends: { onnx } },
  };
});

import { transformers } from '../src/provider.js';
import { getOptimalDevice, isWebGPUAvailable, preloadModel } from '../src/utils.js';

const TEXT_LLM = 'onnx-community/granite-4.0-350m-ONNX-web';
const VISION_LLM = 'onnx-community/Qwen3.5-0.8B-ONNX';
const OCR = 'onnx-community/GLM-OCR-ONNX';

const enginePaths = (build: string) => ({ mjs: `${DIST}${build}.mjs`, wasm: `${DIST}${build}.wasm` });

function browser(vendor: string) {
  vi.stubGlobal('navigator', { vendor, userAgent: '', gpu: { requestAdapter: async () => ({}) } });
}

/** Load a model through its public call; the stand-in model cannot generate, so the call itself fails. */
async function deviceOfFirstLoad(run: () => Promise<unknown>): Promise<unknown> {
  await run().catch(() => {});
  expect(loads.length).toBeGreaterThan(0);
  return loads[0].options.device;
}

const llm = (id: string, settings?: { device?: 'webgpu' | 'wasm' }) => () =>
  transformers.languageModel(id, settings).doGenerate({ prompt: 'Hi' });
const ocr = () =>
  transformers.ocr(OCR).doOCR({ images: ['data:image/png;base64,iVBORw0KGgo='] });

beforeEach(() => {
  loads.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  onnx.wasm = {};
});

describe('Safari 26 with an engine that has no WebGPU', () => {
  beforeEach(() => {
    browser('Apple Computer, Inc.');
    onnx.wasm = { wasmPaths: enginePaths(PLAIN) };
  });

  it('reports WebGPU as unavailable and recommends wasm', async () => {
    expect(await isWebGPUAvailable()).toBe(false);
    expect(await getOptimalDevice()).toBe('wasm');
  });

  it('still recognizes the engine after Transformers.js replaced the script address with a blob', async () => {
    onnx.wasm = { wasmPaths: { ...enginePaths(PLAIN), mjs: 'blob:http://localhost/1' } };
    expect(await isWebGPUAvailable()).toBe(false);
  });

  it('loads a language model on wasm', async () => {
    expect(await deviceOfFirstLoad(llm(TEXT_LLM))).toBe('wasm');
  });

  it('loads a vision language model on wasm, with the weights that wasm can run', async () => {
    expect(await deviceOfFirstLoad(llm(VISION_LLM))).toBe('wasm');
    expect(loads[0].options.dtype).toMatchObject({ embed_tokens: 'fp32' });
  });

  it('loads document OCR on wasm', async () => {
    expect(await deviceOfFirstLoad(ocr)).toBe('wasm');
  });

  it('preloads a language model on wasm', async () => {
    expect(await deviceOfFirstLoad(() => preloadModel(TEXT_LLM))).toBe('wasm');
  });

  it('passes on a device that the caller names', async () => {
    expect(await deviceOfFirstLoad(llm(TEXT_LLM, { device: 'webgpu' }))).toBe('webgpu');
  });
});

describe('browsers whose engine has WebGPU', () => {
  it.each([
    ['Chrome', 'Google Inc.', enginePaths(ASYNCIFY)],
    ['Safari with a WebGPU engine', 'Apple Computer, Inc.', enginePaths(ASYNCIFY)],
    ['Safari with an engine folder set by the app', 'Apple Computer, Inc.', '/ort/'],
  ])('%s keeps WebGPU', async (_name, vendor, wasmPaths) => {
    browser(vendor);
    onnx.wasm = { wasmPaths };
    expect(await isWebGPUAvailable()).toBe(true);
    expect(await getOptimalDevice()).toBe('webgpu');
    expect(await deviceOfFirstLoad(llm(TEXT_LLM))).toBe('webgpu');
    loads.length = 0;
    expect(await deviceOfFirstLoad(ocr)).toBe('webgpu');
    loads.length = 0;
    expect(await deviceOfFirstLoad(() => preloadModel(TEXT_LLM))).toBe('webgpu');
  });
});

describe('the installed ONNX Runtime files', () => {
  it('only the plain build lacks WebGPU', () => {
    const transformersDir = realpathSync(join(__dirname, '../node_modules/@huggingface/transformers'));
    const dist = join(dirname(dirname(transformersDir)), 'onnxruntime-web/dist');
    expect(existsSync(dist)).toBe(true);
    const hasWebGPU = (build: string) => readFileSync(join(dist, `${build}.mjs`), 'utf8').includes('webgpuInit');
    expect(hasWebGPU(PLAIN)).toBe(false);
    expect(hasWebGPU(ASYNCIFY)).toBe(true);
  });
});
