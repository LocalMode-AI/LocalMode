/**
 * Protocol localmode-bench/7: the llama.cpp lanes generate with the sampling
 * settings the workloads ask for (temperature 0 is greedy), and every other
 * lane measures as under v6. The rules introduced with v6 (the wllama version
 * record) stay in force; archived v5 and v6 runs still validate for analysis.
 */

import { describe, expect, it } from 'vitest';
import {
  BENCH_PROTOCOL_VERSION,
  LEADERBOARD_PROTOCOL_VERSIONS,
  LLM_WORKLOADS,
  RUN_POLICIES,
  WLLAMA_VERSION_RECORD_PROTOCOL,
  runBenchmarkSuite,
  validateRunShape,
  validateSubmission,
  wllamaVersionError,
  type BenchCellResult,
  type BenchRunResult,
} from '../src/index.js';
import { MODEL_REF, makeMockLLMAdapter, makeRun } from './helpers.js';

const V4 = { wllamaVersion: '4.1.0', libllamaVersion: 'b13358-08c00f2' };

function cellWith(runtimeConfig: Record<string, string | number | boolean>): BenchCellResult {
  return { ...makeRun().cells[0], runtimeConfig } as BenchCellResult;
}

function runOf(protocol: string, cells: BenchCellResult[]): BenchRunResult {
  return { ...makeRun({ cells }), protocol } as BenchRunResult;
}

describe('protocol localmode-bench/7', () => {
  it('is the current protocol, and the leaderboard pairs it with v5 (v6 has no runs)', () => {
    expect(BENCH_PROTOCOL_VERSION).toBe('localmode-bench/7');
    expect(LEADERBOARD_PROTOCOL_VERSIONS).toEqual(['localmode-bench/7', 'localmode-bench/5']);
  });

  it('the runner stamps every new run with v7, and such a run validates as a submission', async () => {
    const adapter = makeMockLLMAdapter();
    const result = await runBenchmarkSuite({
      suite: 'custom',
      cells: [{ model: MODEL_REF, workload: LLM_WORKLOADS[0] }],
      policy: { ...RUN_POLICIES.quick, cooldownMs: 5, pressureGate: false },
      llmAdapters: new Map([[adapter.runtimeId, adapter]]),
      embedAdapters: new Map(),
      harness: { name: '@localmode/bench', version: '0.13.0-test' },
      skipFingerprint: true,
    });
    expect(result.protocol).toBe('localmode-bench/7');
    expect(validateSubmission(result).shapeErrors).toEqual([]);
  });

  it('a submission must carry v7: a v6 or v5 run is refused, and validates for analysis with anyProtocol', () => {
    const v6 = runOf('localmode-bench/6', [cellWith({ wllamaBuild: 'main', ...V4 })]);
    const v5 = runOf('localmode-bench/5', [cellWith({ wllamaBuild: 'memory64', n_threads: 5 })]);
    expect(validateRunShape(v6)).toEqual(['protocol must be "localmode-bench/7"']);
    expect(validateRunShape(v5)).toEqual(['protocol must be "localmode-bench/7"']);
    expect(validateRunShape(v6, { anyProtocol: true })).toEqual([]);
    expect(validateRunShape(v5, { anyProtocol: true })).toEqual([]);
  });

  it('the wllama version record introduced with v6 stays required under v7', () => {
    expect(WLLAMA_VERSION_RECORD_PROTOCOL).toBe(6);
    expect(wllamaVersionError(cellWith({ wllamaBuild: 'main', ...V4 }), 'localmode-bench/7')).toBeUndefined();
    expect(wllamaVersionError(cellWith({ wllamaBuild: 'main', libllamaVersion: V4.libllamaVersion }), 'localmode-bench/7')).toBe(
      'runtimeConfig.wllamaVersion is missing on a llama.cpp cell of a localmode-bench/7 run',
    );
    expect(validateRunShape(runOf('localmode-bench/7', [cellWith({ wllamaBuild: 'main' })]))).toEqual([
      'cells[0]: runtimeConfig.wllamaVersion is missing on a llama.cpp cell of a localmode-bench/7 run',
    ]);
    // An archived v6 run is held to the same record when analysed.
    expect(validateRunShape(runOf('localmode-bench/6', [cellWith({ wllamaBuild: 'main' })]), { anyProtocol: true })).toEqual([
      'cells[0]: runtimeConfig.wllamaVersion is missing on a llama.cpp cell of a localmode-bench/6 run',
    ]);
  });

  it('a v7 run cannot record the wllama 3 build, as under v6', () => {
    expect(validateRunShape(runOf('localmode-bench/7', [cellWith({ wllamaBuild: 'memory64', ...V4 })]))).toEqual([
      'cells[0]: runtimeConfig.wllamaBuild is "memory64" but wllama 4.1.0 has no memory64 build (its default build is "main")',
    ]);
  });
});
