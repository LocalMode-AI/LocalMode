/**
 * The paired-arm control kinds of bench 0.12.0: `wllama-cpu-ladder`,
 * `wllama-webgpu-idle` and `ort-wasm-binaries`. Each runs one lane once per
 * arm inside one execution, with the arms of every model in the rotated
 * order the marker records. The runner tests drive the public
 * `runBenchmarkSuite` with one mock adapter per arm, so the order, the
 * cell ids and the per-arm loads asserted here are the ones a run produced;
 * the validator tests feed it run files a host could export.
 */
import { describe, expect, it } from 'vitest';
import {
  armCellError,
  armOrderError,
  CONTROL_ARM_LANES,
  CONTROL_KINDS,
  CONTROL_PROFILE_SPECS,
  controlArmRotation,
  controlArms,
  controlArmsError,
  controlRuntimeOrder,
  createHarnessControl,
  LLAMACPP_PROFILE_BIN_EDGES_MS,
  LLM_WORKLOADS,
  ORT_WASM_STOCK_ARM,
  QUALITY_WORKLOADS,
  RUN_POLICIES,
  runBenchmarkSuite,
  runsToCellsCSV,
  runsToRunsCSV,
  summarizeGaps,
  validateRunShape,
  WLLAMA_ARM_CONTEXT,
  type BenchCellResult,
  type BenchModelRef,
  type BenchRunResult,
  type HarnessControl,
  type LLMRuntimeAdapter,
  type PlannedCell,
  type WebGpuQueueProfile,
} from '../src/index.js';
import { makeMockLLMAdapter, makeRun, MODEL_REF } from './helpers.js';

const TEST_POLICY = { ...RUN_POLICIES.quick, cooldownMs: 1, pressureGate: false, measureWarmReload: false };
const HC = 10;

const LADDER_IDS = ['3.5.1-memory64-half', '4.1.0-compat-half', '4.1.0-main-half', '4.1.0-main-all'];

describe('the paired-arm kinds and their lanes', () => {
  it('are control kinds, each running exactly one lane', () => {
    for (const kind of ['wllama-cpu-ladder', 'wllama-webgpu-idle', 'ort-wasm-binaries'] as const) {
      expect(CONTROL_KINDS).toContain(kind);
    }
    expect(CONTROL_ARM_LANES).toEqual({
      'wllama-cpu-ladder': 'wllama',
      'wllama-webgpu-idle': 'wllama',
      'ort-wasm-binaries': 'transformers-wasm',
    });
    expect(controlRuntimeOrder('wllama-cpu-ladder')).toEqual(['wllama']);
    expect(controlRuntimeOrder('wllama-webgpu-idle')).toEqual(['wllama']);
    expect(controlRuntimeOrder('ort-wasm-binaries')).toEqual(['transformers-wasm']);
    expect(WLLAMA_ARM_CONTEXT).toBe(2048);
  });

  it('the WebGPU-idle kind profiles the llama.cpp CPU lane with a webgpu-queue profile', () => {
    expect(CONTROL_PROFILE_SPECS['wllama-webgpu-idle']).toEqual({ profileKind: 'webgpu-queue', lanes: ['wllama'] });
    expect(CONTROL_PROFILE_SPECS['wllama-cpu-ladder']).toBeUndefined();
    expect(CONTROL_PROFILE_SPECS['ort-wasm-binaries']).toBeUndefined();
  });
});

describe('controlArms(): the canonical arm lists', () => {
  it('CPU ladder: 3.5.1 default build, 4.1.0 compat and main at the half rule, 4.1.0 main on every logical processor', () => {
    expect(controlArms('wllama-cpu-ladder', { hardwareConcurrency: HC })).toEqual([
      { id: '3.5.1-memory64-half', wllamaVersion: '3.5.1', wllamaBuild: 'memory64', threads: 5, threadRule: 'half' },
      { id: '4.1.0-compat-half', wllamaVersion: '4.1.0', wllamaBuild: 'compat', threads: 5, threadRule: 'half' },
      { id: '4.1.0-main-half', wllamaVersion: '4.1.0', wllamaBuild: 'main', threads: 5, threadRule: 'half' },
      { id: '4.1.0-main-all', wllamaVersion: '4.1.0', wllamaBuild: 'main', threads: 10, threadRule: 'all-logical' },
    ]);
  });

  it('CPU ladder: a given device core count adds the 4.1.0 main arm at that count', () => {
    const arms = controlArms('wllama-cpu-ladder', { hardwareConcurrency: HC, deviceCoreThreads: 4 });
    expect(arms.map((a) => a.id)).toEqual([...LADDER_IDS, '4.1.0-main-cores']);
    expect(arms.at(-1)).toEqual({ id: '4.1.0-main-cores', wllamaVersion: '4.1.0', wllamaBuild: 'main', threads: 4, threadRule: 'device-cores' });
  });

  it('the half rule is max(2, ceil(logical / 2)), the llama.cpp lanes protocol setting', () => {
    expect(controlArms('wllama-cpu-ladder', { hardwareConcurrency: 7 })[0].threads).toBe(4);
    expect(controlArms('wllama-cpu-ladder', { hardwareConcurrency: 2 })[0].threads).toBe(2);
    expect(controlArms('wllama-cpu-ladder', { hardwareConcurrency: 1 })[0].threads).toBe(2);
    expect(controlArms('wllama-cpu-ladder', { hardwareConcurrency: 1 })[3].threads).toBe(1);
  });

  it('WebGPU idle: 3.5.1, 3.6.0 (the first release that hides WebGPU from the worker) and 4.1.0, all at the half rule', () => {
    expect(controlArms('wllama-webgpu-idle', { hardwareConcurrency: HC })).toEqual([
      { id: '3.5.1-memory64-half', wllamaVersion: '3.5.1', wllamaBuild: 'memory64', threads: 5, threadRule: 'half' },
      { id: '3.6.0-memory64-half', wllamaVersion: '3.6.0', wllamaBuild: 'memory64', threads: 5, threadRule: 'half' },
      { id: '4.1.0-main-half', wllamaVersion: '4.1.0', wllamaBuild: 'main', threads: 5, threadRule: 'half' },
    ]);
  });

  it('ONNX Runtime binaries: the stock arm first, then each named arm under the base URL', () => {
    expect(controlArms('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['unpatched', 'patched'] })).toEqual([
      { id: ORT_WASM_STOCK_ARM, wasmBase: null },
      { id: 'unpatched', wasmBase: 'http://localhost:8790/unpatched/' },
      { id: 'patched', wasmBase: 'http://localhost:8790/patched/' },
    ]);
  });

  it('refuses options that do not belong to the kind, and bad values', () => {
    expect(() => controlArms('wllama-cpu-ladder', {})).toThrow(/hardwareConcurrency/);
    expect(() => controlArms('wllama-cpu-ladder', { hardwareConcurrency: HC, deviceCoreThreads: 11 })).toThrow(/deviceCoreThreads/);
    expect(() => controlArms('wllama-cpu-ladder', { hardwareConcurrency: HC, deviceCoreThreads: 2.5 })).toThrow(/deviceCoreThreads/);
    expect(() => controlArms('wllama-webgpu-idle', { hardwareConcurrency: HC, deviceCoreThreads: 4 })).toThrow(/deviceCoreThreads/);
    expect(() => controlArms('wllama-cpu-ladder', { hardwareConcurrency: HC, ortArms: ['p'] })).toThrow(/ortArms/);
    expect(() => controlArms('ort-wasm-binaries', { ortArms: ['p'] })).toThrow(/ortWasmBase/);
    expect(() => controlArms('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790', ortArms: ['p'] })).toThrow(/ortWasmBase/);
    expect(() => controlArms('ort-wasm-binaries', { ortWasmBase: 'file:///tmp/', ortArms: ['p'] })).toThrow(/ortWasmBase/);
    expect(() => controlArms('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: [] })).toThrow(/ortArms/);
    expect(() => controlArms('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['p', 'p'] })).toThrow(/ortArms/);
    expect(() => controlArms('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['stock'] })).toThrow(/ortArms/);
    expect(() => controlArms('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['a/b'] })).toThrow(/ortArms/);
    expect(() => controlArms('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['p'], hardwareConcurrency: HC })).toThrow(/hardwareConcurrency/);
    expect(() => controlArms('fixed-order', {})).toThrow(/paired-arm/);
  });
});

describe('controlArmRotation(): a cyclic Latin square over the executions of a series', () => {
  it('rotates by one per execution, starting at the offset', () => {
    expect([1, 2, 3, 4, 5].map((i) => controlArmRotation(i, 4))).toEqual([0, 1, 2, 3, 0]);
    expect([1, 2, 3].map((i) => controlArmRotation(i, 3, 2))).toEqual([2, 0, 1]);
    expect(controlArmRotation(undefined, 3)).toBe(0);
  });

  it('refuses a series index below 1 or a negative offset', () => {
    expect(() => controlArmRotation(0, 3)).toThrow(TypeError);
    expect(() => controlArmRotation(1, 3, -1)).toThrow(TypeError);
    expect(() => controlArmRotation(1, 0)).toThrow(TypeError);
  });
});

describe('createHarnessControl() on the paired-arm kinds', () => {
  it('records the lane, the arms in the rotated execution order, the rotation and how the arms share the model cache', () => {
    const control = createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, deviceCoreThreads: 4, armRotation: 2 });
    expect(control.kind).toBe('wllama-cpu-ladder');
    expect(control.runtimeOrder).toEqual(['wllama']);
    expect(control.armLane).toBe('wllama');
    expect(control.armRotation).toBe(2);
    expect(control.hardwareConcurrency).toBe(HC);
    expect(control.deviceCoreThreads).toBe(4);
    expect(control.modelCache).toBe('shared-opfs');
    expect(control.arms!.map((a) => a.id)).toEqual(['4.1.0-main-half', '4.1.0-main-all', '4.1.0-main-cores', '3.5.1-memory64-half', '4.1.0-compat-half']);
    expect(controlArmsError(control)).toBeUndefined();
  });

  it('ORT binaries: the base URL, no thread or cache fields', () => {
    const control = createHarnessControl('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['U', 'P', 'P0'], armRotation: 1 });
    expect(control.armLane).toBe('transformers-wasm');
    expect(control.ortWasmBase).toBe('http://localhost:8790/');
    expect(control.arms!.map((a) => a.id)).toEqual(['U', 'P', 'P0', 'stock']);
    expect(control.hardwareConcurrency).toBeUndefined();
    expect(control.modelCache).toBeUndefined();
    expect(controlArmsError(control)).toBeUndefined();
  });

  it('refuses a rotation outside the arm count, and arm options on every other kind', () => {
    expect(() => createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC, armRotation: 3 })).toThrow(/armRotation/);
    expect(() => createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC, armRotation: -1 })).toThrow(/armRotation/);
    expect(() => createHarnessControl('fixed-order', { hardwareConcurrency: HC })).toThrow(/hardwareConcurrency/);
    expect(() => createHarnessControl('llamacpp-profile', { armRotation: 0 })).toThrow(/armRotation/);
    expect(() => createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, numThreads: 4 })).toThrow(/numThreads/);
  });

  it('every other kind carries none of the arm fields', () => {
    for (const kind of CONTROL_KINDS) {
      if (kind === 'chrome-ai-tasks' || CONTROL_ARM_LANES[kind] !== undefined) continue;
      const options = kind === 'wasm-default' || kind === 'wasm-threads' ? { numThreads: 4 } : kind === 'current-releases' ? undefined : {};
      if (kind === 'current-releases') continue;
      const control = createHarnessControl(kind, options);
      for (const key of ['armLane', 'arms', 'armRotation', 'hardwareConcurrency', 'deviceCoreThreads', 'modelCache', 'ortWasmBase', 'threadCalibration', 'queueProbe', 'ortModel']) {
        expect(control).not.toHaveProperty(key);
      }
    }
  });
});

describe('controlArmsError(): the marker', () => {
  const ladder = () => createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, armRotation: 1 });

  it('accepts the markers createHarnessControl builds', () => {
    expect(controlArmsError(ladder())).toBeUndefined();
    expect(controlArmsError(createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC }))).toBeUndefined();
  });

  it('refuses arms that are not a rotation of the canonical list by armRotation', () => {
    const swapped = ladder();
    [swapped.arms![0], swapped.arms![1]] = [swapped.arms![1], swapped.arms![0]];
    expect(controlArmsError(swapped)).toMatch(/arms/);
    expect(controlArmsError({ ...ladder(), armRotation: 2 })).toMatch(/arms/);
  });

  it('refuses an arm whose thread count does not follow its rule for the recorded hardwareConcurrency', () => {
    const c = ladder();
    c.arms = c.arms!.map((a) => (a.id === '4.1.0-main-all' ? { ...a, threads: 8 } : a));
    expect(controlArmsError(c)).toMatch(/arms/);
    expect(controlArmsError({ ...ladder(), hardwareConcurrency: 8 })).toMatch(/arms/);
  });

  it('refuses a missing lane, rotation or cache rule, and arm fields on another kind', () => {
    expect(controlArmsError({ ...ladder(), armLane: 'wllama-webgpu' })).toMatch(/armLane/);
    expect(controlArmsError({ ...ladder(), armRotation: undefined })).toMatch(/armRotation/);
    expect(controlArmsError({ ...ladder(), modelCache: undefined })).toMatch(/modelCache/);
    expect(controlArmsError({ ...createHarnessControl('fixed-order'), arms: [] })).toMatch(/arms/);
    expect(controlArmsError({ ...createHarnessControl('fixed-order'), armRotation: 0 })).toMatch(/armRotation/);
  });

  it('ORT: refuses an arm whose base is not under ortWasmBase, and a list without the stock arm', () => {
    const ort = createHarnessControl('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['U', 'P'] });
    expect(controlArmsError({ ...ort, arms: ort.arms!.map((a) => (a.id === 'U' ? { ...a, wasmBase: 'http://elsewhere/U/' } : a)) })).toMatch(/arms/);
    expect(controlArmsError({ ...ort, arms: ort.arms!.filter((a) => a.id !== 'stock') })).toMatch(/stock/);
  });
});

// ─────────────────────────────────────────────────────────────
// The runner
// ─────────────────────────────────────────────────────────────

const model = (benchModelId: string, runtimeId: BenchModelRef['runtimeId'] = 'wllama'): BenchModelRef => ({
  ...MODEL_REF,
  runtimeId,
  benchModelId,
  providerModelId: `${runtimeId}/${benchModelId}`,
});

/** Planned cells as a host would list them: per model, arm, workload; the runner owns the order. */
function plannedArms(control: HarnessControl, models: BenchModelRef[]): PlannedCell[] {
  const cells: PlannedCell[] = [];
  // Deliberately canonical (unrotated) and arm-major, so the runner's own ordering is witnessed.
  const canonical = [...control.arms!].sort((a, b) => a.id.localeCompare(b.id));
  for (const arm of canonical) for (const m of models) for (const w of LLM_WORKLOADS.slice(0, 1)) cells.push({ model: m, workload: w, arm: arm.id });
  return cells;
}

function armAdapters(control: HarnessControl) {
  const adapters = new Map<string, LLMRuntimeAdapter & { loadCalls: number }>();
  for (const arm of control.arms!) adapters.set(arm.id, makeMockLLMAdapter({ chunkDelayMs: 1, chunkCount: 4 }));
  return adapters;
}

describe('runBenchmarkSuite() on a paired-arm kind', () => {
  it('runs every model under every arm, model-major, the arms in the marker order, each arm on its own adapter', async () => {
    const control = createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC, armRotation: 1 });
    const adapters = armAdapters(control);
    const started: string[] = [];
    const result = await runBenchmarkSuite({
      suite: 'custom',
      cells: plannedArms(control, [model('m1'), model('m2')]),
      policy: TEST_POLICY,
      llmAdapters: new Map(),
      embedAdapters: new Map(),
      armAdapters: adapters,
      harness: { name: 'n', version: 'v', control },
      hooks: { onCellStart: (id) => started.push(id) },
      skipFingerprint: true,
    });
    const order = ['3.6.0-memory64-half', '4.1.0-main-half', '3.5.1-memory64-half'];
    const w = LLM_WORKLOADS[0].id;
    const expected = ['m1', 'm2'].flatMap((m) => order.map((arm) => `wllama/${m}/${w}@${arm}`));
    expect(result.cells.map((c) => c.cellId)).toEqual(expected);
    expect(started).toEqual(expected);
    expect(result.cells.map((c) => c.arm)).toEqual(['m1', 'm2'].flatMap(() => order));
    expect(result.cells.every((c) => c.status === 'ok')).toBe(true);
    for (const arm of control.arms!) expect(adapters.get(arm.id)!.loadCalls).toBe(2);
    expect((result.clientSummaries ?? []).map((summary) => summary.cellId)).toEqual(expected);
    expect(armOrderError(result.cells, control)).toBeUndefined();
    expect(validateRunShape(result)).toEqual([]);
  });

  it('records a cell whose arm has no adapter as skipped, and runs the other arms', async () => {
    const control = createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC });
    const adapters = armAdapters(control);
    adapters.delete('3.6.0-memory64-half');
    const result = await runBenchmarkSuite({
      suite: 'custom',
      cells: plannedArms(control, [model('m1')]),
      policy: TEST_POLICY,
      llmAdapters: new Map(),
      embedAdapters: new Map(),
      armAdapters: adapters,
      harness: { name: 'n', version: 'v', control },
      skipFingerprint: true,
    });
    const skipped = result.cells.find((c) => c.arm === '3.6.0-memory64-half')!;
    expect(skipped.status).toBe('skipped');
    expect(skipped.invalidReasons).toEqual(['no adapter registered for arm 3.6.0-memory64-half']);
    expect(result.cells.filter((c) => c.status === 'ok').map((c) => c.arm)).toEqual(['3.5.1-memory64-half', '4.1.0-main-half']);
  });

  it('refuses before anything loads: a cell without an arm, an unknown arm, a cell of another lane, an arm on a non-arm kind', async () => {
    const control = createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC });
    const adapters = armAdapters(control);
    const run = (cells: PlannedCell[], c: HarnessControl = control) =>
      runBenchmarkSuite({
        suite: 'custom',
        cells,
        policy: TEST_POLICY,
        llmAdapters: new Map([['wllama', makeMockLLMAdapter()]]),
        embedAdapters: new Map(),
        armAdapters: adapters,
        harness: { name: 'n', version: 'v', control: c },
        skipFingerprint: true,
      });
    const w = LLM_WORKLOADS[0];
    await expect(run([{ model: model('m1'), workload: w }])).rejects.toThrow(/arm/);
    await expect(run([{ model: model('m1'), workload: w, arm: 'nope' }])).rejects.toThrow(/nope/);
    await expect(run([{ model: model('m1', 'wllama-webgpu'), workload: w, arm: '4.1.0-main-half' }])).rejects.toThrow(/wllama-webgpu/);
    await expect(run([{ model: model('m1'), workload: w, arm: '4.1.0-main-half' }], createHarnessControl('fixed-order'))).rejects.toThrow(/arm/);
    for (const a of adapters.values()) expect(a.loadCalls).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────
// The validator
// ─────────────────────────────────────────────────────────────

/** The runtimeConfig a llama.cpp arm cell records after its engine loaded. */
function wllamaArmConfig(arm: { wllamaVersion?: string; wllamaBuild?: string; threads?: number }): Record<string, string | number | boolean> {
  const major = Number(arm.wllamaVersion!.split('.')[0]);
  return {
    n_threads: arm.threads!,
    multithread: true,
    n_threads_used: arm.threads!,
    n_ctx: 2048,
    wllamaBuild: arm.wllamaBuild!,
    wllamaVersion: arm.wllamaVersion!,
    libllamaVersion: major >= 4 ? 'b13358-08c00f2' : 'b9640-dd4623a',
    rpc_workers_used: 0,
    ...(major >= 4 ? { rpc_workers: 0 } : {}),
    n_gpu_layers: 0,
    webgpu_adapter: true,
    offloadedLayers: 'unreported',
    cache_prompt: false,
    mmproj: false,
  };
}

function armRun(control: HarnessControl, configFor: (armId: string) => Record<string, string | number | boolean>, extra: (c: BenchCellResult) => Partial<BenchCellResult> = () => ({})): BenchRunResult {
  const base = makeRun().cells[0];
  const lane = control.armLane!;
  const cells: BenchCellResult[] = [];
  for (const benchModelId of ['m1', 'm2']) {
    for (const arm of control.arms!) {
      const c: BenchCellResult = {
        ...base,
        cellId: `${lane}/${benchModelId}/${base.workloadId}@${arm.id}`,
        runtimeId: lane,
        model: { ...base.model, runtimeId: lane, benchModelId },
        arm: arm.id,
        resolvedBackend: 'wasm',
        runtimeConfig: configFor(arm.id),
      };
      cells.push({ ...c, ...extra(c) });
    }
  }
  return makeRun({ cells, harness: { name: 'n', version: 'v', control } });
}

const ladderControl = () => createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, deviceCoreThreads: 4, armRotation: 3 });
const ladderRun = (mutate?: (armId: string, config: Record<string, string | number | boolean>) => void) => {
  const control = ladderControl();
  return armRun(control, (armId) => {
    const config = wllamaArmConfig(control.arms!.find((a) => a.id === armId)!);
    mutate?.(armId, config);
    return config;
  });
};

function queueProfile(over: Partial<WebGpuQueueProfile> = {}): WebGpuQueueProfile {
  return {
    kind: 'webgpu-queue',
    binEdgesMs: [...LLAMACPP_PROFILE_BIN_EDGES_MS],
    iterations: [{ chunks: 32, workDoneCalls: 40, resolveMs: summarizeGaps([0.4, 0.6, 3]) }],
    ...over,
  };
}

const idleControl = () => createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC });
const idleRun = (profile: (armId: string) => unknown = () => queueProfile(), config: (armId: string, c: Record<string, string | number | boolean>) => void = () => {}) => {
  const control = idleControl();
  return armRun(
    control,
    (armId) => {
      const c = { ...wllamaArmConfig(control.arms!.find((a) => a.id === armId)!), webgpu_page: true, webgpu_worker: true, webgpu_worker_hidden: armId !== '3.5.1-memory64-half' };
      config(armId, c);
      return c;
    },
    (cell) => ({ profile: profile(cell.arm!) as BenchCellResult['profile'] }),
  );
};

const ortControl = () => createHarnessControl('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['U', 'P'] });
const SHA = (c: string) => c.repeat(64);
const ortRun = (mutate?: (armId: string, config: Record<string, string | number | boolean>) => void) => {
  const control = ortControl();
  return armRun(control, (armId) => {
    const arm = control.arms!.find((a) => a.id === armId)!;
    const config: Record<string, string | number | boolean> = {
      device: 'wasm',
      dtype: 'q4',
      worker: true,
      numThreads: 4,
      ortWasmUrl: arm.wasmBase === null ? 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.26.0-dev.20260410-5e55544225/dist/ort-wasm-simd-threaded.asyncify.wasm' : `${arm.wasmBase}ort-wasm-simd-threaded.asyncify.wasm`,
      ortWasmSha256: SHA(armId === 'stock' ? 'e' : armId === 'U' ? '3' : 'd'),
    };
    mutate?.(armId, config);
    return config;
  });
};

describe('validateRunShape() on paired-arm runs', () => {
  it('accepts well-formed runs of the three kinds', () => {
    expect(validateRunShape(ladderRun())).toEqual([]);
    expect(validateRunShape(idleRun())).toEqual([]);
    expect(validateRunShape(ortRun())).toEqual([]);
  });

  it('refuses an arm on a cell of another kind, and a cell of a paired-arm kind without one', () => {
    const plain = makeRun({ cells: [{ ...makeRun().cells[0], arm: '4.1.0-main-half' }] });
    expect(validateRunShape(plain).join('\n')).toMatch(/arm is set only/);
    const run = ladderRun();
    delete run.cells[0].arm;
    expect(validateRunShape(run).join('\n')).toMatch(/arm is missing/);
  });

  it('refuses an unknown arm, a cell id without the arm suffix, and a cell of another lane', () => {
    const unknown = ladderRun();
    unknown.cells[0] = { ...unknown.cells[0], arm: 'nope', cellId: unknown.cells[0].cellId.replace(/@.*$/, '@nope') };
    expect(validateRunShape(unknown).join('\n')).toMatch(/"nope"/);
    const suffix = ladderRun();
    suffix.cells[0].cellId = suffix.cells[0].cellId.replace(/@.*$/, '');
    expect(validateRunShape(suffix).join('\n')).toMatch(/cellId must end/);
    const lane = ladderRun();
    lane.cells[0] = { ...lane.cells[0], runtimeId: 'wllama-webgpu' };
    expect(validateRunShape(lane).join('\n')).toMatch(/lane/);
  });

  it('refuses a model whose arms ran in another order than the marker', () => {
    const run = ladderRun();
    [run.cells[0], run.cells[1]] = [run.cells[1], run.cells[0]];
    expect(validateRunShape(run).join('\n')).toMatch(/order/);
    expect(armOrderError(run.cells, run.harness.control!)).toMatch(/m1/);
  });

  it.each([
    ['n_threads', 6, /n_threads/],
    ['wllamaVersion', '4.1.0', /wllamaVersion/],
    ['n_gpu_layers', -1, /n_gpu_layers/],
    ['n_ctx', 4096, /n_ctx/],
    ['cache_prompt', true, /cache_prompt/],
    ['mmproj', true, /mmproj/],
  ] as const)('CPU ladder: refuses a cell whose %s differs from its arm', (key, value, pattern) => {
    const run = ladderRun((armId, config) => {
      if (armId === '3.5.1-memory64-half') config[key] = value;
    });
    expect(validateRunShape(run).join('\n')).toMatch(pattern);
  });

  it('CPU ladder: refuses a cell whose worker started another build than its arm names, unless the cell errored', () => {
    const run = ladderRun((armId, config) => {
      if (armId === '4.1.0-main-half') config.wllamaBuild = 'compat';
    });
    expect(validateRunShape(run).join('\n')).toMatch(/wllamaBuild/);
    for (const c of run.cells) if (c.arm === '4.1.0-main-half') Object.assign(c, { status: 'error', error: { name: 'Error', message: 'build' } });
    expect(validateRunShape(run)).toEqual([]);
  });

  it('CPU ladder: wllama 4 arms must record rpc_workers pinned to 0; wllama 3 arms have no such parameter', () => {
    const missing = ladderRun((armId, config) => {
      if (armId === '4.1.0-main-all') delete config.rpc_workers;
    });
    expect(validateRunShape(missing).join('\n')).toMatch(/rpc_workers/);
    const on3 = ladderRun((armId, config) => {
      if (armId === '3.5.1-memory64-half') config.rpc_workers = 0;
    });
    expect(validateRunShape(on3).join('\n')).toMatch(/rpc_workers/);
  });

  it('WebGPU idle: refuses a cell without its WebGPU record, and a malformed profile', () => {
    // A profile that could not be taken is left out with a profile-error event, as on every profile kind.
    expect(validateRunShape(idleRun(() => undefined))).toEqual([]);
    expect(validateRunShape(idleRun(undefined, (_a, c) => delete c.webgpu_worker)).join('\n')).toMatch(/webgpu_worker/);
    expect(validateRunShape(idleRun(() => queueProfile({ binEdgesMs: [0, 1] }))).join('\n')).toMatch(/binEdgesMs/);
    expect(
      validateRunShape(idleRun(() => queueProfile({ iterations: [{ chunks: 1, workDoneCalls: -1, resolveMs: summarizeGaps([]) }] }))).join('\n'),
    ).toMatch(/workDoneCalls/);
    expect(
      validateRunShape(idleRun(() => queueProfile({ iterations: [{ chunks: 1, workDoneCalls: 1, resolveMs: summarizeGaps([1, 2, 3]) }] }))).join('\n'),
    ).toMatch(/resolveMs/);
  });

  it('a webgpu-queue profile belongs to the WebGPU idle kind only', () => {
    const run = ladderRun();
    run.cells[0].profile = queueProfile();
    expect(validateRunShape(run).join('\n')).toMatch(/profile is set only/);
  });

  it('ORT binaries: every cell that ran records the URL and sha256 of the .wasm it fetched, under its arm base', () => {
    expect(validateRunShape(ortRun((armId, c) => armId === 'U' && delete c.ortWasmSha256)).join('\n')).toMatch(/ortWasmSha256/);
    expect(validateRunShape(ortRun((armId, c) => armId === 'U' && (c.ortWasmSha256 = 'xyz'))).join('\n')).toMatch(/ortWasmSha256/);
    expect(validateRunShape(ortRun((armId, c) => armId === 'P' && (c.ortWasmUrl = 'http://localhost:8790/U/ort-wasm-simd-threaded.asyncify.wasm'))).join('\n')).toMatch(/ortWasmUrl/);
    expect(validateRunShape(ortRun((armId, c) => armId === 'stock' && (c.ortWasmUrl = 'http://localhost:8790/P/ort-wasm-simd-threaded.asyncify.wasm'))).join('\n')).toMatch(/ortWasmUrl/);
  });

  it('the ORT fields belong to the ORT binaries kind only', () => {
    const run = ladderRun((_a, c) => (c.ortWasmSha256 = SHA('a')));
    expect(validateRunShape(run).join('\n')).toMatch(/ortWasmSha256 is set only/);
  });

  it('armCellError() leaves a skipped cell without a runtimeConfig alone', () => {
    const control = ladderControl();
    const skipped = { runtimeId: 'wllama', arm: control.arms![0].id, cellId: `wllama/m/w@${control.arms![0].id}`, status: 'skipped' };
    expect(armCellError(skipped, control)).toBeUndefined();
  });
});

describe('the CSV exports name the arm', () => {
  it('cells.csv ends with the arm, runs.csv with the arm order and rotation', () => {
    const run = ladderRun();
    const cells = runsToCellsCSV([run]).trim().split('\n');
    expect(cells[0].split(',').at(-1)).toBe('arm');
    expect(cells[1].split(',').at(-1)).toBe(run.cells[0].arm);
    const runs = runsToRunsCSV([run]).trim().split('\n');
    const header = runs[0].split(',');
    const row = runs[1].split(',');
    expect(header.slice(-2)).toEqual(['controlArms', 'controlArmRotation']);
    expect(row.at(-2)).toBe(run.harness.control!.arms!.map((a) => a.id).join('>'));
    expect(row.at(-1)).toBe('3');
  });
});

describe('the ORT kind adds the tinyMMLU fidelity workload as its parity step', () => {
  it('quality-mmlu-25 is the workload whose raw outputs the arms compare', () => {
    expect(QUALITY_WORKLOADS[0].id).toBe('quality-mmlu-25');
  });
});
