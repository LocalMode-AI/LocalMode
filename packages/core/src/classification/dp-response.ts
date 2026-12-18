/**
 * Differential Privacy for Classification (Randomized Response)
 *
 * Implements k-ary randomized response over classification labels.
 *
 * Given the true label, with probability p = e^epsilon / (e^epsilon + k - 1)
 * we return the true label, otherwise we return a uniformly random label
 * from the remaining k-1 labels. The probability of any one output then
 * changes by at most a factor e^epsilon when the true label changes.
 *
 * @packageDocumentation
 */

import type { ClassificationModelMiddleware, ClassificationModel } from './types.js';
import type { DPClassificationConfig } from '../security/dp-types.js';

// ============================================================================
// Randomized Response
// ============================================================================

/**
 * Apply randomized response to a classification label.
 *
 * With probability p = e^epsilon / (e^epsilon + k - 1), returns the true label.
 * Otherwise, returns a uniformly random label from the other k-1 labels.
 *
 * The returned label is epsilon-differentially private with respect to the true
 * label. That covers this label alone: a score, or anything else derived from
 * the same input, released next to it is not covered, and answering for the
 * same input n times costs n * epsilon.
 *
 * A true label that is not in `allLabels` is replaced with a uniformly random
 * label from `allLabels`, so the output never leaves the declared set.
 *
 * @param trueLabel - The actual classification label
 * @param allLabels - All possible labels (duplicates are ignored)
 * @param epsilon - Privacy parameter (higher = less randomization)
 * @returns The (possibly randomized) label
 *
 * @example
 * ```ts
 * import { randomizedResponse } from '@localmode/core';
 *
 * // High epsilon (low privacy, high utility): almost always returns true label
 * const result1 = randomizedResponse('positive', ['positive', 'negative', 'neutral'], 10.0);
 *
 * // Low epsilon (high privacy, low utility): often returns a random label
 * const result2 = randomizedResponse('positive', ['positive', 'negative', 'neutral'], 0.5);
 * ```
 */
export function randomizedResponse(
  trueLabel: string,
  allLabels: string[],
  epsilon: number
): string {
  if (allLabels.length === 0) {
    throw new Error('allLabels must not be empty');
  }

  if (!(epsilon > 0)) {
    throw new Error('Epsilon must be positive');
  }

  const labels = [...new Set(allLabels)];
  const k = labels.length;

  // If only one label, must return it
  if (k === 1) {
    return labels[0];
  }

  if (!labels.includes(trueLabel)) {
    return labels[secureIndex(k)];
  }

  // Probability of returning the true label
  const pTrue = 1 / (1 + (k - 1) * Math.exp(-epsilon));

  // Generate a cryptographically secure random number in [0, 1)
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  const rand = buffer[0] / 4294967296;

  if (rand < pTrue) {
    // Return the true label
    return trueLabel;
  }

  // Return a uniformly random label from the other labels
  const otherLabels = labels.filter((l) => l !== trueLabel);
  return otherLabels[secureIndex(otherLabels.length)];
}

/** Cryptographically secure random index in [0, length). */
function secureIndex(length: number): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0] % length;
}

// ============================================================================
// Classification Middleware
// ============================================================================

/**
 * Create a classification model middleware that applies randomized response.
 *
 * Each result's label goes through {@link randomizedResponse} independently, and
 * the result is reduced to `{ label, score }`. The model's own scores are
 * dropped: they would show whether the label was changed. `score` is the
 * probability with which the mechanism keeps the model's label,
 * e^epsilon / (e^epsilon + k - 1). It is the same for every result and says
 * nothing about the individual input.
 *
 * Each returned label is epsilon-differentially private with respect to the
 * text it was computed from. Classifying the same text n times costs
 * n * epsilon. `usage` is passed through and reflects the size of the input.
 *
 * @param config - Differential privacy classification configuration
 * @returns Classification model middleware
 *
 * @example
 * ```ts
 * import { classify, dpClassificationMiddleware } from '@localmode/core';
 *
 * // Note: apply middleware by wrapping the model's doClassify method
 * const config = {
 *   epsilon: 2.0,
 *   labels: ['positive', 'negative', 'neutral'],
 * };
 * const middleware = dpClassificationMiddleware(config);
 * ```
 */
export function dpClassificationMiddleware(
  config: DPClassificationConfig
): ClassificationModelMiddleware {
  const { epsilon, labels } = config;

  if (!(epsilon > 0)) {
    throw new Error('Epsilon must be positive');
  }

  if (labels.length === 0) {
    throw new Error('Labels must not be empty');
  }

  // Public constant: depends on epsilon and the label count, never on the input
  const k = new Set(labels).size;
  const keepProbability = 1 / (1 + (k - 1) * Math.exp(-epsilon));

  return {
    wrapClassify: async <T>({
      doClassify,
    }: {
      doClassify: () => Promise<T>;
      texts: string[];
      model: ClassificationModel;
    }): Promise<T> => {
      const result = await doClassify();

      // Cast to access results — wrapClassify is generic over T
      // In practice, T is always DoClassifyResult
      const typedResult = result as {
        results: Array<{
          label: string;
          score: number;
          allScores?: Record<string, number>;
        }>;
        usage: unknown;
      };

      // Build each result from scratch so no field of the original survives
      const randomizedResults = typedResult.results.map((item) => ({
        label: randomizedResponse(item.label, labels, epsilon),
        score: keepProbability,
      }));

      return {
        ...typedResult,
        results: randomizedResults,
      } as typeof result;
    },
  };
}
