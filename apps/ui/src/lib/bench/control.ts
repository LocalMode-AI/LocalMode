/**
 * Control runs on /bench/run: a control experiment for the methodology that
 * runs the same suite as a protocol run in the runtime execution order its
 * kind names. `order-reversed` reverses the protocol order, so a lane's
 * position in the suite can be told apart from the lane itself;
 * `fixed-order` keeps the protocol order, a same-build, same-day reference
 * series so an order-reversed series can be compared within one browser
 * build; `wasm-default` keeps the protocol order and runs the
 * Transformers.js WASM lane at the runtime's own defaults (dtype q8, ONNX
 * Runtime's WASM thread count set to every logical core); `wasm-q8` and
 * `wasm-threads` keep the protocol order and make one of those two changes
 * each (q8 with the runtime's own thread count; the protocol's q4 files on
 * every logical core); `wllama-compat` keeps the protocol order and every
 * lane's protocol configuration, but loads both llama.cpp lanes through
 * wllama's compatibility build (no JSPI, no relaxed SIMD) instead of the
 * main build, in every browser; `current-releases` keeps the protocol
 * order and configuration but loads the Transformers.js, WebLLM, wllama and
 * LiteRT lanes from a second bundle of the provider packages built against
 * those runtimes' current npm releases; `ort-profile` and `llamacpp-profile`
 * keep the protocol order and configuration and add a profiler (ONNX Runtime
 * Web's session profiler in an untimed pass after each Transformers.js Qwen3
 * generation cell; time stamps on the llama.cpp token delivery path). A
 * The paired-arm kinds run one lane only, once per arm within one execution,
 * the arms of each model in a rotated order: `wllama-cpu-ladder` (the
 * llama.cpp CPU lane on wllama 3.5.1's default build, wllama 4.1.0's
 * compatibility and main builds at the half rule, the main build on every
 * logical processor, given `coreThreads=<n>` at the device's
 * performance-core or physical-core count, and at a thread count it
 * calibrates before its load, with the tinyMMLU fidelity workload per arm),
 * `wllama-webgpu-idle` (the same CPU lane on wllama 3.5.1, 3.6.0 and 4.1.0,
 * counting the worker's WebGPU queue synchronizations unless
 * `queueProbe=off`) and `ort-wasm-binaries` (the Transformers.js WASM lane
 * on the stock ONNX Runtime binary and on each binary named by
 * `ortArms=<id,...>` under `ortBase=<url>/`, with the tinyMMLU fidelity
 * workload per arm, on the suite's model or, given `ortModel=<id>`, on one
 * secondary model); `armOffset=<n>` shifts the rotation of a series. A
 * control run is opted into only by the `?control=<kind>` query
 * parameter (no other control on the page turns it on), is marked
 * `harness.control` in its run file, is never uploaded (Export JSON only),
 * and is refused on a paid-study link. Everything in this module is pure.
 */
import {
  CONTROL_ARM_LANES,
  CONTROL_KINDS,
  CONTROL_WASM_LANE_SPECS,
  CONTROL_WASM_MAX_THREADS,
  controlArmRotation,
  controlArms,
  createHarnessControl,
  isControlRun,
  LLM_WORKLOADS,
  ORT_WASM_SECONDARY_MODELS,
  QUALITY_WORKLOADS,
  type BenchModelRef,
  type ControlArmOptions,
  type ControlKind,
  type HarnessControl,
  type PlannedCell,
} from '@localmode/bench';
import type { BenchAdapterOptions } from './adapters';
import { CURRENT_RELEASE_RUNTIME_VERSIONS } from './current-releases/versions.generated';

/** The query parameter that opts a page into a control run. */
export const CONTROL_QUERY_PARAM = 'control';

/** What the query string asks for. */
export type ControlRequest =
  | { status: 'none' }
  | { status: 'control'; kind: ControlKind }
  | { status: 'refused'; message: string };

/** Banner text per control kind, shown on the page for as long as control mode is on. */
const BANNER_TEXT: Record<ControlKind, string> = {
  'order-reversed': 'Control run: reversed runtime order; not published to the leaderboard',
  'fixed-order': 'Control run: protocol runtime order; not published to the leaderboard',
  'wasm-default': 'Control run: Transformers.js WASM lane at runtime defaults (q8, all cores); not published to the leaderboard',
  'wasm-q8': 'Control run: Transformers.js WASM lane at q8, runtime thread default; not published to the leaderboard',
  'wasm-threads': 'Control run: Transformers.js WASM lane at q4 on all cores; not published to the leaderboard',
  'wllama-compat': 'Control run: llama.cpp lanes on the wllama compatibility build; not published to the leaderboard',
  'current-releases': 'Control run: runtimes at their current npm releases; not published to the leaderboard',
  'ort-profile': 'Control run: ONNX Runtime operator profile of the Transformers.js Qwen3 cells; not published to the leaderboard',
  'llamacpp-profile': 'Control run: llama.cpp token delivery time stamps; not published to the leaderboard',
  'chrome-ai-tasks': 'Control run: Chrome built-in task APIs; not published to the leaderboard',
  'wllama-cpu-ladder': 'Control run: llama.cpp CPU lane on a ladder of wllama releases, builds and thread counts; not published to the leaderboard',
  'wllama-webgpu-idle': 'Control run: llama.cpp CPU lane on wllama 3.5.1, 3.6.0 and 4.1.0 with WebGPU queue counts; not published to the leaderboard',
  'ort-wasm-binaries': 'Control run: Transformers.js WASM lane on swapped ONNX Runtime binaries; not published to the leaderboard',
};

/** The query parameters of the paired-arm kinds. */
export const ARM_QUERY_PARAMS = ['coreThreads', 'ortBase', 'ortArms', 'armOffset', 'queueProbe', 'ortModel'] as const;

/**
 * The secondary models of `ort-wasm-binaries` (`ortModel=<id>`), as the
 * Transformers.js WASM lane runs them: q4, at the q4 weights plus the config
 * and tokenizer files the Hub serves. They are planned only by
 * `planArmCells` on a run whose marker names them, never on the WASM lane of
 * a suite or the paired catalog (the catalog pairs the Llama 3.2 1B build on
 * the WebGPU lane only).
 */
export const ORT_SECONDARY_MODEL_REFS: Readonly<Record<string, BenchModelRef>> = Object.freeze({
  'smollm2-135m': {
    benchModelId: 'smollm2-135m',
    runtimeId: 'transformers-wasm',
    providerModelId: ORT_WASM_SECONDARY_MODELS['smollm2-135m'],
    displayName: 'SmolLM2 135M Instruct (ONNX, WASM)',
    task: 'llm',
    parameterCount: '135M',
    quantization: 'q4',
    sizeBytes: 184_108_683,
    contextLength: 8192,
  },
  'llama-3.2-1b': {
    benchModelId: 'llama-3.2-1b',
    runtimeId: 'transformers-wasm',
    providerModelId: ORT_WASM_SECONDARY_MODELS['llama-3.2-1b'],
    displayName: 'Llama 3.2 1B Instruct (ONNX, WASM)',
    task: 'llm',
    parameterCount: '1B',
    quantization: 'q4',
    sizeBytes: 1_704_452_405,
    contextLength: 8192,
  },
});

/** What the arm parameters of a query ask for. */
export type ArmRequest =
  | { status: 'ok'; options: ControlArmOptions; armOffset: number }
  | { status: 'refused'; message: string };

/** A non-negative integer query value, or undefined when it is not one. */
function intParam(value: string | null): number | undefined {
  if (value === null || !/^\d{1,4}$/.test(value.trim())) return undefined;
  return Number(value.trim());
}

/**
 * Read the paired-arm parameters of a /bench/run query for a control kind.
 *
 * - `coreThreads=<n>` (`wllama-cpu-ladder` only, optional): the device's
 *   performance-core or physical-core count, from the device ledger (the
 *   browser exposes no topology); adds the `4.1.0-main-cores` arm.
 * - `ortBase=<url>/` and `ortArms=<id>,<id>` (`ort-wasm-binaries`, both
 *   required): the base URL every arm but `stock` loads its ONNX Runtime
 *   binaries from (`<ortBase><id>/`), and the arm ids.
 * - `armOffset=<n>` (every paired-arm kind, optional): the rotation of the
 *   series' first execution.
 * - `queueProbe=off` (`wllama-webgpu-idle` only, optional): run the arms
 *   without the WebGPU queue counter; recorded as `queueProbe: 'off'`.
 * - `ortModel=<id>` (`ort-wasm-binaries` only, optional): run one secondary
 *   model (a key of `ORT_WASM_SECONDARY_MODELS`) under every arm instead of
 *   the suite's model; one model per page, so its ONNX Runtime heaps start
 *   fresh.
 *
 * A parameter on a kind it does not belong to is refused, so it never
 * quietly changes nothing. The values themselves are checked by
 * `controlArms` when the run starts.
 *
 * @param search - The query string, with or without the leading `?`.
 * @param kind - The control kind the page runs.
 * @returns The arm options and offset, or why the query is refused.
 * @example
 * parseArmRequest('?control=wllama-cpu-ladder&coreThreads=4', 'wllama-cpu-ladder');
 * // { status: 'ok', options: { deviceCoreThreads: 4 }, armOffset: 0 }
 */
export function parseArmRequest(search: string, kind: ControlKind | null): ArmRequest {
  const params = new URLSearchParams(search);
  const given = ARM_QUERY_PARAMS.filter((p) => params.has(p));
  const allowed: readonly string[] =
    kind === 'wllama-cpu-ladder'
      ? ['coreThreads', 'armOffset']
      : kind === 'wllama-webgpu-idle'
        ? ['armOffset', 'queueProbe']
        : kind === 'ort-wasm-binaries'
          ? ['ortBase', 'ortArms', 'armOffset', 'ortModel']
          : [];
  const stray = given.find((p) => !allowed.includes(p));
  if (stray) {
    const owner =
      stray === 'coreThreads'
        ? 'control=wllama-cpu-ladder'
        : stray === 'queueProbe'
          ? 'control=wllama-webgpu-idle'
          : stray === 'armOffset'
            ? 'a paired-arm control run'
            : 'control=ort-wasm-binaries';
    return { status: 'refused', message: `The ${stray} parameter belongs to ${owner}, not to ${kind ? `control=${kind}` : 'a protocol run'}. Remove it.` };
  }
  const armOffset = params.has('armOffset') ? intParam(params.get('armOffset')) : 0;
  if (armOffset === undefined) return { status: 'refused', message: 'armOffset must be a non-negative integer.' };
  const options: ControlArmOptions = {};
  if (params.has('coreThreads')) {
    const cores = intParam(params.get('coreThreads'));
    if (cores === undefined || cores < 1) return { status: 'refused', message: 'coreThreads must be a positive integer: the device\'s performance-core or physical-core count.' };
    options.deviceCoreThreads = cores;
  }
  if (kind === 'ort-wasm-binaries') {
    const base = params.get('ortBase')?.trim();
    const ids = params.get('ortArms')?.split(',').map((id) => id.trim()).filter((id) => id.length > 0);
    if (!base || !ids || ids.length === 0) {
      return {
        status: 'refused',
        message: 'control=ort-wasm-binaries needs ortBase=<http(s) URL ending with />, where each arm\'s binaries are served under <ortBase><arm id>/, and ortArms=<id>,<id> naming the arms besides the stock binary.',
      };
    }
    options.ortWasmBase = base;
    options.ortArms = ids;
    if (params.has('ortModel')) {
      const id = params.get('ortModel')?.trim() ?? '';
      if (!Object.hasOwn(ORT_WASM_SECONDARY_MODELS, id)) {
        return { status: 'refused', message: `ortModel must be one of ${Object.keys(ORT_WASM_SECONDARY_MODELS).join(', ')}.` };
      }
      options.ortModel = id;
    }
  }
  if (params.has('queueProbe')) {
    if (params.get('queueProbe')?.trim() !== 'off') return { status: 'refused', message: 'queueProbe takes the value off only (leave it out to run the queue counter).' };
    options.queueProbe = 'off';
  }
  return { status: 'ok', options, armOffset };
}

/** Why /bench/run refuses the task kind: its sessions run on their own page. */
export const CONTROL_TASKS_REFUSAL =
  'chrome-ai-tasks is a task session, not a suite run: open /bench/tasks with a session query instead. Remove the control parameter for a protocol run.';

/** Message for a paid-study link that also carries the control parameter. */
export const CONTROL_STUDY_REFUSAL =
  'A paid-study link cannot start a control run: a control run is never uploaded, so it cannot earn a completion code. Open the study link without the control parameter, or open /bench/run?control=order-reversed without the study parameters.';

/** Why a control run is never uploaded (shown where the upload would be). */
export const CONTROL_UPLOAD_REFUSAL =
  'This is a control run: it is never uploaded or published. Keep it with Export JSON.';

/**
 * Read the control request from a /bench/run query string.
 *
 * - No `control` parameter: `none`, a protocol run.
 * - A known kind (`order-reversed`, `fixed-order`, `wasm-default`, `wasm-q8`, `wasm-threads`, `wllama-compat`,
 *   `current-releases`, `ort-profile`, `llamacpp-profile`): `control`, unless the query is a
 *   paid-study link (`PROLIFIC_PID` or `cc` present), which is `refused`.
 * - Any other value: `refused`, so a mistyped kind never quietly runs (and
 *   publishes) a protocol run.
 *
 * @param search - The query string, with or without the leading `?`.
 * @returns The request.
 * @example
 * parseControlRequest('?control=order-reversed'); // { status: 'control', kind: 'order-reversed' }
 */
export function parseControlRequest(search: string): ControlRequest {
  const params = new URLSearchParams(search);
  if (!params.has(CONTROL_QUERY_PARAM)) return { status: 'none' };
  const value = (params.get(CONTROL_QUERY_PARAM) ?? '').trim();
  if (!CONTROL_KINDS.includes(value as ControlKind)) {
    return {
      status: 'refused',
      message: `Unknown control run kind "${value}"; the supported kinds are ${CONTROL_KINDS.filter((k) => k !== 'chrome-ai-tasks').join(', ')}. Remove the control parameter for a protocol run.`,
    };
  }
  if (value === 'chrome-ai-tasks') return { status: 'refused', message: CONTROL_TASKS_REFUSAL };
  if (params.has('PROLIFIC_PID') || params.has('cc')) return { status: 'refused', message: CONTROL_STUDY_REFUSAL };
  return { status: 'control', kind: value as ControlKind };
}

/**
 * The control kind a page runs in. An open series keeps the kind it started
 * with (a resumed series stays in, or out of, control mode whatever the URL
 * says); otherwise the URL's request decides.
 *
 * @param request - The URL's control request.
 * @param openSeriesControl - The stored open series' kind, `null` for a protocol series, `undefined` without an open series.
 * @returns The kind, or null for a protocol run.
 */
export function effectiveControlKind(
  request: ControlRequest,
  openSeriesControl: ControlKind | null | undefined,
): ControlKind | null {
  if (openSeriesControl !== undefined) return openSeriesControl;
  return request.status === 'control' ? request.kind : null;
}

/**
 * Banner text for a control kind.
 *
 * @param kind - The control kind.
 * @returns e.g. "Control run: reversed runtime order; not published to the leaderboard".
 */
export function controlBannerText(kind: ControlKind): string {
  return BANNER_TEXT[kind];
}

/**
 * The ONNX Runtime WASM thread count a `wasm-default` or `wasm-threads` control run sets for
 * the Transformers.js WASM lane: every logical processor the browser reports
 * (`navigator.hardwareConcurrency`), at least 1 and at most
 * `CONTROL_WASM_MAX_THREADS`.
 *
 * @param hardwareConcurrency - The browser's `navigator.hardwareConcurrency`.
 * @returns The thread count.
 * @example
 * wasmDefaultThreads(navigator.hardwareConcurrency); // 12 on a 12-thread CPU
 */
export function wasmDefaultThreads(hardwareConcurrency: number | undefined): number {
  const n = typeof hardwareConcurrency === 'number' && Number.isFinite(hardwareConcurrency) ? Math.floor(hardwareConcurrency) : 1;
  return Math.min(CONTROL_WASM_MAX_THREADS, Math.max(1, n));
}

/**
 * The `harness.control` record a control run of this kind carries.
 *
 * @param kind - The control kind.
 * @param hardwareConcurrency - The browser's `navigator.hardwareConcurrency`; used only by the kinds that set the WASM lane's thread count (`wasm-default`, `wasm-threads`).
 * @param runtimeVersions - The current releases the `current-releases` bundle loads (default: the build's
 *   `CURRENT_RELEASE_RUNTIME_VERSIONS`); used only by that kind.
 * @returns `{ kind, runtimeOrder }` (plus `wasmLane` for `wasm-default`, `wasm-q8` and `wasm-threads`,
 *   `wllamaBuild` for `wllama-compat`, and `runtimeVersions` for `current-releases`); the runner executes
 *   exactly this order, and the adapters apply the rest (see `controlAdapterOptions`).
 */
export function controlHarness(
  kind: ControlKind,
  hardwareConcurrency?: number,
  runtimeVersions: Readonly<Record<string, string>> = CURRENT_RELEASE_RUNTIME_VERSIONS,
  arms?: { options: ControlArmOptions; armOffset?: number; seriesIndex?: number },
): HarnessControl {
  if (CONTROL_ARM_LANES[kind] !== undefined) {
    const options: ControlArmOptions = {
      ...(arms?.options ?? {}),
      ...(kind === 'ort-wasm-binaries' ? {} : { hardwareConcurrency: wasmDefaultThreads(hardwareConcurrency) }),
      // The ladder always has its calibrated arm.
      ...(kind === 'wllama-cpu-ladder' ? { threadCalibration: true } : {}),
    };
    const armCount = controlArms(kind, options).length;
    return createHarnessControl(kind, { ...options, armRotation: controlArmRotation(arms?.seriesIndex, armCount, arms?.armOffset ?? 0) });
  }
  if (kind === 'current-releases') return createHarnessControl(kind, { runtimeVersions: { ...runtimeVersions } });
  return CONTROL_WASM_LANE_SPECS[kind]?.threads === 'all-cores'
    ? createHarnessControl(kind, { numThreads: wasmDefaultThreads(hardwareConcurrency) })
    : createHarnessControl(kind);
}

/**
 * What a control run changes in the runtime adapters, from its
 * `harness.control` record: the Transformers.js WASM lane's settings
 * (`wasmLane`, on the WASM-lane kinds), the wllama build of the llama.cpp
 * lanes (`wllamaBuild`, on `wllama-compat`), the provider bundle
 * (`runtimeSet: 'current'`, on `current-releases`) and the profiler
 * (`profile`, on `ort-profile` and `llamacpp-profile`). Empty on a protocol
 * run and on the order kinds, so the adapters run at the protocol's
 * configuration.
 *
 * @param control - The run's control record, or undefined on a protocol run.
 * @returns The options for `createLLMAdapters` / `createEmbedAdapters`.
 * @example
 * controlAdapterOptions(controlHarness('wllama-compat')); // { wllamaBuild: 'compat' }
 */
export function controlAdapterOptions(control: HarnessControl | undefined): BenchAdapterOptions {
  if (!control) return {};
  return {
    ...(control.wasmLane ? { wasmLane: control.wasmLane } : {}),
    ...(control.wllamaBuild ? { wllamaBuild: control.wllamaBuild } : {}),
    ...(control.kind === 'current-releases' ? { runtimeSet: 'current' as const } : {}),
    ...(control.kind === 'ort-profile' ? { profile: 'ort' as const } : {}),
    ...(control.kind === 'llamacpp-profile' ? { profile: 'llamacpp' as const } : {}),
  };
}

/** One lane of the suite, as the page plans it. */
export interface PlannedLane {
  model: BenchModelRef;
  available: boolean;
  reason?: string;
}

/**
 * The cells of a paired-arm control run: every language model of the kind's
 * lane in the suite, under every arm, in the order the runner executes them
 * (models in suite order; within a model, the arms in `control.arms` order;
 * within an arm, the suite's generation workloads, then the tinyMMLU fidelity
 * workload when the quality lane is on, and always on `ort-wasm-binaries`
 * and `wllama-cpu-ladder`, whose arms compare their raw outputs item by
 * item). With `ortModel` the one secondary model replaces the suite's
 * models, at the lane's availability. A lane this device cannot run is
 * planned with its reason and recorded as skipped. Other lanes are not
 * planned: the run compares the arms of one lane.
 *
 * @param control - The run's paired-arm control record.
 * @param lanes - The suite's lanes with their availability.
 * @param suite - The suite (`quick` runs the first generation workload only).
 * @param includeQuality - Whether the quality lane is on.
 * @returns The planned cells, each naming its arm.
 */
export function planArmCells(control: HarnessControl, lanes: readonly PlannedLane[], suite: string, includeQuality: boolean): PlannedCell[] {
  const lane = CONTROL_ARM_LANES[control.kind];
  if (lane === undefined || !control.arms) return [];
  const workloads: PlannedCell['workload'][] = suite === 'quick' ? [LLM_WORKLOADS[0]] : [...LLM_WORKLOADS];
  if (includeQuality || control.kind === 'ort-wasm-binaries' || control.kind === 'wllama-cpu-ladder') workloads.push(QUALITY_WORKLOADS[0]);
  const secondary = control.ortModel !== undefined ? ORT_SECONDARY_MODEL_REFS[control.ortModel] : undefined;
  let planned: readonly PlannedLane[] = lanes;
  if (control.ortModel !== undefined) {
    if (!secondary) return [];
    const laneOf = lanes.find((l) => l.model.runtimeId === lane && l.model.task === 'llm');
    planned = [
      laneOf
        ? { model: secondary, available: laneOf.available, ...(laneOf.reason !== undefined ? { reason: laneOf.reason } : {}) }
        : { model: secondary, available: false, reason: `the suite has no ${lane} lane` },
    ];
  }
  const cells: PlannedCell[] = [];
  for (const { model, available, reason } of planned) {
    if (model.runtimeId !== lane || model.task !== 'llm') continue;
    for (const arm of control.arms) {
      for (const workload of workloads) {
        cells.push(available ? { model, workload, arm: arm.id } : { model, workload, arm: arm.id, skipReason: `runtime unavailable: ${reason ?? 'unknown'}` });
      }
    }
  }
  return cells;
}

/**
 * The id the runner gives a planned cell: `runtime/model/workload`, plus
 * `@<arm>` on a paired-arm control run.
 *
 * @param cell - A planned cell.
 * @returns The cell id.
 */
export function plannedCellId(cell: PlannedCell): string {
  return `${cell.model.runtimeId}/${cell.model.benchModelId}/${cell.workload.id}${cell.arm !== undefined ? `@${cell.arm}` : ''}`;
}

/**
 * Whether a run may be uploaded from the page: never for a control run.
 *
 * @param run - The finished run.
 * @returns False for a run carrying `harness.control`.
 */
export function mayUpload(run: unknown): boolean {
  return !isControlRun(run);
}
