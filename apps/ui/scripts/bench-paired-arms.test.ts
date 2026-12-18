/**
 * The paired-arm control kinds on /bench/run (`?control=wllama-cpu-ladder`,
 * `?control=wllama-webgpu-idle`, `?control=ort-wasm-binaries`): the arm
 * parameters of the query and their refusals, the control record the page
 * builds (arms, rotation per execution of a series), the cells it plans, the
 * adapters per arm, and the WebGPU queue probe the idle kind runs in wllama's
 * worker. The engines themselves run in the real-Chrome verification.
 */
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { controlArms, createHarnessControl, LLM_WORKLOADS, QUALITY_WORKLOADS, type HarnessControl } from '@localmode/bench';
import {
  CONTROL_STUDY_REFUSAL,
  controlBannerText,
  controlHarness,
  mayUpload,
  parseArmRequest,
  parseControlRequest,
  planArmCells,
  plannedCellId,
  type PlannedLane,
} from '../src/lib/bench/control';
import { makeRun } from '../../../packages/bench/tests/helpers';
import { createWebGpuQueueProbe, queueIterationProfile, WORKER_QUEUE_SOURCE } from '../src/lib/bench/webgpu-queue';
import { BENCH_MODELS, SUITE_MODELS } from '../src/lib/bench/catalog';
import { createArmAdapters } from '../src/lib/bench/adapters';

const lanesOf = (suite: keyof typeof SUITE_MODELS, unavailable: Record<string, string> = {}): PlannedLane[] =>
  BENCH_MODELS.filter((m) => SUITE_MODELS[suite].includes(m.benchModelId)).map((model) => ({
    model,
    available: unavailable[model.runtimeId] === undefined,
    ...(unavailable[model.runtimeId] !== undefined ? { reason: unavailable[model.runtimeId] } : {}),
  }));

describe('parseArmRequest()', () => {
  it('reads coreThreads and armOffset on the CPU ladder', () => {
    expect(parseArmRequest('?control=wllama-cpu-ladder', 'wllama-cpu-ladder')).toEqual({ status: 'ok', options: {}, armOffset: 0 });
    expect(parseArmRequest('?control=wllama-cpu-ladder&coreThreads=4&armOffset=3', 'wllama-cpu-ladder')).toEqual({
      status: 'ok',
      options: { deviceCoreThreads: 4 },
      armOffset: 3,
    });
  });

  it('needs ortBase and ortArms on the ONNX Runtime binary swap', () => {
    expect(parseArmRequest('?control=ort-wasm-binaries&ortBase=http://127.0.0.1:8123/&ortArms=U,P,P0', 'ort-wasm-binaries')).toEqual({
      status: 'ok',
      options: { ortWasmBase: 'http://127.0.0.1:8123/', ortArms: ['U', 'P', 'P0'] },
      armOffset: 0,
    });
    for (const q of ['?control=ort-wasm-binaries', '?ortBase=http://127.0.0.1:8123/', '?ortArms=U']) {
      const r = parseArmRequest(q, 'ort-wasm-binaries');
      expect(r.status).toBe('refused');
      if (r.status === 'refused') expect(r.message).toMatch(/needs ortBase=.*and ortArms=/);
    }
  });

  it('refuses a parameter on a kind it does not belong to, and malformed values', () => {
    const refused = (q: string, kind: Parameters<typeof parseArmRequest>[1]) => {
      const r = parseArmRequest(q, kind);
      return r.status === 'refused' ? r.message : null;
    };
    expect(refused('?coreThreads=4', 'wllama-webgpu-idle')).toMatch(/coreThreads parameter belongs to control=wllama-cpu-ladder, not to control=wllama-webgpu-idle/);
    expect(refused('?coreThreads=4', null)).toMatch(/not to a protocol run/);
    expect(refused('?armOffset=1', 'order-reversed')).toMatch(/armOffset parameter belongs to a paired-arm control run/);
    expect(refused('?ortBase=http://x/&ortArms=U', 'wllama-cpu-ladder')).toMatch(/ortBase parameter belongs to control=ort-wasm-binaries/);
    expect(refused('?armOffset=-1', 'wllama-webgpu-idle')).toMatch(/armOffset must be a non-negative integer/);
    expect(refused('?coreThreads=0', 'wllama-cpu-ladder')).toMatch(/coreThreads must be a positive integer/);
    expect(refused('?coreThreads=four', 'wllama-cpu-ladder')).toMatch(/coreThreads must be a positive integer/);
    expect(parseArmRequest('?tier=quick', null)).toEqual({ status: 'ok', options: {}, armOffset: 0 });
  });

  it('the control parameter accepts the three kinds; a study link is refused; a run is never uploaded', () => {
    for (const kind of ['wllama-cpu-ladder', 'wllama-webgpu-idle', 'ort-wasm-binaries'] as const) {
      expect(parseControlRequest(`?control=${kind}`)).toEqual({ status: 'control', kind });
      expect(parseControlRequest(`?PROLIFIC_PID=abc&cc=CODE1234&control=${kind}`)).toEqual({ status: 'refused', message: CONTROL_STUDY_REFUSAL });
      const control = controlHarness(kind, 8, undefined, kind === 'ort-wasm-binaries' ? { options: { ortWasmBase: 'http://127.0.0.1:8123/', ortArms: ['U'] } } : undefined);
      expect(mayUpload(makeRun({ harness: { name: 'n', version: 'v', control } }))).toBe(false);
    }
    expect(controlBannerText('wllama-cpu-ladder')).toBe(
      'Control run: llama.cpp CPU lane on a ladder of wllama releases, builds and thread counts; not published to the leaderboard',
    );
    expect(controlBannerText('wllama-webgpu-idle')).toBe(
      'Control run: llama.cpp CPU lane on wllama 3.5.1, 3.6.0 and 4.1.0 with WebGPU queue counts; not published to the leaderboard',
    );
    expect(controlBannerText('ort-wasm-binaries')).toBe('Control run: Transformers.js WASM lane on swapped ONNX Runtime binaries; not published to the leaderboard');
  });
});

describe('controlHarness() on the paired-arm kinds', () => {
  it('the CPU ladder: threads from the half rule of this browser, every logical processor and the given core count, rotated by the series index', () => {
    const first = controlHarness('wllama-cpu-ladder', 10, undefined, { options: { deviceCoreThreads: 4 }, seriesIndex: 1 });
    expect(first).toEqual(createHarnessControl('wllama-cpu-ladder', { hardwareConcurrency: 10, deviceCoreThreads: 4, armRotation: 0 }));
    expect(first.arms?.map((a) => [a.id, a.threads, a.threadRule])).toEqual([
      ['3.5.1-memory64-half', 5, 'half'],
      ['4.1.0-compat-half', 5, 'half'],
      ['4.1.0-main-half', 5, 'half'],
      ['4.1.0-main-all', 10, 'all-logical'],
      ['4.1.0-main-cores', 4, 'device-cores'],
    ]);
    expect(first.modelCache).toBe('shared-opfs');
    const third = controlHarness('wllama-cpu-ladder', 10, undefined, { options: { deviceCoreThreads: 4 }, seriesIndex: 3 });
    expect(third.armRotation).toBe(2);
    expect(third.arms?.map((a) => a.id)).toEqual(['4.1.0-main-half', '4.1.0-main-all', '4.1.0-main-cores', '3.5.1-memory64-half', '4.1.0-compat-half']);
    // The offset shifts the series' starting arm; the sixth execution wraps to the first rotation.
    expect(controlHarness('wllama-cpu-ladder', 10, undefined, { options: { deviceCoreThreads: 4 }, seriesIndex: 6 }).armRotation).toBe(0);
    expect(controlHarness('wllama-cpu-ladder', 10, undefined, { options: { deviceCoreThreads: 4 }, armOffset: 1, seriesIndex: 1 }).armRotation).toBe(1);
    // A run outside a series is its first execution.
    expect(controlHarness('wllama-cpu-ladder', 10).armRotation).toBe(0);
    expect(controlHarness('wllama-cpu-ladder', 10).arms).toHaveLength(4);
  });

  it('the half rule keeps at least two threads', () => {
    expect(controlHarness('wllama-webgpu-idle', 2).arms?.map((a) => a.threads)).toEqual([2, 2, 2]);
    expect(controlHarness('wllama-webgpu-idle', 3).arms?.map((a) => a.threads)).toEqual([2, 2, 2]);
  });

  it('the ONNX Runtime binary swap: the stock binary and one arm per id under the base', () => {
    const c = controlHarness('ort-wasm-binaries', 10, undefined, {
      options: { ortWasmBase: 'http://127.0.0.1:8123/', ortArms: ['U', 'P', 'P0'] },
      seriesIndex: 2,
    });
    expect(c).toEqual(createHarnessControl('ort-wasm-binaries', { ortWasmBase: 'http://127.0.0.1:8123/', ortArms: ['U', 'P', 'P0'], armRotation: 1 }));
    expect(c.arms?.map((a) => [a.id, a.wasmBase])).toEqual([
      ['U', 'http://127.0.0.1:8123/U/'],
      ['P', 'http://127.0.0.1:8123/P/'],
      ['P0', 'http://127.0.0.1:8123/P0/'],
      ['stock', null],
    ]);
  });
});

describe('planArmCells()', () => {
  it('plans the lane model under every arm in the marker order, the generation workloads then the fidelity workload', () => {
    const control = controlHarness('wllama-webgpu-idle', 8, undefined, { options: {}, seriesIndex: 2 });
    const cells = planArmCells(control, lanesOf('quick'), 'quick', false);
    expect(cells.map(plannedCellId)).toEqual([
      'wllama/smollm2-135m/chat-pp128-tg128@3.6.0-memory64-half',
      'wllama/smollm2-135m/chat-pp128-tg128@4.1.0-main-half',
      'wllama/smollm2-135m/chat-pp128-tg128@3.5.1-memory64-half',
    ]);
    expect(LLM_WORKLOADS[0].id).toBe('chat-pp128-tg128');
    const withQuality = planArmCells(control, lanesOf('standard'), 'standard', true);
    const perArm = [...LLM_WORKLOADS.map((w) => w.id), QUALITY_WORKLOADS[0].id];
    // smollm2-135m and qwen3-0.6b both have a llama.cpp CPU lane in the standard suite.
    expect(withQuality.map(plannedCellId)).toEqual(
      ['smollm2-135m', 'qwen3-0.6b'].flatMap((m) => control.arms!.flatMap((a) => perArm.map((w) => `wllama/${m}/${w}@${a.id}`))),
    );
  });

  it('always runs the fidelity workload on the ONNX Runtime binary swap, and plans nothing without the lane', () => {
    const control = controlHarness('ort-wasm-binaries', 8, undefined, { options: { ortWasmBase: 'http://127.0.0.1:8123/', ortArms: ['U'] } });
    expect(planArmCells(control, lanesOf('quick'), 'quick', false)).toEqual([]);
    const cells = planArmCells(control, lanesOf('standard'), 'standard', false);
    expect(cells.map(plannedCellId)).toEqual(
      ['stock', 'U'].flatMap((a) => [...LLM_WORKLOADS.map((w) => w.id), 'quality-mmlu-25'].map((w) => `transformers-wasm/qwen3-0.6b/${w}@${a}`)),
    );
  });

  it('a lane this device cannot run is planned with its reason, so the run records it as skipped', () => {
    const control = controlHarness('wllama-cpu-ladder', 8);
    const cells = planArmCells(control, lanesOf('quick', { wllama: 'no WebAssembly' }), 'quick', false);
    expect(cells).toHaveLength(4);
    expect(cells.every((c) => c.skipReason === 'runtime unavailable: no WebAssembly')).toBe(true);
  });

  it('a protocol or other control run plans no arm cells, and a cell id without an arm has no suffix', () => {
    expect(planArmCells(createHarnessControl('order-reversed'), lanesOf('quick'), 'quick', false)).toEqual([]);
    const lane = lanesOf('quick')[0];
    expect(plannedCellId({ model: lane.model, workload: LLM_WORKLOADS[0] })).toBe(`${lane.model.runtimeId}/${lane.model.benchModelId}/chat-pp128-tg128`);
  });
});

describe('createArmAdapters()', () => {
  it('one adapter per arm, on the arm lane and the arm release', () => {
    const ladder = controlHarness('wllama-cpu-ladder', 8, undefined, { options: { deviceCoreThreads: 4 } });
    const adapters = createArmAdapters(ladder);
    expect([...adapters.keys()]).toEqual(ladder.arms!.map((a) => a.id));
    expect([...adapters.values()].map((a) => [a.runtimeId, a.runtimeVersion])).toEqual([
      ['wllama', '3.5.1'],
      ['wllama', '4.1.0'],
      ['wllama', '4.1.0'],
      ['wllama', '4.1.0'],
      ['wllama', '4.1.0'],
    ]);
    const ort = createArmAdapters(controlHarness('ort-wasm-binaries', 8, undefined, { options: { ortWasmBase: 'http://127.0.0.1:8123/', ortArms: ['U'] } }));
    expect([...ort.keys()]).toEqual(['stock', 'U']);
    expect([...ort.values()].every((a) => a.runtimeId === 'transformers-wasm')).toBe(true);
    expect(createArmAdapters(createHarnessControl('fixed-order')).size).toBe(0);
    expect(createArmAdapters(undefined).size).toBe(0);
  });

  it('the arm list the adapters follow is the marker list', () => {
    const control: HarnessControl = controlHarness('wllama-webgpu-idle', 8);
    expect(control.arms).toEqual(controlArms('wllama-webgpu-idle', { hardwareConcurrency: 8 }));
    expect(control.hardwareConcurrency).toBe(8);
  });
});

describe('the WebGPU queue module', () => {
  /** A worker global with a WebGPU queue whose onSubmittedWorkDone settles when the test says. */
  function workerSandbox(hasGpu: boolean) {
    let clock = 0;
    const posted: unknown[] = [];
    const pending: Array<() => void> = [];
    class GPUQueue {
      onSubmittedWorkDone(): Promise<void> {
        return new Promise<void>((resolve) => pending.push(resolve));
      }
    }
    const gpu = hasGpu ? { requestAdapter: async () => ({}) } : undefined;
    class WorkerNavigator {}
    Object.defineProperty(WorkerNavigator.prototype, 'gpu', { configurable: true, get: () => gpu });
    const sandbox = {
      performance: { now: () => clock },
      navigator: new WorkerNavigator(),
      WorkerNavigator,
      GPUQueue,
      postMessage: (data: unknown) => posted.push(data),
      Promise,
    };
    const context = createContext(sandbox);
    runInContext(WORKER_QUEUE_SOURCE, context);
    return {
      posted,
      queue: new GPUQueue(),
      setClock: (t: number) => (clock = t),
      settleAll: async () => {
        for (const r of pending.splice(0)) r();
        await new Promise((r) => setTimeout(r, 0));
      },
      post: runInContext('postMessage', context) as (d: unknown) => void,
      // wllama 3.6 and later, when n_gpu_layers is 0, put this before their worker code.
      hide: () => runInContext('Object.defineProperty(WorkerNavigator.prototype,"gpu",{get:()=>({requestAdapter:async()=>null})})', context),
    };
  }

  it('counts onSubmittedWorkDone calls and their call-to-settle time, and reports them with each reply that has a callbackId', async () => {
    const w = workerSandbox(true);
    w.setClock(10);
    void w.queue.onSubmittedWorkDone();
    w.setClock(12);
    void w.queue.onSubmittedWorkDone();
    w.setClock(14.5);
    await w.settleAll();
    w.post({ callbackId: 3, result: 1 });
    w.post({ verb: 'console.log', args: ['x'] });
    expect(w.posted[0]).toEqual({ callbackId: 3, result: 1, __lmq: { calls: 2, settled: [4.5, 2.5], gpu: true, hidden: false } });
    expect(w.posted[1]).toEqual({ verb: 'console.log', args: ['x'] });
    // Latencies are reported once; the count stays cumulative.
    w.post({ callbackId: 4 });
    expect(w.posted[2]).toMatchObject({ __lmq: { calls: 2, settled: [] } });
  });

  it('sees wllama hide navigator.gpu after the probe read it', () => {
    const w = workerSandbox(true);
    w.hide();
    w.post({ callbackId: 1 });
    expect(w.posted[0]).toMatchObject({ __lmq: { calls: 0, gpu: true, hidden: true } });
    const none = workerSandbox(false);
    none.post({ callbackId: 1 });
    expect(none.posted[0]).toMatchObject({ __lmq: { gpu: false, hidden: false } });
  });

  it('queueIterationProfile counts the calls of the request only, and their latencies', () => {
    const p = queueIterationProfile({
      callsBefore: 5,
      chunks: 3,
      replies: [
        { calls: 6, settled: [1.5], gpu: true, hidden: true },
        { calls: 8, settled: [0.5, 2.5], gpu: true, hidden: true },
      ],
    });
    expect(p.chunks).toBe(3);
    expect(p.workDoneCalls).toBe(3);
    expect(p.resolveMs.n).toBe(3);
    expect(p.resolveMs.max).toBe(2.5);
    expect(queueIterationProfile({ callsBefore: 0, chunks: 2, replies: [] })).toMatchObject({ chunks: 2, workDoneCalls: 0, resolveMs: { n: 0 } });
  });

  it('while armed, wraps a Blob-URL module worker in a module importing the probe first, and splits replies into requests', () => {
    const constructed: Array<{ url: string; options?: WorkerOptions }> = [];
    class RecordingWorker extends EventTarget {
      constructor(url: string | URL, options?: WorkerOptions) {
        super();
        constructed.push({ url: String(url), options });
      }
    }
    const g = globalThis as { Worker?: unknown };
    const previous = g.Worker;
    g.Worker = RecordingWorker;
    try {
      const probe = createWebGpuQueueProbe();
      probe.arm();
      const W = g.Worker as new (url: string, options?: WorkerOptions) => RecordingWorker;
      const worker = new W('blob:nodedata:wllama-worker', { type: 'module' });
      new W('https://example.com/other.js');
      probe.disarm();
      expect(g.Worker).toBe(RecordingWorker);
      expect(probe.attached).toBe(true);
      expect(constructed[0].url).toMatch(/^blob:/);
      expect(constructed[0].url).not.toBe('blob:nodedata:wllama-worker');
      expect(constructed[1].url).toBe('https://example.com/other.js');
      const reply = (calls: number, settled: number[]) =>
        worker.dispatchEvent(new MessageEvent('message', { data: { callbackId: 1, __lmq: { calls, settled, gpu: true, hidden: true } } }));
      expect(probe.worker).toBeNull();
      reply(4, [1, 1, 1, 1]); // the load, outside any request
      expect(probe.worker).toEqual({ gpu: true, hidden: true });
      probe.startRequest();
      probe.chunk();
      reply(6, [2, 3]);
      probe.chunk();
      const request = probe.endRequest();
      expect(request).toMatchObject({ callsBefore: 4, chunks: 2 });
      expect(queueIterationProfile(request!)).toMatchObject({ workDoneCalls: 2, resolveMs: { n: 2, max: 3 } });
      probe.startRequest();
      expect(probe.endRequest()).toMatchObject({ callsBefore: 6, replies: [] });
    } finally {
      g.Worker = previous;
    }
  });
});
