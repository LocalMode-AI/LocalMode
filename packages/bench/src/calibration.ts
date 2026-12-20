/**
 * Thread calibration of the `wllama-cpu-ladder` calibrated arm (since bench
 * 0.13.0). wllama sets a model's thread count only at load, so the arm loads
 * the model once per candidate thread count, runs a few warm tokens and a
 * short probe, and keeps the count whose probe decoded fastest. A candidate
 * whose probe runs longer than `capFactor` times the shortest probe that
 * completed before it is stopped there, which bounds the cost of a pool that
 * stalls (a pool over every logical processor can decode a hundred times
 * slower than the best count). The procedure is runtime-agnostic: the host
 * hands it a loader per thread count.
 */

import type { BenchLanguageModel } from './adapter.js';
import { hrNow } from './timing.js';
import type { HarnessControlArm, ThreadCalibrationProbe, ThreadCalibrationRecord, ThreadCalibrationSpec } from './types.js';

/** The calibration every calibrated arm runs: 8 warm tokens, a 32-token probe, the cap at twice the shortest completed probe. */
export const THREAD_CALIBRATION: Readonly<ThreadCalibrationSpec> = Object.freeze({ warmTokens: 8, probeTokens: 32, capFactor: 2 });

/** Id of the `wllama-cpu-ladder` calibrated arm: wllama 4.1.0, main build, thread count chosen at load. */
export const THREAD_CALIBRATION_ARM = '4.1.0-main-cal';

/** Fractions of `navigator.hardwareConcurrency` the candidates are taken at (before rounding and the floor of 2). */
export const THREAD_CALIBRATION_FRACTIONS: readonly number[] = Object.freeze([0.25, 0.375, 0.5, 0.625, 0.75, 1]);

/** The prompt every warm request and probe sends (a short planning request that never ends early at these budgets). */
export const THREAD_CALIBRATION_PROMPT =
  'Write a short weekly plan for a volunteer group that maintains a small public library, with one line per day and a short note about what each day achieves for the readers.';

/**
 * The thread counts a calibrated arm tries, ascending:
 * `max(2, Math.round(f * hardwareConcurrency))` for each fraction of
 * `THREAD_CALIBRATION_FRACTIONS`, without repeats, plus `deviceCoreThreads`
 * when it is given and not already there.
 *
 * @param hardwareConcurrency - The browser's `navigator.hardwareConcurrency` (a positive integer).
 * @param deviceCoreThreads - The device's performance-core or physical-core count, when the host was given it.
 * @returns The candidates, ascending.
 * @throws {TypeError} For a value that is not a positive integer.
 * @example
 * threadCalibrationCandidates(10); // [3, 4, 5, 6, 8, 10]
 * threadCalibrationCandidates(22, 6); // [6, 8, 11, 14, 17, 22]
 */
export function threadCalibrationCandidates(hardwareConcurrency: number, deviceCoreThreads?: number): number[] {
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
  if (!ok(hardwareConcurrency)) throw new TypeError('hardwareConcurrency must be a positive integer');
  if (deviceCoreThreads !== undefined && !ok(deviceCoreThreads)) throw new TypeError('deviceCoreThreads must be a positive integer');
  const set = new Set(THREAD_CALIBRATION_FRACTIONS.map((f) => Math.max(2, Math.round(f * hardwareConcurrency))));
  if (deviceCoreThreads !== undefined) set.add(deviceCoreThreads);
  return [...set].sort((a, b) => a - b);
}

/** One candidate's loaded model, as the host hands it to `calibrateThreads`. */
export interface CalibrationCandidate {
  /** A streaming model loaded with the candidate's thread count (it may load lazily, on its first request). */
  model: BenchLanguageModel;
  /** Unload the model and free its memory. */
  dispose(): Promise<void>;
}

/** Options for `calibrateThreads`. */
export interface CalibrateThreadsOptions {
  /** The thread counts to try, in order (`threadCalibrationCandidates`). */
  candidates: readonly number[];
  /** A fresh model at a thread count; called once per candidate, disposed before the next. */
  load(threads: number): Promise<CalibrationCandidate> | CalibrationCandidate;
  /** The calibration (default `THREAD_CALIBRATION`). */
  spec?: Readonly<ThreadCalibrationSpec>;
  /** The prompt of every request (default `THREAD_CALIBRATION_PROMPT`). */
  prompt?: string;
  abortSignal?: AbortSignal;
  /** Called on every chunk and between steps, e.g. to keep a load watchdog from firing. */
  onActivity?: () => void;
  /** The clock in ms (default `performance.now()`). */
  now?: () => number;
}

/** Drain one request, calling `onChunk` with the time of every non-empty chunk; stops early when it returns true. */
async function drain(
  model: BenchLanguageModel,
  options: { prompt: string; maxTokens: number; abortSignal: AbortSignal },
  now: () => number,
  onChunk: (t: number) => boolean,
): Promise<void> {
  if (!model.doStream) throw new TypeError('thread calibration needs a streaming model (doStream)');
  for await (const chunk of model.doStream({ prompt: options.prompt, maxTokens: options.maxTokens, temperature: 0, abortSignal: options.abortSignal })) {
    if (chunk.text.length > 0 && onChunk(now())) return;
    options.abortSignal.throwIfAborted();
    if (chunk.done) return;
  }
}

/**
 * Run the thread calibration: for each candidate, load the model at that
 * thread count, send `warmTokens` warm tokens (the request that also loads
 * llama.cpp), then a `probeTokens`-token probe whose decode rate is
 * `(tokens - 1)` over the span from its first to its last chunk. A probe
 * that runs past `capFactor` times the shortest probe completed before it is
 * stopped and marked `capped`; a candidate whose load or request fails is
 * recorded with its `error`. The chosen count is the uncapped, error-free
 * candidate with the highest rate (the first on a tie).
 *
 * @param options - The candidates, the loader and the clock.
 * @returns What the calibration measured.
 * @throws {Error} When no candidate completed its probe; the caller's abort (`AbortError`).
 * @example
 * const record = await calibrateThreads({ candidates: [3, 4, 5], load: (n) => loadAt(n) });
 * record.chosen; // 4
 */
export async function calibrateThreads(options: CalibrateThreadsOptions): Promise<ThreadCalibrationRecord> {
  const spec = options.spec ?? THREAD_CALIBRATION;
  const prompt = options.prompt ?? THREAD_CALIBRATION_PROMPT;
  const now = options.now ?? hrNow;
  const parent = options.abortSignal;
  if (options.candidates.length === 0) throw new TypeError('thread calibration needs at least one candidate');
  parent?.throwIfAborted();
  const start = now();
  const probes: ThreadCalibrationProbe[] = [];
  for (const threads of options.candidates) {
    parent?.throwIfAborted();
    const completed = probes.filter((p) => !p.capped && p.error === undefined && p.tokPerS !== null);
    const cap = completed.length > 0 ? spec.capFactor * Math.min(...completed.map((p) => p.probeMs)) : undefined;
    const controller = new AbortController();
    const relay = () => controller.abort(parent?.reason);
    parent?.addEventListener('abort', relay, { once: true });
    let handle: CalibrationCandidate | null = null;
    let warmMs = 0;
    let probeMs = 0;
    const times: number[] = [];
    let capped = false;
    let error: string | undefined;
    try {
      const warmStart = now();
      handle = await options.load(threads);
      await drain(handle.model, { prompt, maxTokens: spec.warmTokens, abortSignal: controller.signal }, now, () => {
        options.onActivity?.();
        return false;
      });
      warmMs = now() - warmStart;
      const probeStart = now();
      let last = probeStart;
      await drain(handle.model, { prompt, maxTokens: spec.probeTokens, abortSignal: controller.signal }, now, (t) => {
        options.onActivity?.();
        times.push(t);
        last = t;
        if (cap !== undefined && t - probeStart > cap) {
          capped = true;
          controller.abort();
          return true;
        }
        return false;
      });
      probeMs = (times.length > 0 ? last : now()) - probeStart;
    } catch (e) {
      if (parent?.aborted) throw parent.reason ?? e;
      error = String((e as Error)?.message ?? e).slice(0, 500);
    } finally {
      parent?.removeEventListener('abort', relay);
      if (handle) await handle.dispose().catch(() => undefined);
    }
    options.onActivity?.();
    const span = times.length >= 2 ? times[times.length - 1] - times[0] : 0;
    const tokPerS = error === undefined && times.length >= 2 && span > 0 ? (times.length - 1) / (span / 1000) : null;
    probes.push({ threads, warmMs, probeMs, tokens: times.length, tokPerS, capped, ...(error !== undefined ? { error } : {}) });
  }
  const chosen = chosenThreads(probes);
  if (chosen === undefined) {
    const why = probes.map((p) => `${p.threads}: ${p.error ?? (p.capped ? 'capped' : `${p.tokens} tokens`)}`).join('; ');
    throw new Error(`thread calibration: no candidate completed its probe (${why})`);
  }
  return { candidates: probes, chosen, calibrationMs: now() - start };
}

/** The uncapped, error-free candidate with the highest rate (the first on a tie), or undefined. */
function chosenThreads(probes: readonly ThreadCalibrationProbe[]): number | undefined {
  let best: ThreadCalibrationProbe | undefined;
  for (const p of probes) {
    if (p.capped || p.error !== undefined || p.tokPerS === null) continue;
    if (best === undefined || p.tokPerS > (best.tokPerS as number)) best = p;
  }
  return best?.threads;
}

const isFiniteNonNegative = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * The problem with a cell's thread calibration record, or undefined when it
 * is consistent with the arm and the calibration (since bench 0.13.0): one
 * probe per candidate of `arm.threadCandidates`, in that order; times finite
 * and non-negative; `tokens` from 0 to `probeTokens`; `tokPerS` null exactly
 * below 2 tokens or on an error; a capped probe longer than `capFactor` times
 * the shortest probe completed before it, an uncapped one no longer; `chosen`
 * the uncapped, error-free candidate with the highest rate; `calibrationMs`
 * at least the sum of the candidates' warm and probe times.
 *
 * @param record - The cell's `threadCalibration`.
 * @param arm - The calibrated arm the cell ran under.
 * @param spec - The calibration (default `THREAD_CALIBRATION`).
 * @returns The error message, or undefined.
 * @example
 * threadCalibrationError(cell.threadCalibration, arm); // undefined
 */
export function threadCalibrationError(record: unknown, arm: HarnessControlArm, spec: Readonly<ThreadCalibrationSpec> = THREAD_CALIBRATION): string | undefined {
  const at = 'threadCalibration';
  if (typeof record !== 'object' || record === null || Array.isArray(record)) return `${at} is required on a cell of arm ${arm.id} that loaded its model`;
  const r = record as Record<string, unknown>;
  const candidates = r.candidates;
  const expected = arm.threadCandidates ?? [];
  if (!Array.isArray(candidates) || candidates.length !== expected.length) {
    return `${at}.candidates must hold one probe per candidate [${expected.join(', ')}]`;
  }
  const completedTimes: number[] = [];
  let sum = 0;
  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i] as Record<string, unknown> | null;
    const pat = `${at}.candidates[${i}]`;
    if (typeof p !== 'object' || p === null) return `${pat} must be an object`;
    if (p.threads !== expected[i]) return `${pat}.threads must be ${expected[i]} (the candidates in order)`;
    for (const key of ['warmMs', 'probeMs'] as const) if (!isFiniteNonNegative(p[key])) return `${pat}.${key} must be a non-negative number`;
    if (!(typeof p.tokens === 'number' && Number.isInteger(p.tokens) && p.tokens >= 0 && p.tokens <= spec.probeTokens)) {
      return `${pat}.tokens must be an integer from 0 to ${spec.probeTokens}`;
    }
    if (typeof p.capped !== 'boolean') return `${pat}.capped must be a boolean`;
    const failed = p.error !== undefined;
    if (failed && !(typeof p.error === 'string' && p.error.length > 0 && p.error.length <= 500)) return `${pat}.error must be a string of 1 to 500 characters`;
    if (failed && p.capped) return `${pat} cannot be both capped and failed`;
    if (failed || (p.tokens as number) < 2) {
      if (p.tokPerS !== null) return `${pat}.tokPerS must be null on a probe that failed or received fewer than 2 tokens`;
    } else if (!(typeof p.tokPerS === 'number' && Number.isFinite(p.tokPerS) && p.tokPerS > 0)) {
      return `${pat}.tokPerS must be a positive number`;
    }
    const shortest = completedTimes.length > 0 ? Math.min(...completedTimes) : undefined;
    if (p.capped) {
      if (shortest === undefined) return `${pat} is capped, but no probe completed before it`;
      if (!((p.probeMs as number) > spec.capFactor * shortest)) return `${pat} is capped before ${spec.capFactor} times the shortest completed probe`;
    } else if (!failed && (p.tokens as number) > 0 && shortest !== undefined && (p.probeMs as number) > spec.capFactor * shortest) {
      return `${pat} ran past ${spec.capFactor} times the shortest completed probe but is not capped`;
    }
    if (!p.capped && !failed && p.tokPerS !== null) completedTimes.push(p.probeMs as number);
    sum += (p.warmMs as number) + (p.probeMs as number);
  }
  const chosen = chosenThreads(candidates as ThreadCalibrationProbe[]);
  if (chosen === undefined) return `${at} has no completed probe to choose from`;
  if (r.chosen !== chosen) return `${at}.chosen must be ${chosen}, the uncapped candidate with the highest tokPerS`;
  if (!isFiniteNonNegative(r.calibrationMs) || r.calibrationMs + 1 < sum) {
    return `${at}.calibrationMs must be at least the sum of the candidates' warmMs and probeMs`;
  }
  return undefined;
}
