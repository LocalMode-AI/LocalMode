/**
 * Seeded Random
 *
 * A small deterministic pseudo-random number generator (Mulberry32) for
 * reproducible results, such as seeded k-means and product-quantization
 * training.
 *
 * @packageDocumentation
 */

/**
 * Create a seeded random number generator.
 *
 * Produces a deterministic sequence of pseudo-random numbers in [0, 1) for a
 * given seed (Mulberry32). Not suitable for cryptographic use.
 *
 * @param seed - Initial seed value (any 32-bit integer; 0 is valid)
 * @returns Function that returns random numbers between 0 (inclusive) and 1 (exclusive)
 *
 * @example
 * ```typescript
 * import { createSeededRandom } from '@localmode/core';
 *
 * const rng = createSeededRandom(42);
 * const value = rng(); // Always produces the same sequence
 * ```
 *
 * @see {@link kMeansCluster} and {@link trainPQ}, which accept a seeded source
 */
export function createSeededRandom(seed: number): () => number {
  let state = seed;

  return function random(): number {
    // Mulberry32 PRNG
    let t = (state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
