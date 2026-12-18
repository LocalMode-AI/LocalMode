/**
 * Validation: structural schema checks, deterministic summary recomputation
 * from raw traces (the same code runs client- and server-side), and versioned
 * plausibility/integrity checks for community submissions. Flags are attached,
 * never silently dropped — flagged runs are quarantined publicly.
 */

import type {
  BenchCellResult,
  BenchRunResult,
  CellSummary,
  EmbedIteration,
  LLMIteration,
  MetricSummary,
  PlausibilityFlag,
  ValidationReport,
} from './types.js';
import { BENCH_PROTOCOL_VERSION, ACCEPTED_SCHEMA_VERSIONS } from './types.js';
import { summarize } from './stats.js';
import { parseMMLUAnswer } from './quality.js';
import { TINY_MMLU } from './datasets/tiny-mmlu.js';
import {
  armCellError,
  armOrderError,
  cellProfileError,
  controlArmsError,
  CONTROL_KINDS,
  controlRuntimeOrder,
  controlRuntimeVersionsError,
  controlWasmLaneError,
  controlWllamaBuildError,
  MIN_GENERATED_CHARS,
  runtimeVersionCellError,
  wllamaBuildError,
  wllamaVersionError,
} from './protocol.js';
import { controlTasksError, taskCellError, taskCellOrderError, taskLimitError, TASK_KINDS } from './tasks/protocol.js';
import type { TaskIteration, TaskKind } from './types.js';

/** True for a cell of a `chrome-ai-tasks` run (a task workload kind). */
function isTaskCell(cell: BenchCellResult): boolean {
  return TASK_KINDS.includes(cell.workloadKind as TaskKind);
}

/**
 * Task-cell summary (since bench 0.10.0): first output (first non-empty
 * chunk minus `startT`) only from items whose stream was incremental (a
 * streamed item passing the stream-coherence test; a non-streaming item has
 * a total only), item total over every item that did not fail, and the count
 * of failed items (an error or an empty output). With `excludeFirst` (a
 * `processCold` session), item 0 enters neither median.
 */
function summarizeTaskIterations(cell: BenchCellResult, out: CellSummary, excludeFirst: boolean): void {
  const firsts: number[] = [];
  const totals: number[] = [];
  let failed = 0;
  for (const it of cell.iterations as TaskIteration[]) {
    const failedItem = it.error !== undefined || it.text.length === 0;
    if (failedItem) failed++;
    if (failedItem || (excludeFirst && it.index === 0)) continue;
    const total = it.endT - it.startT;
    if (total >= 0) totals.push(total);
    if (it.chunkMode !== 'none' && isIncrementalStream(it)) {
      const first = it.chunks.find((c) => c.c > 0);
      if (first) firsts.push(first.t - it.startT);
    }
  }
  out.itemsFailed = failed;
  out.streamIncremental = firsts.length > 0;
  if (firsts.length > 0) out.firstOutputMs = summarize(firsts);
  if (totals.length > 0) out.itemTotalMs = summarize(totals);
}

/** Version of the plausibility rule set (recorded alongside moderation). */
export const PLAUSIBILITY_RULES_VERSION = 2;

/**
 * Minimum fraction of the request that the visible chunk stream must span for
 * the trace to count as incremental. LiteRT-LM's web surface delivers every
 * chunk in a terminal burst (~0.8ms of a 30s request), so TTFT/decode derived
 * from such a trace are timing artifacts; a real token stream spans most of
 * the request by construction.
 */
export const STREAM_COHERENCE_MIN_SPAN_RATIO = 0.2;

/** Decode-rate envelopes (chars/sec) per model-size class — deliberately loose. */
const DECODE_ENVELOPE_CHARS_PER_SEC: Array<{ maxBytes: number; max: number }> = [
  { maxBytes: 500_000_000, max: 4_000 },
  { maxBytes: 1_000_000_000, max: 2_500 },
  { maxBytes: 2_000_000_000, max: 1_500 },
  { maxBytes: Number.POSITIVE_INFINITY, max: 1_000 },
];

/** Max plausible embedding throughput (texts/sec) — loose upper bound. */
const EMBED_ENVELOPE_TEXTS_PER_SEC = 2_000;

/** GPU-identity substrings that mean the "GPU" is a software or virtual renderer. */
const SOFTWARE_RENDERER_PATTERNS: readonly RegExp[] = [
  /swiftshader/i,
  /llvmpipe/i,
  /softpipe/i,
  /\bwarp\b/i,
  /microsoft basic render/i,
  /parallels/i,
  /vmware/i,
  /virtio/i,
  /virtualbox/i,
];

/**
 * Structural validation of a submitted result. Returns human-readable errors
 * (empty array = shape ok). Deliberately hand-rolled: this package is
 * zero-dependency and the checks double as executable schema documentation.
 */
/** Shape-validation options. */
export interface ValidateOptions {
  /**
   * Accept any `localmode-bench/<n>` protocol identifier (and, on a task
   * session, any `tasks/<n>`) instead of only the current one. Submissions never set this; offline analysis of the archive
   * does, because every archived version stays readable and each row carries
   * its version.
   */
  anyProtocol?: boolean;
}

export function validateRunShape(value: unknown, options: ValidateOptions = {}): string[] {
  const errors: string[] = [];
  const push = (msg: string) => {
    if (errors.length < 50) errors.push(msg);
  };
  if (typeof value !== 'object' || value === null) return ['result must be an object'];
  const run = value as Record<string, unknown>;

  if (options.anyProtocol) {
    if (typeof run.protocol !== 'string' || !/^localmode-bench\/\d+$/.test(run.protocol))
      push('protocol must be a "localmode-bench/<n>" identifier');
  } else if (run.protocol !== BENCH_PROTOCOL_VERSION) push(`protocol must be "${BENCH_PROTOCOL_VERSION}"`);
  if (!ACCEPTED_SCHEMA_VERSIONS.includes(run.schemaVersion as number))
    push(`schemaVersion must be one of ${ACCEPTED_SCHEMA_VERSIONS.join(', ')}`);
  if (typeof run.runId !== 'string' || run.runId.length < 8 || run.runId.length > 64) {
    push('runId must be a string (8-64 chars)');
  }
  if (typeof run.createdAt !== 'string' || Number.isNaN(Date.parse(run.createdAt as string))) {
    push('createdAt must be an ISO date string');
  }
  const harness = run.harness as Record<string, unknown> | undefined;
  if (!harness || typeof harness.name !== 'string' || typeof harness.version !== 'string') {
    push('harness {name, version} is required');
  } else {
    validateHarnessExtras(harness, push, options);
  }
  if (!['quick', 'standard', 'thorough', 'custom'].includes(run.suite as string)) {
    push('suite must be quick|standard|thorough|custom');
  }
  const env = run.environment as Record<string, unknown> | undefined;
  if (!env || typeof env !== 'object') push('environment is required');
  else {
    const browser = env.browser as Record<string, unknown> | undefined;
    if (!browser || typeof browser.name !== 'string') push('environment.browser.name is required');
    if (!env.os || typeof (env.os as Record<string, unknown>).platform !== 'string') {
      push('environment.os.platform is required');
    }
    validateUserReportedHardware(env, push);
  }
  if (!Array.isArray(run.cells)) push('cells must be an array');
  else if ((run.cells as unknown[]).length === 0) push('cells must not be empty');
  else if ((run.cells as unknown[]).length > 500) push('cells exceeds the 500-cell limit');
  else {
    const control = harness && typeof harness.control === 'object' && harness.control !== null ? (harness.control as Record<string, unknown>) : null;
    (run.cells as unknown[]).forEach((c, i) => validateCellShape(c, i, push, control, run.protocol));
    const orderError = armOrderError(run.cells as unknown[], control);
    if (orderError) push(`cells: ${orderError}`);
    const tasks = control?.kind === 'chrome-ai-tasks' ? (control.tasks as { systemOrder?: unknown; itemList?: { limitedTo?: { count?: unknown } } } | undefined) : undefined;
    if (tasks && Array.isArray(tasks.systemOrder)) {
      const cellObjects = (run.cells as unknown[]).filter((c): c is Record<string, never> => typeof c === 'object' && c !== null);
      const orderError = taskCellOrderError(cellObjects, tasks.systemOrder as string[]);
      if (orderError) push(`cells: ${orderError}`);
      const limitError = taskLimitError(cellObjects, tasks.itemList?.limitedTo);
      if (limitError) push(`cells: ${limitError}`);
    }
  }
  if (!Array.isArray(run.events)) push('events must be an array');
  return errors;
}

/**
 * Largest `harness.series.cooldownMs` a run may carry: one hour. The
 * localmode.ai runner offers up to 30 minutes; the bound leaves room for
 * other hosts and rejects nonsense.
 */
export const SERIES_MAX_COOLDOWN_MS = 3_600_000;

/**
 * Largest `harness.series.idleBeforeMs` a run may carry: 30 days. The idle
 * time spans a page reload and can include a closed tab reopened later; a
 * host omits the field rather than record a longer or negative gap.
 */
export const SERIES_MAX_IDLE_BEFORE_MS = 30 * 86_400_000;

/**
 * Optional series membership (with the series cool-down and the idle time
 * measured before the run, bench 0.9.1), cold-start marker on `harness`
 * (bench 0.9.0), and control-run marker (bench 0.9.6; kind `fixed-order` since
 * 0.9.7, kind `wasm-default` with its `wasmLane` since 0.9.8, kinds `wasm-q8`
 * and `wasm-threads` with theirs since 0.9.9, kind `wllama-compat` with its
 * `wllamaBuild` since 0.9.13, kind `current-releases` with its
 * `runtimeVersions` and kinds `ort-profile` and `llamacpp-profile` since
 * 0.9.14, the paired-arm kinds `wllama-cpu-ladder`, `wllama-webgpu-idle` and
 * `ort-wasm-binaries` with their arms since 0.12.0). The shape check
 * accepts a well-formed control marker, so an exported control run validates
 * offline; refusing to publish it is the submission route's job.
 */
function validateHarnessExtras(harness: Record<string, unknown>, push: (m: string) => void, options: ValidateOptions = {}): void {
  if ('series' in harness && harness.series !== undefined) {
    const series = harness.series as Record<string, unknown> | null;
    const isCount = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max;
    if (typeof series !== 'object' || series === null) push('harness.series must be an object {id, index, count}');
    else if (typeof series.id !== 'string' || series.id.length < 1 || series.id.length > 64)
      push('harness.series.id must be a string (1-64 chars)');
    else if (!isCount(series.count, 1000)) push('harness.series.count must be an integer from 1 to 1000');
    else if (!isCount(series.index, series.count as number))
      push('harness.series.index must be an integer from 1 to harness.series.count');
    else {
      const isMs = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
      if ('cooldownMs' in series && !isMs(series.cooldownMs, SERIES_MAX_COOLDOWN_MS))
        push(`harness.series.cooldownMs must be an integer from 0 to ${SERIES_MAX_COOLDOWN_MS}`);
      if ('idleBeforeMs' in series && !isMs(series.idleBeforeMs, SERIES_MAX_IDLE_BEFORE_MS))
        push(`harness.series.idleBeforeMs must be an integer from 0 to ${SERIES_MAX_IDLE_BEFORE_MS}`);
    }
  }
  if ('coldStart' in harness && harness.coldStart !== 'provider-caches-cleared') {
    push('harness.coldStart must be "provider-caches-cleared" when present');
  }
  if ('control' in harness && harness.control !== undefined) {
    const control = harness.control as Record<string, unknown> | null;
    if (typeof control !== 'object' || control === null || Array.isArray(control))
      push('harness.control must be an object {kind, runtimeOrder}');
    else if (!CONTROL_KINDS.includes(control.kind as never))
      push(`harness.control.kind must be one of ${CONTROL_KINDS.join(', ')}`);
    else {
      // A task session's order is its own systemOrder (checked by controlTasksError).
      if (control.kind !== 'chrome-ai-tasks') {
        const expected = controlRuntimeOrder(control.kind as (typeof CONTROL_KINDS)[number]);
        const order = control.runtimeOrder;
        if (!Array.isArray(order) || order.length !== expected.length || order.some((id, i) => id !== expected[i]))
          push(`harness.control.runtimeOrder must be the ${String(control.kind)} order [${expected.join(', ')}]`);
      }
      const tasksError = controlTasksError(control as { kind: string; runtimeOrder?: unknown; tasks?: unknown }, {
        anyProtocol: options.anyProtocol,
      });
      if (tasksError) push(tasksError);
      const laneError = controlWasmLaneError(control as { kind: (typeof CONTROL_KINDS)[number]; wasmLane?: unknown });
      if (laneError) push(laneError);
      const buildError = controlWllamaBuildError(control as { kind: (typeof CONTROL_KINDS)[number]; wllamaBuild?: unknown });
      if (buildError) push(buildError);
      const versionsError = controlRuntimeVersionsError(control as { kind: (typeof CONTROL_KINDS)[number]; runtimeVersions?: unknown });
      if (versionsError) push(versionsError);
      const armsError = controlArmsError(control as { kind: (typeof CONTROL_KINDS)[number] });
      if (armsError) push(armsError);
    }
  }
}

/** Longest `environment.userReportedHardware.gpu` a run may carry, in characters after trimming. */
export const REPORTED_GPU_MAX_LENGTH = 64;

/** Largest `environment.userReportedHardware.ramGB` a run may carry. */
export const REPORTED_RAM_MAX_GB = 1024;

/**
 * Control characters a self-reported string may not contain: the C0 and C1
 * ranges and DEL, plus the bidirectional controls that reorder displayed text
 * (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069).
 */
// eslint-disable-next-line no-control-regex -- matching control characters is the purpose of this pattern
export const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/** Optional self-reported hardware on `environment` (bench 0.9.4). */
function validateUserReportedHardware(env: Record<string, unknown>, push: (m: string) => void): void {
  if (!('userReportedHardware' in env) || env.userReportedHardware === undefined) return;
  const hw = env.userReportedHardware as Record<string, unknown> | null;
  if (typeof hw !== 'object' || hw === null || Array.isArray(hw)) {
    push('environment.userReportedHardware must be an object {gpu?, chassis?, ramGB?, otherAppsRunning?}');
    return;
  }
  if ('gpu' in hw) {
    const gpu = hw.gpu;
    const trimmed = typeof gpu === 'string' ? gpu.trim() : '';
    if (typeof gpu !== 'string' || trimmed.length < 1 || trimmed.length > REPORTED_GPU_MAX_LENGTH || CONTROL_CHARACTERS.test(gpu))
      push(
        `environment.userReportedHardware.gpu must be a string of 1 to ${REPORTED_GPU_MAX_LENGTH} characters after trimming, without control characters`,
      );
  }
  if ('chassis' in hw && !['laptop', 'desktop', 'other'].includes(hw.chassis as string))
    push('environment.userReportedHardware.chassis must be laptop|desktop|other');
  if ('ramGB' in hw) {
    const ram = hw.ramGB;
    const ok = ram === null || (typeof ram === 'number' && Number.isInteger(ram) && ram >= 1 && ram <= REPORTED_RAM_MAX_GB);
    if (!ok) push(`environment.userReportedHardware.ramGB must be an integer from 1 to ${REPORTED_RAM_MAX_GB}, or null`);
  }
  if ('otherAppsRunning' in hw && typeof hw.otherAppsRunning !== 'boolean')
    push('environment.userReportedHardware.otherAppsRunning must be a boolean');
}

function validateCellShape(
  value: unknown,
  index: number,
  push: (m: string) => void,
  control: Record<string, unknown> | null = null,
  protocol?: unknown,
): void {
  if (typeof value !== 'object' || value === null) {
    push(`cells[${index}] must be an object`);
    return;
  }
  const cell = value as Record<string, unknown>;
  const at = `cells[${index}]`;
  if (typeof cell.cellId !== 'string') push(`${at}.cellId must be a string`);
  if (typeof cell.runtimeId !== 'string') push(`${at}.runtimeId must be a string`);
  if (typeof cell.workloadId !== 'string') push(`${at}.workloadId must be a string`);
  if (!['ok', 'invalid', 'error', 'skipped'].includes(cell.status as string)) {
    push(`${at}.status must be ok|invalid|error|skipped`);
  }
  const model = cell.model as Record<string, unknown> | undefined;
  if (!model || typeof model.benchModelId !== 'string' || typeof model.providerModelId !== 'string') {
    push(`${at}.model {benchModelId, providerModelId} is required`);
  }
  const offloadError = offloadReportError(cell);
  if (offloadError) push(`${at}: ${offloadError}`);
  const liteRtError = liteRtLoadReportError(cell);
  if (liteRtError) push(`${at}: ${liteRtError}`);
  const buildError = wllamaBuildError(cell, control, protocol);
  if (buildError) push(`${at}: ${buildError}`);
  const wllamaVersionErr = wllamaVersionError(cell, protocol);
  if (wllamaVersionErr) push(`${at}: ${wllamaVersionErr}`);
  const versionError = runtimeVersionCellError(cell, control);
  if (versionError) push(`${at}: ${versionError}`);
  const profileError = cellProfileError(cell, control);
  if (profileError) push(`${at}: ${profileError}`);
  const taskError = taskCellError(cell, control);
  if (taskError) push(`${at}: ${taskError}`);
  const armError = armCellError(cell, control);
  if (armError) push(`${at}: ${armError}`);
  const quality = cell.quality as Record<string, unknown> | undefined;
  if (quality && Array.isArray(quality.outputs)) {
    if ((quality.outputs as unknown[]).some((o) => typeof o !== 'string' || (o as string).length > 500)) {
      push(`${at}.quality.outputs must be strings of at most 500 chars`);
    }
  }
  if (!Array.isArray(cell.iterations)) {
    push(`${at}.iterations must be an array`);
    return;
  }
  (cell.iterations as unknown[]).forEach((it, j) => {
    if (typeof it !== 'object' || it === null) {
      push(`${at}.iterations[${j}] must be an object`);
      return;
    }
    const iter = it as Record<string, unknown>;
    if (typeof iter.startT !== 'number' || typeof iter.endT !== 'number') {
      push(`${at}.iterations[${j}] needs numeric startT/endT`);
    }
    if ('chunks' in iter && !Array.isArray(iter.chunks)) {
      push(`${at}.iterations[${j}].chunks must be an array`);
    }
    if ('text' in iter && typeof iter.text === 'string' && (iter.text as string).length > 20_000) {
      push(`${at}.iterations[${j}].text exceeds 20000 chars`);
    }
  });
}

/**
 * The disagreement between a llama.cpp cell's `resolvedBackend` and the
 * engine's offload report in its `runtimeConfig`, or undefined when they
 * agree (or the cell carries no offload report).
 *
 * - `offloadedLayers: "N/M"` (llama.cpp's `offloaded N/M layers to GPU`
 *   line): `resolvedBackend` is `webgpu` when N > 0 and `wasm` when N = 0.
 * - `gpu_fallback` (since bench 0.9.9, on cells of a lane that requested GPU
 *   layers, `n_gpu_layers` not 0, once the engine loaded): a boolean, `true`
 *   exactly when no layer was offloaded (N = 0, or `"unreported"`: llama.cpp
 *   prints the line only when it found a GPU device), with `resolvedBackend`
 *   `wasm`; `false` with `webgpu`. It never appears on a lane that requested
 *   none.
 * - `"unreported"` without `gpu_fallback` is not checked: runs before 0.9.9
 *   recorded the lane's requested backend there (warm-reload cells, and the
 *   WebGPU lane's CPU fallback), and a record read before the engine loaded
 *   carries `resolvedBackend: "unknown"`.
 *
 * @param cell - A cell-shaped value.
 * @returns The error message, or undefined.
 * @example
 * offloadReportError({ resolvedBackend: 'webgpu', runtimeConfig: { offloadedLayers: '0/31' } });
 * // 'resolvedBackend is "webgpu" but llama.cpp offloaded 0/31 layers (expected "wasm")'
 */
export function offloadReportError(cell: { resolvedBackend?: unknown; runtimeConfig?: unknown }): string | undefined {
  const rc = cell.runtimeConfig;
  if (typeof rc !== 'object' || rc === null) return undefined;
  const config = rc as Record<string, unknown>;
  if (!('offloadedLayers' in config)) return undefined;
  const report = config.offloadedLayers;
  const backend = cell.resolvedBackend;
  const match = typeof report === 'string' ? /^(\d+)\/(\d+)$/.exec(report) : null;
  if (report !== 'unreported' && !match) {
    return `runtimeConfig.offloadedLayers must be "N/M" or "unreported", got ${JSON.stringify(report)}`;
  }
  const offloaded = match ? Number(match[1]) > 0 : false;
  if (match) {
    const expected = offloaded ? 'webgpu' : 'wasm';
    if (backend !== expected) {
      return `resolvedBackend is ${JSON.stringify(backend)} but llama.cpp offloaded ${report} layers (expected "${expected}")`;
    }
  }
  if (!('gpu_fallback' in config)) return undefined;
  const fallback = config.gpu_fallback;
  if (typeof fallback !== 'boolean') return 'runtimeConfig.gpu_fallback must be a boolean';
  if (config.n_gpu_layers === 0) return 'runtimeConfig.gpu_fallback is set only on a lane that requested GPU layers (n_gpu_layers not 0)';
  if (fallback !== !offloaded) {
    return `runtimeConfig.gpu_fallback is ${fallback} but llama.cpp offloaded ${match ? `${report} layers` : 'no layers (unreported)'}`;
  }
  const expected = offloaded ? 'webgpu' : 'wasm';
  if (backend !== expected) {
    return `resolvedBackend is ${JSON.stringify(backend)} but runtimeConfig.gpu_fallback is ${fallback} (expected "${expected}")`;
  }
  return undefined;
}

/**
 * The disagreement between a LiteRT cell's `resolvedBackend` and the
 * provider's load report in its `runtimeConfig`, or undefined when they agree
 * (or the cell carries no load report).
 *
 * Since bench 0.9.10 a LiteRT cell whose engine loaded records
 * `requestedBackend` (`gpu` or `cpu`, the first load attempt) and, when that
 * was `gpu`, `gpu_fallback`: `true` exactly when the GPU backend refused the
 * model and the engine was created on the CPU backend. `resolvedBackend` is
 * then `cpu` for a CPU request or a fallback and `gpu` otherwise. The record
 * also carries `modelRevision` (the 40-hex commit the model URL is pinned to,
 * or `unpinned`) and `modelBytes` (the bytes the engine read). Cells of
 * earlier runs carry no `runtimeConfig` and are not checked; their `gpu` came
 * from a WebGPU probe, not from the engine.
 *
 * @param cell - A cell-shaped value.
 * @returns The error message, or undefined.
 * @example
 * liteRtLoadReportError({
 *   runtimeId: 'litert',
 *   resolvedBackend: 'gpu',
 *   runtimeConfig: { requestedBackend: 'gpu', gpu_fallback: true },
 * });
 * // 'resolvedBackend is "gpu" but runtimeConfig.gpu_fallback is true (expected "cpu")'
 */
export function liteRtLoadReportError(cell: {
  runtimeId?: unknown;
  resolvedBackend?: unknown;
  runtimeConfig?: unknown;
}): string | undefined {
  if (cell.runtimeId !== 'litert') return undefined;
  const rc = cell.runtimeConfig;
  if (typeof rc !== 'object' || rc === null) return undefined;
  const config = rc as Record<string, unknown>;
  if ('modelRevision' in config) {
    const rev = config.modelRevision;
    if (rev !== 'unpinned' && !(typeof rev === 'string' && /^[0-9a-f]{40}$/.test(rev))) {
      return `runtimeConfig.modelRevision must be a 40-hex commit or "unpinned", got ${JSON.stringify(rev)}`;
    }
  }
  if ('modelBytes' in config) {
    const bytes = config.modelBytes;
    if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0) {
      return `runtimeConfig.modelBytes must be a positive integer, got ${JSON.stringify(bytes)}`;
    }
  }
  if (!('requestedBackend' in config)) {
    return 'gpu_fallback' in config ? 'runtimeConfig.gpu_fallback is set only with requestedBackend "gpu"' : undefined;
  }
  const requested = config.requestedBackend;
  if (requested !== 'gpu' && requested !== 'cpu') {
    return `runtimeConfig.requestedBackend must be "gpu" or "cpu", got ${JSON.stringify(requested)}`;
  }
  let expected: 'gpu' | 'cpu' = 'cpu';
  if (requested === 'cpu') {
    if ('gpu_fallback' in config) return 'runtimeConfig.gpu_fallback is set only with requestedBackend "gpu"';
  } else {
    const fallback = config.gpu_fallback;
    if (typeof fallback !== 'boolean') return 'runtimeConfig.gpu_fallback must be a boolean when requestedBackend is "gpu"';
    expected = fallback ? 'cpu' : 'gpu';
    if (cell.resolvedBackend !== expected) {
      return `resolvedBackend is ${JSON.stringify(cell.resolvedBackend)} but runtimeConfig.gpu_fallback is ${fallback} (expected "${expected}")`;
    }
    return undefined;
  }
  if (cell.resolvedBackend !== expected) {
    return `resolvedBackend is ${JSON.stringify(cell.resolvedBackend)} but runtimeConfig.requestedBackend is "cpu" (expected "cpu")`;
  }
  return undefined;
}

/** True when the iteration array is the LLM shape (has chunk traces). */
function isLLMIterations(iterations: BenchCellResult['iterations']): iterations is LLMIteration[] {
  return iterations.length > 0 && 'chunks' in iterations[0];
}

/**
 * True when an iteration's chunk trace is genuinely incremental: at least two
 * chunks, and the visible stream spans at least
 * `STREAM_COHERENCE_MIN_SPAN_RATIO` of the request wall time. Anything else
 * (a doGenerate fallback's single chunk, or a runtime that computes the whole
 * generation and flushes it in a terminal burst) carries no usable TTFT or
 * decode timing.
 */
export function isIncrementalStream(it: LLMIteration): boolean {
  const nonEmpty = it.chunks.filter((c) => c.c > 0);
  if (nonEmpty.length < 2) return false;
  const span = nonEmpty[nonEmpty.length - 1].t - nonEmpty[0].t;
  const total = it.endT - it.startT;
  return total > 0 && span / total >= STREAM_COHERENCE_MIN_SPAN_RATIO;
}

/**
 * Recompute a cell's summary purely from its raw iteration traces.
 * This function IS the metric definition:
 * - TTFT = first non-empty chunk timestamp − startT
 * - decode rate = (chars after first chunk) / (endT_lastChunk − t_firstChunk)
 * - prefill tok/s ≈ approxPromptTokens / TTFT (approximate by construction)
 * - overall rate = total chars / (endT − startT), always derivable
 * TTFT/decode/prefill are derived only when EVERY iteration passes the
 * stream-coherence test (`streamIncremental`); overall rate and total wall
 * time are reported for all LLM lanes.
 */
export function summarizeCell(
  cell: BenchCellResult,
  highVarianceCv = 0.05,
  approxPromptTokens?: number,
  options: { excludeFirstItem?: boolean } = {},
): CellSummary {
  const out: CellSummary = {
    cellId: cell.cellId,
    status: cell.status,
    highVariance: false,
  };
  if (cell.load) {
    out.loadMs = cell.load.endT - cell.load.startT;
    out.loadCached = cell.load.cached;
  }
  if (isTaskCell(cell)) {
    summarizeTaskIterations(cell, out, options.excludeFirstItem === true);
    out.highVariance = [out.firstOutputMs, out.itemTotalMs].some((m) => m !== undefined && m.n >= 2 && m.cv > highVarianceCv);
    return out;
  }
  if (cell.quality) {
    out.qualityScore = cell.quality.score;
    if (cell.quality.parseRate !== undefined) out.qualityParseRate = cell.quality.parseRate;
  }
  if (cell.iterations.length === 0) return out;

  if (isLLMIterations(cell.iterations)) {
    const incremental = cell.iterations.every(isIncrementalStream);
    out.streamIncremental = incremental;
    const ttfts: number[] = [];
    const decodeRates: number[] = [];
    const chunkRates: number[] = [];
    const genChars: number[] = [];
    const prefillRates: number[] = [];
    const totals: number[] = [];
    const overallRates: number[] = [];
    for (const it of cell.iterations) {
      const totalChars = it.chunks.reduce((acc, c) => acc + c.c, 0);
      const totalMs = it.endT - it.startT;
      if (totalMs > 0) {
        totals.push(totalMs);
        if (totalChars > 0) overallRates.push((totalChars / totalMs) * 1000);
      }
      genChars.push(totalChars);
      if (!incremental) continue;
      const first = it.chunks.find((c) => c.c > 0);
      if (!first) continue;
      const ttftMs = first.t - it.startT;
      ttfts.push(ttftMs);
      const last = it.chunks[it.chunks.length - 1];
      const decodeChars = totalChars - first.c;
      const decodeMs = last.t - first.t;
      if (decodeMs > 0 && decodeChars > 0) {
        decodeRates.push((decodeChars / decodeMs) * 1000);
        chunkRates.push(((it.chunks.length - 1) / decodeMs) * 1000);
      }
      if (approxPromptTokens && ttftMs > 0) prefillRates.push((approxPromptTokens / ttftMs) * 1000);
    }
    if (ttfts.length > 0) out.ttftMs = summarize(ttfts);
    if (decodeRates.length > 0) out.decodeCharsPerSec = summarize(decodeRates);
    if (chunkRates.length > 0) out.decodeChunksPerSec = summarize(chunkRates);
    if (genChars.length > 0) out.generatedChars = summarize(genChars);
    if (prefillRates.length > 0) out.prefillTokPerSecApprox = summarize(prefillRates);
    if (totals.length > 0) out.totalMs = summarize(totals);
    if (overallRates.length > 0) out.overallCharsPerSec = summarize(overallRates);
  } else {
    const iters = cell.iterations as EmbedIteration[];
    const durations = iters.map((it) => it.endT - it.startT).filter((d) => d > 0);
    if (durations.length > 0) {
      if (iters[0].count === 1) out.singleLatencyMs = summarize(durations);
      else {
        out.batchTextsPerSec = summarize(
          iters.filter((it) => it.endT - it.startT > 0).map((it) => (it.count / (it.endT - it.startT)) * 1000),
        );
      }
    }
  }

  const metrics: Array<MetricSummary | undefined> = [
    out.ttftMs,
    out.decodeCharsPerSec,
    out.overallCharsPerSec,
    out.singleLatencyMs,
    out.batchTextsPerSec,
  ];
  out.highVariance = metrics.some((m) => m !== undefined && m.n >= 2 && m.cv > highVarianceCv);
  return out;
}

/** Recompute all cell summaries for a run (workload prompt sizes looked up). */
export function summarizeRun(
  run: BenchRunResult,
  highVarianceCv = 0.05,
  promptTokensByWorkload?: ReadonlyMap<string, number>,
): CellSummary[] {
  const defaults = new Map<string, number>([
    ['chat-pp128-tg128', 128],
    ['chat-pp512-tg128', 512],
  ]);
  const lookup = promptTokensByWorkload ?? defaults;
  // R7: the process-cold item of a session Chrome was launched for is never pooled with warm items.
  const excludeFirstItem = run.harness.control?.tasks?.processCold === true;
  return run.cells.map((cell) => summarizeCell(cell, highVarianceCv, lookup.get(cell.workloadId), { excludeFirstItem }));
}

/**
 * Versioned plausibility/integrity checks over a submitted run. Returns flags;
 * `severity: 'reject'` flags route the run to quarantine, `warn` flags are
 * displayed. Rules (v1): timestamp monotonicity, decode-rate envelopes,
 * duration consistency, timer-grid conformance, fingerprint sanity,
 * environment cross-field consistency.
 */
export function checkPlausibility(run: BenchRunResult): PlausibilityFlag[] {
  const flags: PlausibilityFlag[] = [];
  const flag = (code: string, message: string, severity: 'warn' | 'reject', cellId?: string) =>
    flags.push({ code, message, severity, ...(cellId ? { cellId } : {}) });

  // Fingerprint sanity: the matmul must have run and be within silicon reality.
  if (!run.fingerprint) {
    flag('fingerprint-missing', 'no hardware fingerprint in submission', 'reject');
  } else if (
    run.fingerprint.mflops <= 1 ||
    run.fingerprint.mflops > 100_000 ||
    !Number.isFinite(run.fingerprint.checksum)
  ) {
    flag('fingerprint-implausible', `fingerprint mflops=${run.fingerprint.mflops}`, 'reject');
  }

  const grid = run.environment.timerResolutionUs;

  for (const cell of run.cells) {
    if (cell.status !== 'ok') continue;

    if (cell.load && cell.load.endT < cell.load.startT) {
      flag('load-time-reversed', 'load endT precedes startT', 'reject', cell.cellId);
    }

    if (isTaskCell(cell)) {
      checkTaskCellPlausibility(cell, grid, flag);
      continue;
    }

    if (isLLMIterations(cell.iterations)) {
      for (const it of cell.iterations) {
        // Monotonic chunk timestamps within [startT, endT].
        let prev = it.startT;
        let monotonic = true;
        for (const c of it.chunks) {
          if (c.t < prev) monotonic = false;
          prev = c.t;
        }
        if (!monotonic || it.endT < prev) {
          flag('trace-not-monotonic', 'chunk timestamps are not monotonic', 'reject', cell.cellId);
          break;
        }
        // Text length must equal the chunk-length sum.
        const chunkChars = it.chunks.reduce((acc, c) => acc + c.c, 0);
        if (it.text.length !== chunkChars) {
          flag('text-chunk-mismatch', `text length ${it.text.length} != chunk sum ${chunkChars}`, 'reject', cell.cellId);
          break;
        }
      }

      const summary = summarizeCell(cell);
      // A healthy timed iteration generates real text. The runner gates
      // near-empty generations as invalid; an `ok` cell carrying them means
      // the client skipped that gate.
      if (
        cell.iterations.some((it) => (it as LLMIteration).text.length < MIN_GENERATED_CHARS)
      ) {
        flag(
          'degenerate-generation',
          `an ok cell has a timed iteration with fewer than ${MIN_GENERATED_CHARS} generated chars`,
          'reject',
          cell.cellId,
        );
      }
      const size = cell.model.sizeBytes ?? Number.POSITIVE_INFINITY;
      const envelope = DECODE_ENVELOPE_CHARS_PER_SEC.find((e) => size <= e.maxBytes);
      if (envelope && summary.decodeCharsPerSec && summary.decodeCharsPerSec.median > envelope.max) {
        flag(
          'decode-rate-envelope',
          `decode ${Math.round(summary.decodeCharsPerSec.median)} chars/s exceeds envelope ${envelope.max} for model size`,
          'reject',
          cell.cellId,
        );
      }
      // Overall rate conflates prefill + decode, so it is bounded by the same
      // envelope: it can never legitimately exceed the pure decode rate.
      if (envelope && summary.overallCharsPerSec && summary.overallCharsPerSec.median > envelope.max) {
        flag(
          'overall-rate-envelope',
          `overall ${Math.round(summary.overallCharsPerSec.median)} chars/s exceeds envelope ${envelope.max} for model size`,
          'reject',
          cell.cellId,
        );
      }
      if (summary.ttftMs && summary.ttftMs.median < 1) {
        flag('ttft-implausible', `median TTFT ${summary.ttftMs.median}ms < 1ms`, 'reject', cell.cellId);
      }

      // Timer-grid conformance: chunk timestamps should sit on the reported grid.
      if (grid !== null && grid !== undefined && grid >= 4) {
        const quantumMs = grid / 1000;
        let offGrid = 0;
        let total = 0;
        for (const it of cell.iterations) {
          for (const c of it.chunks) {
            total++;
            const remainder = Math.abs(c.t / quantumMs - Math.round(c.t / quantumMs));
            if (remainder > 0.01) offGrid++;
          }
        }
        if (total >= 20 && offGrid / total > 0.5) {
          flag('timer-grid', `${offGrid}/${total} chunk timestamps off the ${grid}us timer grid`, 'warn', cell.cellId);
        }
      }
    } else if (cell.quality?.taskId.startsWith('tinymmlu') && cell.quality.outputs) {
      // MMLU scores are recomputable from the stored raw outputs: re-parse
      // every output against the bundled item set and compare with the
      // submitted per-item details and score.
      const { outputs, details, score, n } = cell.quality;
      if (outputs.length !== n || !details || details.length !== n) {
        flag('quality-outputs-mismatch', 'quality outputs/details length disagrees with n', 'reject', cell.cellId);
      } else {
        let recomputed = 0;
        let agree = true;
        for (let i = 0; i < n; i++) {
          const item = TINY_MMLU[i];
          if (!item) break;
          const ok = parseMMLUAnswer(outputs[i], item.choices) === item.answer ? 1 : 0;
          recomputed += ok;
          if (ok !== details[i]) agree = false;
        }
        if (!agree || Math.abs(recomputed / n - score) > 1e-9) {
          flag(
            'quality-details-mismatch',
            `submitted MMLU score ${score} disagrees with recompute ${recomputed / n} from raw outputs`,
            'reject',
            cell.cellId,
          );
        }
      }
    } else if (cell.iterations.length > 0) {
      const summary = summarizeCell(cell);
      if (summary.batchTextsPerSec && summary.batchTextsPerSec.median > EMBED_ENVELOPE_TEXTS_PER_SEC) {
        flag(
          'embed-rate-envelope',
          `embedding throughput ${Math.round(summary.batchTextsPerSec.median)} texts/s exceeds envelope`,
          'reject',
          cell.cellId,
        );
      }
      if (summary.singleLatencyMs && summary.singleLatencyMs.median < 0.05) {
        flag('embed-latency-implausible', 'sub-50us embedding latency', 'reject', cell.cellId);
      }
    }
  }

  // Cross-field consistency: Apple GPU should not report a Windows platform.
  const vendor = run.environment.gpu.vendor?.toLowerCase() ?? '';
  const platform = run.environment.os.platform.toLowerCase();
  if (vendor === 'apple' && platform.includes('windows')) {
    flag('env-cross-field', 'Apple GPU adapter with Windows platform', 'reject');
  }

  // Software/virtual renderer detection: cloud VMs and virtualized desktops
  // expose SwiftShader/WARP-class adapters whose "GPU" numbers are CPU numbers.
  // A GPU-lane result from such an environment is rejected; a WASM/CPU-only run
  // is merely annotated (software rendering does not affect those lanes).
  const gpuIdentity = [
    run.environment.gpu.vendor,
    run.environment.gpu.architecture,
    run.environment.gpu.device,
    run.environment.gpu.description,
    run.environment.webglRenderer,
  ]
    .filter(Boolean)
    .join(' ');
  if (SOFTWARE_RENDERER_PATTERNS.some((p) => p.test(gpuIdentity))) {
    const hasGpuLane = run.cells.some(
      (cell) => cell.status === 'ok' && /webgpu|^gpu$/.test(cell.resolvedBackend),
    );
    flag(
      'software-renderer',
      `GPU identity matches a software/virtual renderer: "${gpuIdentity.slice(0, 120)}"`,
      hasGpuLane ? 'reject' : 'warn',
    );
  }

  return flags;
}

/**
 * Plausibility rules for a task cell (since bench 0.10.0), adapted from the
 * LLM rules: chunk timestamps monotonic within the item (`trace-not-monotonic`);
 * text length equal to the chunk sum (`text-chunk-mismatch`, holding on
 * deltas; a non-streaming item records one chunk of the text's length);
 * `ttft-implausible` on summarize and translate cells only, over the items
 * whose stream was incremental (a warm language detection takes well under
 * 1 ms); the timer-grid warning. Not applied: `degenerate-generation` (a
 * two-character language code or an empty output is data, counted offline)
 * and the decode and overall rate envelopes (calibrated to LLM decode by
 * model size).
 */
function checkTaskCellPlausibility(
  cell: BenchCellResult,
  grid: number | null | undefined,
  flag: (code: string, message: string, severity: 'warn' | 'reject', cellId?: string) => void,
): void {
  const items = cell.iterations as TaskIteration[];
  for (const it of items) {
    let prev = it.startT;
    let monotonic = true;
    for (const c of it.chunks) {
      if (c.t < prev) monotonic = false;
      prev = c.t;
    }
    if (!monotonic || it.endT < prev) {
      flag('trace-not-monotonic', `item ${it.itemId}: chunk timestamps are not monotonic`, 'reject', cell.cellId);
      break;
    }
    const chunkChars = it.chunks.reduce((acc, c) => acc + c.c, 0);
    if (it.text.length !== chunkChars) {
      flag('text-chunk-mismatch', `item ${it.itemId}: text length ${it.text.length} != chunk sum ${chunkChars}`, 'reject', cell.cellId);
      break;
    }
  }
  if (cell.workloadKind === 'summarize' || cell.workloadKind === 'translate') {
    const summary = summarizeCell(cell);
    if (summary.firstOutputMs && summary.firstOutputMs.median < 1) {
      flag('ttft-implausible', `median first output ${summary.firstOutputMs.median}ms < 1ms`, 'reject', cell.cellId);
    }
  }
  if (grid !== null && grid !== undefined && grid >= 4) {
    const quantumMs = grid / 1000;
    let offGrid = 0;
    let total = 0;
    for (const it of items) {
      for (const c of it.chunks) {
        total++;
        const remainder = Math.abs(c.t / quantumMs - Math.round(c.t / quantumMs));
        if (remainder > 0.01) offGrid++;
      }
    }
    if (total >= 20 && offGrid / total > 0.5) {
      flag('timer-grid', `${offGrid}/${total} chunk timestamps off the ${grid}us timer grid`, 'warn', cell.cellId);
    }
  }
}

/**
 * Full validation pipeline for a submission: shape, digest-independent
 * summary recompute, client-summary agreement (>1% relative disagreement on
 * medians is flagged), and plausibility rules.
 */
export function validateSubmission(run: BenchRunResult, options: ValidateOptions = {}): ValidationReport {
  const shapeErrors = validateRunShape(run, options);
  if (shapeErrors.length > 0) {
    return { ok: false, shapeErrors, flags: [], summaries: [] };
  }
  const summaries = summarizeRun(run);
  const flags = checkPlausibility(run);

  if (run.clientSummaries) {
    const byId = new Map(summaries.map((s) => [s.cellId, s]));
    for (const client of run.clientSummaries) {
      const server = byId.get(client.cellId);
      if (!server) continue;
      for (const key of [
        'ttftMs',
        'decodeCharsPerSec',
        'totalMs',
        'overallCharsPerSec',
        'singleLatencyMs',
        'batchTextsPerSec',
        'firstOutputMs',
        'itemTotalMs',
      ] as const) {
        const c = client[key]?.median;
        const s = server[key]?.median;
        if (c !== undefined && s !== undefined && s !== 0 && Math.abs(c - s) / Math.abs(s) > 0.01) {
          flags.push({
            code: 'client-summary-disagrees',
            cellId: client.cellId,
            message: `${key} client median ${c} vs recomputed ${s}`,
            severity: 'reject',
          });
        }
      }
    }
  }

  return {
    ok: flags.every((f) => f.severity !== 'reject'),
    shapeErrors: [],
    flags,
    summaries,
  };
}
