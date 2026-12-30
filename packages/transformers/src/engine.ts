/**
 * ONNX Runtime Engine Detection
 *
 * Tells whether the ONNX Runtime build that Transformers.js selected can use WebGPU.
 *
 * @packageDocumentation
 */

/** The part of the Transformers.js `env` that names the ONNX Runtime files. */
interface EngineEnv {
  backends?: { onnx?: unknown };
}

/** File name of the one ONNX Runtime Web build that has no WebGPU support. */
const ENGINE_WITHOUT_WEBGPU = /(^|\/)ort-wasm-simd-threaded\.wasm([?#]|$)/;

/**
 * Check whether Transformers.js selected an ONNX Runtime build without WebGPU.
 *
 * Transformers.js 4.2 does so in Safari, although Safari 26 exposes
 * `navigator.gpu`; a session on `webgpu` then fails with "webgpuInit is not a
 * function". The `.wasm` address is checked because Transformers.js replaces
 * the script address with a blob URL once the engine is loaded.
 *
 * @param env - The Transformers.js `env`
 * @returns True if the selected build is known to lack WebGPU
 */
export function engineLacksWebGPU(env: unknown): boolean {
  const onnx = (env as EngineEnv | undefined)?.backends?.onnx as
    | { wasm?: { wasmPaths?: unknown } }
    | undefined;
  const file = (onnx?.wasm?.wasmPaths as { wasm?: unknown } | undefined)?.wasm;
  return file !== undefined && ENGINE_WITHOUT_WEBGPU.test(String(file));
}

/**
 * Pick the device for a model whose caller named none.
 *
 * @param env - The Transformers.js `env`
 * @returns `'webgpu'` if the browser exposes WebGPU and the engine can use it, else `'wasm'`
 */
export function defaultDevice(env: unknown): 'webgpu' | 'wasm' {
  const exposed =
    typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu !== undefined;
  return exposed && !engineLacksWebGPU(env) ? 'webgpu' : 'wasm';
}
