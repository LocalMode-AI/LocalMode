/**
 * Differential Privacy Embedding Middleware
 *
 * Adds calibrated noise to embedding vectors. Follows the same middleware pattern as piiRedactionMiddleware.
 *
 * @packageDocumentation
 */

import type { EmbeddingModelMiddleware } from '../embeddings/types.js';
import type { DPEmbeddingConfig } from './dp-types.js';
import type { PrivacyBudget } from './dp-types.js';
import { gaussianNoise, laplacianNoise, addNoise } from './dp-noise.js';
import { resolveSensitivity } from './dp-sensitivity.js';

// ============================================================================
// Sigma / Scale Computation
// ============================================================================

/**
 * Ratio of the standard normal upper tail to its density at t >= 0:
 * (1 - Phi(t)) / phi(t).
 */
function millsRatio(t: number): number {
  if (t > 3) {
    // Continued fraction 1/(t + 1/(t + 2/(t + 3/(t + ...)))), evaluated from the tail
    let tail = t;
    for (let i = 200; i >= 1; i--) tail = t + i / tail;
    return 1 / tail;
  }
  // Phi(t) = 1/2 + phi(t) * (t + t^3/3 + t^5/15 + ...)
  let term = t;
  let sum = t;
  for (let i = 1; term > sum * 1e-17; i++) {
    term *= (t * t) / (2 * i + 1);
    sum += term;
  }
  return Math.sqrt(Math.PI / 2) * Math.exp((t * t) / 2) - sum;
}

/**
 * Smallest delta for which Gaussian noise of standard deviation `sigma` is
 * (epsilon, delta)-DP at the given L2 sensitivity:
 * Phi(s/2sigma - epsilon*sigma/s) - e^epsilon * Phi(-s/2sigma - epsilon*sigma/s).
 */
function gaussianDelta(sensitivity: number, epsilon: number, sigma: number): number {
  const a = sensitivity / (2 * sigma) - (epsilon * sigma) / sensitivity;
  const b = -sensitivity / (2 * sigma) - (epsilon * sigma) / sensitivity;
  // e^epsilon * phi(b) equals phi(a), which avoids overflow for large epsilon
  const density = Math.exp((-a * a) / 2) / Math.sqrt(2 * Math.PI);
  return a <= 0
    ? density * (millsRatio(-a) - millsRatio(-b))
    : 1 - density * (millsRatio(a) + millsRatio(-b));
}

/**
 * Compute the Gaussian noise standard deviation (sigma) for (epsilon, delta)-DP.
 *
 * Starts from the classical formula
 * sigma = (sensitivity * sqrt(2 * ln(1.25 / delta))) / epsilon,
 * which is proven for epsilon < 1 only. The result is checked against the exact
 * condition for the Gaussian mechanism, which holds for every epsilon, and
 * raised to the smallest sufficient sigma where the formula falls short (at
 * delta = 1e-5, for epsilon above about 8).
 *
 * @param sensitivity - L2 sensitivity of the function
 * @param epsilon - Privacy parameter
 * @param delta - Additive slack of the guarantee, between 0 and 1
 * @returns Standard deviation for Gaussian noise
 */
export function computeGaussianSigma(
  sensitivity: number,
  epsilon: number,
  delta: number
): number {
  if (!(delta > 0 && delta < 1)) {
    throw new Error('Delta must be between 0 and 1 for Gaussian mechanism');
  }

  const classical = (sensitivity * Math.sqrt(2 * Math.log(1.25 / delta))) / epsilon;
  if (!(classical > 0) || gaussianDelta(sensitivity, epsilon, classical) <= delta) {
    return classical;
  }

  let low = classical;
  let high = classical * 2;
  while (gaussianDelta(sensitivity, epsilon, high) > delta) high *= 2;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (gaussianDelta(sensitivity, epsilon, middle) > delta) low = middle;
    else high = middle;
  }
  return high;
}

/**
 * Compute the Laplacian noise scale for pure epsilon-DP.
 *
 * Independent Laplace noise on every component needs an L1 bound. Two vectors
 * at L2 distance s are at most s * sqrt(dimensions) apart in L1, so
 * scale = sensitivity * sqrt(dimensions) / epsilon.
 *
 * @param sensitivity - L2 sensitivity of the function
 * @param epsilon - Privacy parameter
 * @param dimensions - Number of components that receive noise (default: 1, where
 *   L1 and L2 are equal; leave it out to pass an L1 sensitivity directly)
 * @returns Scale parameter for Laplacian noise
 */
export function computeLaplacianScale(
  sensitivity: number,
  epsilon: number,
  dimensions: number = 1
): number {
  return (sensitivity * Math.sqrt(dimensions)) / epsilon;
}

// ============================================================================
// DP Embedding Middleware
// ============================================================================

/**
 * Create an embedding model middleware that adds differential privacy noise.
 *
 * Intercepts embedding outputs and adds calibrated noise (Gaussian or Laplacian)
 * to each one. The noise is calibrated from the privacy parameters (epsilon,
 * delta) and the L2 sensitivity of the embedding function.
 *
 * Each returned vector is differentially private with respect to the text it
 * was computed from, provided the sensitivity is a true bound for the model
 * (see `DPEmbeddingConfig.sensitivity`). It does not cover text or metadata
 * stored next to the vector, and embedding the same text n times costs
 * n * epsilon. The noise is large: for unit-norm embeddings at epsilon 1 it
 * outweighs the embedding itself, so measure retrieval quality before use.
 *
 * @param config - Differential privacy configuration
 * @param budget - Optional privacy budget tracker. Charged before the model
 *   runs, with epsilon for every text in the batch.
 * @returns Embedding model middleware
 *
 * @example Basic usage
 * ```ts
 * import { embed, wrapEmbeddingModel, dpEmbeddingMiddleware } from '@localmode/core';
 *
 * const privateModel = wrapEmbeddingModel({
 *   model: transformers.embedding('Xenova/all-MiniLM-L6-v2'),
 *   middleware: dpEmbeddingMiddleware({
 *     epsilon: 1.0,
 *     delta: 1e-5,
 *     mechanism: 'gaussian',
 *   }),
 * });
 *
 * // Embeddings now have calibrated noise added
 * const { embedding } = await embed({ model: privateModel, value: 'sensitive text' });
 * ```
 *
 * @example With privacy budget
 * ```ts
 * const budget = await createPrivacyBudget({ maxEpsilon: 10.0, onExhausted: 'block' });
 *
 * const privateModel = wrapEmbeddingModel({
 *   model: baseModel,
 *   middleware: dpEmbeddingMiddleware({ epsilon: 1.0 }, budget),
 * });
 *
 * // Each embedded text consumes epsilon from the budget
 * await embed({ model: privateModel, value: 'text' }); // budget: 9.0 remaining
 * ```
 *
 * @see {@link piiRedactionMiddleware} for PII-based protection (complementary)
 * @see {@link createPrivacyBudget} for budget tracking
 */
export function dpEmbeddingMiddleware(
  config: DPEmbeddingConfig,
  budget?: PrivacyBudget
): EmbeddingModelMiddleware {
  const {
    epsilon,
    delta = 1e-5,
    sensitivity: sensitivityConfig = 'auto',
    modelId,
    mechanism = 'gaussian',
  } = config;

  // Validate epsilon
  if (!(epsilon > 0)) {
    throw new Error('Epsilon must be positive');
  }

  // Validate delta for Gaussian mechanism
  if (mechanism === 'gaussian' && !(delta > 0)) {
    throw new Error('Delta must be positive for Gaussian mechanism');
  }
  if (mechanism === 'gaussian' && delta >= 1) {
    throw new Error('Delta must be between 0 and 1 for Gaussian mechanism');
  }

  return {
    wrapEmbed: async ({ doEmbed, values, model }) => {
      // Every text in the batch is a separate release
      if (budget && values.length > 0) {
        budget.consume(epsilon * values.length);
      }

      // Call the underlying model
      const result = await doEmbed();

      // Cast to access embeddings — wrapEmbed is generic over T
      // In practice, T is always DoEmbedResult
      const typedResult = result as {
        embeddings: Float32Array[];
        usage: unknown;
        response: unknown;
      };

      // Resolve sensitivity using model ID from the actual model if not configured
      const effectiveModelId = modelId ?? model.modelId;
      const effectiveSensitivity =
        typeof sensitivityConfig === 'number'
          ? sensitivityConfig
          : resolveSensitivity('auto', effectiveModelId);

      // Compute noise parameters
      let noisyEmbeddings: Float32Array[];

      if (mechanism === 'gaussian') {
        const sigma = computeGaussianSigma(effectiveSensitivity, epsilon, delta);
        noisyEmbeddings = typedResult.embeddings.map((emb) => {
          const noise = gaussianNoise(emb.length, sigma);
          return addNoise(emb, noise);
        });
      } else {
        noisyEmbeddings = typedResult.embeddings.map((emb) => {
          const scale = computeLaplacianScale(effectiveSensitivity, epsilon, emb.length);
          const noise = laplacianNoise(emb.length, scale);
          return addNoise(emb, noise);
        });
      }

      return {
        ...typedResult,
        embeddings: noisyEmbeddings,
      } as typeof result;
    },
  };
}
