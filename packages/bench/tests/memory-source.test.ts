/**
 * Memory provenance through the public runners: when the UA-specific
 * measurement (`performance.measureUserAgentSpecificMemory()`) times out or
 * fails, the sampler falls back to the legacy JS heap
 * (`performance.memory.usedJSHeapSize`, which leaves WebAssembly memory out).
 * Every recorded value must name the API that produced it, and the cell's
 * `memory.api` must never call a legacy-heap value `uaSpecific`.
 *
 * The browser memory APIs are the boundary stubbed here (jsdom has neither);
 * the runners, the sampler and the validator run unmodified.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createHarnessControl,
  runBenchmarkSuite,
  runTaskSession,
  sampleMemory,
  sampleMemoryBytes,
  sha256HexSync,
  validateRunShape,
  validateSubmission,
  verifyRunDigest,
  type BenchModelRef,
  type HarnessInfo,
  type LoadedTaskSystem,
  type TaskItem,
  type TaskPlannedCell,
  type TaskSystemAdapter,
} from '../src/index.js';
import { LLM_WORKLOADS, RUN_POLICIES } from '../src/protocol.js';
import { MODEL_REF, makeMockLLMAdapter } from './helpers.js';
import { tasksRecord } from './fixtures/task-runs.js';

/** What the UA-specific measurement does on each successive call. */
type UaBehaviour = 'resolve' | 'hang' | 'reject';

const UA_BYTES = 523_000_000;
const LEGACY_BYTES = 12_000_000;

let uaPlan: UaBehaviour[] = [];
let uaCalls = 0;

function installMemoryApis(plan: UaBehaviour[]): void {
  uaPlan = plan;
  uaCalls = 0;
  const perf = globalThis.performance as unknown as Record<string, unknown>;
  perf.measureUserAgentSpecificMemory = () => {
    const behaviour = uaPlan[Math.min(uaCalls, uaPlan.length - 1)];
    uaCalls++;
    if (behaviour === 'resolve') return Promise.resolve({ bytes: UA_BYTES, breakdown: [] });
    if (behaviour === 'reject') return Promise.reject(new DOMException('measurement failed', 'SecurityError'));
    return new Promise(() => undefined);
  };
  perf.memory = { usedJSHeapSize: LEGACY_BYTES, jsHeapSizeLimit: 4_294_705_152 };
  Object.defineProperty(globalThis, 'crossOriginIsolated', { value: true, configurable: true, writable: true });
}

function removeMemoryApis(): void {
  const perf = globalThis.performance as unknown as Record<string, unknown>;
  delete perf.measureUserAgentSpecificMemory;
  delete perf.memory;
  delete (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
}

beforeEach(() => removeMemoryApis());
afterEach(() => removeMemoryApis());

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function items(n: number): TaskItem[] {
  return Array.from({ length: n }, (_, i) => {
    const text = `Article ${i} text for the session.`;
    return { id: `cnn/${i}`, text, sha256: sha256HexSync(text) };
  });
}

function taskModel(runtimeId: BenchModelRef['runtimeId'], systemId: string): BenchModelRef {
  return { benchModelId: systemId, runtimeId, providerModelId: systemId, displayName: systemId, task: 'task' };
}

function taskSystem(opts: { failLoad?: boolean } = {}): TaskSystemAdapter {
  return {
    async load() {
      await wait(2);
      if (opts.failLoad) throw Object.assign(new Error('create failed'), { name: 'NotSupportedError' });
      const loaded: LoadedTaskSystem = {
        api: 'fallback',
        resolvedBackend: 'wasm',
        async runItem(item) {
          await wait(2);
          return { mode: 'none', text: `Short summary of ${item.id}` };
        },
        async dispose() {},
      };
      return loaded;
    },
  };
}

async function runTasks(opts: { failSecondLoad?: boolean; fingerprint?: boolean } = {}) {
  const tasks = tasksRecord({ itemList: { id: 'summarize-cnndm-pilot', count: 2, sha256: 'd'.repeat(64) }, subset: 'pilot', phase: 'pilot' });
  const harness: HarnessInfo = { name: '@localmode/bench', version: '0.11.2', control: createHarnessControl('chrome-ai-tasks', { tasks }) };
  const cells: TaskPlannedCell[] = [
    { model: taskModel('transformers-wasm', 'distilbart-cnn-6-6@q8'), workloadId: 'summarize-cnndm-pilot', items: items(2) },
    { model: taskModel('chrome-ai', 'chrome-summarizer'), workloadId: 'summarize-cnndm-pilot', items: items(2) },
  ];
  const adapters = new Map<string, TaskSystemAdapter>([
    ['chrome-ai/chrome-summarizer', taskSystem({ failLoad: opts.failSecondLoad })],
    ['transformers-wasm/distilbart-cnn-6-6@q8', taskSystem()],
  ]);
  return runTaskSession({ harness, cells, adapters, skipFingerprint: !opts.fingerprint, memorySampleTimeoutMs: 40, pressureGateMs: 5 });
}

describe('sampleMemory()', () => {
  it('names the UA-specific API when the measurement resolves', async () => {
    installMemoryApis(['resolve']);
    expect(await sampleMemory(40)).toEqual({ bytes: UA_BYTES, source: 'uaSpecific' });
  });

  it('names the legacy heap when the UA-specific measurement times out', async () => {
    installMemoryApis(['hang']);
    expect(await sampleMemory(40)).toEqual({ bytes: LEGACY_BYTES, source: 'legacyHeap' });
  });

  it('names the legacy heap when the UA-specific measurement fails', async () => {
    installMemoryApis(['reject']);
    expect(await sampleMemory(40)).toEqual({ bytes: LEGACY_BYTES, source: 'legacyHeap' });
    expect(await sampleMemoryBytes(40)).toBe(LEGACY_BYTES);
  });

  it('returns null when no memory API exists', async () => {
    expect(await sampleMemory(40)).toBeNull();
    expect(await sampleMemoryBytes(40)).toBeNull();
  });
});

describe('runTaskSession() memory provenance', () => {
  it('labels every sample with the API that produced it when the UA-specific measurement times out after the baseline', async () => {
    installMemoryApis(['resolve', 'hang']);
    const run = await runTasks({ fingerprint: true });
    for (const cell of run.cells) {
      expect(cell.status).toBe('ok');
      expect(cell.memory).toEqual({
        api: 'mixed',
        baseline: UA_BYTES,
        postLoad: LEGACY_BYTES,
        postRun: LEGACY_BYTES,
        sources: { baseline: 'uaSpecific', postLoad: 'legacyHeap', postRun: 'legacyHeap' },
      });
    }
    expect(await verifyRunDigest(run)).toBe(true);
    const report = validateSubmission(run);
    expect(report.shapeErrors).toEqual([]);
    expect(report.flags).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('never labels a cell uaSpecific when every sample came from the legacy heap', async () => {
    installMemoryApis(['hang']);
    const run = await runTasks({ failSecondLoad: true });
    const ok = run.cells.find((c) => c.status === 'ok')!;
    const failed = run.cells.find((c) => c.status === 'error')!;
    expect(failed.cellId).toBe('chrome-ai/chrome-summarizer/summarize-cnndm-pilot');
    expect(ok.memory).toEqual({
      api: 'legacyHeap',
      baseline: LEGACY_BYTES,
      postLoad: LEGACY_BYTES,
      postRun: LEGACY_BYTES,
      sources: { baseline: 'legacyHeap', postLoad: 'legacyHeap', postRun: 'legacyHeap' },
    });
    expect(failed.memory).toEqual({
      api: 'legacyHeap',
      baseline: LEGACY_BYTES,
      atError: LEGACY_BYTES,
      sources: { baseline: 'legacyHeap', atError: 'legacyHeap' },
    });
    expect(validateSubmission(run).shapeErrors).toEqual([]);
  });

  it('labels a cell uaSpecific only when every sample came from the UA-specific measurement', async () => {
    installMemoryApis(['resolve']);
    const run = await runTasks();
    expect(run.cells[0].memory).toEqual({
      api: 'uaSpecific',
      baseline: UA_BYTES,
      postLoad: UA_BYTES,
      postRun: UA_BYTES,
      sources: { baseline: 'uaSpecific', postLoad: 'uaSpecific', postRun: 'uaSpecific' },
    });
  });
});

describe('runBenchmarkSuite() memory provenance', () => {
  const TEST_POLICY = { ...RUN_POLICIES.quick, cooldownMs: 5, pressureGate: false };
  const HARNESS = { name: '@localmode/bench', version: '0.1.0-test' };

  it('labels each sample with its true source when the UA-specific measurement fails after the baseline', async () => {
    installMemoryApis(['resolve', 'reject']);
    const adapter = makeMockLLMAdapter();
    const result = await runBenchmarkSuite({
      suite: 'custom',
      cells: [{ model: MODEL_REF, workload: LLM_WORKLOADS[0] }],
      policy: TEST_POLICY,
      llmAdapters: new Map([[adapter.runtimeId, adapter]]),
      embedAdapters: new Map(),
      harness: HARNESS,
      skipFingerprint: true,
    });
    const cell = result.cells[0];
    expect(cell.status).toBe('ok');
    expect(cell.memory).toEqual({
      api: 'mixed',
      baseline: UA_BYTES,
      postLoad: LEGACY_BYTES,
      postRun: LEGACY_BYTES,
      sources: { baseline: 'uaSpecific', postLoad: 'legacyHeap', postRun: 'legacyHeap' },
    });
    expect(validateRunShape(result)).toEqual([]);
  });

  it('labels an error cell legacyHeap when every sample fell back', async () => {
    installMemoryApis(['reject']);
    const failing = makeMockLLMAdapter({ failLoad: true });
    const result = await runBenchmarkSuite({
      suite: 'custom',
      cells: [{ model: MODEL_REF, workload: LLM_WORKLOADS[0] }],
      policy: TEST_POLICY,
      llmAdapters: new Map([[failing.runtimeId, failing]]),
      embedAdapters: new Map(),
      harness: HARNESS,
      skipFingerprint: true,
    });
    const cell = result.cells[0];
    expect(cell.status).toBe('error');
    expect(cell.memory).toEqual({
      api: 'legacyHeap',
      baseline: LEGACY_BYTES,
      atError: LEGACY_BYTES,
      sources: { baseline: 'legacyHeap', atError: 'legacyHeap' },
    });
  });
});
