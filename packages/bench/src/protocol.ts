/**
 * Protocol constants: fixed public workloads and the run policy. These are
 * part of the versioned benchmark spec — any change to prompts, token budgets,
 * or policy numbers requires a protocol version bump (see BENCH_PROTOCOL_VERSION).
 *
 * Metric naming follows llama-bench conventions (ppN = prefill on an
 * N-token prompt, tgN = token generation over N tokens) and MLPerf Client
 * definitions (TTFT; decode rate excludes the first token).
 */

import type {
  BenchCellProfile,
  BenchRuntimeId,
  ControlKind,
  EmbedWorkloadSpec,
  GapStats,
  HarnessControl,
  HarnessControlArm,
  HarnessControlWasmLane,
  LLMWorkloadSpec,
  TaskSessionRecord,
  QualityWorkloadSpec,
  WllamaBuild,
} from './types.js';
import { controlTasksError, taskRuntimeOrder } from './tasks/protocol.js';
import { THREAD_CALIBRATION, THREAD_CALIBRATION_ARM, threadCalibrationCandidates, threadCalibrationError } from './calibration.js';

/**
 * ~128-token prompt (509 characters). Original text, public domain.
 * Exact per-tokenizer counts are computed post-hoc from this fixed string.
 */
const PROMPT_PP128 = [
  'You are helping a small public library plan its move to a new building across town.',
  'The collection holds forty thousand books, two thousand audio recordings, and a local',
  'history archive that must stay in labeled order. Volunteers are available on weekends',
  'only, and the budget covers one rental truck. Describe a practical week-by-week moving',
  'plan that keeps the library partially open, protects the archive, and finishes within',
  'eight weeks. Be specific about labeling, sequencing, and volunteer coordination.',
].join(' ');

/** ~512-token prompt (2,335 characters). Original text, public domain. */
const PROMPT_PP512 = [
  'Read the following notes from a town planning meeting and then answer the question at the end.',
  'The town of Milbrook has grown from eight thousand residents to eleven thousand in six years.',
  'The old water treatment plant, built fifty years ago, operates at ninety two percent of its',
  'rated capacity during summer months. An engineering survey found that the intake pipes show',
  'corrosion consistent with their age but no immediate risk of failure. Replacing the plant',
  'entirely would cost an estimated thirty one million dollars and take four years, during which',
  'a temporary treatment module would be rented at two hundred thousand dollars per month.',
  'Upgrading the existing plant in three phases would cost nineteen million dollars, take six',
  'years, and raise capacity by forty percent, but phase two requires shutting one of the three',
  'treatment trains for nine months. The town engineer favors the upgrade because the town can',
  'fund it from reserves plus a small bond, avoiding a rate increase larger than four percent.',
  'The finance director notes that construction costs have risen eleven percent in two years and',
  'argues that delaying the full replacement will only make it more expensive, and that a larger',
  'bond issued now at current rates would cost less over thirty years than a later one. Several',
  'residents raised concerns about summer watering restrictions during phase two, and a local',
  'manufacturer that employs three hundred people said an unreliable water supply would force it',
  'to install its own storage tanks at significant cost. The mayor asked both officials to prepare',
  'a comparison covering total cost of ownership over thirty years, resilience during construction,',
  'capacity margins in the final state, and the effect on household water rates under three growth',
  'scenarios: flat, moderate, and rapid. The engineer also mentioned that federal infrastructure',
  'grants covering up to twenty percent of qualifying water projects open for applications next',
  'spring, though awards are competitive and would delay the start by at least eight months either way.',
  'Question: Write a balanced recommendation memo to the town council. Weigh both options against',
  'the four criteria the mayor listed, account for the grant opportunity, and end with a clear',
  'recommendation and two conditions under which the council should switch to the other option.',
].join(' ');

/** Fixed generation budget for timed lanes (tg128, MLPerf-Client-sized). */
export const GENERATION_BUDGET = 128;

/**
 * Minimum generated characters for a timed iteration to count as a decode
 * measurement (part of the versioned protocol). An instruct model that emits
 * EOS after a handful of characters - typically an untemplated prompt or a
 * tokenizer mismatch - produces no decode phase to time; such iterations are
 * gated `degenerate-output` and the cell is marked invalid rather than scored.
 */
export const MIN_GENERATED_CHARS = 16;

/** LLM performance workloads. */
export const LLM_WORKLOADS: readonly LLMWorkloadSpec[] = [
  {
    id: 'chat-pp128-tg128',
    kind: 'llm-generate',
    label: 'Chat pp128/tg128',
    prompt: PROMPT_PP128,
    approxPromptTokens: 128,
    maxTokens: GENERATION_BUDGET,
    temperature: 0,
  },
  {
    id: 'chat-pp512-tg128',
    kind: 'llm-generate',
    label: 'Long-context pp512/tg128',
    prompt: PROMPT_PP512,
    approxPromptTokens: 512,
    maxTokens: GENERATION_BUDGET,
    temperature: 0,
  },
] as const;

/** Deterministic embedding corpus: 32 fixed ~200-char sentences. */
function embedTexts(): string[] {
  const topics = [
    'the maintenance schedule for a fleet of electric delivery vans in a coastal city',
    'a beginner guide to fermenting vegetables safely at home in small batches',
    'the migration patterns of shorebirds along the Atlantic flyway in autumn',
    'how a public library catalogs and preserves regional oral history recordings',
    'the tradeoffs between timber framing and steel framing for small workshops',
    'a training plan that prepares a new runner for a half marathon in twenty weeks',
    'the way tide pools support diverse life despite extreme daily changes',
    'budgeting practices for a volunteer-run community theater production',
  ];
  const texts: string[] = [];
  for (let i = 0; i < 32; i++) {
    const topic = topics[i % topics.length];
    texts.push(
      `Document ${i + 1}: This passage explains ${topic}. It covers the key steps, ` +
        `common mistakes, expected costs, and a short checklist that a careful reader ` +
        `can apply immediately, with concrete numbers where they matter.`,
    );
  }
  return texts;
}

const EMBED_TEXTS = embedTexts();

/** Embedding performance workloads. */
export const EMBED_WORKLOADS: readonly EmbedWorkloadSpec[] = [
  {
    id: 'embed-single',
    kind: 'embed-single',
    label: 'Embedding single-query latency',
    texts: [EMBED_TEXTS[0]],
  },
  {
    id: 'embed-batch32',
    kind: 'embed-batch',
    label: 'Embedding batch-32 throughput',
    texts: EMBED_TEXTS,
  },
] as const;

/** Quality-fidelity workloads (separate lane, temperature 0). */
export const QUALITY_WORKLOADS: readonly QualityWorkloadSpec[] = [
  { id: 'quality-mmlu-25', kind: 'quality-mmlu', label: 'tinyMMLU fidelity (25 items)', items: 25 },
  { id: 'quality-mmlu-100', kind: 'quality-mmlu', label: 'tinyMMLU fidelity (100 items)', items: 100 },
  { id: 'quality-sts-100', kind: 'quality-sts', label: 'STS-B Spearman (100 pairs)', items: 100 },
] as const;

/** All workloads indexed by id. */
export const WORKLOADS_BY_ID: ReadonlyMap<
  string,
  LLMWorkloadSpec | EmbedWorkloadSpec | QualityWorkloadSpec
> = new Map(
  [...LLM_WORKLOADS, ...EMBED_WORKLOADS, ...QUALITY_WORKLOADS].map((w) => [w.id, w]),
);

/**
 * Fixed runtime execution order (part of the versioned protocol). This makes
 * the order deterministic so runtime interleaving is not a confounder across
 * runs; it is a reproducibility measure, not a correctness fix. The order runs
 * the WASM-arena runtimes first and the multi-GB-heap runtimes last; within a
 * runtime, catalog order is preserved.
 *
 * The Transformers.js WASM lane runs before its WebGPU lane: Transformers.js
 * serializes every ONNX session creation on one promise chain and never
 * catches a rejection on it, so the first session that fails to create (a
 * WebGPU execution provider the browser cannot initialize, an allocation
 * failure under memory pressure) fails every later Transformers.js session in
 * the page with the same error. Running the WASM lane first keeps a WebGPU
 * failure from taking the CPU measurement with it.
 */
export const RUNTIME_EXECUTION_ORDER: readonly BenchRuntimeId[] = [
  'transformers-wasm',
  'transformers-webgpu',
  'chrome-ai',
  'webllm',
  'mediapipe',
  'litert',
  'wllama-webgpu',
  'wllama',
] as const;

/**
 * Sort planned cells into a runtime execution order (stable within a
 * runtime). The order defaults to the protocol's `RUNTIME_EXECUTION_ORDER`;
 * a control run passes its own (see `controlRuntimeOrder`). The runner
 * applies this itself; exported for hosts and tests.
 *
 * @param cells - Planned cells in catalog order.
 * @param order - Runtime order to sort by; runtimes it does not list run last.
 * @returns A new array; the input is not modified.
 * @example
 * const ordered = orderCells(cells); // protocol order
 * const reversed = orderCells(cells, controlRuntimeOrder('order-reversed'));
 */
export function orderCells<T extends { model: { runtimeId: BenchRuntimeId } }>(
  cells: readonly T[],
  order: readonly BenchRuntimeId[] = RUNTIME_EXECUTION_ORDER,
): T[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...cells].sort(
    (a, b) =>
      (rank.get(a.model.runtimeId) ?? order.length) - (rank.get(b.model.runtimeId) ?? order.length),
  );
}

/** Control-run kinds a host may record on `harness.control`. */
export const CONTROL_KINDS: readonly ControlKind[] = [
  'order-reversed',
  'fixed-order',
  'wasm-default',
  'wasm-q8',
  'wasm-threads',
  'wllama-compat',
  'current-releases',
  'ort-profile',
  'llamacpp-profile',
  'chrome-ai-tasks',
  'wllama-cpu-ladder',
  'wllama-webgpu-idle',
  'ort-wasm-binaries',
] as const;

/** The values a llama.cpp cell's `runtimeConfig.wllamaBuild` may take (see `WllamaBuild`). */
export const WLLAMA_BUILDS: readonly WllamaBuild[] = ['compat', 'main', 'memory64'] as const;

/**
 * The first protocol whose llama.cpp lanes run wllama 4 (`main` build) and
 * record `runtimeConfig.wllamaVersion` and `runtimeConfig.libllamaVersion`
 * beside `wllamaBuild`. Every earlier protocol ran wllama 3.5.1, whose default
 * build was `memory64`. The rule holds for every later protocol.
 */
export const WLLAMA_VERSION_RECORD_PROTOCOL = 6;

/** The llama.cpp build string wllama reports (`Wllama.getLibllamaVersion()`), e.g. `b13358-08c00f2`. */
const LIBLLAMA_VERSION_PATTERN = /^b\d+-[0-9a-f]{7,40}$/;

/** The llama.cpp lanes, the only cells that carry `runtimeConfig.wllamaBuild`. */
const LLAMA_CPP_RUNTIMES: readonly BenchRuntimeId[] = ['wllama', 'wllama-webgpu'];

/**
 * The wllama build each control kind that changes the llama.cpp lanes loads
 * them through (recorded on `harness.control.wllamaBuild`); every other kind
 * is absent and leaves the build to wllama.
 */
export const CONTROL_WLLAMA_BUILDS: Readonly<Partial<Record<ControlKind, 'compat'>>> = {
  'wllama-compat': 'compat',
};

/** The dtype a `wasm-default` control run loads the Transformers.js WASM lane at (Transformers.js's WASM default). */
export const CONTROL_WASM_DTYPE = 'q8' as const;

/** Largest `harness.control.wasmLane.numThreads` a run may carry. */
export const CONTROL_WASM_MAX_THREADS = 1024;

/**
 * How a WASM-lane control kind configures the Transformers.js WASM lane.
 *
 * - `dtype`: the dtype recorded on `wasmLane.dtype` (`q8`: every model of the
 *   lane loads its q8 files; `q4`: the protocol's files).
 * - `threads`: `all-cores` sets ONNX Runtime's WASM thread count to
 *   `navigator.hardwareConcurrency` (recorded as `wasmLane.numThreads`);
 *   `runtime-default` leaves it to the runtime (recorded as `null`).
 */
export interface ControlWasmLaneSpec {
  dtype: HarnessControlWasmLane['dtype'];
  threads: 'all-cores' | 'runtime-default';
}

/**
 * The WASM-lane settings of each control kind that changes the
 * Transformers.js WASM lane; the order kinds are absent. `wasm-q8` and
 * `wasm-threads` each make one of the two changes `wasm-default` makes, so
 * with `fixed-order` the four kinds form a 2x2 factorial.
 */
export const CONTROL_WASM_LANE_SPECS: Readonly<Partial<Record<ControlKind, ControlWasmLaneSpec>>> = {
  'wasm-default': { dtype: 'q8', threads: 'all-cores' },
  'wasm-q8': { dtype: 'q8', threads: 'runtime-default' },
  'wasm-threads': { dtype: 'q4', threads: 'all-cores' },
};

/** The kinds that carry `wasmLane`, in `CONTROL_KINDS` order. */
function wasmLaneKinds(): ControlKind[] {
  return CONTROL_KINDS.filter((k) => CONTROL_WASM_LANE_SPECS[k] !== undefined);
}

/**
 * The runtime execution order of a control run.
 *
 * `order-reversed` is the exact reverse of `RUNTIME_EXECUTION_ORDER`, so every
 * runtime that ran first under the protocol runs last, and the lane ratios of
 * the two orders can be compared. Note that it also runs the Transformers.js
 * WebGPU lane before its WASM lane, which the protocol order avoids (see
 * `RUNTIME_EXECUTION_ORDER`); a WebGPU session failure can therefore fail the
 * WASM lane of a control run, and is recorded as an error like any other.
 *
 * `fixed-order` is `RUNTIME_EXECUTION_ORDER` itself: a same-build, same-day
 * reference series for an order-reversed series, so that the two orders can
 * be compared within one browser build (protocol runs on the leaderboard may
 * come from another build), recorded as a control run so it stays out of
 * the leaderboard.
 *
 * `wasm-default`, `wasm-q8` and `wasm-threads` are `RUNTIME_EXECUTION_ORDER`
 * itself too: those kinds change the Transformers.js WASM lane's settings
 * (see `HarnessControl.wasmLane`), never the order. So is `wllama-compat`,
 * which changes only the wllama build of the llama.cpp lanes (see
 * `HarnessControl.wllamaBuild`), and so are `current-releases` (the runtime
 * versions, see `HarnessControl.runtimeVersions`), `ort-profile` and
 * `llamacpp-profile` (a profiler, see `BenchCellResult.profile`).
 *
 * `chrome-ai-tasks` has no canonical order: a task session records the
 * runtimes of its own `systemOrder` (see `taskRuntimeOrder`), so this
 * function refuses that kind.
 *
 * The paired-arm kinds (`wllama-cpu-ladder`, `wllama-webgpu-idle`,
 * `ort-wasm-binaries`) run one lane only (`CONTROL_ARM_LANES`), so their
 * order is that lane alone; the arms order the cells within it (see
 * `HarnessControl.arms`).
 *
 * @param kind - The control kind.
 * @returns A new array of every runtime, each exactly once (the paired-arm kinds: their lane alone).
 * @throws {TypeError} For `chrome-ai-tasks`.
 * @example
 * controlRuntimeOrder('order-reversed')[0]; // 'wllama'
 * controlRuntimeOrder('fixed-order')[0]; // 'transformers-wasm'
 */
export function controlRuntimeOrder(kind: ControlKind): BenchRuntimeId[] {
  switch (kind) {
    case 'order-reversed':
      return [...RUNTIME_EXECUTION_ORDER].reverse();
    case 'fixed-order':
    case 'wasm-default':
    case 'wasm-q8':
    case 'wasm-threads':
    case 'wllama-compat':
    case 'current-releases':
    case 'ort-profile':
    case 'llamacpp-profile':
      return [...RUNTIME_EXECUTION_ORDER];
    case 'wllama-cpu-ladder':
    case 'wllama-webgpu-idle':
    case 'ort-wasm-binaries':
      return [CONTROL_ARM_LANES[kind] as BenchRuntimeId];
    case 'chrome-ai-tasks':
      throw new TypeError(
        'chrome-ai-tasks has no fixed runtime order: a task session records the runtimes of its systemOrder (taskRuntimeOrder)',
      );
  }
}

/** Options for `createHarnessControl`. */
export interface CreateHarnessControlOptions {
  /**
   * `wasm-default` and `wasm-threads` only, required there: the ONNX Runtime
   * WASM thread count the host sets for the Transformers.js WASM lane, the
   * browser's `navigator.hardwareConcurrency` (an integer from 1 to
   * `CONTROL_WASM_MAX_THREADS`). Refused on every other kind.
   */
  numThreads?: number;
  /**
   * `current-releases` only, required there: the runtime package versions
   * the run loads, package name to version, one entry for each of
   * `CONTROL_CURRENT_RELEASE_PACKAGES` (plus, optionally, the packages in
   * `CONTROL_CURRENT_RELEASE_OPTIONAL_PACKAGES`). Refused on every other kind.
   */
  runtimeVersions?: Record<string, string>;
  /**
   * `chrome-ai-tasks` only, required there (since bench 0.10.0): the task
   * session record (see `TaskSessionRecord`); the marker's `runtimeOrder` is
   * derived from its `systemOrder`. Refused on every other kind.
   */
  tasks?: TaskSessionRecord;
  /**
   * The paired-arm kinds only (since bench 0.12.0): the row of the cyclic
   * Latin square this execution runs, from 0 to the arm count minus 1
   * (`controlArmRotation`). Default 0.
   */
  armRotation?: number;
  /**
   * `wllama-cpu-ladder` and `wllama-webgpu-idle` only, required there: the
   * browser's `navigator.hardwareConcurrency`, from which the arms' thread
   * counts are derived.
   */
  hardwareConcurrency?: number;
  /**
   * `wllama-cpu-ladder` only, optional: the device's performance-core or
   * physical-core count (see `HarnessControl.deviceCoreThreads`).
   */
  deviceCoreThreads?: number;
  /**
   * `ort-wasm-binaries` only, required there: the base URL (http or https,
   * ending `/`) the arms other than `stock` load their ONNX Runtime binaries
   * from, as `<ortWasmBase><arm id>/`.
   */
  ortWasmBase?: string;
  /**
   * `ort-wasm-binaries` only, required there: the ids of the arms besides
   * `stock` (1 to `ORT_WASM_MAX_ARMS - 1` distinct ids of letters, digits,
   * `.`, `_` and `-`, at most 32 characters, never `stock`).
   */
  ortArms?: string[];
  /**
   * `wllama-cpu-ladder` only (since bench 0.13.0): add the calibrated arm
   * `4.1.0-main-cal`, which picks its thread count at load
   * (`calibrateThreads`), and record `THREAD_CALIBRATION` on the marker.
   */
  threadCalibration?: boolean;
  /**
   * `wllama-webgpu-idle` only, optional (since bench 0.13.0): `off` runs the
   * arms without the WebGPU queue counter (see `HarnessControl.queueProbe`).
   */
  queueProbe?: 'off';
  /**
   * `ort-wasm-binaries` only, optional (since bench 0.13.0): the secondary
   * model the execution runs, a key of `ORT_WASM_SECONDARY_MODELS`.
   */
  ortModel?: string;
}

/**
 * The secondary models of `ort-wasm-binaries` (since bench 0.13.0), bench
 * model id to the Transformers.js model it loads at q4: language models the
 * Transformers.js WASM lane runs with the stock binary, measured inside this
 * kind only (one per execution, `ortModel=<id>`) and never on the WASM lane
 * of a suite or the paired catalog (the catalog pairs the Llama 3.2 1B build
 * on the WebGPU lane only). Llama 3.2 1B loads only in a page whose ONNX Runtime
 * heap has not held another model, which is why each execution runs one.
 */
export const ORT_WASM_SECONDARY_MODELS: Readonly<Record<string, string>> = Object.freeze({
  'smollm2-135m': 'onnx-community/SmolLM2-135M-Instruct-ONNX',
  'llama-3.2-1b': 'onnx-community/Llama-3.2-1B-Instruct-ONNX',
});

/**
 * The lane each paired-arm control kind runs (since bench 0.12.0); every
 * other kind runs every lane.
 */
export const CONTROL_ARM_LANES: Readonly<Partial<Record<ControlKind, BenchRuntimeId>>> = {
  'wllama-cpu-ladder': 'wllama',
  'wllama-webgpu-idle': 'wllama',
  'ort-wasm-binaries': 'transformers-wasm',
};

/** The context size every llama.cpp arm loads with (the llama.cpp language lanes' protocol setting). */
export const WLLAMA_ARM_CONTEXT = 2048;

/** The arm of `ort-wasm-binaries` that keeps the ONNX Runtime binaries Transformers.js loads by default. */
export const ORT_WASM_STOCK_ARM = 'stock';

/** Most arms an `ort-wasm-binaries` run may carry, `stock` included. */
export const ORT_WASM_MAX_ARMS = 8;

/** The file name of the ONNX Runtime WASM binary the Transformers.js WASM lane instantiates. */
export const ORT_WASM_FILE = 'ort-wasm-simd-threaded.asyncify.wasm';

const ARM_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** Options for `controlArms`: the subset of `CreateHarnessControlOptions` that shapes the arms. */
export type ControlArmOptions = Pick<
  CreateHarnessControlOptions,
  'hardwareConcurrency' | 'deviceCoreThreads' | 'ortWasmBase' | 'ortArms' | 'threadCalibration' | 'queueProbe' | 'ortModel'
>;

/** `max(2, ceil(logical / 2))`: the llama.cpp lanes' thread count. */
function halfRule(logical: number): number {
  return Math.max(2, Math.ceil(logical / 2));
}

const isPositiveInt = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max;

/** The llama.cpp arm of a wllama release and build at a thread rule. */
function wllamaArm(version: string, build: 'memory64' | 'compat' | 'main', rule: NonNullable<HarnessControlArm['threadRule']>, threads: number): HarnessControlArm {
  const label = rule === 'half' ? 'half' : rule === 'all-logical' ? 'all' : 'cores';
  return { id: `${version}-${build}-${label}`, wllamaVersion: version, wllamaBuild: build, threads, threadRule: rule };
}

/**
 * The canonical arms of a paired-arm control kind (since bench 0.12.0), in
 * the order rotation 0 runs them.
 *
 * - `wllama-cpu-ladder`: `3.5.1-memory64-half` (wllama 3.5.1's default
 *   build), `4.1.0-compat-half`, `4.1.0-main-half`, `4.1.0-main-all`,
 *   `4.1.0-main-cores` when `deviceCoreThreads` is given, and
 *   `4.1.0-main-cal` with `threadCalibration` (its thread count is chosen at
 *   load from `threadCandidates`); `half` is
 *   `max(2, ceil(hardwareConcurrency / 2))`, `all` is `hardwareConcurrency`.
 * - `wllama-webgpu-idle`: `3.5.1-memory64-half`, `3.6.0-memory64-half` (the
 *   first release that hides WebGPU from the worker when `n_gpu_layers` is
 *   0), `4.1.0-main-half`.
 * - `ort-wasm-binaries`: `stock` (`wasmBase: null`), then each id of
 *   `ortArms` at `<ortWasmBase><id>/`.
 *
 * @param kind - A paired-arm control kind.
 * @param options - `hardwareConcurrency` (and optionally `deviceCoreThreads`, ladder only) for the llama.cpp
 *   kinds; `ortWasmBase` and `ortArms` for `ort-wasm-binaries`.
 * @returns A new array of arms.
 * @throws {TypeError} For another kind, a missing or out-of-range option, or an option of another kind.
 * @example
 * controlArms('wllama-webgpu-idle', { hardwareConcurrency: 10 }).map((a) => a.id);
 * // ['3.5.1-memory64-half', '3.6.0-memory64-half', '4.1.0-main-half']
 */
export function controlArms(kind: ControlKind, options: ControlArmOptions = {}): HarnessControlArm[] {
  const lane = CONTROL_ARM_LANES[kind];
  if (lane === undefined) throw new TypeError(`${kind} is not a paired-arm control kind (${Object.keys(CONTROL_ARM_LANES).join(', ')})`);
  if (kind === 'ort-wasm-binaries') {
    for (const key of ['hardwareConcurrency', 'deviceCoreThreads', 'threadCalibration', 'queueProbe'] as const) {
      if (options[key] !== undefined) throw new TypeError(`ort-wasm-binaries takes no ${key}`);
    }
    if (options.ortModel !== undefined && !Object.hasOwn(ORT_WASM_SECONDARY_MODELS, options.ortModel)) {
      throw new TypeError(`ortModel must be one of ${Object.keys(ORT_WASM_SECONDARY_MODELS).join(', ')}`);
    }
    const base = options.ortWasmBase;
    if (typeof base !== 'string' || !/^https?:\/\/[^\s]+\/$/.test(base) || base.length > 200) {
      throw new TypeError('ort-wasm-binaries needs ortWasmBase, an http or https URL ending with "/" (at most 200 characters)');
    }
    const ids = options.ortArms;
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.length > ORT_WASM_MAX_ARMS - 1 ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => typeof id !== 'string' || !ARM_ID_PATTERN.test(id) || id === ORT_WASM_STOCK_ARM)
    ) {
      throw new TypeError(
        `ort-wasm-binaries needs ortArms: 1 to ${ORT_WASM_MAX_ARMS - 1} distinct arm ids (letters, digits, ".", "_", "-", at most 32 characters), none of them "${ORT_WASM_STOCK_ARM}"`,
      );
    }
    return [{ id: ORT_WASM_STOCK_ARM, wasmBase: null }, ...ids.map((id) => ({ id, wasmBase: `${base}${id}/` }))];
  }
  for (const key of ['ortWasmBase', 'ortArms', 'ortModel'] as const) {
    if (options[key] !== undefined) throw new TypeError(`${kind} takes no ${key}; only ort-wasm-binaries does`);
  }
  const logical = options.hardwareConcurrency;
  if (!isPositiveInt(logical, CONTROL_WASM_MAX_THREADS)) {
    throw new TypeError(`${kind} needs hardwareConcurrency, the browser's navigator.hardwareConcurrency (an integer from 1 to ${CONTROL_WASM_MAX_THREADS})`);
  }
  const half = halfRule(logical);
  if (kind === 'wllama-webgpu-idle') {
    for (const key of ['deviceCoreThreads', 'threadCalibration'] as const) {
      if (options[key] !== undefined) throw new TypeError(`wllama-webgpu-idle takes no ${key}; only wllama-cpu-ladder does`);
    }
    if (options.queueProbe !== undefined && options.queueProbe !== 'off') throw new TypeError('queueProbe must be "off" when given');
    return [wllamaArm('3.5.1', 'memory64', 'half', half), wllamaArm('3.6.0', 'memory64', 'half', half), wllamaArm('4.1.0', 'main', 'half', half)];
  }
  if (options.queueProbe !== undefined) throw new TypeError('wllama-cpu-ladder takes no queueProbe; only wllama-webgpu-idle does');
  if (options.threadCalibration !== undefined && typeof options.threadCalibration !== 'boolean') throw new TypeError('threadCalibration must be a boolean');
  const cores = options.deviceCoreThreads;
  if (cores !== undefined && !isPositiveInt(cores, logical)) {
    throw new TypeError(`deviceCoreThreads must be an integer from 1 to hardwareConcurrency (${logical})`);
  }
  return [
    wllamaArm('3.5.1', 'memory64', 'half', half),
    wllamaArm('4.1.0', 'compat', 'half', half),
    wllamaArm('4.1.0', 'main', 'half', half),
    wllamaArm('4.1.0', 'main', 'all-logical', logical),
    ...(cores !== undefined ? [wllamaArm('4.1.0', 'main', 'device-cores', cores)] : []),
    ...(options.threadCalibration
      ? [
          {
            id: THREAD_CALIBRATION_ARM,
            wllamaVersion: '4.1.0',
            wllamaBuild: 'main' as const,
            threadRule: 'calibrated' as const,
            threadCandidates: threadCalibrationCandidates(logical, cores),
          },
        ]
      : []),
  ];
}

/**
 * The rotation a paired-arm execution runs at: a cyclic Latin square over
 * the executions of a series, `(offset + seriesIndex - 1) mod armCount`, so
 * every arm runs first once in every `armCount` consecutive executions.
 *
 * @param seriesIndex - The execution's 1-based position in its series; undefined for a run outside a series (taken as 1).
 * @param armCount - The kind's arm count.
 * @param offset - The series' first row (default 0), for example to start a second series where the first stopped.
 * @returns The rotation, from 0 to `armCount - 1`.
 * @throws {TypeError} For a series index below 1, a negative or non-integer offset, or no arms.
 * @example
 * [1, 2, 3, 4].map((i) => controlArmRotation(i, 3)); // [0, 1, 2, 0]
 */
export function controlArmRotation(seriesIndex: number | undefined, armCount: number, offset = 0): number {
  const index = seriesIndex ?? 1;
  if (!isPositiveInt(index, Number.MAX_SAFE_INTEGER)) throw new TypeError('seriesIndex must be an integer from 1');
  if (!isPositiveInt(armCount, ORT_WASM_MAX_ARMS)) throw new TypeError(`armCount must be an integer from 1 to ${ORT_WASM_MAX_ARMS}`);
  if (!(Number.isInteger(offset) && offset >= 0)) throw new TypeError('offset must be a non-negative integer');
  return (offset + index - 1) % armCount;
}

/** `arms` rotated left by `rotation`: `out[i] = arms[(i + rotation) mod n]`. */
function rotateArms<T>(arms: readonly T[], rotation: number): T[] {
  return arms.map((_a, i) => arms[(i + rotation) % arms.length]);
}

/** The keys a paired-arm marker may carry beyond `kind` and `runtimeOrder`, per kind. */
const ARM_MARKER_KEYS = [
  'armLane',
  'arms',
  'armRotation',
  'hardwareConcurrency',
  'deviceCoreThreads',
  'modelCache',
  'ortWasmBase',
  'threadCalibration',
  'queueProbe',
  'ortModel',
] as const;

/** Whether two arm records are equal field for field (array fields element by element). */
function sameArm(a: unknown, b: HarnessControlArm): boolean {
  if (typeof a !== 'object' || a === null || Array.isArray(a)) return false;
  const rec = a as Record<string, unknown>;
  const keys = Object.keys(b) as Array<keyof HarnessControlArm>;
  const same = (x: unknown, y: unknown) =>
    Array.isArray(y) ? Array.isArray(x) && x.length === y.length && x.every((v, i) => v === y[i]) : x === y;
  return Object.keys(rec).length === keys.length && keys.every((k) => same(rec[k], b[k]));
}

/** Whether a marker's `threadCalibration` is exactly `THREAD_CALIBRATION`. */
function isThreadCalibrationSpec(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(THREAD_CALIBRATION) as Array<keyof typeof THREAD_CALIBRATION>;
  return Object.keys(rec).length === keys.length && keys.every((k) => rec[k] === THREAD_CALIBRATION[k]);
}

/**
 * The problem with a control marker's arm fields, or undefined when they are
 * right for the kind (since bench 0.12.0). A paired-arm kind must carry its
 * lane (`armLane`, as `CONTROL_ARM_LANES`), `armRotation` (an integer from 0
 * to the arm count minus 1) and `arms`, which must equal the kind's canonical
 * list (`controlArms`, rebuilt from the marker's own `hardwareConcurrency` and
 * `deviceCoreThreads`, or, for `ort-wasm-binaries`, from `ortWasmBase` and
 * the arm ids) rotated left by `armRotation`; the llama.cpp kinds also carry
 * `modelCache: 'shared-opfs'`. Since bench 0.13.0 the ladder may carry
 * `threadCalibration` (exactly `THREAD_CALIBRATION`, which adds the
 * calibrated arm), the WebGPU idle kind `queueProbe: 'off'`, and the ONNX
 * Runtime kind `ortModel` (a key of `ORT_WASM_SECONDARY_MODELS`), each on
 * its kind only. Every other kind carries none of these fields.
 * Shared by `createHarnessControl`, the runner and `validateRunShape`.
 *
 * @param control - A control marker whose `kind` is one of `CONTROL_KINDS`.
 * @returns The error message, or undefined.
 * @example
 * controlArmsError(createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: 8 })); // undefined
 */
export function controlArmsError(control: { kind: ControlKind } & Partial<Record<(typeof ARM_MARKER_KEYS)[number], unknown>>): string | undefined {
  const lane = CONTROL_ARM_LANES[control.kind];
  if (lane === undefined) {
    const present = ARM_MARKER_KEYS.find((k) => control[k] !== undefined);
    return present === undefined ? undefined : `harness.control.${present} is set only on a paired-arm control run (${Object.keys(CONTROL_ARM_LANES).join(', ')}), not on ${control.kind}`;
  }
  if (control.armLane !== lane) return `harness.control.armLane must be "${lane}" on a ${control.kind} control run`;
  const arms = control.arms;
  if (!Array.isArray(arms) || arms.length === 0 || arms.length > ORT_WASM_MAX_ARMS) {
    return `harness.control.arms must list the ${control.kind} arms`;
  }
  const rotation = control.armRotation;
  if (!(typeof rotation === 'number' && Number.isInteger(rotation) && rotation >= 0 && rotation < arms.length)) {
    return `harness.control.armRotation must be an integer from 0 to ${arms.length - 1} on a ${control.kind} control run`;
  }
  // canonical[j] = arms[(j - rotation) mod n]
  const canonicalGiven = arms.map((_a, j) => arms[(j - rotation + arms.length) % arms.length]);
  let canonical: HarnessControlArm[];
  try {
    if (control.kind === 'ort-wasm-binaries') {
      for (const key of ['hardwareConcurrency', 'deviceCoreThreads', 'modelCache', 'threadCalibration', 'queueProbe'] as const) {
        if (control[key] !== undefined) return `harness.control.${key} is not set on an ort-wasm-binaries control run`;
      }
      if (control.ortModel !== undefined && !(typeof control.ortModel === 'string' && Object.hasOwn(ORT_WASM_SECONDARY_MODELS, control.ortModel))) {
        return `harness.control.ortModel must be one of ${Object.keys(ORT_WASM_SECONDARY_MODELS).join(', ')}`;
      }
      const first = canonicalGiven[0] as { id?: unknown } | null;
      if (typeof first !== 'object' || first === null || first.id !== ORT_WASM_STOCK_ARM) {
        return `harness.control.arms must start with the "${ORT_WASM_STOCK_ARM}" arm once armRotation is undone`;
      }
      const ids = canonicalGiven.slice(1).map((a) => (typeof a === 'object' && a !== null ? (a as { id?: unknown }).id : undefined));
      canonical = controlArms(control.kind, { ortWasmBase: control.ortWasmBase as string, ortArms: ids as string[] });
    } else {
      if (control.modelCache !== 'shared-opfs') return `harness.control.modelCache must be "shared-opfs" on a ${control.kind} control run`;
      for (const key of ['ortWasmBase', 'ortModel'] as const) {
        if (control[key] !== undefined) return `harness.control.${key} is set only on an ort-wasm-binaries control run`;
      }
      if (control.kind === 'wllama-webgpu-idle') {
        if (control.threadCalibration !== undefined) return 'harness.control.threadCalibration is set only on a wllama-cpu-ladder control run';
        if (control.queueProbe !== undefined && control.queueProbe !== 'off') return 'harness.control.queueProbe must be "off" when present';
      } else {
        if (control.queueProbe !== undefined) return 'harness.control.queueProbe is set only on a wllama-webgpu-idle control run';
        if (control.threadCalibration !== undefined && !isThreadCalibrationSpec(control.threadCalibration)) {
          return `harness.control.threadCalibration must be ${JSON.stringify(THREAD_CALIBRATION)}`;
        }
      }
      canonical = controlArms(control.kind, {
        hardwareConcurrency: control.hardwareConcurrency as number,
        ...(control.deviceCoreThreads !== undefined ? { deviceCoreThreads: control.deviceCoreThreads as number } : {}),
        ...(control.threadCalibration !== undefined ? { threadCalibration: true } : {}),
      });
    }
  } catch (error) {
    return `harness.control: ${(error as Error).message}`;
  }
  if (canonical.length !== arms.length || canonical.some((arm, j) => !sameArm(canonicalGiven[j], arm))) {
    return `harness.control.arms must be the ${control.kind} arms [${canonical.map((a) => a.id).join(', ')}] rotated by armRotation ${rotation}`;
  }
  return undefined;
}

/** The arm a cell names, from the marker. */
function markerArm(control: { arms?: unknown }, id: unknown): HarnessControlArm | undefined {
  return Array.isArray(control.arms) ? (control.arms as HarnessControlArm[]).find((a) => a && a.id === id) : undefined;
}

/**
 * The problem with a cell's arm record, or undefined when it is fine (since
 * bench 0.12.0). On a paired-arm control run every cell must run the kind's
 * lane, name an arm of `harness.control.arms` in `arm`, and end its `cellId`
 * with `@<arm>`. A cell that ran (status `ok` or `invalid`, with a
 * `runtimeConfig`) must record the configuration of its arm:
 *
 * - llama.cpp kinds: `n_threads` the arm's thread count, `n_gpu_layers` 0,
 *   `n_ctx` `WLLAMA_ARM_CONTEXT`, `cache_prompt` false, `mmproj` false,
 *   `wllamaVersion` the arm's release, `wllamaBuild` the arm's build, and on
 *   a wllama 4 arm `rpc_workers` 0 (wllama 3 has no such parameter, so a
 *   wllama 3 arm records none); `wllama-webgpu-idle` also needs the booleans
 *   `webgpu_page`, `webgpu_worker` and `webgpu_worker_hidden` (its
 *   `webgpu-queue` profile is checked by `cellProfileError`; like every
 *   profile, one that could not be taken leaves a `profile-error` event).
 *   With `queueProbe: 'off'` (since bench 0.13.0) such a cell records
 *   `webgpu_page` only: no worker was probed.
 * - The calibrated arm (`threadRule` `calibrated`, since bench 0.13.0): a
 *   `threadCalibration` record consistent with the arm
 *   (`threadCalibrationError`), and `n_threads` its `chosen` count; every
 *   other cell carries no `threadCalibration`.
 * - `ort-wasm-binaries`: `ortWasmUrl`, the URL of the `.wasm` ONNX Runtime
 *   instantiated (under the arm's `wasmBase`; for `stock` under none of the
 *   arms' bases), and `ortWasmSha256`, its 64-hex-digit sha256. With
 *   `ortModel` (since bench 0.13.0) every cell runs that secondary model
 *   (`model.providerModelId` its entry of `ORT_WASM_SECONDARY_MODELS`);
 *   without it no cell runs a secondary model.
 *
 * Every other run carries no `arm`, and no `ortWasmUrl`/`ortWasmSha256` or
 * `rpc_workers`/`webgpu_page`/`webgpu_worker`/`webgpu_worker_hidden` in
 * `runtimeConfig` outside the kinds that record them.
 *
 * @param cell - A cell-shaped value.
 * @param control - The run's `harness.control`, when it has one.
 * @returns The error message, or undefined.
 * @example
 * armCellError({ runtimeId: 'wllama', arm: 'x' }, null); // 'arm is set only on a paired-arm control run ...'
 */
export function armCellError(
  cell: {
    runtimeId?: unknown;
    cellId?: unknown;
    arm?: unknown;
    status?: unknown;
    runtimeConfig?: unknown;
    profile?: unknown;
    threadCalibration?: unknown;
    model?: unknown;
  },
  control?: { kind?: unknown; arms?: unknown; armLane?: unknown; queueProbe?: unknown; ortModel?: unknown } | null,
): string | undefined {
  const kind = control?.kind as ControlKind | undefined;
  const lane = kind !== undefined ? CONTROL_ARM_LANES[kind] : undefined;
  const rc = cell.runtimeConfig;
  const config = typeof rc === 'object' && rc !== null ? (rc as Record<string, unknown>) : undefined;
  const has = (key: string) => config !== undefined && key in config;
  if (lane === undefined) {
    if (cell.arm !== undefined) return `arm is set only on a paired-arm control run (${Object.keys(CONTROL_ARM_LANES).join(', ')})`;
    if (cell.threadCalibration !== undefined) return `threadCalibration is set only on a cell of the wllama-cpu-ladder calibrated arm (${THREAD_CALIBRATION_ARM})`;
    for (const key of ['ortWasmUrl', 'ortWasmSha256']) if (has(key)) return `runtimeConfig.${key} is set only on an ort-wasm-binaries control run`;
    for (const key of ['rpc_workers', 'webgpu_page', 'webgpu_worker', 'webgpu_worker_hidden']) {
      if (has(key)) return `runtimeConfig.${key} is set only on a wllama-cpu-ladder or wllama-webgpu-idle control run`;
    }
    return undefined;
  }
  if (cell.arm === undefined) return `arm is missing on a cell of a ${kind} control run`;
  const arm = markerArm(control!, cell.arm);
  if (arm === undefined) return `arm ${JSON.stringify(cell.arm)} is not one of harness.control.arms`;
  if (cell.runtimeId !== lane) return `a ${kind} control run runs the ${lane} lane only, not ${String(cell.runtimeId)}`;
  if (typeof cell.cellId !== 'string' || !cell.cellId.endsWith(`@${arm.id}`)) return `cellId must end with "@${arm.id}" on a cell of arm ${arm.id}`;
  const calibrated = arm.threadRule === 'calibrated';
  if (!calibrated && cell.threadCalibration !== undefined) {
    return `threadCalibration is set only on a cell of the calibrated arm (${THREAD_CALIBRATION_ARM}), not on arm ${arm.id}`;
  }
  if (kind === 'ort-wasm-binaries') {
    for (const key of ['rpc_workers', 'webgpu_page', 'webgpu_worker', 'webgpu_worker_hidden']) {
      if (has(key)) return `runtimeConfig.${key} is set only on a wllama-cpu-ladder or wllama-webgpu-idle control run`;
    }
    const model = cell.model as { providerModelId?: unknown } | undefined;
    const providerModelId = typeof model === 'object' && model !== null ? model.providerModelId : undefined;
    const secondary = typeof control!.ortModel === 'string' ? ORT_WASM_SECONDARY_MODELS[control!.ortModel] : undefined;
    if (secondary !== undefined && providerModelId !== secondary) {
      return `every cell of an ort-wasm-binaries run with ortModel ${JSON.stringify(control!.ortModel)} runs ${secondary}, not ${String(providerModelId)}`;
    }
    if (secondary === undefined && Object.values(ORT_WASM_SECONDARY_MODELS).includes(providerModelId as string)) {
      return `${String(providerModelId)} is a secondary model of ort-wasm-binaries; it runs only on a run whose harness.control.ortModel names it`;
    }
  } else {
    for (const key of ['ortWasmUrl', 'ortWasmSha256']) if (has(key)) return `runtimeConfig.${key} is set only on an ort-wasm-binaries control run`;
  }
  if (!(cell.status === 'ok' || cell.status === 'invalid') || config === undefined) return undefined;
  let threads = arm.threads;
  if (calibrated) {
    const calibrationError = threadCalibrationError(cell.threadCalibration, arm);
    if (calibrationError) return calibrationError;
    threads = (cell.threadCalibration as { chosen: number }).chosen;
  }
  if (kind === 'ort-wasm-binaries') {
    const url = config.ortWasmUrl;
    if (typeof url !== 'string' || !/^https?:\/\//.test(url) || !url.endsWith(`/${ORT_WASM_FILE}`)) {
      return `runtimeConfig.ortWasmUrl must be the http(s) URL of the ${ORT_WASM_FILE} the arm fetched`;
    }
    const bases = (control!.arms as HarnessControlArm[]).map((a) => a.wasmBase).filter((b): b is string => typeof b === 'string');
    if (arm.wasmBase ? url !== `${arm.wasmBase}${ORT_WASM_FILE}` : bases.some((b) => url.startsWith(b))) {
      return `runtimeConfig.ortWasmUrl ${JSON.stringify(url)} is not the binary of arm ${arm.id}`;
    }
    if (typeof config.ortWasmSha256 !== 'string' || !SHA256_PATTERN.test(config.ortWasmSha256)) {
      return 'runtimeConfig.ortWasmSha256 must be the 64 lowercase hex digits of the sha256 of the .wasm the arm fetched';
    }
    return undefined;
  }
  const expect: Array<[string, unknown]> = [
    ['n_threads', threads],
    ['n_gpu_layers', 0],
    ['n_ctx', WLLAMA_ARM_CONTEXT],
    ['cache_prompt', false],
    ['mmproj', false],
  ];
  for (const [key, value] of expect) {
    if (config[key] !== value) return `runtimeConfig.${key} is ${JSON.stringify(config[key])} but arm ${arm.id} runs ${JSON.stringify(value)}`;
  }
  // The build and versions are known once wllama started its worker.
  if (has('wllamaBuild')) {
    if (config.wllamaVersion !== arm.wllamaVersion) {
      return `runtimeConfig.wllamaVersion is ${JSON.stringify(config.wllamaVersion)} but arm ${arm.id} loads wllama ${arm.wllamaVersion}`;
    }
    if (config.wllamaBuild !== arm.wllamaBuild) {
      return `runtimeConfig.wllamaBuild is ${JSON.stringify(config.wllamaBuild)} but arm ${arm.id} runs the ${arm.wllamaBuild} build`;
    }
  }
  const major = Number(String(arm.wllamaVersion).split('.')[0]);
  if (major >= 4 && config.rpc_workers !== 0) return `runtimeConfig.rpc_workers must be 0 on arm ${arm.id} (RPC workers pinned off)`;
  if (major < 4 && has('rpc_workers')) return `runtimeConfig.rpc_workers is set only on a wllama 4 arm; wllama ${arm.wllamaVersion} has no RPC workers`;
  if (kind === 'wllama-webgpu-idle') {
    if (control!.queueProbe === 'off') {
      if (typeof config.webgpu_page !== 'boolean') return 'runtimeConfig.webgpu_page must be a boolean on a cell of a wllama-webgpu-idle control run';
      for (const key of ['webgpu_worker', 'webgpu_worker_hidden']) {
        if (has(key)) return `runtimeConfig.${key} is not recorded on a wllama-webgpu-idle run with queueProbe "off" (no worker was probed)`;
      }
    } else {
      for (const key of ['webgpu_page', 'webgpu_worker', 'webgpu_worker_hidden']) {
        if (typeof config[key] !== 'boolean') return `runtimeConfig.${key} must be a boolean on a cell of a wllama-webgpu-idle control run`;
      }
    }
  }
  return undefined;
}

/**
 * The problem with the order of a paired-arm run's cells, or undefined when
 * it is fine (since bench 0.12.0): for each model, the arms its cells ran
 * under, in cell order with repeats collapsed, must be exactly
 * `harness.control.arms` in order, so every model ran every arm once, in the
 * rotated order the marker records.
 *
 * @param cells - The run's cells.
 * @param control - The run's `harness.control`.
 * @returns The error message, or undefined (also for a run of another kind).
 * @example
 * armOrderError(run.cells, run.harness.control); // undefined
 */
export function armOrderError(cells: readonly unknown[], control: { kind?: unknown; arms?: unknown } | null | undefined): string | undefined {
  const kind = control?.kind as ControlKind | undefined;
  if (kind === undefined || CONTROL_ARM_LANES[kind] === undefined || !Array.isArray(control!.arms)) return undefined;
  const expected = (control!.arms as HarnessControlArm[]).map((a) => a?.id);
  const seen = new Map<string, string[]>();
  for (const c of cells) {
    if (typeof c !== 'object' || c === null) continue;
    const cell = c as { model?: { benchModelId?: unknown }; arm?: unknown };
    const modelId = String(cell.model?.benchModelId);
    const arms = seen.get(modelId) ?? [];
    if (arms.at(-1) !== cell.arm) arms.push(String(cell.arm));
    seen.set(modelId, arms);
  }
  for (const [modelId, arms] of seen) {
    if (arms.length !== expected.length || arms.some((a, i) => a !== expected[i])) {
      return `model ${modelId} ran its arms in the order [${arms.join(', ')}], not the marker order [${expected.join(', ')}]`;
    }
  }
  return undefined;
}

/**
 * The runtime packages a `current-releases` control run loads at their
 * current npm releases, each recorded in `harness.control.runtimeVersions`.
 */
export const CONTROL_CURRENT_RELEASE_PACKAGES: readonly string[] = [
  '@huggingface/transformers',
  '@mlc-ai/web-llm',
  '@wllama/wllama',
  '@wllama/wllama-compat',
  '@litert-lm/core',
] as const;

/**
 * Packages a `current-releases` record may also list: the ONNX Runtime Web
 * build the current Transformers.js release ships with.
 */
export const CONTROL_CURRENT_RELEASE_OPTIONAL_PACKAGES: readonly string[] = ['onnxruntime-web'] as const;

/**
 * The runtime package each lane of a `current-releases` control run loads
 * (the lanes whose runtime the kind changes); every cell of these lanes
 * records that package's version as `runtimeConfig.runtimeVersion`.
 */
export const CURRENT_RELEASE_LANE_PACKAGES: Readonly<Partial<Record<BenchRuntimeId, string>>> = {
  'transformers-webgpu': '@huggingface/transformers',
  'transformers-wasm': '@huggingface/transformers',
  webllm: '@mlc-ai/web-llm',
  wllama: '@wllama/wllama',
  'wllama-webgpu': '@wllama/wllama',
  litert: '@litert-lm/core',
};

/** A version string: `major.minor.patch` with an optional pre-release suffix. */
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,64})?$/;

/**
 * The profile kind each profile control kind records on `cells[].profile`,
 * and the lanes it records it on.
 */
export const CONTROL_PROFILE_SPECS: Readonly<
  Partial<Record<ControlKind, { profileKind: BenchCellProfile['kind']; lanes: readonly BenchRuntimeId[] }>>
> = {
  'ort-profile': { profileKind: 'ort-operators', lanes: ['transformers-webgpu', 'transformers-wasm'] },
  'llamacpp-profile': { profileKind: 'llamacpp-delivery', lanes: ['wllama', 'wllama-webgpu'] },
  'wllama-webgpu-idle': { profileKind: 'webgpu-queue', lanes: ['wllama'] },
};

/** Most operator rows an `ort-operators` profile carries before the rest fold into `(other)`. */
export const PROFILE_MAX_OPERATOR_ROWS = 100;

/** Most requests a `llamacpp-delivery` profile carries (one entry each). */
export const PROFILE_MAX_ITERATIONS = 64;

/** The `GapStats` fields of a `llamacpp-delivery` iteration. */
const LLAMACPP_GAP_KEYS = [
  'emitGapMs',
  'recvGapMs',
  'chunkGapMs',
  'workerMs',
  'roundTripTransitMs',
  'receiptToChunkMs',
  'pageTurnaroundMs',
] as const;

/** Histogram bin edges of a `llamacpp-delivery` profile, ms. */
export const LLAMACPP_PROFILE_BIN_EDGES_MS: readonly number[] = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000] as const;

/**
 * The `harness.control` record of a control run of the given kind.
 *
 * @param kind - The control kind.
 * @param options - `numThreads` for a `wasm-default` or `wasm-threads` run, `runtimeVersions` for a
 *   `current-releases` run, `tasks` for a `chrome-ai-tasks` run (each required on its kinds, refused on the others);
 *   on a paired-arm kind, the `controlArms` options (`hardwareConcurrency` and the optional `deviceCoreThreads`
 *   on the llama.cpp kinds, `ortWasmBase` and `ortArms` on `ort-wasm-binaries`) and `armRotation` (default 0).
 * @returns `{ kind, runtimeOrder }` with the kind's canonical runtime order,
 *   plus `wasmLane` for a WASM-lane kind: `{ dtype: 'q8', numThreads, simd: true }`
 *   for `wasm-default`, `{ dtype: 'q8', numThreads: null, simd: true }` for
 *   `wasm-q8`, `{ dtype: 'q4', numThreads, simd: true }` for `wasm-threads`;
 *   plus `wllamaBuild: 'compat'` for `wllama-compat`; plus `runtimeVersions` for `current-releases`;
 *   for `chrome-ai-tasks`, `{ kind, runtimeOrder, tasks }` with the runtimes of `tasks.systemOrder`;
 *   for a paired-arm kind, `{ kind, runtimeOrder: [armLane], armLane, arms, armRotation }` with the arms in
 *   the rotated order they run, plus `hardwareConcurrency`, `deviceCoreThreads` (when given) and
 *   `modelCache` on the llama.cpp kinds, or `ortWasmBase` on `ort-wasm-binaries`.
 * @throws {TypeError} When a kind that sets the thread count lacks a valid `numThreads`, or another kind is given one;
 *   when `current-releases` lacks valid `runtimeVersions`, or another kind is given them; when
 *   `chrome-ai-tasks` lacks a valid `tasks` record, or another kind is given one; when a paired-arm kind's
 *   options are invalid (see `controlArms`), its rotation is out of range, or another kind is given arm options.
 * @example
 * const harness = { name, version, control: createHarnessControl('order-reversed') };
 * const wasm = createHarnessControl('wasm-default', { numThreads: navigator.hardwareConcurrency });
 * const q8 = createHarnessControl('wasm-q8'); // wasmLane.numThreads: null
 */
export function createHarnessControl(kind: ControlKind, options: CreateHarnessControlOptions = {}): HarnessControl {
  const armLane = CONTROL_ARM_LANES[kind];
  if (armLane !== undefined) {
    if (options.numThreads !== undefined || options.runtimeVersions !== undefined || options.tasks !== undefined) {
      throw new TypeError(`createHarnessControl('${kind}') takes no numThreads, runtimeVersions or tasks; its arms set the lane's configuration`);
    }
    const canonical = controlArms(kind, options);
    const rotation = options.armRotation ?? 0;
    if (!(Number.isInteger(rotation) && rotation >= 0 && rotation < canonical.length)) {
      throw new TypeError(`armRotation must be an integer from 0 to ${canonical.length - 1} on ${kind}; use controlArmRotation()`);
    }
    const control: HarnessControl = {
      kind,
      runtimeOrder: controlRuntimeOrder(kind),
      armLane,
      arms: rotateArms(canonical, rotation),
      armRotation: rotation,
      ...(kind === 'ort-wasm-binaries'
        ? { ortWasmBase: options.ortWasmBase, ...(options.ortModel !== undefined ? { ortModel: options.ortModel } : {}) }
        : {
            hardwareConcurrency: options.hardwareConcurrency,
            ...(options.deviceCoreThreads !== undefined ? { deviceCoreThreads: options.deviceCoreThreads } : {}),
            modelCache: 'shared-opfs' as const,
            ...(options.threadCalibration ? { threadCalibration: { ...THREAD_CALIBRATION } } : {}),
            ...(options.queueProbe !== undefined ? { queueProbe: options.queueProbe } : {}),
          }),
    };
    const error = controlArmsError(control);
    if (error) throw new TypeError(error);
    return control;
  }
  for (const key of ['armRotation', 'hardwareConcurrency', 'deviceCoreThreads', 'ortWasmBase', 'ortArms', 'threadCalibration', 'queueProbe', 'ortModel'] as const) {
    if (options[key] !== undefined) {
      throw new TypeError(`createHarnessControl('${kind}') takes no ${key}; only the paired-arm kinds (${Object.keys(CONTROL_ARM_LANES).join(', ')}) do`);
    }
  }
  if (kind === 'chrome-ai-tasks' || options.tasks !== undefined) {
    if (kind !== 'chrome-ai-tasks') throw new TypeError(controlTasksError({ kind, tasks: options.tasks }));
    if (options.numThreads !== undefined || options.runtimeVersions !== undefined) {
      throw new TypeError("createHarnessControl('chrome-ai-tasks') takes only { tasks }");
    }
    const tasks = options.tasks;
    const order = Array.isArray(tasks?.systemOrder) ? taskRuntimeOrder(tasks.systemOrder) : [];
    const control: HarnessControl = { kind, runtimeOrder: order, tasks: tasks as TaskSessionRecord };
    const error = controlTasksError(control);
    if (error) throw new TypeError(error);
    return { kind, runtimeOrder: order, tasks: structuredCloneRecord(tasks as TaskSessionRecord) };
  }
  const build = CONTROL_WLLAMA_BUILDS[kind];
  const control: HarnessControl = {
    kind,
    runtimeOrder: controlRuntimeOrder(kind),
    ...(build !== undefined ? { wllamaBuild: build } : {}),
  };
  const versionsError = controlRuntimeVersionsError({ kind, runtimeVersions: options.runtimeVersions });
  if (versionsError) throw new TypeError(versionsError);
  if (options.runtimeVersions !== undefined) control.runtimeVersions = { ...options.runtimeVersions };
  const spec = CONTROL_WASM_LANE_SPECS[kind];
  if (spec?.threads !== 'all-cores' && options.numThreads !== undefined) {
    throw new TypeError(
      spec === undefined
        ? `createHarnessControl('${kind}') takes no numThreads; only ${threadKindsText()} set the WASM lane's threads`
        : `createHarnessControl('${kind}') takes no numThreads; it leaves ONNX Runtime's WASM thread count at the runtime's default`,
    );
  }
  if (spec === undefined) return control;
  const wasmLane: HarnessControlWasmLane = {
    dtype: spec.dtype,
    numThreads: spec.threads === 'all-cores' ? (options.numThreads as number) : null,
    simd: true,
  };
  const error = controlWasmLaneError({ ...control, wasmLane });
  if (error) throw new TypeError(`${error}; pass { numThreads: navigator.hardwareConcurrency }`);
  return { ...control, wasmLane };
}

/** A deep copy of a JSON-shaped task record, so the marker never aliases the caller's object. */
function structuredCloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** "wasm-default" or "wasm-default and wasm-threads": the kinds that set the thread count. */
function threadKindsText(): string {
  const kinds = wasmLaneKinds().filter((k) => CONTROL_WASM_LANE_SPECS[k]?.threads === 'all-cores');
  return kinds.length === 1 ? kinds[0] : `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}`;
}

/**
 * The problem with a control marker's `wasmLane`, or undefined when it is
 * right for the kind. A WASM-lane kind must carry exactly its spec
 * (`CONTROL_WASM_LANE_SPECS`) and nothing else:
 * `wasm-default` `{ dtype: 'q8', numThreads: <integer 1-CONTROL_WASM_MAX_THREADS>, simd: true }`,
 * `wasm-q8` `{ dtype: 'q8', numThreads: null, simd: true }`,
 * `wasm-threads` `{ dtype: 'q4', numThreads: <integer 1-CONTROL_WASM_MAX_THREADS>, simd: true }`;
 * every other kind must carry no `wasmLane`. Shared by the runner (which
 * refuses the run before anything loads) and `validateRunShape`.
 *
 * @param control - A control marker whose `kind` is one of `CONTROL_KINDS`.
 * @returns The error message, or undefined.
 * @example
 * controlWasmLaneError(createHarnessControl('fixed-order')); // undefined
 */
export function controlWasmLaneError(control: { kind: ControlKind; wasmLane?: unknown }): string | undefined {
  const lane = control.wasmLane;
  const spec = CONTROL_WASM_LANE_SPECS[control.kind];
  if (spec === undefined) {
    if (lane === undefined) return undefined;
    const kinds = wasmLaneKinds();
    const named = kinds.length === 1 ? kinds[0] : `${kinds.slice(0, -1).join(', ')} or ${kinds.at(-1)}`;
    return `harness.control.wasmLane is set only on a ${named} control run, not on ${control.kind}`;
  }
  const threadsText = spec.threads === 'all-cores' ? `<integer 1-${CONTROL_WASM_MAX_THREADS}>` : 'null';
  const shape = `harness.control.wasmLane must be { dtype: '${spec.dtype}', numThreads: ${threadsText}, simd: true } on a ${control.kind} control run`;
  if (typeof lane !== 'object' || lane === null || Array.isArray(lane)) return shape;
  const { dtype, numThreads, simd, ...extra } = lane as Record<string, unknown>;
  const threadsOk =
    spec.threads === 'all-cores'
      ? typeof numThreads === 'number' && Number.isInteger(numThreads) && numThreads >= 1 && numThreads <= CONTROL_WASM_MAX_THREADS
      : numThreads === null;
  if (dtype !== spec.dtype || !threadsOk || simd !== true || Object.keys(extra).length > 0) return shape;
  return undefined;
}

/**
 * The problem with a control marker's `wllamaBuild`, or undefined when it is
 * right for the kind: a kind listed in `CONTROL_WLLAMA_BUILDS` must carry
 * exactly its build (`wllama-compat`: `'compat'`), every other kind none.
 * Shared by the runner (which refuses the run before anything loads) and
 * `validateRunShape`.
 *
 * @param control - A control marker whose `kind` is one of `CONTROL_KINDS`.
 * @returns The error message, or undefined.
 * @example
 * controlWllamaBuildError(createHarnessControl('wllama-compat')); // undefined
 * controlWllamaBuildError({ kind: 'fixed-order', wllamaBuild: 'compat' });
 * // 'harness.control.wllamaBuild is set only on a wllama-compat control run, not on fixed-order'
 */
export function controlWllamaBuildError(control: { kind: ControlKind; wllamaBuild?: unknown }): string | undefined {
  const expected = CONTROL_WLLAMA_BUILDS[control.kind];
  if (expected === undefined) {
    if (control.wllamaBuild === undefined) return undefined;
    const kinds = CONTROL_KINDS.filter((k) => CONTROL_WLLAMA_BUILDS[k] !== undefined);
    return `harness.control.wllamaBuild is set only on a ${kinds.join(' or ')} control run, not on ${control.kind}`;
  }
  if (control.wllamaBuild !== expected) {
    return `harness.control.wllamaBuild must be '${expected}' on a ${control.kind} control run`;
  }
  return undefined;
}

/** The protocol number of a `localmode-bench/<n>` identifier, or undefined. */
function protocolNumber(protocol: unknown): number | undefined {
  const m = typeof protocol === 'string' ? /^localmode-bench\/(\d+)$/.exec(protocol) : null;
  return m ? Number(m[1]) : undefined;
}

/**
 * The problem with a cell's `runtimeConfig.wllamaBuild`, or undefined when it
 * is fine (since bench 0.9.13; `main` since 0.12.0).
 *
 * - The value is `compat`, `main` or `memory64` (`WLLAMA_BUILDS`), on a
 *   llama.cpp cell (`wllama`, `wllama-webgpu`) only.
 * - It matches the runtime that recorded it: a cell whose
 *   `runtimeConfig.wllamaVersion` is 4 or later cannot record `memory64`
 *   (wllama 4 has no such build), one before 4 cannot record `main`, and a
 *   run of a protocol before 6 (all of it wllama 3.5.1) cannot record `main`.
 * - On a run whose control marker names a build (`wllama-compat`), a
 *   llama.cpp cell that carries a `runtimeConfig` and whose engine loaded
 *   (`resolvedBackend` `wasm` or `webgpu`) must record that build.
 * - A cell without the record is otherwise not checked: every run before
 *   0.9.13 lacks it, and a cell whose engine never started has none.
 *
 * @param cell - A cell-shaped value.
 * @param control - The run's `harness.control`, when it has one.
 * @param protocol - The run's `protocol`, when known.
 * @returns The error message, or undefined.
 * @example
 * wllamaBuildError({ runtimeId: 'wllama', runtimeConfig: { wllamaBuild: 'wasm64' } });
 * // 'runtimeConfig.wllamaBuild must be "compat", "main" or "memory64", got "wasm64"'
 * @see wllamaVersionError
 */
export function wllamaBuildError(
  cell: { runtimeId?: unknown; resolvedBackend?: unknown; runtimeConfig?: unknown },
  control?: { kind?: unknown; wllamaBuild?: unknown } | null,
  protocol?: unknown,
): string | undefined {
  const rc = cell.runtimeConfig;
  const config = typeof rc === 'object' && rc !== null ? (rc as Record<string, unknown>) : undefined;
  const isLlamaCpp = LLAMA_CPP_RUNTIMES.includes(cell.runtimeId as BenchRuntimeId);
  const present = config !== undefined && 'wllamaBuild' in config;
  if (present) {
    if (!isLlamaCpp) {
      return `runtimeConfig.wllamaBuild is set only on a llama.cpp cell (${LLAMA_CPP_RUNTIMES.join(', ')}), not on ${String(cell.runtimeId)}`;
    }
    const value = config.wllamaBuild;
    if (!WLLAMA_BUILDS.includes(value as WllamaBuild)) {
      return `runtimeConfig.wllamaBuild must be "compat", "main" or "memory64", got ${JSON.stringify(value)}`;
    }
    const version = config.wllamaVersion;
    const major = typeof version === 'string' && VERSION_PATTERN.test(version) ? Number(version.split('.')[0]) : undefined;
    if (major !== undefined && major >= 4 && value === 'memory64') {
      return `runtimeConfig.wllamaBuild is "memory64" but wllama ${version} has no memory64 build (its default build is "main")`;
    }
    if (major !== undefined && major < 4 && value === 'main') {
      return `runtimeConfig.wllamaBuild is "main" but wllama ${version} has no main build (its default build is "memory64")`;
    }
    const n = protocolNumber(protocol);
    if (n !== undefined && n < WLLAMA_VERSION_RECORD_PROTOCOL && value === 'main') {
      return `runtimeConfig.wllamaBuild is "main" on a ${String(protocol)} run, whose llama.cpp lanes ran wllama 3 (default build "memory64")`;
    }
  }
  const required = control && CONTROL_KINDS.includes(control.kind as ControlKind) ? CONTROL_WLLAMA_BUILDS[control.kind as ControlKind] : undefined;
  if (required === undefined || !isLlamaCpp) return undefined;
  if (present) {
    if (config.wllamaBuild !== required) {
      return `runtimeConfig.wllamaBuild is ${JSON.stringify(config.wllamaBuild)} on a ${String(control?.kind)} control run, which loads every llama.cpp lane through the compatibility build`;
    }
    return undefined;
  }
  if (config !== undefined && (cell.resolvedBackend === 'wasm' || cell.resolvedBackend === 'webgpu')) {
    return `runtimeConfig.wllamaBuild is missing on a llama.cpp cell of a ${String(control?.kind)} control run`;
  }
  return undefined;
}

/**
 * The problem with a cell's wllama version record, or undefined when it is
 * fine (since bench 0.12.0, protocol `localmode-bench/6`; in force for every later protocol).
 *
 * - `runtimeConfig.wllamaVersion` (the `@wllama/wllama` release, `4.1.0`) and
 *   `runtimeConfig.libllamaVersion` (the llama.cpp build it bundles, as
 *   `Wllama.getLibllamaVersion()` reports it: `b13358-08c00f2`) appear only on
 *   a llama.cpp cell, and are well-formed.
 * - From protocol 6 on, a llama.cpp cell that records `wllamaBuild` (its
 *   worker started) records both, so every cell names the runtime it ran on.
 * - The cell's `runtimeVersion` (the version the host stamped for the lane)
 *   and, on a `current-releases` control run, `runtimeConfig.runtimeVersion`
 *   agree with `wllamaVersion` (the release the loaded provider bundle pins)
 *   when both are present.
 *
 * @param cell - A cell-shaped value.
 * @param protocol - The run's `protocol`, when known.
 * @returns The error message, or undefined.
 * @example
 * wllamaVersionError({ runtimeId: 'wllama', runtimeConfig: { wllamaBuild: 'main' } }, 'localmode-bench/7');
 * // 'runtimeConfig.wllamaVersion is missing on a llama.cpp cell of a localmode-bench/7 run'
 * @see wllamaBuildError
 */
export function wllamaVersionError(
  cell: { runtimeId?: unknown; runtimeVersion?: unknown; runtimeConfig?: unknown },
  protocol?: unknown,
): string | undefined {
  const rc = cell.runtimeConfig;
  const config = typeof rc === 'object' && rc !== null ? (rc as Record<string, unknown>) : undefined;
  if (config === undefined) return undefined;
  const isLlamaCpp = LLAMA_CPP_RUNTIMES.includes(cell.runtimeId as BenchRuntimeId);
  for (const key of ['wllamaVersion', 'libllamaVersion'] as const) {
    if (!(key in config)) continue;
    if (!isLlamaCpp) {
      return `runtimeConfig.${key} is set only on a llama.cpp cell (${LLAMA_CPP_RUNTIMES.join(', ')}), not on ${String(cell.runtimeId)}`;
    }
    const value = config[key];
    const pattern = key === 'wllamaVersion' ? VERSION_PATTERN : LIBLLAMA_VERSION_PATTERN;
    if (typeof value !== 'string' || !pattern.test(value)) {
      return key === 'wllamaVersion'
        ? `runtimeConfig.wllamaVersion must be a version string (4.1.0), got ${JSON.stringify(value)}`
        : `runtimeConfig.libllamaVersion must be a llama.cpp build string (b13358-08c00f2), got ${JSON.stringify(value)}`;
    }
  }
  if (!isLlamaCpp) return undefined;
  const n = protocolNumber(protocol);
  if (n !== undefined && n >= WLLAMA_VERSION_RECORD_PROTOCOL && 'wllamaBuild' in config) {
    for (const key of ['wllamaVersion', 'libllamaVersion'] as const) {
      if (!(key in config)) return `runtimeConfig.${key} is missing on a llama.cpp cell of a ${String(protocol)} run`;
    }
  }
  if ('runtimeVersion' in config && 'wllamaVersion' in config && config.runtimeVersion !== config.wllamaVersion) {
    return `runtimeConfig.runtimeVersion is ${JSON.stringify(config.runtimeVersion)} but runtimeConfig.wllamaVersion is ${JSON.stringify(config.wllamaVersion)}`;
  }
  if (cell.runtimeVersion !== undefined && 'wllamaVersion' in config && cell.runtimeVersion !== config.wllamaVersion) {
    return `runtimeVersion is ${JSON.stringify(cell.runtimeVersion)} but runtimeConfig.wllamaVersion is ${JSON.stringify(config.wllamaVersion)}`;
  }
  return undefined;
}

/**
 * The problem with a control marker's `runtimeVersions`, or undefined when it
 * is right for the kind: a `current-releases` marker must carry an object
 * with a version (`1.2.3`, optionally with a pre-release suffix) for each of
 * `CONTROL_CURRENT_RELEASE_PACKAGES` and no keys beyond those and
 * `CONTROL_CURRENT_RELEASE_OPTIONAL_PACKAGES`; every other kind none. Shared
 * by `createHarnessControl`, the runner and `validateRunShape`.
 *
 * @param control - A control marker whose `kind` is one of `CONTROL_KINDS`.
 * @returns The error message, or undefined.
 * @example
 * controlRuntimeVersionsError({ kind: 'current-releases', runtimeVersions: {} });
 * // 'harness.control.runtimeVersions must give a version for @huggingface/transformers on a current-releases control run'
 */
export function controlRuntimeVersionsError(control: { kind: ControlKind; runtimeVersions?: unknown }): string | undefined {
  const versions = control.runtimeVersions;
  if (control.kind !== 'current-releases') {
    return versions === undefined ? undefined : `harness.control.runtimeVersions is set only on a current-releases control run, not on ${control.kind}`;
  }
  if (typeof versions !== 'object' || versions === null || Array.isArray(versions)) {
    return 'harness.control.runtimeVersions must be an object of package name to version on a current-releases control run';
  }
  const record = versions as Record<string, unknown>;
  for (const pkg of CONTROL_CURRENT_RELEASE_PACKAGES) {
    if (typeof record[pkg] !== 'string' || !VERSION_PATTERN.test(record[pkg] as string)) {
      return `harness.control.runtimeVersions must give a version for ${pkg} on a current-releases control run`;
    }
  }
  for (const [pkg, version] of Object.entries(record)) {
    if (CONTROL_CURRENT_RELEASE_PACKAGES.includes(pkg)) continue;
    if (!CONTROL_CURRENT_RELEASE_OPTIONAL_PACKAGES.includes(pkg)) {
      return `harness.control.runtimeVersions lists ${JSON.stringify(pkg)}, which is not one of ${[...CONTROL_CURRENT_RELEASE_PACKAGES, ...CONTROL_CURRENT_RELEASE_OPTIONAL_PACKAGES].join(', ')}`;
    }
    if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
      return `harness.control.runtimeVersions[${JSON.stringify(pkg)}] must be a version string`;
    }
  }
  return undefined;
}

/**
 * The problem with a cell's `runtimeConfig.runtimeVersion`, or undefined
 * when it is fine (since bench 0.9.14). The field belongs to a
 * `current-releases` control run: there, a cell of a lane whose runtime the
 * kind changes (`CURRENT_RELEASE_LANE_PACKAGES`) that carries a
 * `runtimeConfig` must record the version of its package from
 * `harness.control.runtimeVersions`, and so must the cell's own
 * `runtimeVersion` when present. Any other run, and any other lane, carries
 * none.
 *
 * @param cell - A cell-shaped value.
 * @param control - The run's `harness.control`, when it has one.
 * @returns The error message, or undefined.
 * @example
 * runtimeVersionCellError({ runtimeId: 'webllm', runtimeConfig: { runtimeVersion: '0.2.86' } }, null);
 * // 'runtimeConfig.runtimeVersion is set only on a current-releases control run'
 */
export function runtimeVersionCellError(
  cell: { runtimeId?: unknown; runtimeVersion?: unknown; runtimeConfig?: unknown },
  control?: { kind?: unknown; runtimeVersions?: unknown } | null,
): string | undefined {
  const rc = cell.runtimeConfig;
  const config = typeof rc === 'object' && rc !== null ? (rc as Record<string, unknown>) : undefined;
  const present = config !== undefined && 'runtimeVersion' in config;
  const pkg = CURRENT_RELEASE_LANE_PACKAGES[cell.runtimeId as BenchRuntimeId];
  if (control?.kind !== 'current-releases') {
    return present ? 'runtimeConfig.runtimeVersion is set only on a current-releases control run' : undefined;
  }
  if (pkg === undefined) {
    return present
      ? `runtimeConfig.runtimeVersion is set only on a lane whose runtime current-releases changes (${Object.keys(CURRENT_RELEASE_LANE_PACKAGES).join(', ')}), not on ${String(cell.runtimeId)}`
      : undefined;
  }
  if (config === undefined) return undefined;
  const versions = control.runtimeVersions;
  const expected = typeof versions === 'object' && versions !== null ? (versions as Record<string, unknown>)[pkg] : undefined;
  if (!present) return `runtimeConfig.runtimeVersion is missing on a ${String(cell.runtimeId)} cell of a current-releases control run`;
  if (config.runtimeVersion !== expected) {
    return `runtimeConfig.runtimeVersion is ${JSON.stringify(config.runtimeVersion)} but harness.control.runtimeVersions gives ${pkg} ${JSON.stringify(expected)}`;
  }
  if (cell.runtimeVersion !== undefined && cell.runtimeVersion !== expected) {
    return `runtimeVersion is ${JSON.stringify(cell.runtimeVersion)} but harness.control.runtimeVersions gives ${pkg} ${JSON.stringify(expected)}`;
  }
  return undefined;
}

const isNonNegative = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isShortString = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 200;

/** The problem with one `GapStats`, or undefined. */
function gapStatsError(value: unknown, bins: number, at: string): string | undefined {
  if (typeof value !== 'object' || value === null) return `${at} must be an object`;
  const g = value as Record<string, unknown>;
  if (!isCount(g.n)) return `${at}.n must be a non-negative integer`;
  for (const key of ['p50', 'p90', 'p99', 'max', 'mean'] as const) {
    if (!isNonNegative(g[key])) return `${at}.${key} must be a non-negative number`;
  }
  const h = g.histogram;
  if (!Array.isArray(h) || h.length !== bins || !h.every(isCount)) {
    return `${at}.histogram must be ${bins} non-negative integer counts`;
  }
  if (h.reduce((a: number, b: number) => a + b, 0) !== g.n) return `${at}.histogram counts must sum to n`;
  return undefined;
}

/** The problem with the iterations of a `webgpu-queue` profile, or undefined. */
function webGpuQueueProfileError(profile: Record<string, unknown>): string | undefined {
  const iterations = profile.iterations;
  if (!Array.isArray(iterations) || iterations.length > PROFILE_MAX_ITERATIONS) {
    return `profile.iterations must be an array of at most ${PROFILE_MAX_ITERATIONS} entries`;
  }
  for (let i = 0; i < iterations.length; i++) {
    const it = iterations[i] as Record<string, unknown> | null;
    if (typeof it !== 'object' || it === null) return `profile.iterations[${i}] must be an object`;
    for (const key of ['chunks', 'workDoneCalls'] as const) {
      if (!isCount(it[key])) return `profile.iterations[${i}].${key} must be a non-negative integer`;
    }
    const error = gapStatsError(it.resolveMs, LLAMACPP_PROFILE_BIN_EDGES_MS.length, `profile.iterations[${i}].resolveMs`);
    if (error) return error;
    if ((it.resolveMs as { n: number }).n > (it.workDoneCalls as number)) {
      return `profile.iterations[${i}].resolveMs counts more settled calls than workDoneCalls`;
    }
  }
  return undefined;
}

/**
 * The problem with a cell's `profile`, or undefined when it is fine (since
 * bench 0.9.14). A profile belongs to a profile control run
 * (`CONTROL_PROFILE_SPECS`): `ort-operators` on a Transformers.js cell of an
 * `ort-profile` run, `llamacpp-delivery` on a llama.cpp cell of a
 * `llamacpp-profile` run, each in its bounded shape (at most
 * `PROFILE_MAX_OPERATOR_ROWS` operator rows plus an `(other)` row per phase and timing source, at most
 * `PROFILE_MAX_ITERATIONS` requests, histograms over
 * `LLAMACPP_PROFILE_BIN_EDGES_MS`). Any other run or lane carries none, nor
 * does a `wllama-webgpu-idle` run with `queueProbe: 'off'`. A profiled
 * lane's cell may lack one (a cell that errored, or one the host does not
 * profile).
 *
 * @param cell - A cell-shaped value.
 * @param control - The run's `harness.control`, when it has one.
 * @returns The error message, or undefined.
 * @example
 * cellProfileError({ runtimeId: 'webllm', profile: { kind: 'ort-operators' } }, { kind: 'ort-profile' });
 * // 'profile is set only on a transformers-webgpu or transformers-wasm cell of an ort-profile control run, not on webllm'
 */
export function cellProfileError(
  cell: { runtimeId?: unknown; profile?: unknown },
  control?: { kind?: unknown; queueProbe?: unknown } | null,
): string | undefined {
  if (cell.profile === undefined) return undefined;
  const kind = control?.kind as ControlKind | undefined;
  const spec = kind !== undefined ? CONTROL_PROFILE_SPECS[kind] : undefined;
  if (spec === undefined) {
    const kinds = CONTROL_KINDS.filter((k) => CONTROL_PROFILE_SPECS[k] !== undefined);
    return `profile is set only on a ${kinds.join(' or ')} control run`;
  }
  if (control?.queueProbe === 'off') return `profile is not set on a ${kind} control run with queueProbe "off" (the queue counter did not run)`;
  if (!spec.lanes.includes(cell.runtimeId as BenchRuntimeId)) {
    return `profile is set only on a ${spec.lanes.join(' or ')} cell of an ${kind} control run, not on ${String(cell.runtimeId)}`;
  }
  const profile = cell.profile as Record<string, unknown> | null;
  if (typeof profile !== 'object' || profile === null || Array.isArray(profile)) return 'profile must be an object';
  if (profile.kind !== spec.profileKind) return `profile.kind must be "${spec.profileKind}" on an ${kind} control run`;
  if (spec.profileKind === 'ort-operators') {
    const pass = profile.pass as Record<string, unknown> | null | undefined;
    if (typeof pass !== 'object' || pass === null || !isCount(pass.warmupTokens) || !(isCount(pass.maxTokens) && pass.maxTokens > 0)) {
      return 'profile.pass must be { warmupTokens, maxTokens } (integers, maxTokens at least 1)';
    }
    if ('failedMaxTokens' in pass) {
      const failed = pass.failedMaxTokens;
      if (!Array.isArray(failed) || failed.length === 0 || failed.length > 8 || !failed.every((n) => isCount(n) && n > (pass.maxTokens as number))) {
        return 'profile.pass.failedMaxTokens must list 1 to 8 token budgets, each above pass.maxTokens';
      }
    }
    for (const key of ['runs', 'nodeEvents'] as const) if (!isCount(profile[key])) return `profile.${key} must be a non-negative integer`;
    for (const key of ['modelRunMs', 'nodeMs'] as const) if (!isNonNegative(profile[key])) return `profile.${key} must be a non-negative number`;
    if ('gpuMs' in profile && !isNonNegative(profile.gpuMs)) return 'profile.gpuMs must be a non-negative number when present';
    if ('foldedRows' in profile && !(isCount(profile.foldedRows) && profile.foldedRows > 0)) return 'profile.foldedRows must be a positive integer when present';
    if ('truncated' in profile && profile.truncated !== true) return 'profile.truncated must be true when present';
    const rows = profile.operators;
    if (!Array.isArray(rows) || rows.length > PROFILE_MAX_OPERATOR_ROWS + 4) {
      return `profile.operators must be an array of at most ${PROFILE_MAX_OPERATOR_ROWS + 4} rows`;
    }
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as Record<string, unknown> | null;
      if (
        typeof row !== 'object' || row === null ||
        !isShortString(row.opType) || !isShortString(row.kernel) || !isShortString(row.provider) ||
        (row.phase !== 'prefill' && row.phase !== 'decode') ||
        (row.timing !== 'node' && row.timing !== 'gpu') ||
        !isNonNegative(row.totalMs) || !(isCount(row.count) && row.count > 0)
      ) {
        return `profile.operators[${i}] must be { phase: "prefill" | "decode", timing: "node" | "gpu", opType, kernel, provider, totalMs, count }`;
      }
    }
    return undefined;
  }
  const edges = profile.binEdgesMs;
  if (!Array.isArray(edges) || edges.length !== LLAMACPP_PROFILE_BIN_EDGES_MS.length || edges.some((e, i) => e !== LLAMACPP_PROFILE_BIN_EDGES_MS[i])) {
    return `profile.binEdgesMs must be [${LLAMACPP_PROFILE_BIN_EDGES_MS.join(', ')}]`;
  }
  if (spec.profileKind === 'webgpu-queue') return webGpuQueueProfileError(profile);
  const iterations = profile.iterations;
  if (!Array.isArray(iterations) || iterations.length > PROFILE_MAX_ITERATIONS) {
    return `profile.iterations must be an array of at most ${PROFILE_MAX_ITERATIONS} entries`;
  }
  for (let i = 0; i < iterations.length; i++) {
    const it = iterations[i] as Record<string, unknown> | null;
    if (typeof it !== 'object' || it === null) return `profile.iterations[${i}] must be an object`;
    if (!isCount(it.tokens) || !isCount(it.chunks) || !isCount(it.messages)) {
      return `profile.iterations[${i}] needs integer tokens, chunks and messages`;
    }
    for (const key of LLAMACPP_GAP_KEYS) {
      const error = gapStatsError(it[key], edges.length, `profile.iterations[${i}].${key}`);
      if (error) return error;
    }
    if ('clockOffsetMs' in it && !(typeof it.clockOffsetMs === 'number' && Number.isFinite(it.clockOffsetMs) && Math.abs(it.clockOffsetMs) <= 60_000)) {
      return `profile.iterations[${i}].clockOffsetMs must be a number of at most 60000 ms either way when present`;
    }
  }
  return undefined;
}

/**
 * Summarize durations into a `GapStats` over `edges`: count, nearest-rank
 * percentiles, max, mean, and a histogram (bin i counts values in
 * [edges[i], edges[i+1]); the last bin is open; a value below the first edge
 * counts in the first bin).
 *
 * @param values - Durations, ms.
 * @param edges - Bin edges, ms, ascending (default `LLAMACPP_PROFILE_BIN_EDGES_MS`).
 * @returns The summary; every statistic 0 when `values` is empty.
 * @example
 * summarizeGaps([1, 2, 650]).p50; // 2
 */
export function summarizeGaps(values: readonly number[], edges: readonly number[] = LLAMACPP_PROFILE_BIN_EDGES_MS): GapStats {
  const finite = values.filter((v) => Number.isFinite(v)).map((v) => Math.max(0, v));
  const sorted = [...finite].sort((a, b) => a - b);
  const n = sorted.length;
  const pick = (q: number) => (n === 0 ? 0 : sorted[Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1))]);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const histogram = edges.map(() => 0);
  for (const v of sorted) {
    let bin = 0;
    for (let i = edges.length - 1; i >= 0; i--) {
      if (v >= edges[i]) {
        bin = i;
        break;
      }
    }
    histogram[bin]++;
  }
  return {
    n,
    p50: round(pick(0.5)),
    p90: round(pick(0.9)),
    p99: round(pick(0.99)),
    max: round(n === 0 ? 0 : sorted[n - 1]),
    mean: round(n === 0 ? 0 : sorted.reduce((a, b) => a + b, 0) / n),
    histogram,
  };
}

/**
 * Whether a run is a control run: its `harness` carries a `control` key with
 * any value other than `undefined` (a malformed marker counts, so a refusal
 * keyed on it cannot be sidestepped). A control run is never submitted,
 * published or scored.
 *
 * @param run - Any run-shaped value.
 * @returns True when `harness.control` is present.
 * @example
 * if (isControlRun(run)) return reject('control runs are never published');
 */
export function isControlRun(run: unknown): boolean {
  if (typeof run !== 'object' || run === null) return false;
  const harness = (run as { harness?: unknown }).harness;
  return typeof harness === 'object' && harness !== null && (harness as { control?: unknown }).control !== undefined;
}

/** Run policy for a suite (part of the versioned protocol). */
export interface RunPolicy {
  /** Untimed warmup generations per cell (absorbs shader compile/JIT). */
  warmupRuns: number;
  /** Timed iterations per cell. */
  timedRuns: number;
  /** Idle cool-down between cells (thermal recovery), ms. */
  cooldownMs: number;
  /** Gate the next cell on Compute Pressure <= 'fair' when available. */
  pressureGate: boolean;
  /** Max wait for the pressure gate before proceeding anyway, ms. */
  pressureGateTimeoutMs: number;
  /** After a cold load, dispose + reload to also measure the warm load. */
  measureWarmReload: boolean;
  /** CV above this fraction marks a summary metric as high-variance. */
  highVarianceCv: number;
  /**
   * Watchdog: a load that reports no progress for this long is aborted as a
   * timeout (stall-based, so a slow link keeps downloading as long as bytes
   * arrive).
   */
  loadStallMs: number;
  /** Watchdog: absolute cap on one load attempt. */
  loadTimeoutMs: number;
  /**
   * Watchdog: a generation (warmup or timed iteration) whose stream delivers
   * nothing for this long is aborted as a timeout. A runtime surface that
   * flushes every chunk in a terminal burst (LiteRT-LM) stays silent for the
   * whole request, so this is well above a full request.
   */
  chunkStallMs: number;
  /** Watchdog: absolute cap on one generation or embedding call. */
  iterationTimeoutMs: number;
  /** Watchdog: absolute cap on one quality-lane cell (many generations). */
  qualityTimeoutMs: number;
  /**
   * Attempts per cell (and per model load) before the cell is recorded as an
   * error and the run moves on. Every failed attempt stays on the cell in
   * `attempts`; retries are never silent.
   */
  maxAttempts: number;
  /**
   * How long the runner waits for a hidden tab to become visible again before
   * a timed iteration starts, or before it repeats an iteration the tab hid
   * during. An iteration measured while hidden is kept on the cell in
   * `discardedIterations` and repeated (up to `maxAttempts` times per
   * iteration); a tab that stays hidden past this wait leaves the cell invalid.
   */
  visibilityWaitMs: number;
}

/** Watchdog budgets shared by every shipped policy. */
const WATCHDOG = {
  loadStallMs: 180_000,
  loadTimeoutMs: 45 * 60_000,
  chunkStallMs: 120_000,
  iterationTimeoutMs: 10 * 60_000,
  qualityTimeoutMs: 30 * 60_000,
  maxAttempts: 2,
  visibilityWaitMs: 10 * 60_000,
} as const;

/** Policies per suite preset. */
export const RUN_POLICIES: Record<'quick' | 'standard' | 'thorough', RunPolicy> = {
  quick: {
    warmupRuns: 1,
    timedRuns: 3,
    cooldownMs: 5_000,
    pressureGate: true,
    pressureGateTimeoutMs: 15_000,
    measureWarmReload: false,
    highVarianceCv: 0.05,
    ...WATCHDOG,
  },
  standard: {
    warmupRuns: 1,
    timedRuns: 3,
    cooldownMs: 8_000,
    pressureGate: true,
    pressureGateTimeoutMs: 30_000,
    measureWarmReload: true,
    highVarianceCv: 0.05,
    ...WATCHDOG,
  },
  thorough: {
    warmupRuns: 1,
    timedRuns: 5,
    cooldownMs: 10_000,
    pressureGate: true,
    pressureGateTimeoutMs: 30_000,
    measureWarmReload: true,
    highVarianceCv: 0.05,
    ...WATCHDOG,
    // Thorough cells run five timed iterations of multi-GB models on slow devices.
    iterationTimeoutMs: 15 * 60_000,
    qualityTimeoutMs: 45 * 60_000,
  },
};
