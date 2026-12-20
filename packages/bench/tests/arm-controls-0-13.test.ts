/**
 * The paired-arm additions of bench 0.13.0: the calibrated arm of
 * `wllama-cpu-ladder` (its thread calibration, run untimed before the load,
 * and its record on every cell), the `queueProbe: 'off'` switch of
 * `wllama-webgpu-idle`, and the secondary models of `ort-wasm-binaries`.
 * `calibrateThreads` runs against streaming models on a virtual clock, so
 * every rate and the cap are exact; the runner tests drive the public
 * `runBenchmarkSuite`, and the validator tests feed it run files a host could
 * export.
 */
import { describe, expect, it } from 'vitest';
import {
  calibrateThreads,
  controlArms,
  controlArmsError,
  createHarnessControl,
  LLAMACPP_PROFILE_BIN_EDGES_MS,
  LLM_WORKLOADS,
  ORT_WASM_SECONDARY_MODELS,
  RUN_POLICIES,
  runBenchmarkSuite,
  runsToCellsCSV,
  runsToRunsCSV,
  summarizeGaps,
  THREAD_CALIBRATION,
  THREAD_CALIBRATION_ARM,
  THREAD_CALIBRATION_PROMPT,
  threadCalibrationCandidates,
  threadCalibrationError,
  validateRunShape,
  type BenchCellResult,
  type BenchLanguageModel,
  type BenchModelRef,
  type BenchRunResult,
  type HarnessControl,
  type HarnessControlArm,
  type LLMRuntimeAdapter,
  type LoadedLLM,
  type PlannedCell,
  type ThreadCalibrationRecord,
} from '../src/index.js';
import { makeMockLLMAdapter, makeRun, MODEL_REF } from './helpers.js';

const HC = 10;
const TEST_POLICY = { ...RUN_POLICIES.quick, cooldownMs: 1, pressureGate: false, measureWarmReload: false };

// ─────────────────────────────────────────────────────────────
// A streaming runtime on a virtual clock
// ─────────────────────────────────────────────────────────────

interface VirtualRuntime {
  now: () => number;
  load: (threads: number) => { model: BenchLanguageModel; dispose: () => Promise<void> };
  loads: number[];
  disposed: number[];
  /** Per request: thread count, maxTokens, chunks yielded, whether the stream was closed early with its signal aborted. */
  requests: Array<{ threads: number; maxTokens: number; prompt: string; temperature?: number; yielded: number; closedAborted: boolean }>;
}

/** Each candidate decodes one token per `msPerToken[threads]` ms; the first request of a model adds a 300 ms engine load. */
function virtualRuntime(msPerToken: Record<number, number>, failLoadAt?: number): VirtualRuntime {
  let t = 1000;
  const rt: VirtualRuntime = {
    now: () => t,
    loads: [],
    disposed: [],
    requests: [],
    load(threads) {
      rt.loads.push(threads);
      if (threads === failLoadAt) throw new Error(`load failed at ${threads} threads`);
      let engineLoaded = false;
      const model: BenchLanguageModel = {
        modelId: 'virtual',
        provider: 'virtual',
        async *doStream({ maxTokens = 0, abortSignal, prompt, temperature }) {
          const request = { threads, maxTokens, prompt, temperature, yielded: 0, closedAborted: false };
          rt.requests.push(request);
          if (!engineLoaded) {
            t += 300;
            engineLoaded = true;
          }
          t += 40;
          try {
            for (let i = 0; i < maxTokens; i++) {
              t += msPerToken[threads];
              request.yielded++;
              yield { text: 'tok', done: false };
            }
            yield { text: '', done: true };
          } finally {
            if (request.yielded < maxTokens) request.closedAborted = abortSignal?.aborted === true;
          }
        },
        async doGenerate() {
          throw new Error('not used');
        },
      };
      return {
        model,
        dispose: async () => {
          rt.disposed.push(threads);
        },
      };
    },
  };
  return rt;
}

// ─────────────────────────────────────────────────────────────
// Candidates and the marker
// ─────────────────────────────────────────────────────────────

describe('threadCalibrationCandidates()', () => {
  it('takes max(2, round(f x hardwareConcurrency)) at the six fractions, without repeats, ascending', () => {
    expect(threadCalibrationCandidates(10)).toEqual([3, 4, 5, 6, 8, 10]);
    expect(threadCalibrationCandidates(16)).toEqual([4, 6, 8, 10, 12, 16]);
    expect(threadCalibrationCandidates(22)).toEqual([6, 8, 11, 14, 17, 22]);
    expect(threadCalibrationCandidates(4)).toEqual([2, 3, 4]);
    expect(threadCalibrationCandidates(1)).toEqual([2]);
  });

  it('adds the device core count when it is not already a candidate', () => {
    expect(threadCalibrationCandidates(10, 7)).toEqual([3, 4, 5, 6, 7, 8, 10]);
    expect(threadCalibrationCandidates(10, 4)).toEqual([3, 4, 5, 6, 8, 10]);
    expect(threadCalibrationCandidates(16, 12)).toEqual([4, 6, 8, 10, 12, 16]);
    expect(threadCalibrationCandidates(22, 6)).toEqual([6, 8, 11, 14, 17, 22]);
  });

  it('refuses a value that is not a positive integer', () => {
    expect(() => threadCalibrationCandidates(0)).toThrow(TypeError);
    expect(() => threadCalibrationCandidates(2.5)).toThrow(TypeError);
    expect(() => threadCalibrationCandidates(10, 0)).toThrow(TypeError);
  });
});

describe('the calibrated arm of wllama-cpu-ladder', () => {
  it('is the last canonical arm when threadCalibration is asked for, with the candidates and no fixed count', () => {
    const arms = controlArms('wllama-cpu-ladder', { hardwareConcurrency: HC, deviceCoreThreads: 7, threadCalibration: true });
    expect(arms.map((a) => a.id)).toEqual([
      '3.5.1-memory64-half',
      '4.1.0-compat-half',
      '4.1.0-main-half',
      '4.1.0-main-all',
      '4.1.0-main-cores',
      THREAD_CALIBRATION_ARM,
    ]);
    expect(arms.at(-1)).toEqual({
      id: '4.1.0-main-cal',
      wllamaVersion: '4.1.0',
      wllamaBuild: 'main',
      threadRule: 'calibrated',
      threadCandidates: [3, 4, 5, 6, 7, 8, 10],
    });
    expect(controlArms('wllama-cpu-ladder', { hardwareConcurrency: HC }).map((a) => a.id)).not.toContain(THREAD_CALIBRATION_ARM);
  });

  it('the marker records the calibration it ran, exactly THREAD_CALIBRATION', () => {
    expect(THREAD_CALIBRATION).toEqual({ warmTokens: 8, probeTokens: 32, capFactor: 2 });
    const control = createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, threadCalibration: true, armRotation: 4 });
    expect(control.threadCalibration).toEqual(THREAD_CALIBRATION);
    expect(control.arms!.map((a) => a.id)).toEqual([THREAD_CALIBRATION_ARM, '3.5.1-memory64-half', '4.1.0-compat-half', '4.1.0-main-half', '4.1.0-main-all']);
    expect(controlArmsError(control)).toBeUndefined();
    expect(createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC })).not.toHaveProperty('threadCalibration');
  });

  it('controlArmsError() refuses a calibration other than THREAD_CALIBRATION, a calibrated arm without it, and other candidates', () => {
    const control = createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, threadCalibration: true });
    expect(controlArmsError({ ...control, threadCalibration: { ...THREAD_CALIBRATION, probeTokens: 16 } })).toMatch(/threadCalibration/);
    expect(controlArmsError({ ...control, threadCalibration: undefined })).toMatch(/arms/);
    const other = { ...control, arms: control.arms!.map((a) => (a.id === THREAD_CALIBRATION_ARM ? { ...a, threadCandidates: [3, 4, 5] } : a)) };
    expect(controlArmsError(other)).toMatch(/arms/);
    const plain = createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC });
    expect(controlArmsError({ ...plain, threadCalibration: { ...THREAD_CALIBRATION } })).toMatch(/arms/);
  });

  it('the other kinds take no thread calibration', () => {
    expect(() => controlArms('wllama-webgpu-idle', { hardwareConcurrency: HC, threadCalibration: true })).toThrow(/threadCalibration/);
    expect(() => controlArms('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['U'], threadCalibration: true })).toThrow(/threadCalibration/);
    expect(() => createHarnessControl('fixed-order', { threadCalibration: true })).toThrow(/threadCalibration/);
    const idle = createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC });
    expect(controlArmsError({ ...idle, threadCalibration: { ...THREAD_CALIBRATION } })).toMatch(/threadCalibration/);
    expect(controlArmsError({ ...createHarnessControl('fixed-order'), threadCalibration: { ...THREAD_CALIBRATION } })).toMatch(/threadCalibration/);
  });
});

// ─────────────────────────────────────────────────────────────
// calibrateThreads()
// ─────────────────────────────────────────────────────────────

describe('calibrateThreads()', () => {
  // 3 to 8 threads decode at 10, 9, 11, 12, 14 ms per token; 10 threads stall at 800 ms per token.
  const RATES = { 3: 10, 4: 9, 5: 11, 6: 12, 8: 14, 10: 800 };

  it('loads each candidate once in order, sends the warm tokens then the probe, and keeps the fastest decode', async () => {
    const rt = virtualRuntime(RATES);
    const record = await calibrateThreads({ candidates: [3, 4, 5, 6, 8, 10], load: rt.load, now: rt.now });
    expect(rt.loads).toEqual([3, 4, 5, 6, 8, 10]);
    expect(rt.disposed).toEqual([3, 4, 5, 6, 8, 10]);
    expect(rt.requests.map((r) => [r.threads, r.maxTokens])).toEqual([3, 4, 5, 6, 8, 10].flatMap((n) => [[n, 8], [n, 32]]));
    expect(rt.requests.every((r) => r.prompt === THREAD_CALIBRATION_PROMPT && r.temperature === 0)).toBe(true);
    expect(record.chosen).toBe(4);
    const four = record.candidates[1];
    expect(four).toEqual({ threads: 4, warmMs: 300 + 40 + 8 * 9, probeMs: 40 + 32 * 9, tokens: 32, tokPerS: 31 / ((31 * 9) / 1000), capped: false });
    expect(four.tokPerS).toBeCloseTo(1000 / 9, 9);
    expect(threadCalibrationError(record, { id: THREAD_CALIBRATION_ARM, threadRule: 'calibrated', threadCandidates: [3, 4, 5, 6, 8, 10] })).toBeUndefined();
  });

  it('stops a probe once it runs past twice the shortest completed probe, and never chooses it', async () => {
    const rt = virtualRuntime(RATES);
    const record = await calibrateThreads({ candidates: [3, 4, 5, 6, 8, 10], load: rt.load, now: rt.now });
    const slow = record.candidates.at(-1)!;
    const shortest = Math.min(...record.candidates.slice(0, 5).map((c) => c.probeMs));
    expect(shortest).toBe(40 + 32 * 9);
    expect(slow.capped).toBe(true);
    expect(slow.probeMs).toBeGreaterThan(2 * shortest);
    // The first chunk past the cap: 40 + n * 800 > 2 * 328 at n = 1.
    expect(slow.tokens).toBe(1);
    expect(slow.tokPerS).toBeNull();
    const probe = rt.requests.at(-1)!;
    expect(probe.yielded).toBe(1);
    expect(probe.closedAborted).toBe(true);
    expect(record.calibrationMs).toBeGreaterThanOrEqual(record.candidates.reduce((s, c) => s + c.warmMs + c.probeMs, 0));
  });

  it('never caps the first candidate, which has no completed probe to compare with', async () => {
    const rt = virtualRuntime({ 3: 800, 4: 9 });
    const record = await calibrateThreads({ candidates: [3, 4], load: rt.load, now: rt.now });
    expect(record.candidates[0]).toMatchObject({ threads: 3, capped: false, tokens: 32 });
    expect(record.chosen).toBe(4);
  });

  it('records a candidate whose load fails with its error and goes on', async () => {
    const rt = virtualRuntime(RATES, 5);
    const record = await calibrateThreads({ candidates: [3, 4, 5, 6], load: rt.load, now: rt.now });
    expect(record.candidates[2]).toEqual({ threads: 5, warmMs: 0, probeMs: 0, tokens: 0, tokPerS: null, capped: false, error: 'load failed at 5 threads' });
    expect(record.chosen).toBe(4);
    expect(rt.disposed).toEqual([3, 4, 6]);
  });

  it('throws when no candidate completed its probe', async () => {
    const rt = virtualRuntime({}, 3);
    await expect(calibrateThreads({ candidates: [3], load: rt.load, now: rt.now })).rejects.toThrow(/no candidate completed its probe \(3: load failed at 3 threads\)/);
    await expect(calibrateThreads({ candidates: [], load: rt.load, now: rt.now })).rejects.toThrow(TypeError);
  });

  it("stops on the caller's abort and disposes the model it had loaded", async () => {
    const rt = virtualRuntime(RATES);
    const controller = new AbortController();
    const promise = calibrateThreads({
      candidates: [3, 4, 5],
      load: rt.load,
      now: rt.now,
      abortSignal: controller.signal,
      onActivity: () => {
        if (rt.loads.length === 2) controller.abort();
      },
    });
    await expect(promise).rejects.toThrow(/abort/i);
    expect(rt.loads).toEqual([3, 4]);
    expect(rt.disposed).toEqual([3, 4]);
  });

  it('calls onActivity on every chunk, so a load watchdog stays quiet', async () => {
    const rt = virtualRuntime({ 3: 10 });
    let calls = 0;
    await calibrateThreads({ candidates: [3], load: rt.load, now: rt.now, onActivity: () => calls++ });
    expect(calls).toBeGreaterThanOrEqual(8 + 32);
  });
});

describe('threadCalibrationError()', () => {
  const arm: HarnessControlArm = { id: THREAD_CALIBRATION_ARM, wllamaVersion: '4.1.0', wllamaBuild: 'main', threadRule: 'calibrated', threadCandidates: [3, 4, 5, 6, 8, 10] };
  const measured = async () => {
    const rt = virtualRuntime({ 3: 10, 4: 9, 5: 11, 6: 12, 8: 14, 10: 800 });
    return calibrateThreads({ candidates: arm.threadCandidates!, load: rt.load, now: rt.now });
  };

  it('accepts what calibrateThreads measured', async () => {
    expect(threadCalibrationError(await measured(), arm)).toBeUndefined();
  });

  it.each([
    ['a missing record', () => undefined, /required/],
    ['another candidate order', (r: ThreadCalibrationRecord) => ({ ...r, candidates: [r.candidates[1], r.candidates[0], ...r.candidates.slice(2)] }), /threads must be 3/],
    ['a candidate left out', (r: ThreadCalibrationRecord) => ({ ...r, candidates: r.candidates.slice(1) }), /one probe per candidate/],
    ['a chosen count that is not the fastest', (r: ThreadCalibrationRecord) => ({ ...r, chosen: 3 }), /chosen must be 4/],
    ['the capped candidate chosen', (r: ThreadCalibrationRecord) => ({ ...r, chosen: 10 }), /chosen must be 4/],
    ['a rate on a probe below 2 tokens', (r: ThreadCalibrationRecord) => ({ ...r, candidates: r.candidates.map((c) => (c.threads === 10 ? { ...c, tokPerS: 1.2 } : c)) }), /tokPerS must be null/],
    ['an uncapped probe past the cap', (r: ThreadCalibrationRecord) => ({ ...r, candidates: r.candidates.map((c) => (c.threads === 10 ? { ...c, capped: false } : c)) }), /not capped/],
    ['a capped probe within the cap', (r: ThreadCalibrationRecord) => ({ ...r, candidates: r.candidates.map((c) => (c.threads === 10 ? { ...c, probeMs: 100 } : c)) }), /capped before/],
    ['a capped first probe', (r: ThreadCalibrationRecord) => ({ ...r, candidates: r.candidates.map((c) => (c.threads === 3 ? { ...c, capped: true } : c)) }), /no probe completed before it/],
    ['more tokens than the probe asks for', (r: ThreadCalibrationRecord) => ({ ...r, candidates: r.candidates.map((c) => (c.threads === 3 ? { ...c, tokens: 33 } : c)) }), /tokens must be an integer from 0 to 32/],
    ['a calibration time shorter than its candidates', (r: ThreadCalibrationRecord) => ({ ...r, calibrationMs: 10 }), /calibrationMs/],
  ] as const)('refuses %s', async (_name, mutate, pattern) => {
    expect(threadCalibrationError(mutate(await measured()), arm)).toMatch(pattern);
  });
});

// ─────────────────────────────────────────────────────────────
// The runner: calibration before the timed load
// ─────────────────────────────────────────────────────────────

/** The runtimeConfig a llama.cpp arm cell records after its engine loaded. */
function wllamaArmConfig(arm: HarnessControlArm, threads = arm.threads!): Record<string, string | number | boolean> {
  const major = Number(arm.wllamaVersion!.split('.')[0]);
  return {
    n_threads: threads,
    multithread: true,
    n_threads_used: threads,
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

const wllamaModel = (benchModelId: string): BenchModelRef => ({ ...MODEL_REF, runtimeId: 'wllama', benchModelId, providerModelId: `wllama/${benchModelId}` });

/** One adapter per arm: the calibrated arm calibrates in prepareLoad (taking 400 ms of real time) and loads at the chosen count. */
function ladderAdapters(control: HarnessControl, events: string[]) {
  const adapters = new Map<string, LLMRuntimeAdapter>();
  for (const arm of control.arms!) {
    const base = makeMockLLMAdapter({ chunkDelayMs: 1, chunkCount: 4 });
    const calibrations = new Map<string, ThreadCalibrationRecord>();
    adapters.set(arm.id, {
      ...base,
      runtimeVersion: arm.wllamaVersion!,
      ...(arm.threadRule === 'calibrated'
        ? {
            async prepareLoad(model: BenchModelRef, { onProgress }: { onProgress?: (p: { pct?: number }) => void }) {
              events.push(`prepare ${arm.id} ${model.benchModelId}`);
              const rt = virtualRuntime({ 3: 10, 4: 9, 5: 11, 6: 12, 8: 14, 10: 800 });
              const record = await calibrateThreads({ candidates: arm.threadCandidates!, load: rt.load, onActivity: () => onProgress?.({}) , now: rt.now });
              await new Promise((r) => setTimeout(r, 400));
              calibrations.set(model.providerModelId, { ...record, calibrationMs: record.calibrationMs + 400 });
            },
          }
        : {}),
      async load(model, options): Promise<LoadedLLM> {
        events.push(`load ${arm.id} ${model.benchModelId}`);
        const loaded = await base.load(model, options);
        const calibration = calibrations.get(model.providerModelId);
        if (arm.threadRule === 'calibrated' && !calibration) throw new Error('load before calibration');
        return {
          ...loaded,
          runtimeConfig: wllamaArmConfig(arm, calibration?.chosen ?? arm.threads),
          ...(calibration ? { threadCalibration: calibration } : {}),
        };
      },
    });
  }
  return adapters;
}

describe('runBenchmarkSuite() with the calibrated arm', () => {
  const control = createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, threadCalibration: true, armRotation: 2 });
  const planned = (): PlannedCell[] => control.arms!.flatMap((arm) => [wllamaModel('m1')].map((m) => ({ model: m, workload: LLM_WORKLOADS[0], arm: arm.id })));

  it('calibrates before the timed load, records the calibration on the cell, and runs at the chosen count', async () => {
    const events: string[] = [];
    const run = await runBenchmarkSuite({
      suite: 'custom',
      cells: planned(),
      policy: { ...TEST_POLICY, measureWarmReload: true },
      llmAdapters: new Map(),
      embedAdapters: new Map(),
      armAdapters: ladderAdapters(control, events),
      harness: { name: 'n', version: 'v', control },
      skipFingerprint: true,
    });
    expect(events.filter((e) => e.includes(THREAD_CALIBRATION_ARM))).toEqual([`prepare ${THREAD_CALIBRATION_ARM} m1`, `load ${THREAD_CALIBRATION_ARM} m1`, `load ${THREAD_CALIBRATION_ARM} m1`]);
    const cal = run.cells.filter((c) => c.arm === THREAD_CALIBRATION_ARM);
    expect(cal.map((c) => c.workloadId)).toEqual([LLM_WORKLOADS[0].id, 'warm-reload']);
    for (const cell of cal) {
      expect(cell.status).toBe('ok');
      expect(cell.threadCalibration!.chosen).toBe(4);
      expect(cell.runtimeConfig!.n_threads).toBe(4);
    }
    // Untimed: the 400 ms the calibration took are outside the timed load span.
    const timed = cal[0];
    expect(timed.load!.endT - timed.load!.startT).toBeLessThan(400);
    expect(timed.threadCalibration!.calibrationMs).toBeGreaterThanOrEqual(400);
    expect(cal[0].threadCalibration).not.toBe(cal[1].threadCalibration);
    for (const cell of run.cells.filter((c) => c.arm !== THREAD_CALIBRATION_ARM)) expect(cell).not.toHaveProperty('threadCalibration');
    expect(validateRunShape(run)).toEqual([]);
    // cells.csv carries the chosen count in n_threads; the run's arms in controlArms.
    const csv = runsToCellsCSV([run]).trim().split('\n');
    const header = csv[0].split(',');
    const row = csv.find((line) => line.includes(`@${THREAD_CALIBRATION_ARM}`) && !line.includes('warm-reload'))!.split(',');
    expect(row[header.indexOf('n_threads')]).toBe('4');
    expect(runsToRunsCSV([run])).toContain(THREAD_CALIBRATION_ARM);
  });

  it('records a calibration that found no usable count as the error of the arm, and runs the other arms', async () => {
    const adapters = ladderAdapters(control, []);
    const cal = adapters.get(THREAD_CALIBRATION_ARM)!;
    adapters.set(THREAD_CALIBRATION_ARM, {
      ...cal,
      async prepareLoad() {
        const rt = virtualRuntime({}, 3);
        await calibrateThreads({ candidates: [3], load: rt.load, now: rt.now });
      },
    });
    const run = await runBenchmarkSuite({
      suite: 'custom',
      cells: planned(),
      policy: { ...TEST_POLICY, maxAttempts: 1 },
      llmAdapters: new Map(),
      embedAdapters: new Map(),
      armAdapters: adapters,
      harness: { name: 'n', version: 'v', control },
      skipFingerprint: true,
    });
    const failed = run.cells.find((c) => c.arm === THREAD_CALIBRATION_ARM)!;
    expect(failed.status).toBe('error');
    expect(failed.error!.message).toMatch(/no candidate completed its probe/);
    expect(failed).not.toHaveProperty('threadCalibration');
    expect(run.cells.filter((c) => c.arm !== THREAD_CALIBRATION_ARM).every((c) => c.status === 'ok')).toBe(true);
    expect(validateRunShape(run)).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────
// Validator helpers
// ─────────────────────────────────────────────────────────────

function armRun(control: HarnessControl, cellFor: (arm: HarnessControlArm, base: BenchCellResult) => Partial<BenchCellResult>): BenchRunResult {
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
      };
      cells.push({ ...c, ...cellFor(arm, c) });
    }
  }
  return makeRun({ cells, harness: { name: 'n', version: 'v', control } });
}

describe('validateRunShape() on a ladder run with the calibrated arm', () => {
  const control = () => createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, deviceCoreThreads: 4, threadCalibration: true, armRotation: 1 });
  const record = async (candidates: number[]) => {
    const rt = virtualRuntime({ 3: 10, 4: 9, 5: 11, 6: 12, 8: 14, 10: 800 });
    return calibrateThreads({ candidates, load: rt.load, now: rt.now });
  };
  const run = async (mutate: (arm: HarnessControlArm, cell: Partial<BenchCellResult>) => void = () => {}) => {
    const c = control();
    const cal = await record(c.arms!.find((a) => a.id === THREAD_CALIBRATION_ARM)!.threadCandidates!);
    return armRun(c, (arm) => {
      const cell: Partial<BenchCellResult> = arm.threadRule === 'calibrated'
        ? { runtimeConfig: wllamaArmConfig(arm, cal.chosen), threadCalibration: cal }
        : { runtimeConfig: wllamaArmConfig(arm) };
      mutate(arm, cell);
      return cell;
    });
  };

  it('accepts a well-formed run', async () => {
    expect(validateRunShape(await run())).toEqual([]);
  });

  it('refuses a calibrated cell without its record, and a record on any other cell', async () => {
    expect(validateRunShape(await run((arm, cell) => arm.threadRule === 'calibrated' && delete cell.threadCalibration)).join('\n')).toMatch(/threadCalibration is required/);
    const stray = await run();
    stray.cells.find((c) => c.arm === '4.1.0-main-half')!.threadCalibration = stray.cells.find((c) => c.arm === THREAD_CALIBRATION_ARM)!.threadCalibration;
    expect(validateRunShape(stray).join('\n')).toMatch(/threadCalibration is set only on a cell of the calibrated arm/);
    const plain = makeRun();
    plain.cells[0].threadCalibration = await record([3, 4]);
    expect(validateRunShape(plain).join('\n')).toMatch(/threadCalibration is set only/);
  });

  it('refuses a calibrated cell that did not run at the chosen count', async () => {
    const r = await run((arm, cell) => {
      if (arm.threadRule === 'calibrated') cell.runtimeConfig = { ...cell.runtimeConfig!, n_threads: 5 };
    });
    expect(validateRunShape(r).join('\n')).toMatch(/n_threads is 5 but arm 4\.1\.0-main-cal runs 4/);
  });

  it('refuses a record measured over other candidates than the arm names', async () => {
    const other = await record([3, 4, 5]);
    expect(validateRunShape(await run((arm, cell) => arm.threadRule === 'calibrated' && (cell.threadCalibration = other))).join('\n')).toMatch(/one probe per candidate/);
  });

  it('leaves a calibrated cell that errored before its load without a record alone', async () => {
    const r = await run((arm, cell) => {
      if (arm.threadRule !== 'calibrated') return;
      delete cell.threadCalibration;
      delete cell.runtimeConfig;
      Object.assign(cell, { status: 'error', error: { name: 'Error', message: 'calibration failed' }, iterations: [] });
    });
    expect(validateRunShape(r)).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────
// wllama-webgpu-idle: queueProbe off
// ─────────────────────────────────────────────────────────────

describe('wllama-webgpu-idle with queueProbe off', () => {
  it('the marker records queueProbe "off"; no other value and no other kind', () => {
    const control = createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC, queueProbe: 'off' });
    expect(control.queueProbe).toBe('off');
    expect(controlArmsError(control)).toBeUndefined();
    expect(createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC })).not.toHaveProperty('queueProbe');
    expect(() => createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC, queueProbe: 'on' as 'off' })).toThrow(/queueProbe/);
    expect(() => createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, queueProbe: 'off' })).toThrow(/queueProbe/);
    expect(() => createHarnessControl('ort-wasm-binaries', { ortWasmBase: 'http://localhost:8790/', ortArms: ['U'], queueProbe: 'off' })).toThrow(/queueProbe/);
    expect(() => createHarnessControl('fixed-order', { queueProbe: 'off' })).toThrow(/queueProbe/);
    expect(controlArmsError({ ...control, queueProbe: 'on' })).toMatch(/queueProbe/);
    expect(controlArmsError({ ...createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC }), queueProbe: 'off' })).toMatch(/queueProbe/);
  });

  const run = (cellFor: (arm: HarnessControlArm) => Partial<BenchCellResult>) =>
    armRun(createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC, queueProbe: 'off' }), cellFor);

  it('accepts cells that record the page WebGPU only, with no profile', () => {
    expect(validateRunShape(run((arm) => ({ runtimeConfig: { ...wllamaArmConfig(arm), webgpu_page: true } })))).toEqual([]);
  });

  it('refuses a worker record or a webgpu-queue profile, which only the counter produces, and a cell without webgpu_page', () => {
    const worker = run((arm) => ({ runtimeConfig: { ...wllamaArmConfig(arm), webgpu_page: true, webgpu_worker: true, webgpu_worker_hidden: true } }));
    expect(validateRunShape(worker).join('\n')).toMatch(/webgpu_worker is not recorded/);
    const profiled = run((arm) => ({
      runtimeConfig: { ...wllamaArmConfig(arm), webgpu_page: true },
      profile: { kind: 'webgpu-queue', binEdgesMs: [...LLAMACPP_PROFILE_BIN_EDGES_MS], iterations: [{ chunks: 32, workDoneCalls: 40, resolveMs: summarizeGaps([0.4]) }] },
    }));
    expect(validateRunShape(profiled).join('\n')).toMatch(/queueProbe "off"/);
    expect(validateRunShape(run((arm) => ({ runtimeConfig: wllamaArmConfig(arm) }))).join('\n')).toMatch(/webgpu_page/);
  });

  it('with the counter on, a cell still needs the worker record', () => {
    const on = armRun(createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC }), (arm) => ({ runtimeConfig: { ...wllamaArmConfig(arm), webgpu_page: true } }));
    expect(validateRunShape(on).join('\n')).toMatch(/webgpu_worker must be a boolean/);
  });
});

// ─────────────────────────────────────────────────────────────
// ort-wasm-binaries: secondary models
// ─────────────────────────────────────────────────────────────

describe('the secondary models of ort-wasm-binaries', () => {
  const base = { ortWasmBase: 'http://localhost:8790/', ortArms: ['U', 'P', 'P0'] };
  const SHA = (c: string) => c.repeat(64);
  const ortConfig = (arm: HarnessControlArm) => ({
    device: 'wasm',
    dtype: 'q4',
    worker: true,
    numThreads: 4,
    ortWasmUrl: arm.wasmBase ? `${arm.wasmBase}ort-wasm-simd-threaded.asyncify.wasm` : 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.26.0-dev.20260410-5e55544225/dist/ort-wasm-simd-threaded.asyncify.wasm',
    ortWasmSha256: SHA(arm.id === 'stock' ? 'e' : 'd'),
  });
  const run = (control: HarnessControl, providerModelId: string) =>
    armRun(control, (arm, cell) => ({ runtimeConfig: ortConfig(arm), model: { ...cell.model, providerModelId } }));

  it('are SmolLM2 135M and Llama 3.2 1B, the onnx-community builds', () => {
    expect(ORT_WASM_SECONDARY_MODELS).toEqual({
      'smollm2-135m': 'onnx-community/SmolLM2-135M-Instruct-ONNX',
      'llama-3.2-1b': 'onnx-community/Llama-3.2-1B-Instruct-ONNX',
    });
  });

  it('the marker records the one secondary model of the execution', () => {
    const control = createHarnessControl('ort-wasm-binaries', { ...base, ortModel: 'llama-3.2-1b' });
    expect(control.ortModel).toBe('llama-3.2-1b');
    expect(controlArmsError(control)).toBeUndefined();
    expect(createHarnessControl('ort-wasm-binaries', base)).not.toHaveProperty('ortModel');
    expect(() => createHarnessControl('ort-wasm-binaries', { ...base, ortModel: 'gemma-4-e2b' })).toThrow(/ortModel/);
    expect(() => createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: HC, ortModel: 'smollm2-135m' })).toThrow(/ortModel/);
    expect(() => createHarnessControl('fixed-order', { ortModel: 'smollm2-135m' })).toThrow(/ortModel/);
    expect(controlArmsError({ ...control, ortModel: 'qwen3-0.6b' })).toMatch(/ortModel/);
    expect(controlArmsError({ ...createHarnessControl('wllama-webgpu-idle', { hardwareConcurrency: HC }), ortModel: 'smollm2-135m' })).toMatch(/ortModel/);
  });

  it('accepts a run of the named secondary model under every arm', () => {
    const control = createHarnessControl('ort-wasm-binaries', { ...base, ortModel: 'smollm2-135m', armRotation: 2 });
    expect(validateRunShape(run(control, 'onnx-community/SmolLM2-135M-Instruct-ONNX'))).toEqual([]);
  });

  it('refuses another model on a run that names a secondary model, and a secondary model on a run that names none', () => {
    const named = createHarnessControl('ort-wasm-binaries', { ...base, ortModel: 'smollm2-135m' });
    expect(validateRunShape(run(named, 'onnx-community/Qwen3-0.6B-ONNX')).join('\n')).toMatch(/runs onnx-community\/SmolLM2-135M-Instruct-ONNX, not onnx-community\/Qwen3-0\.6B-ONNX/);
    expect(validateRunShape(run(named, 'onnx-community/Llama-3.2-1B-Instruct-ONNX')).join('\n')).toMatch(/SmolLM2/);
    const none = createHarnessControl('ort-wasm-binaries', base);
    expect(validateRunShape(run(none, 'onnx-community/Llama-3.2-1B-Instruct-ONNX')).join('\n')).toMatch(/secondary model of ort-wasm-binaries/);
    expect(validateRunShape(run(none, 'onnx-community/Qwen3-0.6B-ONNX'))).toEqual([]);
  });

  it('the runner refuses a plan that does not match the marker before anything loads', async () => {
    const control = createHarnessControl('ort-wasm-binaries', { ...base, ortModel: 'llama-3.2-1b' });
    const adapters = new Map(control.arms!.map((arm) => [arm.id, makeMockLLMAdapter()] as const));
    const go = (providerModelId: string, c: HarnessControl = control) =>
      runBenchmarkSuite({
        suite: 'custom',
        cells: c.arms!.map((arm) => ({ model: { ...MODEL_REF, runtimeId: 'transformers-wasm', benchModelId: 'x', providerModelId }, workload: LLM_WORKLOADS[0], arm: arm.id })),
        policy: TEST_POLICY,
        llmAdapters: new Map(),
        embedAdapters: new Map(),
        armAdapters: adapters as unknown as Map<string, LLMRuntimeAdapter>,
        harness: { name: 'n', version: 'v', control: c },
        skipFingerprint: true,
      });
    await expect(go('onnx-community/Qwen3-0.6B-ONNX')).rejects.toThrow(/plans onnx-community\/Llama-3\.2-1B-Instruct-ONNX only/);
    await expect(go('onnx-community/SmolLM2-135M-Instruct-ONNX', createHarnessControl('ort-wasm-binaries', base))).rejects.toThrow(/secondary model/);
    for (const a of adapters.values()) expect(a.loadCalls).toBe(0);
  });
});
