# @localmode/bench - design notes

The detailed reference behind the package [README](./README.md): metric
definitions, run policy and validity gates, what each cell records, the
protocol's version history, control runs, the publication rule, errata, the
analysis exports and their CSV columns. Deployment (the results repository,
environment variables, maintainer tools) is in [SETUP.md](./SETUP.md); the
release history is in [CHANGELOG.md](./CHANGELOG.md). The protocol as a
reader of results sees it is at https://localmode.ai/bench/methodology.

## Contents

- [Versions](#versions)
- [Protocol history](#protocol-history)
- [Metric definitions](#metric-definitions)
- [Run policy and validity gates](#run-policy-and-validity-gates)
- [Runtime configuration record](#runtime-configuration-record)
- [Model file pinning](#model-file-pinning)
- [Trace events](#trace-events)
- [Environment capture](#environment-capture)
- [Statistics](#statistics)
- [Quality-fidelity lane](#quality-fidelity-lane)
- [Control runs](#control-runs)
- [Server-side validation](#server-side-validation)
- [What a public run file may carry](#what-a-public-run-file-may-carry)
- [Results dataset](#results-dataset)
- [Errata](#errata)
- [Known limitation: the shared ONNX Runtime heap](#known-limitation-the-shared-onnx-runtime-heap)
- [Analysis tooling](#analysis-tooling)
- [CSV columns](#csv-columns)

## Versions

Protocol `localmode-bench/7` (`BENCH_PROTOCOL_VERSION`), result schema
version 3 (`BENCH_SCHEMA_VERSION`; `ACCEPTED_SCHEMA_VERSIONS` is 2 and 3),
plausibility rule set 2 (`PLAUSIBILITY_RULES_VERSION`). Archived runs stay
published under their version and are never re-scored; the public leaderboard
at localmode.ai shows the protocol versions in `LEADERBOARD_PROTOCOL_VERSIONS`
(the current one, v7, and v5, the previous one with runs; v6 received none)
in separate rows that never mix (`aggregateRuns()` groups by `run.protocol`
and each row carries it; hosts choose which versions to show).

## Protocol history

**v7** changes only the llama.cpp lanes (`wllama`, `wllama-webgpu`): they
generate with the sampling settings the workloads ask for. wllama forwards a
request body verbatim to llama.cpp's server request parser, which reads its
own field names and ignores any other field, and the provider sent `temp`
(with `penalty_repeat`, `penalty_last_n`, `typ_p`, `penalty_freq`,
`penalty_present` and `samplers_sequence`). Under v1 to v6 every llama.cpp
request therefore sampled at llama.cpp's default temperature 0.8 with a
random seed, the workloads' temperature 0 included, so outputs differed run
to run: repeated tinyMMLU runs of one model on one device reproduced a median
of 3 of 25 raw outputs on these lanes under v5, against 25 of 25 on the
Transformers.js WASM, LiteRT and WebLLM lanes. v7 runs `@localmode/wllama`
4.0.1, which sends `temperature` (greedy at 0) and the other sampler names
llama.cpp reads. A greedy decode changes what the lanes generate (output
text, its length, where a stop token falls), so their timed and quality cells
are not comparable with earlier ones; their settings are otherwise those of
v6, and every rule tied to v6 (the wllama version record) stays in force.
Every other lane measures as under v6. v6 received no runs, so the
leaderboard shows v5 rows beside v7 rows; nothing is re-scored. Runs of the
llama.cpp lanes on wllama 3.5.1 (v5 and earlier) also carry a stale text
prefix: when a request stops at `max_tokens`, wllama 3.5.1 delivers its last
pending text at the start of the next request's output (wllama 4.1.0 does
not).

**v6** changes the llama.cpp lanes and the Chrome AI lane. The llama.cpp lanes run wllama 4.1.0 (llama.cpp
build `b13358-08c00f2`) instead of wllama 3.5.1 (`b9640-dd4623a`). wllama 4
has no memory64 build: its default build, `main`, uses 32-bit memory with
JSPI and wasm SIMD and relaxed-SIMD kernels, and its compatibility build
(no JSPI, no relaxed SIMD) is also 32-bit. A GGUF file of 2.5 GiB or more
whose weights and context do not fit one 4 GiB wasm instance is spread over
extra instances (RPC workers), each with a thread pool of the requested
size; with `n_gpu_layers: 0` wllama 4 skips WebGPU device initialization.
Every llama.cpp cell records `wllamaVersion` (the release the provider
bundle pins), `libllamaVersion` (the llama.cpp build that runtime reports)
and `rpc_workers_used` beside `wllamaBuild`. The lanes' settings are those
of v5 (half the logical thread count, at least two; 2,048-token context,
512 for embeddings; `cache_prompt: false`). The Chrome AI lane runs
`@localmode/chrome-ai` 2.3.1, where every call (the warm-up, each timed
request, each tinyMMLU item) runs on its own clone of a clean Prompt API
session instead of one session that kept every earlier prompt and answer;
the measured first-text time now includes making the clone.

**v5** changes only the llama.cpp lanes: they request half the browser's
logical thread count (at least two) instead of all of it, because a pool over
every logical thread ran at half speed with high variance on hybrid and SMT
processors, and load with a 2,048-token context sized to the workloads (about
700 tokens) instead of the provider's 8,192 default, which shrinks the KV
cache of the 3.46 GB Gemma 4 E2B GGUF on the CPU lane, under the 4 GiB
link-time memory cap of wllama 3's memory64 build (the compatibility build for
browsers without JSPI or Memory64, such as Safari, is 32-bit; that lane's
Gemma quality cell still fails there on the per-request state allocation,
recorded as an error as under v4); `n_ctx`, `n_threads`, `multithread` and
`n_threads_used` are recorded per cell.

**v4** loads every llama.cpp language model as text only: under v3 the
Gemma 4 E2B pairing also loaded its 557 MB vision projector (the provider's
catalog default), which the text-only workloads never use, did not fit the
CPU lane under that 4 GiB cap, and disabled wllama's model cache for the pair
so the warmup and the warm reload re-downloaded the 3.46 GB weights.

**v3** split the llama.cpp lane: `wllama` is llama.cpp WASM on the CPU
(`n_gpu_layers: 0`) and `wllama-webgpu` offloads every layer to WebGPU, over
the same GGUF files; under v2 the single `wllama` lane ran on WebGPU wherever
the browser had it while recording `wasm` (wllama 3.5's default).

The dataset's SCHEMA.md lists every protocol and schema version with its
date.

## Metric definitions

- **TTFT** - first non-empty stream chunk minus stream start (`performance.now()`
  wall clock on a cross-origin-isolated page).
- **Decode rate (tg128)** - `(chars after first chunk) / (last - first chunk time)`;
  first token excluded (MLPerf Client TPS definition); endpoints-based, never
  averaged per-token deltas. Reported as chars/sec (tokenizer-independent);
  exact tok/s is computed post-hoc from the stored generated text.
- **Prefill (pp128 / pp512)** - approx prompt tokens / TTFT, on fixed public prompts.
- **Stream coherence** - TTFT/decode/prefill derive only from genuinely
  incremental streams (>= 2 non-empty chunks spanning >= 20% of the request,
  `STREAM_COHERENCE_MIN_SPAN_RATIO`; `isIncrementalStream()` is the test and
  `CellSummary.streamIncremental` records the verdict). Runtime surfaces that
  flush every chunk in a terminal burst (observed on LiteRT-LM) report the
  end-to-end rate instead, marked `e2e` in the UI.
- **End-to-end rate** - total chars / request wall time (prefill + decode
  conflated); reported for every generation lane as `overallCharsPerSec`
  beside `totalMs`, and bounded by the `overall-rate-envelope` rule.
- **Load** - cold (cache-miss) vs warm (cache-hit) reported separately; the
  provider cache is probed before load. Chrome Built-in AI is the exception:
  Chrome downloads Gemini Nano once, browser-wide, only from a user activation,
  so the host starts that download at the Run click while other lanes run and
  the lane's cold load measures the remaining wait (the localmode.ai runner does
  this; see its `chrome-ai-download.ts`).

## Run policy and validity gates

- **Run policy** - 1 untimed warmup, 3-5 timed runs, cool-down between cells,
  Compute-Pressure gate on Chromium, wake lock held, visibility-gated validity.
- **Prompt contract** - every runtime receives the fixed prompt as a single
  user turn through its own chat template; cross-request prompt/KV caching is
  disabled in the host adapter where a runtime enables it by default (the
  wllama lane pins `providerOptions.wllama.cache_prompt: false`) so each timed
  iteration pays prefill.
- **Degenerate-output gate** - a timed iteration with fewer than 16 generated
  chars (`MIN_GENERATED_CHARS`) is gated `degenerate-output` and the cell
  marked `invalid` instead of scored; the validator's `degenerate-generation`
  rule rejects an `ok` cell that carries one.
- **Watchdog** - every load, warmup, timed iteration, embedding call, and
  quality lane is guarded (`RunPolicy` `loadStallMs` 3 min, `chunkStallMs`
  2 min, `iterationTimeoutMs` 10 to 15 min, `qualityTimeoutMs` 30 to 45 min):
  a stall or an overrun aborts the call with a `TimeoutError`, the cell is
  retried (`maxAttempts` 2) and then recorded as an error while the run
  continues, so a suite always finishes and can be submitted. Every failed
  attempt stays on the cell in `attempts`; retries are never silent.
- **Hidden tab** - a timed iteration the tab was hidden during (browsers
  throttle background tabs) is set aside on the cell in `discardedIterations`
  and repeated once the tab is visible again (the runner waits up to
  `visibilityWaitMs`, 10 minutes, and up to `maxAttempts` repeats per
  iteration); a tab that stays hidden leaves the cell `invalid`.
- **Execution order** - deterministic runtime order (`RUNTIME_EXECUTION_ORDER`:
  transformers-wasm, transformers-webgpu, chrome-ai, webllm, mediapipe, litert,
  wllama-webgpu, wllama; `orderCells()` applies it and the runner enforces it;
  the Transformers.js WASM lane goes first because Transformers.js chains every
  ONNX session creation on one uncaught promise, so a failed WebGPU session
  would fail the CPU lane's sessions too) for reproducibility, so runtime
  interleaving is not a confounder across runs. It is a reproducibility
  measure only, not a memory or correctness fix.
- **Error cells** - `error.cause` carries the wrapped provider error's message,
  `error.causeName` its name and `error.causeStack` its stack (capped at 4,000
  characters; a WASM abort names its native frame only there), and
  `memory.atError` a failure-time memory sample; error cells are never data.
- **Memory samples** - `performance.measureUserAgentSpecificMemory()` at
  the protocol points (baseline, post-load, post-run, at error), raced
  against a timeout because it resolves only at a garbage collection; on a
  timeout or a failure the sample falls back to the legacy JS heap
  (`performance.memory.usedJSHeapSize`), which leaves WebAssembly memory out.
  Since 0.11.2 `memory.sources` names the API that produced each value and
  `memory.api` is that API, or `mixed` when the values came from both;
  before, `memory.api` was the API the page offered, whichever answered.
  Memory is recorded, never scored, so the correction changes no protocol
  rule and no archived run is re-scored.
- **Skipped cells** - a lane the runtime reports unavailable, a lane the
  submitter switched off, or a build the device cannot run stays in the result
  as a `skipped` cell with the reason (`PlannedCell.skipReason` for the host's
  own decisions), so every result lists every cell its suite defines.

## Runtime configuration record

A cell carries `runtimeConfig` when its adapter reports one after load
(thread count, GPU layers requested, llama.cpp's `offloaded N/M layers`
report, device, dtype): the equal-care record per cell. `resolvedBackend` is
what the runtime did, never what the lane asked.

### Transformers.js lanes

On localmode.ai (since site build 2.16.14) the Transformers.js WASM lane's
cells also record `numThreads`, the WASM thread count ONNX Runtime
initialised with in the lane's worker (read back from the runtime env, so it
is ONNX Runtime's own default on a protocol run), and its embedding cells
record the `dtype` they load at (`fp32`, the provider's default).

`model.quantization` is the catalog's label for a pairing, not a recorded
fact: the Transformers.js `bge-small-en` pairing is labelled `q8`, but on a
protocol run both Transformers.js lanes load it at fp32 (the provider's
default; the harness never passes the label), in every release so far. On
the WASM lane of a protocol run the preload fetches the q8 files
(Transformers.js's WASM default) while the timed model uses the fp32 file,
also in every release so far, so that pairing's cold-start `load` measures
the preload and the fp32 download falls in the first warmup; changing the
preload would be a protocol change. What 0.9.8 changed is the record: before
it, no cell recorded the loaded dtype; `runtimeConfig.dtype` names the loaded
dtype from 0.9.8 on: every `transformers-wasm` cell, and the
`transformers-webgpu` language-model cells (there it is the catalog label,
which the provider's `q4` default matches; the `transformers-webgpu`
embedding cells record none).

### llama.cpp lanes

Since 0.9.9 `resolvedBackend` follows the engine's offload report alone:
`webgpu` only when llama.cpp offloaded at least one layer, `wasm` otherwise,
and `unknown` when the record was read before the engine loaded (wllama loads
on first use). A cell of the WebGPU lane (`n_gpu_layers` not 0) whose engine
loaded also carries `gpu_fallback`: `true` when no layer was offloaded
(`offloadedLayers` `0/M`, or `unreported`, which llama.cpp prints when it
found no GPU device), so the lane ran on the CPU, `false` otherwise; the CPU
lane carries none. Before 0.9.9 an `unreported` WebGPU-lane cell recorded the
lane's requested `webgpu`.

The warm-reload cell carries the same report: after its timed span the
runner calls the reloaded handle's untimed `settle()` (`LoadedLLM.settle` /
`LoadedEmbedder.settle`, optional), which loads the engine with the warmup
probe, as the timed cells' warmup does; the timed span itself is unchanged.
`validateRunShape` rejects a cell whose `resolvedBackend` disagrees with its
`offloadedLayers` count or its `gpu_fallback` (`offloadReportError()`); an
`unreported` cell without `gpu_fallback`, the record of every run before
0.9.9, is not checked.

Since 0.9.13 (site build 2.16.19) every llama.cpp cell, on protocol and
control runs alike, also records `wllamaBuild`: the wllama WASM build its
worker started on, as the provider recorded it (`loadedBuild` on the
`@localmode/wllama` model), never the lane's intent. Under wllama 4
(protocol 6 on) the value is `main` (the default build: 32-bit memory,
JSPI, wasm SIMD and relaxed-SIMD kernels) or `compat` (the compatibility
build, `@wllama/wllama-compat`: 32-bit memory, no JSPI, no relaxed SIMD);
wllama 4 starts the compatibility build only where the browser lacks JSPI
or relaxed SIMD (on Firefox, only without relaxed SIMD). Under wllama 3.5.1
(protocols up to 5) it was `memory64` (64-bit memory with JSPI) or
`compat`, and wllama never picked the compatibility build on Firefox. The
field appears once wllama has started its worker (a cell whose engine never
started has none, and runs before 0.9.13 have none). `validateRunShape`
rejects a value other than `compat`, `main` or `memory64`, the field on a
cell that is not llama.cpp, a build the recorded wllama release does not
have (`memory64` from wllama 4, `main` from wllama 3), `main` on a run of a
protocol before 6, and, on a `wllama-compat` control run, a llama.cpp cell
whose engine loaded with a `runtimeConfig` but without
`wllamaBuild: 'compat'` (`wllamaBuildError()`).

Since 0.12.0 (protocol 6) a llama.cpp cell that records `wllamaBuild` also
records `wllamaVersion` (the `@wllama/wllama` release the loaded provider
bundle pins, such as `4.1.0`) and `libllamaVersion` (the llama.cpp build
that runtime reports, `b<build>-<commit>`, such as `b13358-08c00f2`), and,
once the engine loaded, `rpc_workers_used` (the extra wasm instances wllama
started; 0 when the model fit one). `validateRunShape` requires the two
version fields on such a cell of a protocol 6 run, checks their format,
refuses them on a cell that is not llama.cpp, and requires the cell's
`runtimeVersion` (and, on a `current-releases` run,
`runtimeConfig.runtimeVersion`) to equal `wllamaVersion` when both are
present (`wllamaVersionError()`). Runs of earlier protocols carry neither
field and stay valid under `anyProtocol`.

### LiteRT lane

Since 0.9.10 (site build 2.16.16) `resolvedBackend` follows the provider's
load report (`LiteRTLanguageModel.loadInfo`): `gpu` or `cpu` from the backend
the engine loaded on, `unknown` before it loaded. LiteRT-LM 0.12.1's GPU
backend refuses to stream-load some builds (Qwen3 0.6B among them) and the
provider then creates the engine on the CPU backend, so a WebGPU browser can
run the lane on the CPU; earlier LiteRT cells recorded `gpu` whenever the
browser had a WebGPU adapter and carry no `runtimeConfig`.

A LiteRT cell's `runtimeConfig` holds `modelRevision` (the 40-hex commit the
model URL is pinned to, or `unpinned`), `webgpu_adapter`, and once the engine
loaded `modelBytes` (the bytes the engine read: the download on a network
load, the cached file otherwise), `requestedBackend` (`gpu` or `cpu`, the
first load attempt) and, when that was `gpu`, `gpu_fallback` (`true` when the
engine ended on the CPU). The warm-reload handle's `settle()` loads the
engine as on the llama.cpp lanes. `validateRunShape` rejects a LiteRT cell
whose backend disagrees with its report, or whose `modelRevision`/`modelBytes`
are malformed (`liteRtLoadReportError()`).

## Model file pinning

Every model file URL the bench downloads (the LiteRT `.litertlm` files and
the llama.cpp `.gguf` files) is pinned to a Hugging Face repository revision
(`/resolve/<40-hex commit>/`); the app's catalog test refuses a
`resolve/main` URL. A branch URL follows upstream replacements of the file,
and the providers cache by URL without revalidating, so which file a browser
ran depended on when it first downloaded it: the `Qwen3-0.6B.litertlm`
replaced upstream on 2026-10-12 renders an empty prompt on LiteRT-LM 0.12.1.
Pinning restored the file every valid v5 LiteRT Qwen3 cell measured, so it
is not a protocol change; moving to another file is. The lanes that load by
provider model id (Transformers.js ONNX repositories, WebLLM MLC builds)
resolve `main` inside their libraries and are not pinned. How to move a lane
to a newer file is in [SETUP.md](./SETUP.md), section 4.

## Trace events

Visibility, wake lock, GPU device loss, aborts, cool-downs, and
compute-pressure transitions (recorded on state change only; the gate itself
reads every one-second sample). Since 0.9.14, `profile-error` records a cell
of a profile control run whose profile could not be taken (detail
`<cellId>: <reason>`).

Wake lock: `wakelock-acquired` when the screen wake lock is granted,
`wakelock-released` when it ends, and since 0.9.2 `wakelock-denied` (detail:
the error name, e.g. `NotAllowedError`) when the request at the start of the
run is refused. WebKit (Safari, every iOS browser) grants the lock only on a
user interaction, so a run started without one (a series run after its
reload) is refused there; the recorder then requests it again on the next
activation-triggering input event and, if granted, records
`wakelock-acquired` with the detail `user-activation`. A run with no
wake-lock event predates 0.9.2 or ran where `environment.apis.wakeLock` is
false.

## Environment capture

`captureEnvironment()` records everything the browser discloses, whether or
not the current analysis uses it, every probe guarded so a missing API
records nothing for its key: browser (UA-CH brands or UA parse, engine,
vendor, `webdriver`), OS (platform, version where disclosed, architecture,
bitness, model, `navigator.platform`), the raw user-agent string, form factor
(`device.type` phone/tablet/desktop from UA-CH form factors, the UA, and
touch points; `deriveDeviceType()`), hardware (cores and device memory
labeled clamped, JS heap ceiling), WebGPU adapter (`adapter.info`, features,
limits, subgroup sizes, preferred canvas format), WebGL (vendor/renderer,
versions, capacity limits, software-renderer flag) plus the GPU model parsed
out of the renderer string (`parseGpuModel()`, e.g. `Apple M4`), the
WebAssembly proposal matrix (`detectWasmFeatures()`; the wasm-feature-detect
1.9.0 modules inlined: SIMD, relaxed SIMD, threads, exceptions and exnref,
GC, memory64, multi-memory, tail calls, typed function references, JSPI, JS
string builtins, ...) with the largest 32-bit memory the engine reserves, API
availability (WebGPU, WebGL2, WebNN, OPFS, persisted storage, IndexedDB,
Cache API, workers, OffscreenCanvas, Web Locks, wake lock, Compute Pressure,
`performance.memory`, WebCodecs, AudioWorklet, WebTransport, Chrome Built-in
AI verdicts), storage quota + usage, battery, network information, display
(size, DPR, color depth, orientation, viewport, HDR, wide gamut, color
scheme), locale and time zone, page origin, and visibility. (Schema 3 keeps
only part of the locale, battery and display data; see
[What a public run file may carry](#what-a-public-run-file-may-carry).)

`harness.runtimeVersions` stamps the runtime package versions the host
bundled and each cell's `runtimeVersion` names the one that produced it.

### Series and cold start (0.9.0, 0.9.1)

Since 0.9.0 a host may also stamp `harness.series` (`{ id, index, count }`,
the run's place in a consecutive series, one fresh page load per run) and
`harness.coldStart: 'provider-caches-cleared'` (the run started right after
the page cleared its providers' model caches; it does not claim a fresh
browser profile, since a page cannot clear the HTTP disk cache).

Since 0.9.1 `harness.series` may carry `cooldownMs` (the idle wait the host
configured between the runs of the series, integer, 0 to
`SERIES_MAX_COOLDOWN_MS` = 1 hour, on every run including run 1) and
`idleBeforeMs` (the idle time the host measured before this run started,
integer, 0 to `SERIES_MAX_IDLE_BEFORE_MS` = 30 days; absent on run 1). A
cool-down is idle time on the page, not a protocol setting: a 7-run
back-to-back Quick series on a 15 W class laptop showed the llama.cpp CPU
decode falling from about 135 to about 85 chars/s from run 3 on, so laptop
and phone series need a recorded pause between runs.

### User-reported hardware (0.9.4, 0.9.5)

Since 0.9.4 a host may record `environment.userReportedHardware`
(`{ gpu?, chassis?, ramGB?, otherAppsRunning? }`): the hardware a paid-study
participant reports on the page (GPU name, laptop/desktop/other, RAM bucket
in GB or `null` for "Not sure", other heavy programs running). It is
self-reported, published with the run, absent on every other run, covered by
the digest, and validated (`gpu` 1 to 64 characters after trimming without
control characters, `ramGB` an integer from 1 to 1024 or `null`);
`scrubRunForPublication` normalizes the GPU name with `sanitizeReportedGpu()`,
which since 0.9.5 also removes URLs, email addresses and computer names
(`DESKTOP-XXXXXXX`, `LAPTOP-XXXXXXX`, `WIN-XXXXXXXXXXX`) from it.

### Control marker (0.9.6 to 0.10.0)

Since 0.9.6 a run may carry `harness.control` (`{ kind, runtimeOrder }`): it
marks a control run, which is not a protocol run (see
[Control runs](#control-runs)). The WASM-lane kinds add `wasmLane` (0.9.8,
0.9.9), `wllama-compat` adds `wllamaBuild` (0.9.13) and `current-releases`
adds `runtimeVersions` (0.9.14); the profile kinds (0.9.14) add a
`profile` to their profiled cells; `chrome-ai-tasks` (0.10.0) adds `tasks`
and a `task` record on every cell (see [Task sessions](#task-sessions-chrome-ai-tasks)).

## Statistics

Median headline; mean ± SD, IQR, 95% CI (Student-t), CV; CV > 5% ⇒
high-variance flag; geomean only within a device run.

## Quality-fidelity lane

tinyMMLU (MIT) accuracy + STS-B Spearman (scores CC BY-SA 4.0; see the
README's License section), temperature 0; measures runtime/quantization
fidelity, not model capability.

MMLU: 48-token budget (`MMLU_MAX_TOKENS`), `<think>` blocks stripped before
parsing (markdown emphasis tolerated; letters are matched case-sensitively
after a keyword, so "the answer is a bit" is not answer A; "Option C" and
"choice (B)" are accepted), uniform per-pairing `qualityPromptSuffix` for
thinking-mode builds, raw per-item `outputs` (capped at 400 chars each,
`MMLU_OUTPUT_CAP`; the client scores exactly the capped text) + `parseRate`
stored so scores are recomputable server-side (the `quality-details-mismatch`
rule rejects disagreement); the parse rate is reported beside the score as
`qualityParseRate` (a low parse rate = format-limited, not low fidelity).

## Control runs

The protocol executes its cells in the fixed `RUNTIME_EXECUTION_ORDER`, a
reproducibility measure; a lane is therefore tied to its position in the
suite (what ran before it, how long the page has been busy). A control run,
a control experiment for the methodology, runs the same suite in the runtime
order its kind names (and, for three kinds, with the Transformers.js WASM
lane configured differently, for one, with the llama.cpp lanes on wllama's
compatibility build, for one, on the runtimes' current releases, and for two,
with a profiler), so that lane ratios can be compared. Three paired-arm kinds
(since 0.12.0) instead run one lane under several configurations ("arms")
within one execution of the page, so the arms share the browser build, the
page and the thermal state of the run:

```ts
import { createHarnessControl, runBenchmarkSuite } from '@localmode/bench';

const control = await runBenchmarkSuite({
  ...sameOptionsAsAProtocolRun,
  harness: { ...harness, control: createHarnessControl('order-reversed') },
});
// control.harness.control = { kind: 'order-reversed', runtimeOrder: ['wllama', 'wllama-webgpu', ..., 'transformers-wasm'] }
```

### The marker

The kinds (`CONTROL_KINDS`) are `order-reversed`, whose `runtimeOrder` must
be exactly the reverse of `RUNTIME_EXECUTION_ORDER`, and (since 0.9.7)
`fixed-order`, whose `runtimeOrder` must be `RUNTIME_EXECUTION_ORDER` itself,
and (since 0.9.8) `wasm-default`, whose `runtimeOrder` must be
`RUNTIME_EXECUTION_ORDER` itself and which also carries
`wasmLane: { dtype: 'q8', numThreads, simd: true }`: the Transformers.js WASM
lane settings the run applied (`numThreads` the ONNX Runtime WASM thread
count the host set, the browser's `navigator.hardwareConcurrency`, an integer
from 1 to 1024), and (since 0.9.9) `wasm-q8`, with
`wasmLane: { dtype: 'q8', numThreads: null, simd: true }` (`null`: the host
left the thread count to ONNX Runtime), and `wasm-threads`, with
`wasmLane: { dtype: 'q4', numThreads, simd: true }`, both in
`RUNTIME_EXECUTION_ORDER`, and (since 0.9.13) `wllama-compat`, in
`RUNTIME_EXECUTION_ORDER` with `wllamaBuild: 'compat'`, and (since 0.9.14)
`current-releases`, in `RUNTIME_EXECUTION_ORDER` with `runtimeVersions`
(package name to version for each of `CONTROL_CURRENT_RELEASE_PACKAGES`:
`@huggingface/transformers`, `@mlc-ai/web-llm`, `@wllama/wllama`,
`@wllama/wllama-compat`, `@litert-lm/core`; optionally `onnxruntime-web`;
`controlRuntimeVersionsError()`), `ort-profile` and `llamacpp-profile`, both
in `RUNTIME_EXECUTION_ORDER` with no further field. `wasmLane` is
required on the three WASM-lane kinds, exactly as `CONTROL_WASM_LANE_SPECS`
gives it, and refused on every other kind; `wllamaBuild` is required on
`wllama-compat`, exactly as `CONTROL_WLLAMA_BUILDS` gives it
(`controlWllamaBuildError()`), and refused on every other kind;
`runtimeVersions` likewise belongs to `current-releases` alone. The validator
rejects any other kind, order, `wasmLane`, `wllamaBuild` or
`runtimeVersions`, and the digest covers the fields like the rest of
`harness`.

The paired-arm kinds (since 0.12.0), `wllama-cpu-ladder`,
`wllama-webgpu-idle` and `ort-wasm-binaries`, carry `runtimeOrder: [armLane]`
(their one lane, `CONTROL_ARM_LANES`: `wllama` for the two llama.cpp kinds,
`transformers-wasm` for the third), `armLane`, `arms` (the arms in the order
they ran, each a `HarnessControlArm`) and `armRotation`, plus
`hardwareConcurrency`, `modelCache: 'shared-opfs'` and, when given,
`deviceCoreThreads` on the llama.cpp kinds, or `ortWasmBase` on
`ort-wasm-binaries`. Since 0.13.0 three optional fields, each on its kind
only: `threadCalibration` on `wllama-cpu-ladder` (exactly
`THREAD_CALIBRATION`, `{ warmTokens: 8, probeTokens: 32, capFactor: 2 }`;
it adds the calibrated arm), `queueProbe: 'off'` on `wllama-webgpu-idle`
and `ortModel` (a key of `ORT_WASM_SECONDARY_MODELS`) on
`ort-wasm-binaries`. `controlArms(kind, options)` gives the canonical arm
list; `arms` must be that list rotated left by `armRotation`
(`controlArmsError()`), and every one of these fields is refused on any other
kind. `createHarnessControl(kind, { ...armOptions, armRotation })` builds the
record. The arms:

| Kind | Arm id | Runtime | Threads |
| --- | --- | --- | --- |
| `wllama-cpu-ladder` | `3.5.1-memory64-half` | wllama 3.5.1, its default build (`memory64`) | half rule |
| | `4.1.0-compat-half` | wllama 4.1.0, compatibility build | half rule |
| | `4.1.0-main-half` | wllama 4.1.0, main build | half rule |
| | `4.1.0-main-all` | wllama 4.1.0, main build | `hardwareConcurrency` |
| | `4.1.0-main-cores` (only with `deviceCoreThreads`) | wllama 4.1.0, main build | `deviceCoreThreads` |
| | `4.1.0-main-cal` (only with `threadCalibration`, since 0.13.0) | wllama 4.1.0, main build | calibrated at load from `threadCandidates` |
| `wllama-webgpu-idle` | `3.5.1-memory64-half`, `3.6.0-memory64-half`, `4.1.0-main-half` | wllama 3.5.1, 3.6.0 (the first release that hides WebGPU from its worker when `n_gpu_layers` is 0), 4.1.0 | half rule |
| `ort-wasm-binaries` | `stock`, then one per id in `ortArms` | the ONNX Runtime binaries Transformers.js loads by default; those served at `${ortWasmBase}${id}/` | lane default |

The half rule is the protocol's llama.cpp thread rule: half the logical
processors, at least two. `deviceCoreThreads` is the device's
performance-core or physical-core count, which no browser exposes: the
operator gives it per device (`coreThreads=N` on the runner link) from the
device's specifications, and the record keeps it.

### The kinds

- `order-reversed` runs the runtimes in the exact reverse of
  `RUNTIME_EXECUTION_ORDER` (`controlRuntimeOrder()`); within a runtime the
  catalog order is kept. It also runs the Transformers.js WebGPU lane before
  its WASM lane, which the protocol order avoids; a WebGPU session failure
  that takes the WASM lane with it is recorded as an error, as on any run.
- `fixed-order` (since 0.9.7) runs the runtimes in `RUNTIME_EXECUTION_ORDER`
  itself, exactly as a protocol run does, but marked as a control run. It is
  the same-build, same-day reference series for an order-reversed series:
  the protocol runs on the leaderboard may come from another browser build,
  and a browser update can move a lane on its own, so comparing the two
  orders within one browser build needs a reference recorded beside the
  reversed series and kept out of the leaderboard. Record a `fixed-order`
  series and an `order-reversed` series on the same machine, the same
  browser build and the same day, with the same suite and settings.
- `wasm-default` (since 0.9.8) runs the runtimes in
  `RUNTIME_EXECUTION_ORDER` with the Transformers.js WASM lane at the
  runtime's own defaults instead of the protocol's configuration: its models
  load at dtype `q8` (Transformers.js 4.2's default on the WASM device; the
  protocol loads the language model's `q4` files, which the provider uses on
  both devices, and the embedding model at `fp32`), and ONNX Runtime's WASM
  thread count is set to `navigator.hardwareConcurrency` (ONNX Runtime's own
  default is `min(4, ceil(cores / 2))` on a cross-origin-isolated page).
  Every other lane and every rule is the protocol's. It shows how far the
  protocol's WASM-lane configuration sits from what an application gets by
  default. The run records the settings in `harness.control.wasmLane`, and
  each WASM cell's `runtimeConfig` records the `dtype` and the `numThreads`
  ONNX Runtime ran with (one thread if the page cannot run WASM threads).
  Build the marker with
  `createHarnessControl('wasm-default', { numThreads: navigator.hardwareConcurrency })`;
  the host applies the settings to its WASM lane (the package has no runtime
  to apply them to). On localmode.ai run it on the Standard tier, the
  smallest suite with a Transformers.js WASM language-model cell (Qwen3 0.6B):
  `/bench/run?tier=standard&quality=off&runs=6&cooldown=5&cold=off&control=wasm-default`.
- `wasm-q8` and `wasm-threads` (since 0.9.9) each make one of the two
  changes `wasm-default` makes, so that its effect can be split between
  them. Both run the runtimes in `RUNTIME_EXECUTION_ORDER`, and every other
  lane and every rule is the protocol's. `wasm-q8` loads the Transformers.js
  WASM lane's models at `q8` and leaves ONNX Runtime's WASM thread count at
  the runtime's own default (the host does not set it;
  `min(4, ceil(cores / 2))` on a cross-origin-isolated page); its `wasmLane`
  is `{ dtype: 'q8', numThreads: null, simd: true }`. `wasm-threads` keeps
  the protocol's files (the language model's `q4` files, the embedding model
  at `fp32`) and sets the thread count to `navigator.hardwareConcurrency`;
  its `wasmLane` is `{ dtype: 'q4', numThreads, simd: true }`, where `q4`
  names the protocol's files and each cell's `runtimeConfig.dtype` records
  the dtype that model loaded at (`fp32` on an embedding cell). With
  `fixed-order` (neither change) and `wasm-default` (both), the four kinds
  form a 2x2 factorial over the dtype and the thread count; the per-kind
  settings are the `CONTROL_WASM_LANE_SPECS` table
  (`{ dtype, threads: 'all-cores' | 'runtime-default' }`). Build the markers
  with `createHarnessControl('wasm-q8')` and
  `createHarnessControl('wasm-threads', { numThreads: navigator.hardwareConcurrency })`
  (`wasm-q8` refuses a thread count). Each WASM cell's `runtimeConfig`
  records the `dtype` and the `numThreads` ONNX Runtime ran with. On
  localmode.ai run them on the Standard tier, beside a `fixed-order` and a
  `wasm-default` series on the same machine, browser build and day:
  `/bench/run?tier=standard&quality=off&runs=6&cooldown=5&cold=off&control=wasm-q8` and
  `/bench/run?tier=standard&quality=off&runs=6&cooldown=5&cold=off&control=wasm-threads`.
- `wllama-compat` (since 0.9.13) runs the runtimes in
  `RUNTIME_EXECUTION_ORDER` with every lane at the protocol's configuration,
  except that both llama.cpp lanes (`wllama-webgpu` and `wllama`, language
  and embedding models alike) load through wllama's compatibility build
  (`@wllama/wllama-compat`: no JSPI, no relaxed SIMD) instead of the
  default build (`main` under wllama 4; `memory64` under wllama 3.5.1,
  which never picked the compatibility build on Firefox). wllama 4 itself
  picks the compatibility build only on a browser without JSPI or relaxed
  SIMD, such as Safari (on Firefox, only without relaxed SIMD); this kind
  measures what the other build changes. Forcing the compatibility build
  needs wllama 4 (its compatibility wasm embeds the worker), so the
  provider refuses `wasmBuild: 'compat'` in a bundle built against wllama 3. The host forces the build through the
  provider's `wasmBuild: 'compat'` setting, which starts wllama's worker on
  the compatibility build in every browser, so the kind is
  browser-independent. Build the marker with
  `createHarnessControl('wllama-compat')` (no options); the run records
  `harness.control.wllamaBuild: 'compat'`, and each llama.cpp cell records
  the build its worker actually started on in `runtimeConfig.wllamaBuild`
  (see [llama.cpp lanes](#llamacpp-lanes)). On localmode.ai run it on the
  Standard tier, beside a `fixed-order` series on the same machine, browser
  build and day:
  `/bench/run?tier=standard&quality=off&runs=6&cooldown=5&cold=off&control=wllama-compat`.
- `current-releases` (since 0.9.14) runs the runtimes in
  `RUNTIME_EXECUTION_ORDER` with every lane at the protocol's configuration,
  on the runtimes' current npm releases instead of the pinned ones. The host
  loads a second bundle of its provider packages, built from the same
  provider source against those releases, only on this kind; on
  localmode.ai that is Transformers.js 4.3.1 (with ONNX Runtime Web
  1.31.0-dev.20260914), WebLLM 0.2.86, wllama 3.8.1 (and its compatibility
  build at the same version) and LiteRT-LM 0.18.0, while MediaPipe and
  Chrome Built-in AI keep their versions. Every cell of a lane whose runtime
  the kind changes (`CURRENT_RELEASE_LANE_PACKAGES`: both Transformers.js
  lanes, WebLLM, both llama.cpp lanes, LiteRT) records the version it ran as
  `runtimeConfig.runtimeVersion`, which the validator holds to
  `harness.control.runtimeVersions` (`runtimeVersionCellError()`; the field
  is refused on any other run or lane). The cell's own `runtimeVersion` names
  the same release. A lane that fails on a current release (the monorepo pins
  Transformers.js 4.2 because 4.3.0's ONNX Runtime Web build broke the 4-bit
  `MatMulNBits` WebGPU kernel on Apple Silicon Chrome) is recorded as an error
  cell, which is a result of the control, not a gap. On LiteRT-LM 0.18 the
  localmode.ai provider keeps the text the engine streams on a message's
  thought channel inline, in one `<think>` block, the form in which the
  pinned release delivered the same reasoning inside the content, and records
  `runtimeConfig.thoughtChannel: 'inline'`. Build the marker with
  `createHarnessControl('current-releases', { runtimeVersions })`. On
  localmode.ai run it on the Standard tier, beside a `fixed-order` series on
  the same machine, browser build and day:
  `/bench/run?tier=standard&quality=off&runs=6&cooldown=5&cold=off&control=current-releases`.
- `ort-profile` (since 0.9.14) runs the runtimes in `RUNTIME_EXECUTION_ORDER`
  with every lane at the protocol's configuration and attaches an ONNX
  Runtime Web operator profile to each Transformers.js Qwen3 0.6B generation
  cell (WebGPU and WASM). The timed iterations run unprofiled, so their
  numbers compare with a `fixed-order` run's: ONNX Runtime's profiler keeps
  every event in the WASM heap until the session ends, and over a
  Standard cell set that exhausted the WASM lane's heap (`std::bad_alloc`
  within 32 to 40 runs at the 512-token prompt, in Chrome 156 on an M4) and
  held about 3.8 GB on the WebGPU lane. After the model's last cell, the
  host runs one untimed pass per cell in a fresh session created with
  `enableProfiling`, in a fresh dedicated worker on either lane (a pass on
  the page's own ONNX Runtime heap, which never shrinks, failed to load the
  model for the second WebGPU pass in Chrome 156): a warmup request of
  4 new tokens, then one request with the cell's prompt, temperature and
  token budget, then `endProfiling()`. ONNX Runtime Web prints the events
  through the WASM module's stdout, one Chrome-trace event per line, inside
  that call; the host routes the lines into an aggregator. The cell's
  `profile` (`OrtOperatorProfile`) is `{ kind: 'ort-operators', pass:
  { warmupTokens, maxTokens, failedMaxTokens? }, runs, modelRunMs,
  nodeEvents, nodeMs, gpuMs?, operators, foldedRows?, truncated? }`, where
  each operator row is `{ phase, timing, opType, kernel, provider, totalMs,
  count }`: `phase` `prefill` for the request's first session run and
  `decode` for the rest; `timing` `node` for ONNX Runtime's per-node kernel
  time on the host thread (the computation on the CPU provider; recording
  and dispatch on the WebGPU provider) and `gpu` for the WebGPU provider's
  GPU timestamps per program (Chrome quantizes them to about 66 us unless it
  runs with `--enable-webgpu-developer-features`). Rows are largest first, at
  most `PROFILE_MAX_OPERATOR_ROWS` (100), the rest folded into an `(other)`
  row per phase and timing. A pass that runs out of WASM memory is repeated
  in a fresh session at half the budget, down to 16 tokens, and the budgets
  that failed are listed in `pass.failedMaxTokens`; `truncated` marks a
  profile that holds fewer runs than the request made. The run file carries
  only the aggregate; the raw events of each pass (the session's own events,
  every node event and GPU event of the profiled request) are a separate
  gzip-compressed Chrome-trace JSON file. Profiled requests run at a fraction
  of the unprofiled speed (the WebGPU lane at about half), so a profile gives
  operator shares, not throughput.
- `llamacpp-profile` (since 0.9.14) runs the runtimes in
  `RUNTIME_EXECUTION_ORDER` with every lane at the protocol's configuration
  and time-stamps the llama.cpp lanes' token delivery path on every
  generation cell. wllama drives llama.cpp in a module worker by request and
  reply; a streamed completion is a loop of `get_result` round trips, and a
  reply that carries a token leads the provider to hand a chunk to the
  runner. Five stamps per round trip, all on `performance.timeOrigin +
  performance.now()` (comparable across the page and the worker): the page's
  send, the worker's receipt, the worker's reply (emission), the page's
  receipt, and the chunk. The host gets the worker's stamps without
  changing wllama: while the engine starts, the page's `Worker` constructor
  wraps each Blob-URL module worker in a module that imports a stamp module
  (which listens for requests ahead of wllama's handler and adds the stamps
  to every reply) and then wllama's own worker code. The cell's `profile`
  (`LlamaCppDeliveryProfile`) is `{ kind: 'llamacpp-delivery', binEdgesMs,
  iterations }`, one entry per request (warmup excluded, at most
  `PROFILE_MAX_ITERATIONS`, 64) with `tokens`, `chunks`, `messages` and a
  `GapStats` (`n`, nearest-rank `p50`, `p90`, `p99`, `max`, `mean`, and a
  histogram over `LLAMACPP_PROFILE_BIN_EDGES_MS`) for each of `emitGapMs`,
  `recvGapMs`, `chunkGapMs` (the per-token periods at the worker, the page
  and the runner), `workerMs` (the worker's time on the request),
  `roundTripTransitMs` (page send to page receipt minus the worker's time:
  the transit both ways together), `receiptToChunkMs` and `pageTurnaroundMs`
  (a reply's receipt to the next request), plus `clockOffsetMs`. The page's
  and the worker's clocks can be a fraction of a millisecond apart (Chrome
  156 on an M4 showed a page-to-worker transit of 0.85 ms against a
  worker-to-page transit at or below zero), so each statistic pairs stamps
  of one clock, except `roundTripTransitMs`, which cancels the offset;
  `clockOffsetMs` estimates the offset as the median of
  `((wrecv - send) + (emit - recv)) / 2`, and the one-way transits stay in
  the raw stamps. A fixed per-token period that sits in `workerMs` is
  computation in the worker; one that sits in the round-trip transit or the
  page turnaround is delivery. The raw stamps are a separate
  gzip-compressed JSON file. The kind works in any
  browser that runs module workers (Chrome, Firefox).
- On both profile kinds a profile that could not be taken leaves the cell's
  measurements as they are and records a `profile-error` trace event
  (`<cellId>: <reason>`). The runner calls the adapter's profiler
  (`LoadedLLM.profiler`, a `BenchCellProfiler`) around each cell and asks for
  the profiles after disposing the model (`collect()`, untimed). The
  validator (`cellProfileError()`) refuses a profile on any other kind or
  lane and checks its bounded shape. On localmode.ai:
  `/bench/run?tier=standard&quality=off&runs=3&cooldown=5&cold=off&control=ort-profile` and
  `/bench/run?tier=standard&quality=off&runs=3&cooldown=5&cold=off&control=llamacpp-profile`.
- `chrome-ai-tasks` (since 0.10.0) is not a suite run: it runs Chrome's
  built-in Summarizer, Translator and Language Detector against open
  fallback models run in the page, per item, export-only; protocol
  unchanged at `localmode-bench/5`, schema fields additive (see
  [Task sessions](#task-sessions-chrome-ai-tasks)).

### Paired-arm kinds

Since 0.12.0. A paired-arm run plans its lane's language models under every
arm (`PlannedCell.arm`); the cell id gains the arm as a suffix,
`runtime/model/workload@arm`, and the cell records `arm`. The runner takes one
adapter per arm (`RunSuiteOptions.armAdapters`, keyed by arm id), runs every
model's arms in the order of `harness.control.arms` (models in their first
planned order; `armOrderError()` checks the executed order) and loads each
arm's model afresh, so no arm inherits another's loaded model. A planned cell
without an arm, an arm the marker does not list, or a cell off the arm lane
refuses the run before anything runs; an arm without an adapter is recorded
as skipped (`no adapter registered for arm <id>`).

- Rotation: the arms of an execution are the canonical list rotated left by
  `armRotation = (offset + seriesIndex - 1) mod armCount`
  (`controlArmRotation()`), a cyclic Latin square over the executions of a
  series, so every arm runs first once in every `armCount` consecutive
  executions. `armOffset=N` on the runner link sets the offset, for example
  to continue a rotation in a second series.
- `wllama-cpu-ladder` runs the llama.cpp CPU lane with `n_gpu_layers` 0,
  `n_ctx` 2048 (`WLLAMA_ARM_CONTEXT`), `cache_prompt` false and
  `mmproj` false on every arm, and `rpc_workers` 0 on wllama 4 arms (the
  provider's `rpcWorkerCount: 0`; wllama 3 has no RPC workers and records
  none). The wllama 3 arms load beside wllama 4 in the same page, from their
  own CDN URLs, through a build of the provider whose CDN pins name the arm's
  release. Every cell records `wllamaVersion`, `libllamaVersion`,
  `wllamaBuild`, `n_threads` (the arm's), `n_threads_used` (the pool
  llama.cpp built) and `multithread`. The validator (`armCellError()`)
  checks the arm's lane, cell id suffix, version, build, thread count,
  context, GPU layers, prompt cache, projector and RPC workers on every ok or
  invalid cell that records its configuration; an error cell may name
  another build (a browser that made wllama pick another build is an error
  for that arm, never data). The model cache is shared across arms (wllama's
  OPFS cache keys files by URL, and every arm loads the same GGUF URL):
  `modelCache: 'shared-opfs'`, and each cell's `load.cached` records whether
  its load found the files; run a warm-up execution first so every arm
  loads warm. Since 0.13.0 the ladder runs the tinyMMLU fidelity workload
  (`quality-mmlu-25`: 48-token budget, `<think>` stripped, raw outputs
  stored) once per arm, quality lane on or off, so per-item agreement
  between arms can be computed from the stored outputs.
- The calibrated arm (since 0.13.0), `4.1.0-main-cal`
  (`threadRule: 'calibrated'`), has no fixed thread count. Its
  `threadCandidates` are `threadCalibrationCandidates(hardwareConcurrency,
  deviceCoreThreads)`: `max(2, Math.round(f * hardwareConcurrency))` for
  f = 0.25, 0.375, 0.5, 0.625, 0.75 and 1, without repeats, plus
  `deviceCoreThreads` when given and missing, ascending ({3, 4, 5, 6, 8, 10}
  at 10 logical processors, {4, 6, 8, 10, 12, 16} at 16, {6, 8, 11, 14, 17,
  22} at 22). wllama sets the thread count only at load, so before the arm's
  timed load the host runs `calibrateThreads()` in the adapter's
  `prepareLoad()` (untimed, under the load watchdog): per candidate in
  order, a fresh model at that count, a request of 8 warm tokens (which also
  loads llama.cpp), then a 32-token probe at temperature 0 on
  `THREAD_CALIBRATION_PROMPT`, with the lane's settings (prompt cache off).
  A probe that runs longer than twice the shortest probe completed before
  it is stopped and marked `capped` (a pool over every logical processor can
  decode a hundred times slower than the best count); a candidate whose
  load or request fails records its `error`. The arm then loads at the
  uncapped, error-free candidate with the highest probe decode rate
  (`(tokens - 1)` over the span from the first to the last chunk; the first
  on a tie), and every cell of the arm, warm reload included, records
  `threadCalibration`: per candidate `threads`, `warmMs`, `probeMs`,
  `tokens`, `tokPerS` (null below 2 tokens), `capped` and any `error`, plus
  `chosen` and `calibrationMs` (the wall time of the whole calibration). The
  cell's `load` span is the final load only; add `calibrationMs` for the
  arm's full load cost. The validator (`threadCalibrationError()`, through
  `armCellError()`) requires the record on every ok or invalid cell of the
  arm, one probe per candidate in order, consistent times, rates and caps,
  `chosen` the fastest uncapped candidate and `runtimeConfig.n_threads`
  equal to it, and refuses the record on every other cell. When no
  candidate completes its probe the arm's cells are errors. A capped
  probe's request is stopped in the worker and settles before the
  candidate's model is unloaded (since 0.13.1, with `@localmode/wllama`
  4.0.2), so `calibrationMs` includes that wait (the token in flight) and
  the unload leaves no rejection behind. The page always
  adds the calibrated arm to the ladder; a ladder run of 0.12.0 has neither
  the marker field nor the arm and still validates.
- `wllama-webgpu-idle` runs the same CPU lane on wllama 3.5.1, 3.6.0 and
  4.1.0 and records, per cell, `webgpu_page` (whether the page exposes
  `navigator.gpu`), `webgpu_adapter`, `webgpu_worker` (whether wllama's
  worker had `navigator.gpu` before wllama's code ran) and
  `webgpu_worker_hidden` (whether `navigator.gpu` was replaced after that,
  which wllama 3.6.0 and later do when `n_gpu_layers` is 0). The adapter
  wraps the worker in a module that imports a probe module before wllama's
  worker code; the probe wraps `GPUQueue.prototype.onSubmittedWorkDone`,
  counting every call and the time from the call to the settling of the
  promise it returned, and adds the counts to every reply that carries a
  `callbackId`. Each generation cell's `profile` (`WebGpuQueueProfile`) is
  `{ kind: 'webgpu-queue', binEdgesMs, iterations }`, one entry per request
  (at most `PROFILE_MAX_ITERATIONS`) with `chunks`, `workDoneCalls` and
  `resolveMs` (a `GapStats` of the settle times). `workDoneCalls` over
  `chunks` is the WebGPU synchronizations per generated token of a lane that
  offloads nothing. On Firefox, WebGPU is behind `dom.webgpu.enabled` where
  it is not on by default; set the pref in the profile the run uses. With
  `queueProbe=off` on the runner link (since 0.13.0; marker
  `queueProbe: 'off'`) the arms run without the probe module, so the
  counter cannot perturb what it measures: the cells record `webgpu_page`
  only, no `webgpu_worker`, no `webgpu_worker_hidden` and no profile, and
  the validator refuses those fields on such a run.
- `ort-wasm-binaries` runs the Transformers.js WASM lane on each ONNX
  Runtime binary: before the worker's first session it sets
  `env.backends.onnx.wasm.wasmPaths` to the arm's
  `ort-wasm-simd-threaded.asyncify.{mjs,wasm}` (`ORT_WASM_FILE`); the
  `stock` arm leaves the paths Transformers.js sets. Transformers.js fetches
  the binary and hands ONNX Runtime its bytes, and the worker records the
  `.wasm` URL (`ortWasmUrl`) and the sha256 of those bytes
  (`ortWasmSha256`) in each cell's `runtimeConfig`; the validator requires
  both on every ok or invalid cell, the URL exactly
  `${arm.wasmBase}${ORT_WASM_FILE}` on a non-stock arm. The run plans the
  tinyMMLU fidelity workload (`quality-mmlu-25`) on every arm, quality lane
  on or off, so the stored raw outputs compare item by item across binaries.
  The binaries are served by the operator, not by localmode.ai: a static
  server on the device, with `Cross-Origin-Resource-Policy: cross-origin`,
  `Access-Control-Allow-Origin: *` and the `application/wasm` and
  `text/javascript` types. Transformers.js keeps fetched binaries in the
  Cache API under their URL, so a binary changed under the same URL needs a
  fresh profile or a new URL. The lane needs a suite with a Transformers.js
  WASM language model (Standard or Thorough).
- Secondary models of `ort-wasm-binaries` (since 0.13.0):
  `ortModel=<id>` on the runner link (marker `ortModel`) runs one model of
  `ORT_WASM_SECONDARY_MODELS` under every arm instead of the suite's model,
  at any tier: `smollm2-135m` (`onnx-community/SmolLM2-135M-Instruct-ONNX`)
  or `llama-3.2-1b` (`onnx-community/Llama-3.2-1B-Instruct-ONNX`), both at
  their q4 files, which the worker loads as a text-generation pipeline
  because they are not in the provider's language model catalog. They are
  measured on the WASM lane inside this kind only, never on the WASM lane
  of a suite or the paired catalog (the paired catalog runs the same Llama
  3.2 1B build on the Transformers.js WebGPU lane). One model per execution: Llama 3.2 1B creates its ONNX Runtime
  session only in a page whose heap has not held another model
  (`std::bad_alloc` otherwise, the lane's known limitation), and each arm
  already loads in a fresh worker, so a page per model keeps every arm of
  that model on a fresh heap. Run each model as its own series. The
  validator requires every cell of such a run to be that model, and
  refuses a secondary model on a run without `ortModel`; the runner refuses
  either plan before anything loads.
- On localmode.ai:
  `/bench/run?tier=quick&quality=off&runs=5&cooldown=5&cold=off&control=wllama-cpu-ladder&coreThreads=4` and
  `/bench/run?tier=quick&quality=off&runs=3&cooldown=5&cold=off&control=wllama-webgpu-idle`; on a runner
  served from the device that serves the binaries,
  `/bench/run?tier=standard&quality=off&runs=4&cooldown=5&cold=off&control=ort-wasm-binaries&ortBase=http://127.0.0.1:8123/&ortArms=U,P,P0`
  (a public origin fetching from the device meets the browser's local-network rules),
  with `&ortModel=smollm2-135m` or `&ortModel=llama-3.2-1b` for a secondary
  model, and `&queueProbe=off` on the WebGPU idle link to run it without
  the counter.
  A series of `armCount` executions (or a multiple) runs every arm first
  equally often.

### Task sessions (chrome-ai-tasks)

Since 0.10.0. Not a suite run: `runTaskSession()` runs one task over one
item list on the session's systems, one item per call, and produces an
ordinary `BenchRunResult` (`localmode-bench/5`, schema 3, `suite: 'custom'`)
with `harness.control.kind: 'chrome-ai-tasks'`. `runBenchmarkSuite` and
`controlRuntimeOrder` refuse the kind. Export-only like every control kind,
and never filed in the results dataset (the item texts and outputs it
carries are not CC0).

- **`harness.control.tasks`** (`TaskSessionRecord`, `protocol: 'tasks/2'`):
  `phase` (`download | quality | latency | pilot | pilot-sizing`), `task`, `set`
  (`cnndm-test`, `cnndm-reserve`, `xsum-test` for summarize; `flores-devtest`
  for translate and detect-language; `wili-test` for detect-language),
  `subset` (`full | S | R | L | pilot`), `itemList { id, count, sha256 }`
  (SHA-256 over `<id>\t<text sha256>\n` per item; a `pilot-sizing` session
  that ran only the first `limit` items, or `perDirection` per direction,
  adds `limitedTo { count, sha256, limit | perDirection }`; per workload, every
  cell that completed it ran the same number of items, an error cell counts
  its own items (0 when it failed at load) and is data, not a shape error, and
  the workloads add up to `limitedTo.count`), 1-based `sessionIndex`,
  `order`, `systemOrder` (arm ids `<runtimeId>/<systemId>`), `processCold`,
  `repeat` (R only) and `driver` (`TaskDriverRecord`: launch, profile id,
  `chrome://version`, `chrome://components` and `chrome://on-device-internals`
  text and parsed entries, free disk and profile folder bytes, each
  `{ start, end? }`). Any change to options, item lists or rules bumps
  `TASKS_PROTOCOL_VERSION`; archived sessions are never re-scored. A
  submission must carry the current version; `validateRunShape(run, {
  anyProtocol: true })` also reads an archived `tasks/<n>` session.
- **Task protocol history.** `tasks/2` (bench 0.11.0) re-pins the
  translation and language-identification item lists after they were
  re-drawn from FLORES+ devtest (source commit
  `1147e2dc59f37fbb5c22fd8478770de02cd399f9`; whitespace normalised, one
  corrected reference, Chinese as `cmn_Hans`): every `flores-devtest` list
  of `translate` and `detect-language`, the e2e pilot lists cut from them,
  and the `wili-test` file, whose Chinese rows now name `cmn_Hans` (its
  items and item digest unchanged). The summarization
  lists are unchanged. Options and rules are those of `tasks/1` (bench
  0.10.0 and 0.10.1).
- **Order.** `fixed` is Chrome's built-in systems first (the options-of-record
  arm before a `-default` arm), then the fallbacks by lane
  (`transformers-wasm`, `transformers-webgpu`, `transformers-wasm-current`,
  `mediapipe`) and dtype (q8,
  fp16, fp32), arms of equal rank in their given order; `reversed` is the
  exact reverse (`taskSystemOrder()`). `runtimeOrder` is
  `taskRuntimeOrder(systemOrder)`. Cells run arm by arm in `systemOrder`.
- **Cells.** One per (system, lane, workload), `cellId`
  `<runtimeId>/<systemId>/<workloadId>` (e.g.
  `transformers-wasm/opus-mt-en-de@q8/translate-en-de-S`), `workloadKind`
  the session's task, `model.task: 'task'`. `task` (`TaskCellRecord`): `api`,
  `availabilityBefore`, `availabilityAtCreate`, `availabilityAfter`,
  `inputQuota`, `download { events, wallMs, modelFolders?, modelBytesDelta?,
  modelBytesSource?, wholeProfileBytesDelta? }` (since 0.10.1: the model
  folders' own change, from the driver's per-click reading or else the
  session's folder sizes, apart from the whole profile's change; 0.10.0
  files carry the whole-profile `profileBytesDelta`). `load` is
  the `create()` or pipeline load. `iterations` are `TaskIteration`s (an
  `LLMIteration` plus `itemId`, `index`, `chunkMode` `delta |
  cumulative-converted | none`, `outputSha256`, `inputChars`, `inputUsage
  { value, unit: 'chrome-quota' | 'tokens' }`, `sourceSha256`, `source`
  (translation only), `detect` (at most 20 candidates, `und` kept),
  `targetToken` (translation only), `error`, and the input-truncation record
  `inputTruncated`, `inputTokens`, `modelMaxTokens`: all three or none, null
  on a built-in or MediaPipe item, the flag equal to tokens over the limit).
  `transformers-wasm-current` is a task-only lane: Transformers.js on WASM
  from the host's current-releases bundle. A non-streaming item records
  one chunk `{ t: endT, c: text.length }`; a failed item has an empty text.
- **Runner.** Environment, fingerprint, the host's preflight (a failure
  records a `preflight` event and throws `TaskPreflightError`: no result),
  then per cell: availability, `beforeLoad` (a download session waits for
  the click that starts the download), the timed load (or the system's own
  `loadSpan` when the host started its `create()` earlier, inside a user
  activation), an untimed
  `verify()`, the items with a per-item watchdog (summarize 180 s, translate
  60 s, detect 10 s; a timeout is that item's error, `item-error` event,
  nothing retried), availability after, dispose. A pressure gate (30 s cap)
  runs between arms. No warmup item (item 0 of a `processCold` session is
  the process-cold sample, left out of the summaries) and no hidden-tab redo
  (visibility and, with `TraceRecorder({ trackFocus: true })`, focus are
  recorded). **Finalize handshake:** after the last item the runner awaits
  `finalize()`; its captures fill the driver record's `end` readings and
  each download cell's `modelBytesDelta` and `wholeProfileBytesDelta`, and only then are the client
  summaries and the digest computed, so the end captures are inside the
  digest.
- **Summaries.** `firstOutputMs` (first non-empty chunk minus `startT`) only
  from incremental streams, `itemTotalMs` over items that did not fail,
  `itemsFailed`.

Validator rules on a task run:

| Rule | Decision |
| --- | --- |
| protocol, schema 2 or 3, `harness.series` bounds | kept |
| control kind and `runtimeOrder` | adapted: `systemOrder` fixed or reversed and matching `order`, `runtimeOrder` derived from it |
| `wasmLane`, `wllamaBuild`, `runtimeVersions`, `profile` off their kinds | kept |
| `tasks` and `task` (well formed, refused elsewhere), item order and ids, `outputSha256` and `sourceSha256` recomputed, `detect` bounded, the truncation record, cell order | added |
| `quality.outputs` | skipped (a task cell carries no `quality`) |
| iteration base checks (numeric times, chunks array, text at most 20,000) | kept |
| `fingerprint-*`, `load-time-reversed`, `trace-not-monotonic`, `timer-grid`, `env-cross-field`, `software-renderer`, digest | kept |
| `text-chunk-mismatch` | adapted: on deltas, one chunk for a non-streaming item |
| `ttft-implausible` | adapted: streamed summarize and translate items only |
| stream coherence | adapted: per item; first output only from incremental items |
| `client-summary-disagrees` | adapted: `firstOutputMs`, `itemTotalMs` |
| `degenerate-generation`, decode and overall rate envelopes, MMLU and embedding checks | skipped |

### Running a series

- Leave a cool-down between the runs of a series (`cooldown=5` in the
  runner link, five minutes between runs; the parameter is in minutes,
  capped at 30): on a laptop that is still warm from the previous run, the
  Compute Pressure state can reach `serious` or `critical` during the next
  one, and an analysis that excludes runs by their `pressureCriticalFraction`
  would then drop them.
- The runner orders the cells by `harness.control.runtimeOrder` and refuses
  any order that is not the kind's canonical one (and a WASM-lane marker
  without the `wasmLane` its kind requires, or a `wasmLane` on another kind,
  and likewise for `wllamaBuild`),
  so the record names the order the run used. On a paired-arm kind it also
  refuses a marker whose arms are not the kind's rotated list, and orders
  each model's cells by the marker's arm order. Cells, the run policy, validity
  gates, traces and the environment capture are those of a protocol run.

### Never scored

- A control run is not a protocol run: it is never submitted, published or
  scored, which is why the field needed no protocol version. The localmode.ai
  runner offers Export JSON only (`/bench/run?control=order-reversed`,
  `/bench/run?control=fixed-order`, `/bench/run?control=wasm-default`,
  `/bench/run?control=wasm-q8`, `/bench/run?control=wasm-threads`,
  `/bench/run?control=wllama-compat`, `/bench/run?control=current-releases`,
  `/bench/run?control=ort-profile`, `/bench/run?control=llamacpp-profile`,
  `/bench/run?control=wllama-cpu-ladder`, `/bench/run?control=wllama-webgpu-idle`
  or `/bench/run?control=ort-wasm-binaries`, see
  [SETUP.md](./SETUP.md), section 9), the submission route answers 422
  `control-run`, and `aggregateRuns` leaves control runs out of every
  leaderboard row. `isControlRun(run)` is the check.
- Control runs are kept in the dataset under `controls/`, never indexed (see
  [Results dataset](#results-dataset)). The analysis CLI reads them like any
  run file: `runs.csv` names their kind and order, and `leaderboard.csv`
  leaves them out.

## Server-side validation

`validateSubmission(run)` recomputes every statistic from the raw trace and
applies the versioned plausibility rules (monotonicity, decode-rate and
end-to-end-rate envelopes, stream-coherence gating, the
degenerate-generation check, MMLU recomputation from stored outputs,
timer-grid conformance, cross-field environment consistency,
calibration-check sanity).

## What a public run file may carry

The environment capture reads what the browser discloses about the device,
but a public file must not identify a device. Schema 3 therefore does not
capture the time zone, UTC offset or calendar (only the BCP 47 locale tag),
the language list, the battery's exact level or time-to-full (the level is
kept to the quarter, plus whether it is charging), or display preferences.
`scrubRunForPublication(run)` is the one rule for this: it strips the
submission nonce and, for a run captured under an earlier schema, removes
those fields (`changed` tells the caller to recompute the digest and stamp
`scrubbedAt`). The run digest covers everything except `digest` and `nonce`,
so a published file verifies without the credential it was submitted with;
`verifyRunDigest` also accepts the pre-schema-3 rule for files that still
carry a nonce.

## Results dataset

Community submissions are stored in a public GitHub repository
(https://github.com/LocalMode-AI/LocalMode-Bench):

```
runs/YYYY/MM/<runId>.json    verified submissions (auto-published)
quarantine/YYYY/MM/<runId>.json  flagged submissions (public, hidden from charts)
index/summary.json           aggregated leaderboard rows (rebuilt on write)
index/errata.json            published cells excluded from every aggregate, with a reason
controls/<kind>/<YYYY-MM-DD>/<runId>.json  control runs (harness.control), never indexed
```

`controls/` holds control runs (see [Control runs](#control-runs)), filed by
kind and by the UTC date of `createdAt`. They are never submitted, so the
submission API never writes there: a maintainer files exported control runs
into a clone with `apps/ui/scripts/collect-control-runs.ts` (SETUP.md,
section 9). They never appear in `index/summary.json` and never on the
leaderboard.

The submission API's environment variables (`BENCH_GITHUB_REPO`,
`BENCH_GITHUB_TOKEN`, `BENCH_NONCE_SECRET`) are in [SETUP.md](./SETUP.md),
section 3. Without a token the API answers 503 and the runner still offers
local JSON export - runs are never lost.

## Errata

A published cell that turns out not to measure what the protocol describes
is excluded, never re-scored. `index/errata.json` is a JSON array of
`ErratumEntry` objects:

| Field | Meaning |
| --- | --- |
| `runId` | The run the cells belong to |
| `cellIds` | Non-empty list of that run's cell ids (`runtime/model/workload`), each recorded `ok` |
| `reason` | Why the cells are excluded, for a reader of the dataset |
| `recordedAt` | When the erratum was recorded (ISO 8601 date or date-time) |
| `reference` | Where the evidence is documented (a README section, an issue, a commit) |

An entry names only `ok` cells: a cell with any other status already enters
no aggregate, so it needs no entry. `validateErrata(errata, runs)` refuses a
malformed list (`validateErrataShape`), a run the dataset does not hold, a
cell the run does not have, a non-`ok` cell, and a cell listed twice; the
leaderboard, `apps/ui/scripts/rebuild-bench-index.ts` and the analysis CLI
all apply it and refuse an errata file that fails. The run files are not
changed. `aggregateRuns(runs, minSubmissions, errata)` and
`aggregateRunsWithErrata(runs, { errata })` leave listed cells out of every
median and count them: each `LeaderboardRow` carries `excludedByErratum`
(a row whose every cell is excluded stays, with `submissions: 0`), and
`aggregateRunsWithErrata` also returns the total (`{ cells, runs }`), which
the leaderboard API reports as `excludedByErratum`. Errata change no
measurement rule, so they never bump the protocol version. How a maintainer
records one is in [SETUP.md](./SETUP.md), section 5.

## Known limitation: the shared ONNX Runtime heap

The Transformers.js lanes share one ONNX Runtime WASM instance per page, and
its heap never shrinks. Under system memory pressure - a standard suite peaks
near 9 GB of JS heap and a thorough suite above 8 GB, so a 16 GB machine with
other applications open is already at the edge - a large-model session
creation can fail with `std::bad_alloc`, and once one ORT session fails every
later ORT session in the page fails too. Such cells are recorded as errors
with their `error.cause` and `memory.atError` sample, never as data. The
deterministic execution order does not change this. Isolating each
Transformers.js model in its own worker is the structural fix and is future
work.

## Analysis tooling

```ts
import { aggregateRuns, aggregateRunsWithErrata, rowsToCSV, runsToLongCSV, runsToCellsCSV, runsToRunsCSV } from '@localmode/bench';
```

`runsToLongCSV(runs)` emits one row per timed iteration with full device
identity columns - feed it directly to R/pandas. It carries
`overallCharsPerSec` and `streamIncremental` per iteration and leaves TTFT /
decode blank for non-incremental ones; `rowsToCSV(rows)` (leaderboard rows)
carries `overallCharsPerSec` and `qualityParseRate`.

`npx tsx packages/bench/scripts/analyze.ts <runs-dir> [out-dir] [--errata <file> | --no-errata]`
writes all of them for a clone of the dataset: `leaderboard.csv`
(`rowsToCSV`), `iterations.csv` (`runsToLongCSV`), `cells.csv`
(`runsToCellsCSV`), `runs.csv` (`runsToRunsCSV`), `validation.txt` and
`errata.txt` (the errata file applied, the excluded-by-erratum tally, and
each excluded cell with its reason). The CLI applies the dataset's
`index/errata.json` (found in `<runs-dir>/index/` or next to `<runs-dir>`,
or named with `--errata`; `--no-errata` applies none) to `leaderboard.csv`
only; the other exports keep every cell. An errata file that fails
`validateErrata` against the runs read stops the CLI before anything is
written. Run files are read in sorted path order (an `index/` directory is
never read as runs); rows follow run order, then cell order, then iteration
order. A field the record does not carry is an empty string, never zero.

## CSV columns

New columns are only ever appended, so a reader that addresses columns by
name or by position keeps working.

**leaderboard.csv**, appended after `provisional`:

| Column | Meaning |
| --- | --- |
| `excludedByErratum` | Since 0.9.11: cells of the row's key listed in `index/errata.json`, left out of every median of the row; `0` when none. A row whose every cell is listed has `submissions` 0 and no metric |

**iterations.csv**, appended after `status` (one row per timed iteration; a
cell without timed iterations keeps one placeholder row):

| Column | Meaning |
| --- | --- |
| `cellId` | `runtime/model/workload`; joins to `cells.csv` with `runId` |
| `chunkCount` | Chunks in the trace, empty chunks included (LLM lanes) |
| `generatedTokensApprox` | `providerUsage.outputTokens`, when the runtime reported usage |
| `generatedTokensFidelity` | `providerUsage.fidelity`: `measured`, `estimated` or `chunk-count` |
| `tokensPerSecApprox` | Chunks after the first visible chunk over the decode window (first visible chunk to last chunk), one chunk counted as one token. The per-iteration value whose median the cell summary reports as `decodeChunksPerSec`; empty unless every iteration of the cell passes the stream-coherence gate, the rule the leaderboard applies |
| `finishReason` | The runtime's finish reason (`length`, `stop`, ...) |
| `gates` | Validity gates that fired during the iteration, joined with `\|` |
| `embedCount` | Texts embedded in the iteration (embedding lanes) |

**cells.csv**, one row per cell, every status:

| Column | Meaning |
| --- | --- |
| `runId`, `protocol`, `cellId`, `runtimeId`, `runtimeVersion`, `benchModelId`, `workloadId`, `workloadKind`, `resolvedBackend`, `status` | Cell identity and outcome |
| `invalidReasons` | Why the cell is invalid or skipped, joined with `\|` |
| `iterationCount`, `discardedIterationCount`, `attemptCount` | Timed iterations kept, iterations discarded for a hidden tab, failed attempts before the recorded outcome |
| `warmupMs` | Untimed warmup duration |
| `loadMs` | Load duration (`load.endT - load.startT`); empty when the cell reused a loaded model |
| `loadCached` | Cache probe before the load: `true` warm, `false` cold, empty when unknown |
| `loadDeclaredBytes` | Catalog-declared download size |
| `loadProgressEvents` | Number of load progress samples recorded |
| `loadProgressSpanMs` | Time from the first to the last progress sample |
| `n_threads`, `n_threads_used`, `multithread`, `n_ctx`, `n_gpu_layers`, `offloadedLayers`, `webgpu_adapter`, `cache_prompt`, `mmproj` | The llama.cpp lanes' `runtimeConfig` (requested threads, the pool built, context size, GPU layers requested and llama.cpp's offload report, ...; since 0.9.9 `gpu_fallback` and since 0.9.13 `wllamaBuild` are in the run file only, not columns) |
| `dtype`, `device`, `worker` | The Transformers.js lanes' `runtimeConfig` (the WASM lane's `numThreads` is in the run file only, not a column) |
| `memoryBaseline`, `memoryPostLoad`, `memoryPostRun`, `memoryAtError` | Memory samples in bytes at the protocol points and when the cell errored |
| `memoryApi` | The API that measured them: `uaSpecific`, `legacyHeap`, `mixed` (since 0.11.2, values from both; see `memorySources`) or `none`. Before 0.11.2 this was the API the page offered, not the one that answered: a UA-specific measurement that timed out or failed fell back to the legacy JS heap (`performance.memory.usedJSHeapSize`, WebAssembly memory left out) and the cell still read `uaSpecific`, so treat an archived `uaSpecific` value well below the model's size as a legacy-heap value |
| `qualityTaskId`, `qualityScore`, `qualityN`, `qualityParseRate` | Quality-lane result |
| `errorName`, `errorMessage`, `errorCause` | The error that ended the cell |
| `cellStartedAt`, `cellEndedAt` | Since 0.9.3: when the cell began and ended, as ISO 8601 UTC wall-clock times rounded to the millisecond (`2026-09-25T05:36:10.630Z`). Start and end are the earliest and latest page-relative timestamp the cell records: `load.startT` and `load.endT`, the load progress samples, `load.endT + warmupMs` (a lower bound of the warmup end), `startT` and `endT` of every kept and discarded iteration, and the `at` of every failed attempt. A page time `t` maps to `createdAt - (suiteEnd - t)`, where `suiteEnd` is the `t` of the run's last `suite-end` event: the runner stamps `createdAt` right after recording that event, in the same synchronous step, so the offset between them is below a millisecond. The span never reaches past what the cell recorded, so the first cell of a model group starts at its load, and the untimed tail of a cell (the part of a failed attempt after its last record) is not covered. Both empty on a skipped cell, on a cell that records no timestamp (a quality cell that reuses the model an earlier cell loaded and has no failed attempt: the quality lanes record no timing), and on a run without a `suite-end` event. The mapping assumes `performance.now()` advanced with the wall clock through the run; a device that slept mid-run shifts the cells before the sleep later by the time asleep on browsers that pause `performance.now()` during sleep |
| `memorySources` | Since 0.11.2: the API that produced each memory value, `<point>:<api>` joined with `\|` in protocol order (`baseline:uaSpecific\|postLoad:legacyHeap\|postRun:legacyHeap`), from the cell's `memory.sources`; empty on a cell that records none (every run before 0.11.2) |
| `arm` | Since 0.12.0, after `memorySources`: the arm of a paired-arm control run the cell ran under (`cell.arm`); empty elsewhere. The cell's other arm fields (`wllamaVersion`, `libllamaVersion`, `wllamaBuild`, `rpc_workers`, `webgpu_*`, `ortWasmUrl`, `ortWasmSha256`, and since 0.13.0 `threadCalibration`) are in the run file only; the calibrated arm's chosen count is its `n_threads` |

**runs.csv**, one row per run:

| Column | Meaning |
| --- | --- |
| `runId`, `createdAt`, `protocol`, `schemaVersion` | Run identity |
| `harnessName`, `harnessVersion`, `harnessAppVersion`, `harnessCommit` | The build that produced the run |
| `suite` | `quick`, `standard`, `thorough` or `custom` |
| `qualityLane` | Whether the run planned any quality cell |
| `deviceClass`, `deviceSubclass` | As in the leaderboard |
| `browser`, `browserVersion`, `browserEngine`, `os`, `osVersion`, `osArchitecture`, `deviceType` | Browser, OS and form factor |
| `hardwareConcurrency`, `coresClamped`, `deviceMemoryGB`, `deviceMemoryCapped` | CPU and memory signals, with their clamp and cap flags |
| `screenWidth`, `screenHeight`, `screenDpr` | Screen size and pixel ratio |
| `gpuAvailable`, `gpuVendor`, `gpuArchitecture`, `gpuDevice`, `gpuDescription`, `gpuIsFallbackAdapter`, `gpuModel` | WebGPU adapter identity and the GPU model from the WebGL renderer |
| `crossOriginIsolated`, `timerResolutionUs`, `fingerprintMflops` | Page isolation, timer grid, hardware fingerprint |
| `cellsTotal`, `cellsOk`, `cellsInvalid`, `cellsError`, `cellsSkipped` | Cell counts by status |
| `suiteDurationMs` | `suite-end` minus `suite-start` |
| `scrubbedAt` | When the publication scrub rewrote the file, if it did |
| `validationOk`, `validationFlags` | `validateSubmission` verdict and its flags as `severity:code`, joined with `\|` |
| `seriesId`, `seriesIndex`, `seriesCount` | `harness.series` (since 0.9.0): the series the run belongs to and its 1-based position in it; empty on a run outside a series |
| `coldStart` | `harness.coldStart` (since 0.9.0): `provider-caches-cleared` when the run started right after the page cleared its providers' model caches; empty otherwise |
| `seriesCooldownMs`, `seriesIdleBeforeMs` | `harness.series.cooldownMs` and `harness.series.idleBeforeMs` (since 0.9.1): the cool-down configured for the series and the idle time measured before this run, in ms; empty when not recorded (idle time is absent on run 1) |
| `pressureSamples` | Number of `pressure-change` trace events (Compute Pressure state transitions the runner recorded; the observer samples once a second and records only changes); 0 when the browser has no Compute Pressure API |
| `pressureCriticalFraction`, `pressureSeriousFraction`, `pressureFairFraction`, `pressureNominalFraction` | Fraction of the suite wall time (`suite-end` minus `suite-start`) spent in each Compute Pressure state, from `pressureStateFractions()`, rounded to four decimals. The state at `suite-start` is the last change at or before it; time before the first known state counts toward none, so the four sum to less than 1 when the first sample arrived mid-suite. Empty when the run has no sample or no complete suite span |
| `rv_*` | One column per runtime package in `harness.runtimeVersions` across all runs, named by `runtimeVersionColumn()` (`@huggingface/transformers` becomes `rv_huggingface_transformers`), sorted by name |
| `powerCharging` | Since 0.9.3, after the `rv_*` columns: `environment.power.charging`, `true` or `false`; empty when the browser has no Battery API (`batterySupported: false`: Safari, Firefox, every iOS browser) |
| `powerLevel` | Since 0.9.3: `environment.power.level`, the battery level rounded to the quarter (0, 0.25, 0.5, 0.75, 1) that schema 3 keeps; empty without the Battery API |
| `reportedGpu` | Since 0.9.4, after `powerLevel`: `environment.userReportedHardware.gpu`, the graphics card or chip a paid-study participant typed (self-reported, normalized by `sanitizeReportedGpu()`); empty when absent |
| `reportedChassis` | Since 0.9.4: `environment.userReportedHardware.chassis`, `laptop`, `desktop` or `other`; empty when absent |
| `reportedRamGB` | Since 0.9.4: `environment.userReportedHardware.ramGB`, the reported RAM bucket in GB (the top bucket "128 GB or more" is 128); empty when absent or answered "Not sure" (`null`) |
| `reportedOtherApps` | Since 0.9.4: `environment.userReportedHardware.otherAppsRunning`, `true` or `false`; empty when absent |
| `controlKind`, `controlRuntimeOrder` | Since 0.9.6, after `reportedOtherApps`: `harness.control.kind` (`order-reversed`, since 0.9.7 `fixed-order`, since 0.9.8 `wasm-default`, since 0.9.9 `wasm-q8` and `wasm-threads`) and the runtime order the control run used, joined by `>`; empty on a protocol run. `leaderboard.csv` never includes a control run |
| `controlArms`, `controlArmRotation` | Since 0.12.0, after `controlRuntimeOrder`: on a paired-arm control run, the arm ids in the order they ran, joined by `>`, and `harness.control.armRotation`; empty elsewhere. The marker's other fields (`deviceCoreThreads`, `ortWasmBase`, and since 0.13.0 `threadCalibration`, `queueProbe`, `ortModel`) are in the run file only |
