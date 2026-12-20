/**
 * Protocol types for the LocalMode LocalMode Bench — the cross-runtime in-browser
 * AI benchmark. A `BenchRunResult` is the unit of submission: it carries raw
 * per-chunk timing traces (never just client-computed aggregates) so that all
 * published statistics can be recomputed and audited server-side.
 */

/** Protocol identifier embedded in every result. Bump only with a spec change. */
export const BENCH_PROTOCOL_VERSION = 'localmode-bench/7';

/**
 * Protocol versions the public leaderboard aggregates, newest first. Rows never
 * mix versions; each row carries its own. v5 stays beside v7 because v6 and v7
 * changed only the llama.cpp lanes and the Chrome AI lane (v6: the wllama 4
 * runtime, its build record and one Prompt API session per call; v7: the
 * llama.cpp lanes generate with the requested sampling settings, greedy at
 * temperature 0), so the other lanes measure identically and the v5 archive
 * remains readable next to the current rows. v6 received no runs.
 */
export const LEADERBOARD_PROTOCOL_VERSIONS: readonly string[] = ['localmode-bench/7', 'localmode-bench/5'];

/** Result JSON schema version (independent of the protocol semantics version). */
export const BENCH_SCHEMA_VERSION = 3;

/** Schema versions a submission may carry: the current one and the one a page built before the last schema change still sends. */
export const ACCEPTED_SCHEMA_VERSIONS: readonly number[] = [2, 3];

/** Benchmark suite presets. `custom` = user-picked cells. */
export type BenchSuiteId = 'quick' | 'standard' | 'thorough' | 'custom';

/**
 * A benchmark runtime lane. Transformers.js is split into two lanes because
 * WebGPU vs WASM is the core comparison axis.
 */
export type BenchRuntimeId =
  | 'transformers-webgpu'
  | 'transformers-wasm'
  | 'webllm'
  /** llama.cpp WASM on the CPU (`n_gpu_layers: 0`); before protocol v3 this lane silently ran on WebGPU where available. */
  | 'wllama'
  /** llama.cpp WASM with every layer offloaded to WebGPU. */
  | 'wllama-webgpu'
  | 'litert'
  | 'chrome-ai'
  | 'mediapipe'
  /**
   * Task sessions only (since bench 0.10.0): Transformers.js on the WASM
   * device loaded from the host's current-releases bundle, a secondary
   * fallback lane beside `transformers-wasm`. Never in a suite run.
   */
  | 'transformers-wasm-current';

/** Workload kinds. Quality lanes are separate from timed performance lanes. */
export type BenchWorkloadKind =
  | 'llm-generate'
  | 'embed-single'
  | 'embed-batch'
  | 'quality-mmlu'
  | 'quality-sts'
  /** Task API workloads of a `chrome-ai-tasks` control run (since bench 0.10.0): one item per call. */
  | 'summarize'
  | 'translate'
  | 'detect-language';

/** A fixed LLM generation workload (public prompt, deterministic settings). */
export interface LLMWorkloadSpec {
  id: string;
  kind: 'llm-generate';
  /** Human-readable label, e.g. "Chat pp128/tg128". */
  label: string;
  prompt: string;
  systemPrompt?: string;
  /**
   * Approximate prompt token count (reference estimate; exact counts are
   * tokenizer-specific and computed post-hoc from the stored prompt).
   */
  approxPromptTokens: number;
  /** Generation budget. Decode metrics use the actual generated length. */
  maxTokens: number;
  /** Always 0 for performance runs (deterministic where the runtime allows). */
  temperature: number;
}

/** A fixed embedding workload over deterministic public texts. */
export interface EmbedWorkloadSpec {
  id: string;
  kind: 'embed-single' | 'embed-batch';
  label: string;
  /** Fixed input texts. Length 1 for single-latency, N for batch throughput. */
  texts: string[];
}

/** Quality-fidelity workloads (temp 0, scored, untimed-region rules relaxed). */
export interface QualityWorkloadSpec {
  id: string;
  kind: 'quality-mmlu' | 'quality-sts';
  label: string;
  /** Number of items to evaluate (subset of the bundled dataset). */
  items: number;
}

export type BenchWorkloadSpec = LLMWorkloadSpec | EmbedWorkloadSpec | QualityWorkloadSpec;

/** Static reference to a model as benchmarked in one runtime lane. */
export interface BenchModelRef {
  /** Cross-runtime pairing id, e.g. "qwen3-0.6b" — same weights family. */
  benchModelId: string;
  runtimeId: BenchRuntimeId;
  /** The provider-native model id passed to the runtime. */
  providerModelId: string;
  displayName: string;
  /** "llm", "embedding", or "task" (a task API system of a `chrome-ai-tasks` control run, since bench 0.10.0). */
  task: 'llm' | 'embedding' | 'task';
  parameterCount?: string;
  quantization?: string;
  sizeBytes?: number;
  contextLength?: number;
  /** Direct model URL when applicable (wllama GGUF, litert). */
  url?: string;
  requiresWebGPU?: boolean;
  /**
   * Appended to the quality-lane instruction line for every runtime of this
   * pairing (e.g. " /no_think" to hold Qwen3 in non-thinking mode). Uniform
   * across runtimes by construction, so fidelity comparisons stay valid.
   */
  qualityPromptSuffix?: string;
}

/** One recorded stream chunk: wall-clock timestamp + delta length in chars. */
export interface BenchChunk {
  /** `performance.now()` at chunk receipt (ms, page-relative). */
  t: number;
  /** Character length of this chunk's text delta. */
  c: number;
}

/** Provider-reported usage, recorded as auxiliary data (often estimated). */
export interface ProviderUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  /** How trustworthy the provider counts are for this runtime. */
  fidelity: 'measured' | 'estimated' | 'chunk-count';
}

/** One timed LLM generation iteration with its raw trace. */
export interface LLMIteration {
  /** `performance.now()` just before the stream is requested. */
  startT: number;
  /** Per-chunk receipt trace. TTFT derives from the first entry with c > 0. */
  chunks: BenchChunk[];
  /** `performance.now()` after the terminal chunk. */
  endT: number;
  /** Full generated text (enables post-hoc exact tokenization + auditing). */
  text: string;
  providerUsage?: ProviderUsage;
  finishReason?: string;
  /** Validity-gate events that fired during this iteration (empty = valid). */
  gates: string[];
}

/** One timed embedding iteration. */
export interface EmbedIteration {
  startT: number;
  endT: number;
  /** Number of texts embedded in this iteration. */
  count: number;
  /** Embedding dimensions reported by the model. */
  dimensions: number;
  gates: string[];
}

/** Model-load phase record for a cell (null when the cell reused a live model). */
export interface LoadRecord {
  /** Provider cache probe before load: true=warm, false=cold, undefined=unknown. */
  cached: boolean | undefined;
  startT: number;
  endT: number;
  /** Progress milestones (coarse, at most ~50 samples). */
  progress?: Array<{ t: number; pct: number }>;
  /** Catalog-declared download size, when known. */
  declaredBytes?: number;
}

/** Memory sampling at protocol points (Chromium-only APIs; absent elsewhere). */
export interface MemorySample {
  /** Bytes reported at suite baseline, after load, after timed runs. */
  baseline?: number;
  postLoad?: number;
  postRun?: number;
  /** Bytes at the moment a cell errored (load or workload failure). */
  atError?: number;
  /**
   * The API that produced the recorded values: `uaSpecific`
   * (`performance.measureUserAgentSpecificMemory()`, WebAssembly memory
   * included), `legacyHeap` (`performance.memory.usedJSHeapSize`, the JS heap
   * only, read when the UA-specific measurement timed out, failed or is not
   * offered), or `mixed` when the values came from both (see `sources`).
   * With no value recorded, the API the page offered. Before bench 0.11.2 it
   * was always the API the page offered, so an archived `uaSpecific` may
   * label values that came from the legacy heap.
   */
  api: 'uaSpecific' | 'legacyHeap' | 'mixed' | 'none';
  /** Since bench 0.11.2: the API that produced each recorded value. */
  sources?: Partial<Record<'baseline' | 'postLoad' | 'postRun' | 'atError', 'uaSpecific' | 'legacyHeap'>>;
}

/** Quality lane outcome attached to a cell. */
export interface QualityResult {
  taskId: string;
  /** Primary score: accuracy (MMLU) or Spearman rho (STS). */
  score: number;
  n: number;
  /** Per-item correctness or per-pair cosine, for auditability. */
  details?: number[];
  /**
   * Raw model outputs per item (MMLU lanes; capped at 400 chars each) so the
   * score is recomputable server-side and parse failures are auditable.
   */
  outputs?: string[];
  /** Fraction of items whose answer was parseable (MMLU lanes). */
  parseRate?: number;
}

export type BenchCellStatus = 'ok' | 'invalid' | 'error' | 'skipped';

/** One benchmark cell: (runtime x model x workload) with its raw iterations. */
export interface BenchCellResult {
  /** `${runtimeId}/${benchModelId}/${workloadId}` */
  cellId: string;
  runtimeId: BenchRuntimeId;
  runtimeVersion?: string;
  model: BenchModelRef;
  workloadId: string;
  workloadKind: BenchWorkloadKind;
  /** Backend actually used (probed, never the requested one). */
  resolvedBackend: string;
  /**
   * Runtime configuration the adapter reports once the model is loaded
   * (thread count, GPU layers requested and llama.cpp's offload report,
   * dtype, the LiteRT model revision and bytes read, the wllama build a
   * llama.cpp cell ran on as `wllamaBuild` (see `WllamaBuild`) with the
   * runtime's `wllamaVersion` and `libllamaVersion`, ...): the
   * equal-care record for the lane, per cell.
   */
  runtimeConfig?: Record<string, string | number | boolean>;
  load: LoadRecord | null;
  /** Untimed warmup duration (ms), when a warmup ran. */
  warmupMs?: number;
  iterations: LLMIteration[] | EmbedIteration[];
  /**
   * Timed iterations the tab was hidden during, kept with their gates for
   * auditability and repeated once the tab was visible again; never scored.
   */
  discardedIterations?: Array<LLMIteration | EmbedIteration>;
  memory?: MemorySample;
  quality?: QualityResult;
  status: BenchCellStatus;
  invalidReasons?: string[];
  /**
   * Failed attempts that preceded the recorded outcome (a watchdog timeout, a
   * provider error), oldest first. The runner retries a cell up to the
   * policy's `maxAttempts`; nothing is retried silently.
   */
  attempts?: Array<{ error: NonNullable<BenchCellResult['error']>; at: number }>;
  /**
   * Profile of the cell on a profile control run (since bench 0.9.14):
   * `ort-operators` on the Transformers.js cells of an `ort-profile` run,
   * `llamacpp-delivery` on the llama.cpp cells of a `llamacpp-profile` run,
   * `webgpu-queue` on the llama.cpp CPU cells of a `wllama-webgpu-idle` run
   * (since 0.12.0). Aggregated and bounded in size; absent on every other run
   * and cell.
   */
  profile?: BenchCellProfile;
  /**
   * The arm of a paired-arm control run (`wllama-cpu-ladder`,
   * `wllama-webgpu-idle`, `ort-wasm-binaries`; since bench 0.12.0) the cell
   * ran under: one of the ids in `harness.control.arms`. Required on every
   * cell of those kinds, whose `cellId` ends `@<arm>`; absent on every other
   * run.
   */
  arm?: string;
  /**
   * What the thread calibration measured (since bench 0.13.0): set on every
   * cell of the `wllama-cpu-ladder` calibrated arm (`4.1.0-main-cal`) whose
   * model loaded, whose `runtimeConfig.n_threads` is the chosen count; absent
   * on every other cell. The calibration runs untimed before the load
   * (`LLMRuntimeAdapter.prepareLoad`), so the cell's `load` span covers the
   * final load at the chosen count only.
   */
  threadCalibration?: ThreadCalibrationRecord;
  /**
   * Task API record of a cell of a `chrome-ai-tasks` control run (since bench
   * 0.10.0): the API, its availability around `create()`, `inputQuota` and the
   * download capture. Required on every cell of that kind and refused on any
   * other run. The cell's `iterations` are `TaskIteration`s, one per item.
   */
  task?: TaskCellRecord;
  /** Error that ended the cell; `cause` carries the wrapped provider error's message when present. */
  error?: {
    name: string;
    message: string;
    /** Message of the wrapped provider error, when the thrown error carried a `cause`. */
    cause?: string;
    /** `name` of the wrapped provider error (e.g. wllama's `RuntimeError` for a WASM abort). */
    causeName?: string;
    /** Stack of the wrapped provider error, capped at 4,000 characters; a WASM abort names its frame only here. */
    causeStack?: string;
  };
}

/**
 * Trace events global to the suite run (validity accounting).
 *
 * Screen wake lock: `wakelock-acquired` when the lock is granted (detail
 * `user-activation` when it was granted on a user interaction after a denial,
 * since 0.9.2), `wakelock-released` when it ends, and `wakelock-denied` (since
 * 0.9.2; detail: the error name, e.g. `NotAllowedError`) when the request at
 * the start of the run is rejected. WebKit grants the lock only with a user
 * activation, so a run started without one (a series run after its reload)
 * records a denial there. A run with none of the three either predates 0.9.2
 * or ran where `environment.apis.wakeLock` is false.
 */
export interface TraceEvent {
  t: number;
  type:
    | 'suite-start'
    | 'suite-end'
    | 'visibility-hidden'
    | 'visibility-visible'
    | 'wakelock-acquired'
    | 'wakelock-released'
    | 'wakelock-denied'
    | 'pressure-change'
    | 'gpu-device-lost'
    | 'cooldown-start'
    | 'cooldown-end'
    | 'cell-timeout'
    | 'cell-retry'
    | 'iteration-redo'
    | 'profile-error'
    /** Window focus lost / regained (recorded on `chrome-ai-tasks` runs only, since bench 0.10.0). */
    | 'focus-lost'
    | 'focus-gained'
    /** An item of a task cell failed (detail: `<cellId> <itemId>: <error name>`; since bench 0.10.0). */
    | 'item-error'
    /** The preflight of a task session (detail: `ok` or `failed: <reason>`; since bench 0.10.0). */
    | 'preflight'
    | 'abort';
  detail?: string;
}

/** Browser identification with its provenance. */
export interface BrowserInfo {
  name: string;
  version: string;
  source: 'ua-ch' | 'ua-parse';
  brands?: Array<{ brand: string; version: string }>;
  /** Rendering engine, derived from the UA (Blink / Gecko / WebKit). */
  engine?: 'Blink' | 'Gecko' | 'WebKit' | 'unknown';
  /** `navigator.vendor` (e.g. "Google Inc.", "Apple Computer, Inc."). */
  vendor?: string;
  /** `navigator.webdriver` — true under browser automation. */
  webdriver?: boolean;
  /** `navigator.pdfViewerEnabled`, a cheap headless/kiosk signal. */
  pdfViewerEnabled?: boolean;
}

/** OS identification. Version is 'unknown-frozen' on engines with frozen UAs. */
export interface OSInfo {
  platform: string;
  version: string;
  architecture?: string;
  bitness?: string;
  /** Device model from UA-CH (Android only; empty elsewhere by spec). */
  model?: string;
  /** Whether the OS is running in a WoW64-style emulation layer (UA-CH `wow64`). */
  wow64?: boolean;
  /** `navigator.platform` (legacy, frozen but still informative: "MacIntel", "Win32", "iPhone"). */
  navigatorPlatform?: string;
}

/** Form-factor classification, derived from UA-CH form factors, the UA, and touch. */
export type DeviceType = 'phone' | 'tablet' | 'desktop' | 'xr' | 'tv' | 'unknown';

/** Device / form-factor signals. */
export interface DeviceInfo {
  type: DeviceType;
  /** UA-CH `mobile` bit (Chromium) or a UA-derived guess elsewhere. */
  mobile: boolean;
  /** UA-CH `formFactors` (Chromium 125+): Desktop / Mobile / Tablet / XR / EInk / Watch / Automotive. */
  formFactors?: string[];
  /** `navigator.maxTouchPoints`. */
  maxTouchPoints: number;
  /** `(pointer: coarse)` media query — primary input is a touch surface. */
  pointerCoarse?: boolean;
  /** `(hover: none)` media query — no hover-capable primary input. */
  hoverNone?: boolean;
  /** Standalone / fullscreen display mode (installed PWA or kiosk). */
  displayMode?: string;
}

/** WebGPU adapter identity + selected limits (all fields may be empty strings). */
export interface GPUInfo {
  available: boolean;
  vendor?: string;
  architecture?: string;
  device?: string;
  description?: string;
  /** Adapter-reported subgroup sizes (Chromium 130+ `info.subgroupMinSize/MaxSize`). */
  subgroupMinSize?: number;
  subgroupMaxSize?: number;
  isFallbackAdapter?: boolean;
  features?: string[];
  limits?: Record<string, number>;
  /** `navigator.gpu.getPreferredCanvasFormat()`. */
  preferredCanvasFormat?: string;
  /** WGSL language features the implementation reports (`navigator.gpu.wgslLanguageFeatures`). */
  wgslLanguageFeatures?: string[];
}

/** WebGL identity + capacity signals (a second, older GPU identity channel). */
export interface WebGLInfo {
  /** Best context available: 'webgl2', 'webgl', or null when neither creates. */
  contextKind: 'webgl2' | 'webgl' | null;
  /** UNMASKED_VENDOR_WEBGL when the debug extension exists, else VENDOR. */
  vendor?: string;
  /** UNMASKED_RENDERER_WEBGL when the debug extension exists, else RENDERER. */
  renderer?: string;
  version?: string;
  shadingLanguageVersion?: string;
  maxTextureSize?: number;
  maxRenderbufferSize?: number;
  maxVertexUniformVectors?: number;
  maxFragmentUniformVectors?: number;
  /** Number of extensions exposed (identity signal without shipping the whole list). */
  extensionCount?: number;
  /** Whether the renderer string names a software rasterizer (SwiftShader, llvmpipe, ...). */
  softwareRenderer?: boolean;
}

/**
 * WebAssembly proposal support, each probed by validating a canonical module
 * (the same byte sequences `wasm-feature-detect` uses). Missing keys mean the
 * probe itself failed, not that the feature is absent.
 */
export interface WasmFeatureSupport {
  simd: boolean;
  relaxedSimd: boolean;
  threads: boolean;
  bulkMemory: boolean;
  exceptions: boolean;
  /** Exception handling with `exnref` (the newer, standardized form). */
  exceptionsFinal: boolean;
  extendedConst: boolean;
  gc: boolean;
  memory64: boolean;
  multiMemory: boolean;
  multiValue: boolean;
  mutableGlobals: boolean;
  referenceTypes: boolean;
  saturatedFloatToInt: boolean;
  signExtensions: boolean;
  tailCall: boolean;
  typedFunctionReferences: boolean;
  /** 128-bit wide arithmetic (`i64.add128` family). */
  wideArithmetic: boolean;
  /** JavaScript Promise Integration (`WebAssembly.Suspending`). */
  jspi: boolean;
  /** Type reflection (`WebAssembly.Function`). */
  typeReflection: boolean;
  /** `WebAssembly.compileStreaming` exists. */
  streamingCompilation: boolean;
  /** JS String Builtins (`js-string` import module), probed via the imports/builtins option. */
  jsStringBuiltins: boolean;
  /** Type-level `WebAssembly.Memory` growth limit reachable in this engine (pages of 64 KiB). */
  maxMemoryPages?: number;
}

/**
 * Availability of the browser APIs the runtimes and the analysis care about.
 * Each entry is a plain presence check (the feature exists on this page),
 * not a functional test. Chrome Built-in AI is reported by its
 * `availability()` string where the API exists.
 */
export interface APIAvailability {
  webgpu: boolean;
  webgl2: boolean;
  webnn: boolean;
  /** OPFS: `navigator.storage.getDirectory` exists AND resolved. */
  opfs: boolean;
  /** Result of `navigator.storage.persisted()` where supported. */
  persistedStorage?: boolean;
  indexedDB: boolean;
  cacheApi: boolean;
  serviceWorker: boolean;
  webWorkers: boolean;
  offscreenCanvas: boolean;
  webLocks: boolean;
  broadcastChannel: boolean;
  wakeLock: boolean;
  computePressure: boolean;
  performanceMemory: boolean;
  measureUserAgentSpecificMemory: boolean;
  schedulerYield: boolean;
  webCodecs: boolean;
  audioWorklet: boolean;
  mediaDevices: boolean;
  webTransport: boolean;
  /** Chrome Built-in AI (Gemini Nano) surfaces, by `availability()` verdict when reachable. */
  promptApi?: string;
  summarizerApi?: string;
  translatorApi?: string;
  languageDetectorApi?: string;
}

/** Network Information API (Chromium + Android) snapshot at capture time. */
export interface NetworkInfo {
  supported: boolean;
  effectiveType?: string;
  /** Connection type (wifi / cellular / ethernet / ...) where the UA exposes it. */
  type?: string;
  downlinkMbps?: number;
  rttMs?: number;
  saveData?: boolean;
  online?: boolean;
}

/** Display / viewport snapshot. */
export interface DisplayInfo {
  width: number;
  height: number;
  availWidth?: number;
  availHeight?: number;
  dpr: number;
  colorDepth?: number;
  orientation?: string;
  viewportWidth?: number;
  viewportHeight?: number;
  /** `(dynamic-range: high)` media query. */
  hdr?: boolean;
  /** `(color-gamut: p3)` media query. */
  wideGamut?: boolean;
  /** `screen.isExtended` (Window Management API) — more than one display attached. */
  isExtended?: boolean;
}

/**
 * Locale signal: the BCP 47 tag only (`en-US`). The time zone, UTC offset,
 * and calendar a page can also read place a device in a city, which a public
 * dataset has no use for, so they are not captured (schema 3).
 */
export interface LocaleInfo {
  locale?: string;
}

/**
 * Full environment capture for a run. Every field beyond the first block is
 * additive and best-effort: a probe that fails records nothing for its key and
 * never affects the others. Clamped or capped fields are labeled as such.
 */
export interface EnvironmentCapture {
  capturedAt: string;
  browser: BrowserInfo;
  os: OSInfo;
  hardware: {
    /** navigator.hardwareConcurrency — WebKit clamps it (8 on macOS, 4 on iOS); Chromium and Firefox report the real count. */
    cores: number | null;
    coresClamped: boolean;
    /**
     * navigator.deviceMemory (GB), Chromium-only and capped by the browser. The
     * caps observed in the dataset: 8 on Chrome 144/145 and on Android, 32 on
     * desktop Chrome 152/153.
     */
    deviceMemoryGB: number | null;
    deviceMemoryCapped: boolean;
    /** `performance.memory.jsHeapSizeLimit` (Chromium) — the V8 heap ceiling for this tab. */
    jsHeapSizeLimitBytes?: number;
    /** `performance.memory.usedJSHeapSize` at capture (the idle baseline). */
    jsHeapUsedBytes?: number;
  };
  gpu: GPUInfo;
  /** WebGL renderer string, a secondary GPU identity signal. */
  webglRenderer: string | null;
  /** Detailed WebGL identity + capacity (superset of `webglRenderer`). */
  webgl?: WebGLInfo;
  /**
   * GPU model parsed from the WebGL renderer string (ANGLE unwrapped),
   * e.g. "Apple M4", "NVIDIA GeForce RTX 4070", "Mali-G78 MP20". Absent when
   * no WebGL context could be created.
   */
  gpuModel?: string;
  flags: {
    crossOriginIsolated: boolean;
    sharedArrayBuffer: boolean;
    wasmSimd: boolean;
    /** `window.isSecureContext`. */
    secureContext?: boolean;
    /** Full WebAssembly proposal matrix (superset of `wasmSimd`). */
    wasm?: WasmFeatureSupport;
  };
  /** Presence checks for the APIs the runtimes depend on. */
  apis?: APIAvailability;
  device?: DeviceInfo;
  storage: { quotaBytes?: number; usageBytes?: number; usageDetails?: Record<string, number> } | null;
  power: {
    batterySupported: boolean;
    charging?: boolean;
    /**
     * Battery level rounded to a quarter (0, 0.25, 0.5, 0.75, 1). Low levels
     * bring power saving, which matters; the exact percentage would track a
     * device across runs and is not kept (schema 3).
     */
    level?: number;
  };
  pressure: { supported: boolean; lastState?: string };
  /** Inferred performance.now() quantum in microseconds (grid inference). */
  timerResolutionUs: number | null;
  screen: { width: number; height: number; dpr: number } | null;
  /** Detailed display snapshot (superset of `screen`). */
  display?: DisplayInfo;
  network?: NetworkInfo;
  locale?: LocaleInfo;
  /** Raw `navigator.userAgent` — kept verbatim so future parsers can re-derive fields. */
  userAgent?: string;
  /** Page origin the run executed on (distinguishes production from local/staging). */
  pageOrigin?: string;
  /** `document.visibilityState` at capture; a hidden tab is throttled. */
  visibilityState?: string;
  /** Free-text device self-report — displayed as "user-reported", never trusted. */
  userReportedDevice?: string;
  /**
   * Hardware the participant of a paid study reported on the page (since
   * bench 0.9.4): the GPU name the browser masks, the chassis, and the exact
   * RAM the browser caps. Self-reported, never checked against the device,
   * and published with the run like every other field. The localmode.ai
   * runner asks for it only on a paid-study link opened in an eligible
   * browser, so it is absent on every other run.
   */
  userReportedHardware?: UserReportedHardware;
}

/**
 * Self-reported hardware recorded on `environment.userReportedHardware`.
 * Every field is optional: a host records only the answers it has.
 */
export interface UserReportedHardware {
  /**
   * The graphics card or chip as the participant read it from the operating
   * system (e.g. "NVIDIA GeForce RTX 4060 Laptop GPU", "Apple M2"): 1 to 64
   * characters after trimming, no control characters.
   */
  gpu?: string;
  /** Computer type. */
  chassis?: 'laptop' | 'desktop' | 'other';
  /**
   * Installed memory in GB (integer, 1 to 1024), from the bucket the
   * participant chose; the top bucket "128 GB or more" records 128. Null
   * when the participant answered "Not sure".
   */
  ramGB?: number | null;
  /** Whether other heavy programs (games, video calls, editing software) were running. */
  otherAppsRunning?: boolean;
}

/** Deterministic JS matmul microbenchmark result (hardware fingerprint). */
export interface FingerprintResult {
  /** Millions of fused multiply-adds per second. */
  mflops: number;
  n: number;
  iterations: number;
  durationMs: number;
  /** Checksum of the final matrix — proves the work actually ran. */
  checksum: number;
}

/** Statistical summary of one metric across iterations. */
export interface MetricSummary {
  n: number;
  median: number;
  mean: number;
  sd: number;
  iqr: number;
  min: number;
  max: number;
  /** 95% confidence interval half-width (Student-t). */
  ci95: number;
  /** Coefficient of variation (sd/mean), 0 when mean is 0. */
  cv: number;
}

/** Derived per-cell summary (recomputable from the raw trace by anyone). */
export interface CellSummary {
  cellId: string;
  status: BenchCellStatus;
  /** LLM lanes. */
  ttftMs?: MetricSummary;
  decodeCharsPerSec?: MetricSummary;
  decodeChunksPerSec?: MetricSummary;
  prefillTokPerSecApprox?: MetricSummary;
  generatedChars?: MetricSummary;
  /** Request wall time (startT → endT), all LLM lanes. */
  totalMs?: MetricSummary;
  /** End-to-end chars/s over the whole request (prefill + decode conflated). */
  overallCharsPerSec?: MetricSummary;
  /**
   * False when the chunk trace is not genuinely incremental (single chunk, or
   * the visible stream spans <20% of the request) — TTFT and decode metrics
   * are then omitted because they would be timing artifacts, not measurements.
   */
  streamIncremental?: boolean;
  /** Embedding lanes. */
  singleLatencyMs?: MetricSummary;
  batchTextsPerSec?: MetricSummary;
  /** Load phase. */
  loadMs?: number;
  loadCached?: boolean;
  qualityScore?: number;
  /** Fraction of MMLU items whose answer parsed; a low value marks a format failure, not a fidelity one. */
  qualityParseRate?: number;
  /**
   * Task cells (since bench 0.10.0): first output (first non-empty chunk minus
   * `startT`) over the items whose stream was incremental, and item total
   * (`endT - startT`) over every item that did not fail. The process-cold item
   * (index 0 of a `processCold` session) is left out of both.
   */
  firstOutputMs?: MetricSummary;
  itemTotalMs?: MetricSummary;
  /** Task cells: items that failed (an error, or an empty output). */
  itemsFailed?: number;
  highVariance: boolean;
}

/** Identity of the software that produced a run. */
export interface HarnessInfo {
  name: string;
  version: string;
  appVersion?: string;
  /**
   * Versions of the runtime packages bundled into the harness at build time
   * (e.g. `{ "@huggingface/transformers": "4.2.0", "@wllama/wllama": "3.5.1" }`),
   * keyed by npm package name. Per-cell `runtimeVersion` names the same value
   * for the runtime that produced that cell.
   */
  runtimeVersions?: Record<string, string>;
  /** Git commit of the harness build where the host exposes it. */
  commit?: string;
  /**
   * Place of this run in a consecutive series the host ran on one device
   * with the same settings, one fresh page load per run (since bench 0.9.0).
   * `id` is shared by every run of the series; `index` is 1-based and at most
   * `count`. Absent on a run outside a series.
   */
  series?: HarnessSeries;
  /**
   * Set when the run started right after the page deleted the model caches
   * its providers keep for the origin (Cache API, IndexedDB, OPFS) and found
   * them empty (since bench 0.9.0). It does not claim a fresh browser
   * profile: the browser's HTTP disk cache and browser-wide models (Gemini
   * Nano) are out of a page's reach, so a model may still arrive from the
   * HTTP cache instead of the network. Absent otherwise.
   */
  coldStart?: 'provider-caches-cleared';
  /**
   * Set only on a control run (since bench 0.9.6; kind `fixed-order` since
   * 0.9.7, kind `wasm-default` since 0.9.8, kinds `wasm-q8` and
   * `wasm-threads` since 0.9.9, kind `wllama-compat` since 0.9.13, kinds
   * `current-releases`, `ort-profile` and `llamacpp-profile` since 0.9.14): the same suite, cells, rules,
   * traces and environment capture as a protocol run, executed in the order
   * the kind names, a control experiment for the methodology.
   * `order-reversed` runs the runtimes in the reverse of the protocol order,
   * so that a lane's position in the suite can be separated from the lane
   * itself; `fixed-order` runs them in the protocol order, a reference series
   * recorded with the same browser build on the same day, so that an
   * order-reversed series can be compared within one browser build;
   * `wasm-default` runs them in the protocol order with the Transformers.js
   * WASM lane at the runtime's own defaults (see `wasmLane`); `wasm-q8`
   * and `wasm-threads` run them in the protocol order with one of those two
   * changes each (q8 alone, or every logical core alone); `wllama-compat`
   * runs them in the protocol order with both llama.cpp lanes on wllama's
   * compatibility build (see `wllamaBuild`); `current-releases` runs them
   * in the protocol order on the current npm releases of four runtimes (see
   * `runtimeVersions`); `ort-profile` and `llamacpp-profile` run them in the
   * protocol order with a profiler on the Transformers.js or the llama.cpp
   * lanes (see `BenchCellResult.profile`).
   * `runtimeOrder` is the order the runner actually executed (the runner
   * orders the cells by it and refuses an order that is not the kind's
   * canonical one, so the record cannot disagree with the run).
   *
   * A control run is not a protocol run: it is never submitted, never
   * published to the leaderboard and never scored, so this field brings no
   * protocol version bump. Hosts refuse to upload it, the submission route
   * rejects it, and `aggregateRuns` leaves it out of every leaderboard row.
   * Absent on every protocol run.
   */
  control?: HarnessControl;
}

/** Kinds of control run (see `HarnessInfo.control`). */
export type ControlKind =
  | 'order-reversed'
  | 'fixed-order'
  | 'wasm-default'
  | 'wasm-q8'
  | 'wasm-threads'
  | 'wllama-compat'
  | 'current-releases'
  | 'ort-profile'
  | 'llamacpp-profile'
  | 'chrome-ai-tasks'
  | 'wllama-cpu-ladder'
  | 'wllama-webgpu-idle'
  | 'ort-wasm-binaries';

/**
 * Control-run marker recorded on `harness.control`.
 *
 * - `order-reversed`: the runtimes execute in the exact reverse of
 *   `RUNTIME_EXECUTION_ORDER`; within a runtime, catalog order is kept.
 * - `fixed-order` (since bench 0.9.7): the runtimes execute in
 *   `RUNTIME_EXECUTION_ORDER` itself, as a protocol run does. It is the
 *   same-build, same-day reference series for an order-reversed series:
 *   protocol runs on the leaderboard may come from another browser build, so
 *   comparing the two orders within one build needs a reference series
 *   recorded beside the reversed one, and kept out of the leaderboard.
 * - `wasm-default` (since bench 0.9.8): the runtimes execute in
 *   `RUNTIME_EXECUTION_ORDER`, and the Transformers.js WASM lane
 *   (`transformers-wasm`) runs at the runtime's own defaults instead of the
 *   protocol's configuration: its models load at dtype `q8` (Transformers.js
 *   4.2's default on the WASM device; the protocol loads the language model's
 *   `q4` files, which the provider uses on both devices, and the embedding
 *   model at `fp32`), and ONNX Runtime's WASM thread count is set to the
 *   browser's logical processor count (`navigator.hardwareConcurrency`)
 *   instead of ONNX Runtime's own default, `min(4, ceil(cores / 2))` on a
 *   cross-origin-isolated page. Every other lane and every rule is the
 *   protocol's. The run records the settings in `wasmLane`; each WASM cell's
 *   `runtimeConfig` records the `dtype` and the `numThreads` ONNX Runtime
 *   actually ran with.
 * - `wasm-q8` (since bench 0.9.9): `wasm-default`'s dtype change alone. The
 *   runtimes execute in `RUNTIME_EXECUTION_ORDER`, and the Transformers.js
 *   WASM lane loads its models at `q8` while the ONNX Runtime WASM thread
 *   count is left at the runtime's own default (the host does not set it;
 *   `min(4, ceil(cores / 2))` on a cross-origin-isolated page).
 *   `wasmLane.numThreads` is `null`; each WASM cell's
 *   `runtimeConfig.numThreads` records the count ONNX Runtime ran with.
 * - `wasm-threads` (since bench 0.9.9): `wasm-default`'s thread change
 *   alone. The runtimes execute in `RUNTIME_EXECUTION_ORDER`, and the
 *   Transformers.js WASM lane loads the protocol's files (the language
 *   model's `q4` files, the embedding model at `fp32`) while ONNX Runtime's
 *   WASM thread count is set to `navigator.hardwareConcurrency`.
 *   `wasmLane.dtype` is `q4`.
 *
 * - `wllama-compat` (since bench 0.9.13): the runtimes execute in
 *   `RUNTIME_EXECUTION_ORDER`, every lane at the protocol's configuration,
 *   but both llama.cpp lanes (`wllama-webgpu` and `wllama`) load through
 *   wllama's compatibility build (`@wllama/wllama-compat`: 32-bit memory, no
 *   JSPI, the build wllama itself picks only on a browser it cannot run its
 *   default build on, such as Safari) instead of the default build (`main`
 *   under wllama 4, `memory64` under wllama 3). The host forces
 *   the build in every browser, so the kind is browser-independent. The run
 *   records `wllamaBuild: 'compat'`; each llama.cpp cell's
 *   `runtimeConfig.wllamaBuild` records the build wllama started its worker
 *   with.
 *
 * - `current-releases` (since bench 0.9.14): the runtimes execute in
 *   `RUNTIME_EXECUTION_ORDER`, every lane at the protocol's configuration,
 *   but four runtimes load at the npm releases current when the kind was
 *   added instead of the harness's pinned ones: Transformers.js (both
 *   lanes), WebLLM, wllama (both llama.cpp lanes, with its compatibility
 *   build at the same version) and LiteRT-LM. The host loads a second
 *   bundle of the provider packages built against those releases only on
 *   this kind. The run records the versions in `runtimeVersions`; every cell
 *   of those lanes records the version it ran as
 *   `runtimeConfig.runtimeVersion` (and as `runtimeVersion`). MediaPipe and
 *   Chrome Built-in AI are unchanged.
 * - `ort-profile` (since bench 0.9.14): the runtimes execute in
 *   `RUNTIME_EXECUTION_ORDER`, every lane at the protocol's configuration,
 *   and each Transformers.js Qwen3 0.6B generation cell (WebGPU and WASM) is
 *   followed by an untimed profiling pass in a fresh session with ONNX
 *   Runtime Web's session profiler enabled; the cell carries `profile` (see
 *   `OrtOperatorProfile`), the pass's operator events aggregated per
 *   operator. The timed iterations themselves run unprofiled.
 * - `llamacpp-profile` (since bench 0.9.14): the runtimes execute in
 *   `RUNTIME_EXECUTION_ORDER`, every lane at the protocol's configuration,
 *   with the llama.cpp lanes' token delivery path time-stamped: when the
 *   wllama worker posts a token, when the page receives it, and when the
 *   provider hands the chunk to the runner. Each llama.cpp generation cell
 *   carries `profile` (see `LlamaCppDeliveryProfile`).
 *
 * - `chrome-ai-tasks` (since bench 0.10.0): not a suite run. A session runs
 *   the task API systems of one task (`summarize`, `translate` or
 *   `detect-language`) over one item list, one item per call: Chrome's
 *   built-in Summarizer, Translator or Language Detector, and on-device
 *   fallbacks (Transformers.js, MediaPipe). `runtimeOrder` lists the distinct
 *   runtimes of `tasks.systemOrder` in executed order, and `tasks` (see
 *   `TaskSessionRecord`) records the session. Produced by `runTaskSession`
 *   only; `runBenchmarkSuite` refuses the kind. Never filed in the results
 *   dataset.
 *
 * - The paired-arm kinds (since bench 0.12.0) run ONE lane, several times
 *   in one execution, once per arm, with the arms of each model in the
 *   rotated order `harness.control.arms` records (see `armRotation`). Every
 *   cell names its arm (`BenchCellResult.arm`), so the arms of one execution
 *   are paired within one page, one browser build and one thermal state.
 *   No other lane runs.
 *   - `wllama-cpu-ladder`: the llama.cpp CPU lane (`wllama`, `n_gpu_layers`
 *     0, 2,048-token context, `cache_prompt: false`, no vision projector,
 *     wllama 4's RPC workers pinned to 0) on a ladder of wllama releases,
 *     builds and thread counts: wllama 3.5.1's default build (`memory64`)
 *     at the half rule, wllama 4.1.0's compatibility build at the half
 *     rule, its main build at the half rule, at every logical processor,
 *     and, when the host is given the device's performance-core or
 *     physical-core count (`deviceCoreThreads`; the browser exposes no
 *     topology), at that count. The half rule is
 *     `max(2, ceil(hardwareConcurrency / 2))`, the llama.cpp lanes' protocol
 *     setting.
 *   - `wllama-webgpu-idle`: the same CPU lane at the half rule on wllama
 *     3.5.1 (which starts a WebGPU device even with `n_gpu_layers` 0), 3.6.0
 *     (the first release that hides WebGPU from the worker when
 *     `n_gpu_layers` is 0) and 4.1.0. Each cell records whether the page and
 *     the worker expose `navigator.gpu` and whether the page gets an
 *     adapter; its `profile` (`WebGpuQueueProfile`) counts the worker's
 *     `GPUQueue.onSubmittedWorkDone` calls and their resolve latencies per
 *     request. Whether the browser exposes WebGPU at all is set by the
 *     browser profile (for example Firefox's `dom.webgpu.enabled`), never by
 *     the page.
 *   - `ort-wasm-binaries`: the Transformers.js WASM lane's language models,
 *     with ONNX Runtime Web's WASM binary swapped per arm through
 *     `env.backends.onnx.wasm.wasmPaths`: the `stock` arm keeps the binary
 *     Transformers.js loads by default, every other arm loads
 *     `<ortWasmBase><arm id>/`. Each cell records the URL and the sha256 of
 *     the `.wasm` ONNX Runtime instantiated; each arm also runs the tinyMMLU
 *     fidelity workload (`quality-mmlu-25`) with its raw outputs, so the
 *     arms' outputs can be compared item by item.
 *
 * The three WASM-lane kinds form a factorial over the two settings
 * `wasm-default` changes: `fixed-order` (neither), `wasm-q8` (dtype only),
 * `wasm-threads` (threads only), `wasm-default` (both).
 */
export interface HarnessControl {
  kind: ControlKind;
  /** The runtime execution order the run used, first runtime first. */
  runtimeOrder: BenchRuntimeId[];
  /**
   * The Transformers.js WASM lane settings of a `wasm-default` (since bench
   * 0.9.8), `wasm-q8` or `wasm-threads` (since 0.9.9) control run. Present on
   * those kinds, and only on them.
   */
  wasmLane?: HarnessControlWasmLane;
  /**
   * The wllama build both llama.cpp lanes of a `wllama-compat` control run
   * (since bench 0.9.13) load through: always `compat`. Present on that kind,
   * and only on it.
   */
  wllamaBuild?: 'compat';
  /**
   * The runtime package versions a `current-releases` control run (since
   * bench 0.9.14) loads instead of the pinned ones, package name to version
   * (see `CONTROL_CURRENT_RELEASE_PACKAGES`). Present on that kind, and only
   * on it.
   */
  runtimeVersions?: Record<string, string>;
  /**
   * The task session a `chrome-ai-tasks` control run (since bench 0.10.0)
   * recorded (see `TaskSessionRecord`). Present on that kind, and only on it.
   */
  tasks?: TaskSessionRecord;
  /**
   * The lane a paired-arm control run (since bench 0.12.0) runs:
   * `wllama` on `wllama-cpu-ladder` and `wllama-webgpu-idle`,
   * `transformers-wasm` on `ort-wasm-binaries`. Present on those kinds, and
   * only on them, as are the fields below.
   */
  armLane?: BenchRuntimeId;
  /**
   * The arms of a paired-arm control run in the order this execution ran
   * them: the kind's canonical list (`controlArms`) rotated left by
   * `armRotation`.
   */
  arms?: HarnessControlArm[];
  /**
   * The row of the cyclic Latin square this execution used: `arms[i]` is the
   * canonical arm `(i + armRotation) mod arms.length`. A series rotates it per
   * execution, so every arm runs first equally often.
   */
  armRotation?: number;
  /**
   * The browser's `navigator.hardwareConcurrency` the host derived the
   * thread counts of the llama.cpp arms from (`wllama-cpu-ladder`,
   * `wllama-webgpu-idle`).
   */
  hardwareConcurrency?: number;
  /**
   * `wllama-cpu-ladder` only, optional: the device's performance-core count
   * (Apple silicon, hybrid x86) or physical-core count (SMT x86) the host was
   * given, from the device ledger, since the browser exposes no CPU
   * topology. When present the ladder has the `4.1.0-main-cores` arm at this
   * thread count.
   */
  deviceCoreThreads?: number;
  /**
   * How the llama.cpp arms share wllama's model cache (`wllama-cpu-ladder`,
   * `wllama-webgpu-idle`): `shared-opfs`, the one Origin Private File System
   * cache every wllama release in the page reads (same directory, same file
   * names), so no arm downloads a model another arm has cached; every cell
   * records whether its model was cached before the load (`load.cached`), and
   * a cell with `load.cached` false is a cold load of that arm.
   */
  modelCache?: 'shared-opfs';
  /**
   * `ort-wasm-binaries` only: the base URL (ending `/`) every arm except
   * `stock` loads its ONNX Runtime binaries from, as `<ortWasmBase><arm id>/`.
   */
  ortWasmBase?: string;
  /**
   * `wllama-cpu-ladder` only (since bench 0.13.0): the thread calibration
   * the `4.1.0-main-cal` arm runs before its load, exactly
   * `THREAD_CALIBRATION`. When present the ladder has that arm; a ladder run
   * of bench 0.12.0 has neither. Each cell of the arm records what the
   * calibration measured (`BenchCellResult.threadCalibration`).
   */
  threadCalibration?: ThreadCalibrationSpec;
  /**
   * `wllama-webgpu-idle` only, optional (since bench 0.13.0): `off` when the
   * run left the WebGPU queue counter out, so every arm ran without the
   * module that wraps `onSubmittedWorkDone` in wllama's worker. Its cells
   * then carry no `webgpu-queue` profile and no `webgpu_worker` or
   * `webgpu_worker_hidden`. Absent: the counter ran.
   */
  queueProbe?: 'off';
  /**
   * `ort-wasm-binaries` only, optional (since bench 0.13.0): the secondary
   * model this execution ran under every arm, one of the keys of
   * `ORT_WASM_SECONDARY_MODELS`, instead of the suite's Transformers.js WASM
   * language model. One model per execution, so each starts in a fresh page.
   */
  ortModel?: string;
}

/**
 * The thread calibration of the `wllama-cpu-ladder` calibrated arm (since
 * bench 0.13.0; see `THREAD_CALIBRATION`): per candidate thread count, a
 * fresh load and `warmTokens` warm tokens, then a `probeTokens`-token probe,
 * stopped once it runs longer than `capFactor` times the shortest probe that
 * completed before it.
 */
export interface ThreadCalibrationSpec {
  warmTokens: number;
  probeTokens: number;
  capFactor: number;
}

/** One candidate of a thread calibration (`ThreadCalibrationRecord.candidates`). */
export interface ThreadCalibrationProbe {
  /** The thread count the candidate loaded with (`n_threads`). */
  threads: number;
  /** The first request on the fresh model: llama.cpp's load (wllama loads on first use) plus the warm tokens, ms. */
  warmMs: number;
  /** The probe request, from its start to its last chunk (or to the cap), ms. */
  probeMs: number;
  /** Non-empty chunks the probe received (one per token on the llama.cpp lanes). */
  tokens: number;
  /** Decode rate of the probe, `(tokens - 1)` over the span from its first to its last chunk, tokens/s; null below 2 tokens. */
  tokPerS: number | null;
  /** True when the probe was stopped at the cap; such a candidate is never chosen. */
  capped: boolean;
  /** Why the candidate could not be measured (its load or a request failed); never chosen. */
  error?: string;
}

/**
 * What the thread calibration of a `wllama-cpu-ladder` calibrated arm
 * measured (since bench 0.13.0), recorded on every cell of the arm.
 */
export interface ThreadCalibrationRecord {
  /** Every candidate in the order it ran (ascending thread count). */
  candidates: ThreadCalibrationProbe[];
  /** The thread count the arm then loaded with: the uncapped, error-free candidate with the highest `tokPerS` (the first on a tie). */
  chosen: number;
  /** Wall time from the first candidate's load to the end of the last candidate, ms. */
  calibrationMs: number;
}

/**
 * One arm of a paired-arm control run (`harness.control.arms`, since bench
 * 0.12.0). The llama.cpp kinds set the wllama fields, `ort-wasm-binaries` the
 * ONNX Runtime one.
 */
export interface HarnessControlArm {
  /** Arm id; every cell of the arm ends its `cellId` with `@<id>`. */
  id: string;
  /** The `@wllama/wllama` release the arm loads (`3.5.1`, `3.6.0` or `4.1.0`). */
  wllamaVersion?: string;
  /** The wllama build the arm's worker must start on. */
  wllamaBuild?: WllamaBuild;
  /** The llama.cpp thread count the arm requests (`n_threads`). */
  threads?: number;
  /**
   * Where `threads` comes from: `half` (`max(2, ceil(hardwareConcurrency / 2))`),
   * `all-logical` (`hardwareConcurrency`) or `device-cores`
   * (`deviceCoreThreads`); `calibrated` (since bench 0.13.0) has no fixed
   * `threads`, it picks one of `threadCandidates` at load.
   */
  threadRule?: 'half' | 'all-logical' | 'device-cores' | 'calibrated';
  /**
   * The calibrated arm only: the thread counts its calibration tries, in
   * order (`threadCalibrationCandidates`).
   */
  threadCandidates?: number[];
  /**
   * `ort-wasm-binaries`: the base URL of the arm's ONNX Runtime binaries
   * (`ort-wasm-simd-threaded.asyncify.{wasm,mjs}` under it), or null for the
   * `stock` arm, which keeps the binaries Transformers.js loads by default.
   */
  wasmBase?: string | null;
}

/**
 * The wllama WASM build a llama.cpp cell ran on, recorded as
 * `runtimeConfig.wllamaBuild` (since bench 0.9.13): `main`, the default build
 * of wllama 4 (32-bit memory, JSPI, wasm SIMD and relaxed-SIMD kernels; since
 * protocol `localmode-bench/6`), `memory64`, the default build of wllama 3
 * (64-bit memory, JSPI where the browser has it; every run up to protocol
 * `localmode-bench/5`), or `compat`, the compatibility build of either
 * (`@wllama/wllama-compat`: 32-bit memory, no JSPI). Since protocol 6 a
 * llama.cpp cell also records the runtime's version as
 * `runtimeConfig.wllamaVersion` and the llama.cpp build it bundles as
 * `runtimeConfig.libllamaVersion` (see `wllamaVersionError`).
 */
export type WllamaBuild = 'compat' | 'main' | 'memory64';

/**
 * Transformers.js WASM lane settings a `wasm-default`, `wasm-q8` or
 * `wasm-threads` control run applies (recorded on
 * `harness.control.wasmLane`; see `CONTROL_WASM_LANE_SPECS` for each kind's).
 */
export interface HarnessControlWasmLane {
  /**
   * dtype the lane's models load at. `q8` (`wasm-default`, `wasm-q8`):
   * Transformers.js's WASM default, for every model of the lane. `q4`
   * (`wasm-threads`): the protocol's files, the language model's `q4` files
   * with the embedding model at its protocol `fp32`; each cell's
   * `runtimeConfig.dtype` records the dtype that model loaded at.
   */
  dtype: 'q8' | 'q4';
  /**
   * ONNX Runtime WASM thread count the host set (`env.backends.onnx.wasm.numThreads`):
   * the browser's `navigator.hardwareConcurrency` (an integer from 1 to
   * `CONTROL_WASM_MAX_THREADS`) on `wasm-default` and `wasm-threads`, or
   * `null` on `wasm-q8`, which leaves it to the runtime. ONNX Runtime falls
   * back to one thread when the page cannot run WASM threads; the cell's
   * `runtimeConfig.numThreads` records the count it actually ran with.
   */
  numThreads: number | null;
  /** WASM SIMD: always on (ONNX Runtime Web ships SIMD builds only). */
  simd: true;
}

/** Series membership recorded on `harness.series`. */
export interface HarnessSeries {
  /** Identifier shared by every run of the series (1-64 characters). */
  id: string;
  /** 1-based position of this run in the series. */
  index: number;
  /** Runs the series was started with (1-1000). */
  count: number;
  /**
   * Cool-down the series was configured with, in ms (integer, 0 to
   * `SERIES_MAX_COOLDOWN_MS`): the idle time the host waits on the page after
   * a run's result is kept and before the next run's page load (since bench
   * 0.9.1). Recorded on every run of the series, run 1 included, because it
   * describes the series. Idle time on the page, not a protocol setting.
   */
  cooldownMs?: number;
  /**
   * Idle wall time the host measured before this run started, in ms
   * (integer, 0 to `SERIES_MAX_IDLE_BEFORE_MS`): from the moment the previous
   * run of the series was kept (published or exported, caches cleared when
   * asked) to this run's start, across the page reload (since bench 0.9.1).
   * Absent on run 1 and on a run resumed by hand after a pause, where no
   * previous run ended just before it.
   */
  idleBeforeMs?: number;
}

/** The unit of submission: one full suite run on one device. */
export interface BenchRunResult {
  protocol: typeof BENCH_PROTOCOL_VERSION;
  schemaVersion: typeof BENCH_SCHEMA_VERSION;
  runId: string;
  createdAt: string;
  harness: HarnessInfo;
  suite: BenchSuiteId;
  environment: EnvironmentCapture;
  fingerprint: FingerprintResult | null;
  cells: BenchCellResult[];
  events: TraceEvent[];
  /** Client-computed summaries (advisory; server recomputes from the trace). */
  clientSummaries?: CellSummary[];
  /**
   * Server-issued anti-forgery nonce (verified tier only). Present on the
   * submission, never in the published file: the server strips it.
   */
  nonce?: string;
  /** SHA-256 of the canonical JSON of this object without `digest` and `nonce`. */
  digest?: string;
  /**
   * ISO time at which the published file was rewritten by the publication
   * scrub (fields removed under a later schema, digest recomputed); absent
   * when the file is exactly what the client submitted.
   */
  scrubbedAt?: string;
}

/** A plausibility/integrity finding attached by validation. */
export interface PlausibilityFlag {
  code: string;
  cellId?: string;
  message: string;
  severity: 'warn' | 'reject';
}

/** Outcome of full validation (shape + recompute + plausibility). */
export interface ValidationReport {
  ok: boolean;
  shapeErrors: string[];
  flags: PlausibilityFlag[];
  summaries: CellSummary[];
}

/** A cell's profile on a profile control run (`BenchCellResult.profile`, since bench 0.9.14). */
export type BenchCellProfile = OrtOperatorProfile | LlamaCppDeliveryProfile | WebGpuQueueProfile;

/**
 * WebGPU queue profile of one llama.cpp CPU cell of a `wllama-webgpu-idle`
 * control run (since bench 0.12.0). Before wllama starts its worker, the host
 * imports a small module ahead of the worker code that wraps
 * `GPUQueue.prototype.onSubmittedWorkDone` in the worker: every call is
 * counted, and the time from the call to the settling of the promise it
 * returned is kept. llama.cpp's WebGPU backend waits on that promise when it
 * synchronizes, so on a CPU lane every call is the idle backend joining a
 * synchronization. The counts ride on wllama's own replies, so nothing else
 * in wllama changes. Whether the worker saw WebGPU is on the cell's
 * `runtimeConfig` (`webgpu_worker`, `webgpu_worker_hidden`).
 */
export interface WebGpuQueueProfile {
  kind: 'webgpu-queue';
  /** Histogram bin edges of every `resolveMs`, ms: `LLAMACPP_PROFILE_BIN_EDGES_MS`. */
  binEdgesMs: number[];
  /** One entry per request the cell made (warmup excluded), in order; at most `PROFILE_MAX_ITERATIONS`. */
  iterations: WebGpuQueueIteration[];
}

/** One request of a `WebGpuQueueProfile`. */
export interface WebGpuQueueIteration {
  /** Non-empty chunks the provider handed to the runner (one token each on the llama.cpp lanes). */
  chunks: number;
  /** `onSubmittedWorkDone` calls the worker made during the request. */
  workDoneCalls: number;
  /** Call to settle of those calls' promises, ms (worker clock), over `LLAMACPP_PROFILE_BIN_EDGES_MS`. */
  resolveMs: GapStats;
}

/**
 * ONNX Runtime Web operator profile of one cell of an `ort-profile` control
 * run. The cell's timed iterations run unprofiled, exactly as on a protocol
 * run; the profile comes from an untimed pass after the model's cells: a
 * fresh session created with ONNX Runtime's `enableProfiling`, in a fresh
 * dedicated worker on either lane, runs one warmup request of `pass.warmupTokens` new tokens
 * and then one request with the cell's prompt and `pass.maxTokens` new
 * tokens, and `endProfiling()` hands over its events. The profiler holds
 * every event in the WASM heap until then, so profiling the timed
 * iterations themselves exhausts the WASM lane's heap. The node events of
 * the profiled request's session runs (the first is the prefill, the rest
 * decode steps) are aggregated per operator; durations are the profiler's
 * own (microseconds, reported here in milliseconds).
 */
export interface OrtOperatorProfile {
  kind: 'ort-operators';
  /**
   * The profiling pass: the warmup request's new tokens, the profiled
   * request's token budget (the cell's own, unless a pass ran out of WASM
   * memory), and the budgets of the passes that did, each repeated in a
   * fresh session at half the budget (absent when none did).
   */
  pass: { warmupTokens: number; maxTokens: number; failedMaxTokens?: number[] };
  /** Session runs of the profiled request (one per forward pass: the prefill, then one per decode step). */
  runs: number;
  /** Sum of those runs' `model_run` durations, ms. */
  modelRunMs: number;
  /** Node events aggregated into `operators`. */
  nodeEvents: number;
  /** Sum of the `node` rows' `totalMs`, ms. */
  nodeMs: number;
  /** Sum of the `gpu` rows' `totalMs`, ms; present when the WebGPU provider reported GPU timestamps. */
  gpuMs?: number;
  /**
   * One row per phase, timing source, operator type, kernel and execution
   * provider, largest total first, at most `PROFILE_MAX_OPERATOR_ROWS` rows;
   * the rest are folded into an `(other)` row per phase and timing source and
   * counted in `foldedRows`.
   */
  operators: OrtOperatorRow[];
  /** Rows folded into the `(other)` rows; absent when none were. */
  foldedRows?: number;
  /**
   * The profiler recorded fewer runs than the request made (ONNX Runtime
   * caps a session's events), so the last runs are missing; absent when
   * every run was recorded.
   */
  truncated?: true;
}

/** One operator row of an `OrtOperatorProfile`. */
export interface OrtOperatorRow {
  /** `prefill` (the request's first session run) or `decode` (every later run). */
  phase: 'prefill' | 'decode';
  /**
   * `node`: ONNX Runtime's per-node kernel time on the host thread (the
   * computation itself on the CPU provider; recording and dispatch on the
   * WebGPU provider). `gpu`: the WebGPU provider's GPU timestamps for a
   * program (Chrome quantizes them unless WebGPU developer features are on).
   */
  timing: 'node' | 'gpu';
  /** Operator type (`args.op_name`, e.g. `MatMulNBits`). */
  opType: string;
  /** Kernel: the WebGPU program name on a `gpu` row; on a `node` row the node name's last segment (e.g. `MatMul_Q4`). */
  kernel: string;
  /** Execution provider (`args.provider`, e.g. `WebGpuExecutionProvider`). */
  provider: string;
  /** Total duration over the request, ms. */
  totalMs: number;
  /** Events counted. */
  count: number;
}

/**
 * Token delivery profile of one llama.cpp generation cell of a
 * `llamacpp-profile` control run. wllama drives llama.cpp in a worker by
 * request and reply (a streamed completion is a loop of `get_result` round
 * trips), and five stamps per round trip, all on the shared clock
 * `performance.timeOrigin + performance.now()` so the worker's and the
 * page's stamps compare, locate where a token's time goes: `send` when the
 * page posts the request, `wrecv` when the worker receives it, `emit` when
 * the worker posts the reply, `recv` when the page receives it, and `chunk`
 * when the provider hands the token's text to the runner. A reply carries a
 * token when a chunk follows it before the next reply arrives. The two
 * contexts' clocks can differ by a fraction of a millisecond, so the
 * statistics pair stamps of one clock, except `roundTripTransitMs`, which
 * cancels the offset, and `clockOffsetMs`, which estimates it.
 */
export interface LlamaCppDeliveryProfile {
  kind: 'llamacpp-delivery';
  /** Histogram bin edges, ms (`LLAMACPP_PROFILE_BIN_EDGES_MS`); bin i counts values in [edge i, edge i+1), the last bin is open. */
  binEdgesMs: number[];
  /** One entry per request the cell made (warmup excluded), in order. */
  iterations: LlamaCppIterationProfile[];
}

/** Delivery statistics of one request of a llama.cpp cell. */
export interface LlamaCppIterationProfile {
  /** Replies that carried a token. */
  tokens: number;
  /** Chunks the provider handed to the runner. */
  chunks: number;
  /** Every reply the page received during the request (token replies and empty polls). */
  messages: number;
  /** Gap between consecutive token replies' worker emissions. */
  emitGapMs: GapStats;
  /** Gap between consecutive token replies' receipts on the page. */
  recvGapMs: GapStats;
  /** Gap between consecutive chunks. */
  chunkGapMs: GapStats;
  /** Worker receipt of the request to its reply's emission (the work done for the reply; worker clock only), per token reply. */
  workerMs: GapStats;
  /**
   * The round trip's time in transit, both ways together: page send to page
   * receipt minus the worker's time (`(recv - send) - (emit - wrecv)`),
   * which holds no clock offset, per token reply.
   */
  roundTripTransitMs: GapStats;
  /** Page receipt to chunk (page clock only), per chunk (the latest reply received at or before it). */
  receiptToChunkMs: GapStats;
  /** Page receipt of a reply to the page's next request (page clock only), over every reply. */
  pageTurnaroundMs: GapStats;
  /**
   * The worker clock's offset from the page clock, ms, the median over the
   * token replies of `((wrecv - send) + (emit - recv)) / 2`, assuming equal
   * transit each way; may be negative. The one-way transits, which this
   * offset distorts, are in the raw stamps only. Absent when no reply had
   * all four stamps.
   */
  clockOffsetMs?: number;
}

/** Summary and histogram of a set of durations, ms. */
export interface GapStats {
  n: number;
  /** Median and percentiles; 0 when `n` is 0. */
  p50: number;
  p90: number;
  p99: number;
  max: number;
  mean: number;
  /** Counts per `binEdgesMs` bin (same length as the edges). */
  histogram: number[];
}

/**
 * Identifier of the task sub-protocol a `chrome-ai-tasks` control run records
 * (`harness.control.tasks.protocol`). `tasks/2` (bench 0.11.0) re-pins the
 * translation and language-identification item lists after they were re-drawn
 * from FLORES+ devtest; `tasks/1` sessions stay readable under `anyProtocol`.
 */
export const TASKS_PROTOCOL_VERSION = 'tasks/2';

/** The task of a `chrome-ai-tasks` session; also the workload kind of its cells. */
export type TaskKind = 'summarize' | 'translate' | 'detect-language';

/** What a task session measures: model download, output quality, latency, or a pilot. */
export type TaskPhase = 'download' | 'quality' | 'latency' | 'pilot' | 'pilot-sizing';

/** The item set a task session draws from. */
export type TaskSet = 'cnndm-test' | 'cnndm-reserve' | 'xsum-test' | 'flores-devtest' | 'wili-test';

/** The item subset of a task session: the full set, a named subset, or a pilot list. */
export type TaskSubset = 'full' | 'S' | 'R' | 'L' | 'pilot';

/** System order of a task session: the task's fixed order, or its exact reverse. */
export type TaskOrder = 'fixed' | 'reversed';

/** The item list a session ran: its id, item count and digest (SHA-256 over `<id>\t<text sha256>\n` per item). */
export interface TaskItemListRef {
  id: string;
  count: number;
  sha256: string;
  /**
   * A `pilot-sizing` session ran only a prefix of the list (since bench
   * 0.10.1): the first `limit` items, or the first `perDirection` items of
   * each translation direction, in list order. `count` and `sha256` (the same
   * digest rule) describe the items kept; the list's own `count` and
   * `sha256` stay those of the full pinned list. Present on that phase only.
   */
  limitedTo?: { count: number; sha256: string; limit?: number; perDirection?: number };
}

/**
 * The task session a `chrome-ai-tasks` control run recorded on
 * `harness.control.tasks` (since bench 0.10.0).
 */
export interface TaskSessionRecord {
  /** Always `TASKS_PROTOCOL_VERSION`; any change to options, item lists or rules bumps it. */
  protocol: typeof TASKS_PROTOCOL_VERSION;
  phase: TaskPhase;
  task: TaskKind;
  set: TaskSet;
  subset: TaskSubset;
  itemList: TaskItemListRef;
  /** 1-based index of the session in its block. */
  sessionIndex: number;
  order: TaskOrder;
  /**
   * The systems in executed order, as arm ids `<runtimeId>/<systemId>` (a
   * system can run on two lanes). `fixed` is built-in systems first, then the
   * fallbacks by lane (`RUNTIME_EXECUTION_ORDER`) and dtype (q8, fp16, fp32);
   * `reversed` is the exact reverse.
   */
  systemOrder: string[];
  /** Chrome was launched for this session, so item 0 of each cell is process-cold. */
  processCold: boolean;
  /** Repeat number of an R session (1-based); absent on other subsets. */
  repeat?: number;
  /** What the driver captured outside the page, injected before the digest (absent on a session run by hand). */
  driver?: TaskDriverRecord;
}

/** One `chrome://components` entry as the driver parsed it. */
export interface TaskComponentEntry {
  name: string;
  id: string;
  version: string;
  status: string;
}

/** A `chrome://components` capture: the page text and the parsed entries. */
export interface TaskComponentsCapture {
  text: string;
  parsed: TaskComponentEntry[];
}

/** A `chrome://on-device-internals` capture: the page text and what the driver parsed from it. */
export interface TaskOnDeviceInternalsCapture {
  text: string;
  performanceClass?: string;
  criteria?: Record<string, string>;
  assets?: Array<{ name: string; version?: string; state?: string }>;
}

/** A value captured at session start and, through the finalize handshake, at its end. */
export interface TaskStartEnd<T> {
  start: T;
  end?: T;
}

/**
 * Captures the driver supplies (`harness.control.tasks.driver`): how Chrome
 * was launched and what the browser's internal pages, the disk and the
 * profile folders read at session start and end. The start captures are
 * injected before the session starts; the end captures arrive through the
 * finalize handshake; both are inside the digest.
 */
export interface TaskDriverRecord {
  driverVersion: string;
  launch: {
    executablePath: string;
    args: string[];
    ignoredDefaultArgs: string[];
    /** The browser process command line as `chrome://version` shows it. */
    commandLine: string;
  };
  /** Identifier of the persistent profile (never a path that names a person). */
  profileId: string;
  /** `chrome://version` page text. */
  chromeVersionText: string;
  components: TaskStartEnd<TaskComponentsCapture>;
  onDeviceInternals: TaskStartEnd<TaskOnDeviceInternalsCapture>;
  freeDiskBytes: TaskStartEnd<number>;
  /** Bytes per top-level profile folder. */
  profileFolderBytes: TaskStartEnd<Record<string, number>>;
}

/** The download a cell's `create()` or model load triggered (`TaskCellRecord.download`). */
export interface TaskDownloadRecord {
  /** `downloadprogress` events as reported (`t` page-relative ms; Chrome reports fractions, `total` 1). */
  events: Array<{ t: number; loaded: number; total: number }>;
  /** Wall time from the user activation that started the download to `available`, ms. */
  wallMs: number;
  /** The profile's top-level folders that hold this model (e.g. `TranslateKit`, `OptGuideOnDeviceModel`). */
  modelFolders?: string[];
  /**
   * Bytes the model folders gained: from the driver's measurement around the
   * click that started the download (`driver-click`), else from the
   * session's start and end sizes of those folders (`session-folders`).
   */
  modelBytesDelta?: number;
  /** `driver` is accepted as an alias of `driver-click`, `page` of `session-folders`; the runner writes the long forms. */
  modelBytesSource?: 'driver-click' | 'session-folders' | 'driver' | 'page';
  /** The whole profile's change over the same interval, as the driver measured it (unrelated churn included). */
  wholeProfileBytesDelta?: number;
  /** Before bench 0.10.1: the whole-profile delta under this name (still accepted). */
  profileBytesDelta?: number;
}

/** Task API record of one cell (`BenchCellResult.task`). */
export interface TaskCellRecord {
  /** The API or pipeline the cell called (`Summarizer`, `Translator`, `LanguageDetector`, `transformers.js summarization`, ...). */
  api: string;
  /** `availability()` before the session touched the API, at `create()`, and after the cell's last item (built-in APIs). */
  availabilityBefore?: string;
  availabilityAtCreate?: string;
  availabilityAfter?: string;
  /** The session's `inputQuota` (built-in APIs; `null` where not exposed). */
  inputQuota?: number | null;
  download?: TaskDownloadRecord;
}

/** One candidate of a language detection item, as the detector returned it. */
export interface TaskDetectCandidate {
  language: string;
  confidence: number;
}

/**
 * One item of a task cell: the item's trace as an `LLMIteration` (so the
 * monotonicity and chunk-sum checks apply) plus the item's identity and
 * output record. `text` is the output (the top-1 label on a detect cell);
 * chunks are deltas: a non-streaming item records one chunk `{ t: endT, c:
 * text.length }` with `chunkMode: 'none'`, and a cumulative stream is
 * converted to deltas and marked `cumulative-converted`.
 */
export interface TaskIteration extends LLMIteration {
  itemId: string;
  /** 0-based position of the item in the cell; 0 is the process-cold item when the session is `processCold`. */
  index: number;
  chunkMode: 'delta' | 'cumulative-converted' | 'none';
  /** SHA-256 hex of `text`. */
  outputSha256: string;
  /** Characters (UTF-16 code units) of the input text. */
  inputChars: number;
  /** `measureInputUsage()` (Chrome quota units) or the fallback's token count, when known. */
  inputUsage?: { value: number; unit: 'chrome-quota' | 'tokens' };
  /** SHA-256 hex of the input text. */
  sourceSha256: string;
  /** The input text (translation cells only). */
  source?: string;
  /** The detector's candidates (detect cells only; `und` kept; at most `TASK_DETECT_MAX_CANDIDATES`). */
  detect?: TaskDetectCandidate[];
  /** Target-language token prepended to a multi-target translation model's input (e.g. `>>cmn_Hans<<`). */
  targetToken?: string;
  /** Why the item failed (an exception or a watchdog timeout); `text` is empty then. */
  error?: { name: string; message: string; cause?: string };
  /**
   * Input truncation of a fallback model (all three set together): the
   * input's token count, the model's maximum input length, and whether the
   * input was longer (the pipeline then cut it). Null on a built-in or
   * MediaPipe item, which exposes no tokenizer.
   */
  inputTruncated?: boolean | null;
  inputTokens?: number | null;
  modelMaxTokens?: number | null;
}
