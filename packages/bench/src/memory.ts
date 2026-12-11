/**
 * Memory sampling at protocol points (baseline / post-load / post-run).
 * Uses `performance.measureUserAgentSpecificMemory()` (Chromium, requires
 * cross-origin isolation, resolves at the next GC — up to ~20 s), with the
 * legacy Chromium JS-heap as fallback. Every reading names the API that
 * produced it. Never call inside a timed region.
 */

import type { MemorySample } from './types.js';

/** Which memory API is usable in this context. */
export function memoryApiAvailable(): 'uaSpecific' | 'legacyHeap' | 'none' {
  if (
    typeof performance !== 'undefined' &&
    'measureUserAgentSpecificMemory' in performance &&
    typeof crossOriginIsolated !== 'undefined' &&
    crossOriginIsolated
  ) {
    return 'uaSpecific';
  }
  if (
    typeof performance !== 'undefined' &&
    'memory' in performance &&
    typeof (performance as { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize ===
      'number'
  ) {
    return 'legacyHeap';
  }
  return 'none';
}

/** The API that produced one memory value. */
export type MemorySource = 'uaSpecific' | 'legacyHeap';

/** One memory value and the API that produced it. */
export interface MemoryReading {
  bytes: number;
  source: MemorySource;
}

/** The protocol points a cell records memory at. */
export type MemoryPoint = 'baseline' | 'postLoad' | 'postRun' | 'atError';

/**
 * Sample total page memory, with the API that produced the value, or null
 * when unavailable / timed out. The UA-specific measurement is raced against
 * `timeoutMs` because it only resolves at the next garbage collection; when
 * it times out or fails, the legacy Chromium JS heap answers instead, and
 * that value leaves out WebAssembly memory, so its `source` is `legacyHeap`.
 *
 * @param timeoutMs - Max wait for the GC-gated measurement (default 25000).
 * @returns `{ bytes, source }`, or null when no API produced a value.
 * @example
 * const reading = await sampleMemory(); // { bytes: 734003200, source: 'uaSpecific' } | null
 * @see {@link sampleMemoryBytes} for the bytes alone.
 */
export async function sampleMemory(timeoutMs = 25_000): Promise<MemoryReading | null> {
  const api = memoryApiAvailable();
  if (api === 'uaSpecific') {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        (
          performance as unknown as {
            measureUserAgentSpecificMemory: () => Promise<{ bytes: number }>;
          }
        ).measureUserAgentSpecificMemory(),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), timeoutMs);
        }),
      ]);
      if (result && typeof result.bytes === 'number') return { bytes: result.bytes, source: 'uaSpecific' };
    } catch {
      // fall through to legacy
    } finally {
      clearTimeout(timer);
    }
  }
  if (api !== 'none') {
    const legacy = (performance as { memory?: { usedJSHeapSize?: number } }).memory;
    if (typeof legacy?.usedJSHeapSize === 'number') return { bytes: legacy.usedJSHeapSize, source: 'legacyHeap' };
  }
  return null;
}

/**
 * Sample total page memory in bytes, or null when unavailable / timed out.
 * The bytes of {@link sampleMemory} without the source: a value recorded in
 * a result should come from `sampleMemory`, so its source is recorded too.
 *
 * @param timeoutMs - Max wait for the GC-gated measurement (default 25000).
 * @example
 * const bytes = await sampleMemoryBytes(); // 734003200 | null
 */
export async function sampleMemoryBytes(timeoutMs = 25_000): Promise<number | null> {
  return (await sampleMemory(timeoutMs))?.bytes ?? null;
}

/**
 * Record one reading at a protocol point of a cell's memory record: the
 * value, its source under `sources`, and `api` recomputed from every source
 * recorded so far (the one source when they agree, `mixed` when they
 * differ). A null reading records nothing.
 *
 * @param memory - The cell's memory record, updated in place.
 * @param point - The protocol point the reading belongs to.
 * @param reading - The reading, or null when no API produced a value.
 * @example
 * recordMemoryReading(cell.memory, 'postLoad', await sampleMemory(5_000));
 */
export function recordMemoryReading(memory: MemorySample, point: MemoryPoint, reading: MemoryReading | null): void {
  if (!reading) return;
  memory[point] = reading.bytes;
  memory.sources = { ...memory.sources, [point]: reading.source };
  const used = new Set(Object.values(memory.sources));
  memory.api = used.size === 1 ? [...used][0] : 'mixed';
}

/**
 * A cell's memory record from the readings at its protocol points, labelled
 * with the sources that produced them. `available` names the API the page
 * offered and stands as `api` only when no reading produced a value.
 *
 * @param available - `memoryApiAvailable()` for the page.
 * @param readings - The reading at each protocol point, null or absent when none.
 * @example
 * cell.memory = memorySampleOf('uaSpecific', { baseline, postLoad, postRun });
 */
export function memorySampleOf(
  available: MemorySample['api'],
  readings: Partial<Record<MemoryPoint, MemoryReading | null>>,
): MemorySample {
  const memory: MemorySample = { api: available };
  for (const point of ['baseline', 'postLoad', 'postRun', 'atError'] as const) {
    recordMemoryReading(memory, point, readings[point] ?? null);
  }
  return memory;
}
