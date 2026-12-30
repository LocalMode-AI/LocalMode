/**
 * Retryable model loads
 *
 * @packageDocumentation
 */

/**
 * Run a model load whose promise the caller keeps to share between concurrent
 * calls, and forget that promise when the load fails.
 *
 * A kept rejected promise answers every later call with the same old error, so
 * one dropped connection would disable the model until the page reloads.
 * `forget` runs before the rejection reaches any caller, so a call made from a
 * caller's own error handler already starts a new load.
 *
 * @param load - Loads the model
 * @param forget - Clears the field that keeps the returned promise
 * @returns The promise of the load, to keep and to return to every caller
 *
 * @example
 * ```ts
 * this.loadPromise ??= retryableLoad(
 *   async () => pipeline('ner', modelId),
 *   () => {
 *     this.loadPromise = null;
 *   }
 * );
 * return this.loadPromise;
 * ```
 */
export function retryableLoad<T>(load: () => Promise<T>, forget: () => void): Promise<T> {
  return load().catch((error: unknown) => {
    forget();
    throw error;
  });
}
