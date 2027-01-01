/**
 * Load options for the weights of encoder-decoder models
 *
 * @packageDocumentation
 */

/** The Transformers.js load options that select a model's weights. */
interface WeightOptions {
  dtype: 'q8' | 'fp32';
  session_options?: Record<string, unknown>;
}

/**
 * Get the options that load the 8-bit or the full-precision files of an
 * encoder-decoder model (speech, translation, summarization, image to text).
 *
 * The ONNX Runtime build of Transformers.js 4.2 cannot start most of their 8-bit
 * files on WebAssembly. These models use one word table for input and output, and an
 * optimization that rewrites it twice fails with "TransposeDQWeightsForMatMulNBits
 * Missing required scale". Turning the QDQ optimizations off avoids it. The results
 * on WebGPU, where the files start either way, are the same.
 *
 * @param quantized - The `quantized` setting of the model
 * @returns Options to spread into the Transformers.js load call
 */
export function encoderDecoderWeights(quantized: boolean | undefined): WeightOptions {
  return quantized === true
    ? { dtype: 'q8', session_options: { extra: { session: { disable_quant_qdq: '1' } } } }
    : { dtype: 'fp32' };
}
