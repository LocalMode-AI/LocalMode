/**
 * @file page.tsx
 * @description The versioned LocalMode Bench protocol, documented for citation:
 * metric definitions, run policy, environment capture, statistics, and the
 * integrity rules applied to community submissions.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteFooter } from '@/components/site-footer';
import { JsonLd } from '@/components/json-ld';
import { breadcrumbGraph } from '@/lib/structured-data';
import { ogImageUrl } from '@/lib/og';

const TITLE = 'LocalMode Bench methodology';
const DESCRIPTION =
  'The versioned protocol behind the browser AI leaderboard: metric definitions (TTFT, pp/tg throughput), run policy, statistics, environment capture, and submission integrity rules.';

export const metadata: Metadata = {
  title: `${TITLE} - LocalMode UI`,
  description: DESCRIPTION,
  alternates: { canonical: '/bench/methodology' },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/bench/methodology',
    type: 'article',
    images: [ogImageUrl({ title: 'Methodology', description: 'The LocalMode Bench protocol.' })],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: [ogImageUrl({ title: 'Methodology', description: 'The LocalMode Bench protocol.' })],
  },
};

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export default function BenchMethodologyPage() {
  return (
    <div className="flex w-full flex-1 flex-col">
      <JsonLd
        data={breadcrumbGraph(
          [
            { name: 'Home', item: '/' },
            { name: 'Bench', item: '/bench' },
            { name: 'Methodology', item: '/bench/methodology' },
          ],
          '/bench/methodology',
        )}
      />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-16 [&_p]:text-pretty [&_p]:text-muted-foreground [&_li]:text-muted-foreground">
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{TITLE}</h1>
          <p>
            Protocol <code className="rounded bg-muted px-1 font-mono text-sm">localmode-bench/7</code>.
            Any change to prompts, budgets, policy numbers, or integrity rules bumps this version;
            archived runs are never re-scored silently. The reference implementation is the
            open-source <code className="rounded bg-muted px-1 font-mono text-sm">@localmode/bench</code>{' '}
            package - every definition below is executable code, and every published statistic is
            recomputed server-side from each submission&apos;s raw trace. The changelog at the bottom
            of this page records what each version changed and why.
          </p>
        </div>

        <Section id="metrics" title="Metric definitions">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-foreground">TTFT</strong> - wall-clock time from requesting the
              stream to the first non-empty chunk, measured with{' '}
              <code className="font-mono text-sm">performance.now()</code> on a cross-origin-isolated
              page (5&nbsp;µs timer resolution on Chromium). Browser TTFT includes tokenization,
              prefill, the first decode step, and runtime scheduling.
            </li>
            <li>
              <strong className="text-foreground">Decode throughput (tg128)</strong> - characters
              after the first chunk divided by the time between the first and last chunk; the first
              token is excluded (the MLPerf Client TPS definition), and rates derive from endpoint
              timestamps, never averaged per-token deltas (which sit at timer quantization).
              Chars/sec is the headline (tokenizer-independent); exact tokens/sec is computed
              post-hoc from the stored generated text.
            </li>
            <li>
              <strong className="text-foreground">Stream coherence</strong> - TTFT, decode, and
              prefill rates are derived only when every timed iteration&apos;s chunk trace is
              genuinely incremental: at least two non-empty chunks whose visible span covers at
              least 20% of the request wall time. Some runtime
              surfaces compute the whole generation and flush every chunk in a terminal burst
              (observed on LiteRT-LM: 128 chunks inside 0.8&nbsp;ms of a 30&nbsp;s request);
              deriving decode timing from such a trace would report an artifact, so those lanes
              report the end-to-end rate instead, marked <em>e2e</em>.
            </li>
            <li>
              <strong className="text-foreground">End-to-end rate</strong> - total generated
              characters over the full request wall time (prefill and decode conflated), reported
              for every generation lane. It is the only rate lanes with non-incremental streams
              can honestly claim.
            </li>
            <li>
              <strong className="text-foreground">Prefill (pp128 / pp512)</strong> - approximate
              prompt tokens over TTFT, on fixed public prompts (llama-bench naming).
            </li>
            <li>
              <strong className="text-foreground">Model load</strong> - the provider&apos;s
              preload path, cold (cache probe false) vs warm (probe true) reported separately.
              This is download-to-cache for wllama, and download plus a first engine/session
              initialization (then released) for WebLLM, LiteRT, and Transformers.js, so load
              alone is not comparable across runtimes. The untimed warmup that follows
              records first-inference readiness (engine init, shader/JIT compilation) as its own
              number; cold start = load + warmup is the cross-runtime comparable figure. The
              warm-reload cell repeats the preload path against a populated cache, so for wllama it
              times the cache probe; after that timed span the runner loads llama.cpp untimed, so
              the cell records the same offload report as the timed cells (before site build
              2.16.15 its <code className="font-mono text-sm">offloadedLayers</code> read
              &quot;unreported&quot;). On the llama.cpp lanes the recorded backend is WebGPU only
              when llama.cpp offloaded at least one layer; a WebGPU-lane cell that offloaded none
              records WASM with <code className="font-mono text-sm">gpu_fallback: true</code>. Since
              site build 2.16.19 every llama.cpp cell also records{' '}
              <code className="font-mono text-sm">wllamaBuild</code>, the WASM build wllama started
              its worker on. Under wllama 4 (protocol 6 on) that is main (its default build: 32-bit
              memory, JSPI, wasm SIMD and relaxed-SIMD kernels) or compat (its compatibility build:
              32-bit memory without JSPI or relaxed SIMD), and wllama picks the compatibility build
              only on a browser without JSPI or relaxed SIMD, such as Safari (on Firefox, only
              without relaxed SIMD); under wllama 3 (up to protocol 5) the default build was
              memory64. Since protocol 6 the cell also records the wllama release (
              <code className="font-mono text-sm">wllamaVersion</code>), the llama.cpp build it
              bundles (<code className="font-mono text-sm">libllamaVersion</code>) and the extra wasm
              instances wllama started for a model that did not fit one (
              <code className="font-mono text-sm">rpc_workers_used</code>). On the
              LiteRT lane the recorded backend is the one the engine loaded on (since site build
              2.16.16): LiteRT-LM 0.12.1&apos;s GPU backend refuses to stream-load some builds, the
              Qwen3 0.6B file among them, and the provider then creates the engine on the CPU
              backend, which the cell records as CPU with{' '}
              <code className="font-mono text-sm">gpu_fallback: true</code>; earlier LiteRT cells
              recorded GPU whenever the browser had a WebGPU adapter. Chrome
              Built-in AI is the exception: Chrome downloads Gemini Nano once, browser-wide, and
              only from a user activation, so the Run click starts that download while the other
              lanes run; the lane is recorded cold in that case and its load phase measures the
              remaining wait, not the whole download.
            </li>
            <li>
              <strong className="text-foreground">Embeddings</strong> - single-query latency
              (median) and batch-32 throughput reported separately; WASM can win at batch 1 while
              losing at scale, so one number would mislead.
            </li>
            <li>
              <strong className="text-foreground">Memory</strong> -{' '}
              <code className="font-mono text-sm">performance.measureUserAgentSpecificMemory()</code>{' '}
              deltas at protocol points (baseline → post-load → post-run, plus a failure-time
              sample on error cells), Chromium-only, never inside a timed region. The measurement
              resolves only at a garbage collection, so a sample that times out or fails falls
              back to the JS heap (<code className="font-mono text-sm">performance.memory</code>),
              which leaves WebAssembly memory out; every value records the API that produced it
              (<code className="font-mono text-sm">memory.sources</code>, and{' '}
              <code className="font-mono text-sm">memory.api</code> is{' '}
              <code className="font-mono text-sm">mixed</code> when a cell&apos;s values came from
              both).
            </li>
          </ul>
        </Section>

        <Section id="policy" title="Run policy">
          <ul className="list-disc space-y-2 pl-5">
            <li>Per cell (runtime × model × workload): 1 untimed warmup, then 3 timed runs (5 in the thorough suite).</li>
            <li>
              Watchdog: a load that reports no progress for 3 minutes, a generation that streams
              nothing for 2 minutes, or a call that outlives its absolute budget (10 to 15 minutes
              per iteration, 30 to 45 per quality lane) is aborted as a timeout; the cell is retried
              once with the failed attempt kept on the cell, then recorded as an error, and the run
              continues. Nothing is retried silently. An abort a runtime raises on its own (a
              WebGPU buffer that can no longer be mapped, a failed fetch) is an error with its
              cause and the same single retry, never a cancellation: only the submitter&apos;s
              Cancel ends a run, and it ends it at once. The Transformers.js WASM lane runs in a
              dedicated worker so the page stays responsive during inference.
            </li>
            <li>
              Hidden tab: browsers throttle background tabs (timers, process priority, GPU work; iOS
              can suspend the tab), so a timed iteration the tab was hidden during measures the
              browser&apos;s scheduling, not the runtime. It is set aside on the cell, the runner waits
              up to 10 minutes for the tab to be visible again, and the iteration is repeated (twice
              at most); a tab that stays hidden leaves the cell invalid with the reason. Iterations
              never start while the tab is hidden.
            </li>
            <li>Performance runs use temperature 0, a 128-token generation budget, and fixed public prompts.</li>
            <li>
              Every runtime receives the fixed prompt as a single user turn through its own chat
              template; runtime-native templating is part of what is measured. Cross-request
              prompt/KV caching is disabled where a runtime enables it by default (wllama&apos;s
              <code className="font-mono text-sm"> cache_prompt</code>), so each timed iteration
              pays prefill - with the cache on, a repeated prompt&apos;s TTFT fell from 1,018&nbsp;ms
              to 24&nbsp;ms from the second iteration.
            </li>
            <li>
              A timed iteration that generates fewer than 16 characters is gated as degenerate
              output (an instruct model answering with EOS has no decode phase to time) and the
              cell is marked invalid rather than scored.
            </li>
            <li>
              Deterministic runtime execution order: transformers-wasm, transformers-webgpu,
              chrome-ai, webllm, mediapipe, litert, wllama-webgpu, wllama. Fixing the order makes
              runs reproducible (runtime interleaving is not a confounder) and runs the WASM-arena
              runtimes before the multi-gigabyte-heap runtimes; it is a reproducibility measure,
              not a correctness fix. The Transformers.js WASM lane runs before its WebGPU lane
              because Transformers.js serializes every ONNX session creation on one promise chain
              that never catches a rejection: the first session that fails to create (a WebGPU
              execution provider the browser cannot initialize, an allocation failure under memory
              pressure) fails every later Transformers.js session in the page with the same error,
              which is how an iPhone on iOS 18 lost both Transformers.js lanes to one WebGPU error.
            </li>
            <li>5–10&nbsp;s cool-down after every model group that ran (5&nbsp;s quick, 8&nbsp;s standard, 10&nbsp;s thorough; a group whose cells were all skipped pays none); on Chromium the next group also waits for CPU pressure to recover (15&nbsp;s cap in quick, 30&nbsp;s otherwise).</li>
            <li>
              A screen wake lock is requested and the trace records the outcome (
              <code className="font-mono text-sm">wakelock-acquired</code> or{' '}
              <code className="font-mono text-sm">wakelock-denied</code>); timed regions overlapping a
              hidden tab, a wake-lock release, or a GPU device loss are invalidated and recorded -
              never silently retried.
            </li>
            <li>
              Quality-fidelity lane (optional, untimed): tinyMMLU accuracy and STS-B Spearman at
              temperature 0 - these measure whether a runtime&apos;s build of the weights reproduces
              expected outputs, not model capability. MMLU items use a 48-token budget; reasoning
              blocks (<code className="font-mono text-sm">&lt;think&gt;</code>) are stripped before
              answer parsing; pairings that ship thinking-mode builds carry a fixed no-think prompt
              suffix applied identically to every runtime of that pairing; raw per-item outputs and
              the parse rate are stored so every score is auditable and recomputable. Unparsed
              items count as wrong, and the parse rate is shown beside the score: a low parse rate
              marks a format-limited result (a build that reasons out loud past the budget), not
              low fidelity.
            </li>
          </ul>
        </Section>

        <Section id="series" title="Series, cold runs and link presets">
          <p>
            None of this changes what a run measures: a series run or a cold run follows the same
            protocol as any other run and is scored and aggregated the same way. The runner only
            records how the run was started.
          </p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-foreground">Series.</strong> The runner&apos;s Runs control (1 to
              30) repeats the run with the same suite, quality lane, lanes, publishing and cache
              setting. Every run of a series executes on a fresh page load: after each run the page
              keeps the result (published, or downloaded as JSON when publishing is off or the
              submission fails), reloads itself and starts the next run without a click. The reload
              is deliberate: the Transformers.js lanes share one ONNX Runtime WebAssembly heap per
              page that never shrinks, and the analysis counts one fresh page load as one
              independent sample. Each run file carries{' '}
              <code className="font-mono text-sm">harness.series</code>{' '}
              (<code className="font-mono text-sm">{'{ id, index, count }'}</code>). Stop series ends
              the series after the run in progress (never mid-run). A run that fails, is cancelled, or
              takes the page down pauses the series with the reason; it continues only on a click, so
              a run that crashes the page cannot loop.
            </li>
            <li>
              <strong className="text-foreground">Cool-down between runs.</strong> An optional idle
              wait of 0 to 30 minutes (half-minute steps, default 0) between the runs of a series.
              After a run&apos;s result is kept (and the caches cleared, when that is on) the page
              stays loaded and idle, shows a countdown in the series box (&quot;Cooling down: 2:45
              until run 4 of 10&quot;), keeps the wake lock and the tab title progress, and only then
              reloads for the next run; Stop series during the countdown ends the series at once.
              Laptops and phones need it: a 7-run back-to-back Quick series on a 15&nbsp;W class
              laptop showed the llama.cpp CPU decode falling from about 135 to about 85 chars/s from
              run 3 on. The pause is idle time on the page, not a protocol change. Each run file of a
              series records the configured cool-down as{' '}
              <code className="font-mono text-sm">harness.series.cooldownMs</code> (run 1 included,
              because it describes the series) and the idle time measured before the run, from the
              moment the previous run was kept to this run&apos;s start across the reload, as{' '}
              <code className="font-mono text-sm">harness.series.idleBeforeMs</code> (absent on run 1
              and on a run resumed with Continue series).
            </li>
            <li>
              <strong className="text-foreground">Clear model caches.</strong> Deletes the model
              files the page&apos;s runtimes keep for the site: Transformers.js (Cache API{' '}
              <code className="font-mono text-sm">transformers-cache</code>), WebLLM (Cache API or
              IndexedDB <code className="font-mono text-sm">webllm/*</code>), LiteRT (Cache API{' '}
              <code className="font-mono text-sm">litert-models</code>) and wllama (the Origin
              Private File System directory <code className="font-mono text-sm">cache</code>, through
              wllama&apos;s own <code className="font-mono text-sm">clearAllModelCache</code>). It can
              run on demand or after every run. It cannot reach the browser&apos;s HTTP disk cache
              (no page can clear it, and MediaPipe keeps its files only there) or Gemini Nano, which
              Chrome installs browser-wide. A run that starts right after a clear that left those
              stores empty records{' '}
              <code className="font-mono text-sm">harness.coldStart: &quot;provider-caches-cleared&quot;</code>
              ; a fresh browser profile cannot be detected from a page and is never claimed. The
              per-cell <code className="font-mono text-sm">load.cached</code> probe still says
              whether each provider found its model. Because the HTTP cache survives, a file can come
              from disk instead of the network, so an in-page cold load can be shorter than a first
              load in a new browser profile. Observed on Chrome 145 (macOS, Quick suite): after a
              clear, every Hugging Face-hosted weight file came over the network again, while
              MediaPipe&apos;s model and WASM files (which it never caches itself) came from the HTTP
              disk cache.
            </li>
            <li>
              <strong className="text-foreground">Link presets.</strong>{' '}
              <code className="font-mono text-sm">
                /bench/run?tier=quick|standard|thorough&amp;quality=on|off&amp;runs=N&amp;cooldown=M&amp;cold=on|off&amp;publish=on|off
              </code>{' '}
              prefills the suite, the quality lane, the series length, the cool-down between runs in
              minutes (0 to 30, rounded to the nearest half minute), clearing after each run, and
              publishing. A link never starts a run; only the reload inside a series does.
            </li>
            <li>
              <strong className="text-foreground">Control runs.</strong>{' '}
              <code className="font-mono text-sm">/bench/run?control=order-reversed</code> runs the same
              suite with the runtimes in the exact reverse of the protocol&apos;s execution order, a
              control experiment for the methodology: under the protocol order a lane is tied to its
              position in the suite, and comparing the lane ratios of the two orders separates the two.{' '}
              <code className="font-mono text-sm">/bench/run?control=fixed-order</code> runs the suite in
              the protocol&apos;s own order, marked as a control run: a reference series recorded with the
              same browser build on the same day as a reversed series, so the two orders are compared
              within one build.{' '}
              <code className="font-mono text-sm">/bench/run?control=wasm-default</code> runs the suite in
              the protocol&apos;s order with the Transformers.js WASM lane at the runtime&apos;s own
              defaults: its models load at q8 (Transformers.js&apos;s WASM default) and ONNX Runtime runs one
              WASM thread per logical core instead of its default of at most four; every other lane is
              unchanged.{' '}
              <code className="font-mono text-sm">/bench/run?control=wasm-q8</code> and{' '}
              <code className="font-mono text-sm">/bench/run?control=wasm-threads</code> each make one of
              those two changes, in the protocol&apos;s order: wasm-q8 loads the WASM lane at q8 and leaves
              ONNX Runtime&apos;s thread count at its default; wasm-threads keeps the protocol&apos;s files (q4
              language model, fp32 embedding model) and runs one WASM thread per logical core. With
              fixed-order they separate the effect of the dtype from that of the thread count.{' '}
              <code className="font-mono text-sm">/bench/run?control=wllama-compat</code> runs the suite
              in the protocol&apos;s order with every lane at the protocol&apos;s configuration, except
              that both llama.cpp lanes load through wllama&apos;s compatibility build instead of the
              main build, in any browser; beside a fixed-order series it shows what the build
              changes, for instance on Chrome and Firefox, where wllama picks the compatibility build
              by itself only without relaxed SIMD.{' '}
              <code className="font-mono text-sm">/bench/run?control=current-releases</code> runs the
              suite in the protocol&apos;s order and configuration on the current npm releases of
              Transformers.js, WebLLM, wllama and LiteRT-LM instead of the pinned ones (a second build
              of the provider packages, loaded only on this kind); every cell of those lanes records the
              version it ran, and a lane that fails on a current release is an error cell like any
              other.{' '}
              <code className="font-mono text-sm">/bench/run?control=ort-profile</code> runs the suite in
              the protocol&apos;s order and configuration, its timed iterations unprofiled, and after the
              Transformers.js Qwen3 cells runs an untimed pass per cell in a fresh session with ONNX
              Runtime Web&apos;s profiler on; the cell carries the operator times of that pass (per
              phase, operator type, kernel and provider), and the raw profile is kept beside the run.{' '}
              <code className="font-mono text-sm">/bench/run?control=llamacpp-profile</code> runs the
              suite in the protocol&apos;s order and configuration and time-stamps the llama.cpp
              lanes&apos; token delivery path (the wllama worker&apos;s receipt and reply, the
              page&apos;s send and receipt, and the chunk handed to the runner); each llama.cpp
              generation cell carries the per-request gaps and stage times. Every kind above runs on any tier.{' '}
              Three paired-arm kinds run one lane only, once per arm within one execution of the page,
              on one browser build, the arms of each model in an order rotated per execution of a
              series (a cyclic Latin square: every arm runs first once in every run of as many
              executions as there are arms), and each cell names its arm.{' '}
              <code className="font-mono text-sm">/bench/run?control=wllama-cpu-ladder</code> runs the
              llama.cpp CPU lane (no GPU layers, a 2,048-token context, no prompt cache, text-only,
              wllama 4&apos;s RPC workers off) on wllama 3.5.1&apos;s default build and on wllama
              4.1.0&apos;s compatibility and main builds at half the logical processors, on the main
              build at every logical processor, and, with{' '}
              <code className="font-mono text-sm">coreThreads=N</code>, on the main build at the
              device&apos;s performance-core or physical-core count, which the browser does not expose,
              and on the main build at a calibrated thread count: before that arm&apos;s timed load,
              untimed, the page loads the model at each candidate count (from a quarter to all of the
              logical processors, plus the core count when given), generates 8 warm tokens and a
              32-token probe, stops a probe that runs past twice the shortest completed one, and loads
              at the candidate with the highest probe decode rate; that arm&apos;s cells record every
              candidate&apos;s probe, the chosen count and the calibration time. Every cell records the
              wllama and libllama versions, the build and the thread counts, and every arm runs the
              tinyMMLU fidelity workload with its raw outputs stored, so the answers compare item by
              item across arms.{' '}
              <code className="font-mono text-sm">/bench/run?control=wllama-webgpu-idle</code> runs the
              same CPU lane on wllama 3.5.1, 3.6.0 (the first release that hides WebGPU from its worker
              when no layer is offloaded) and 4.1.0, records whether the page and the worker expose
              WebGPU and whether wllama hid it, and counts, per request, the worker&apos;s WebGPU queue
              synchronizations (<code className="font-mono text-sm">onSubmittedWorkDone</code> calls
              and the time each took to settle); with{' '}
              <code className="font-mono text-sm">queueProbe=off</code> it runs the arms without that
              counter, so the cells record only whether the page exposes WebGPU, and the run records
              the switch.{' '}
              <code className="font-mono text-sm">/bench/run?control=ort-wasm-binaries</code> runs the
              Transformers.js WASM lane on the stock ONNX Runtime binary and on other builds of it
              served from <code className="font-mono text-sm">ortBase</code> (one directory per arm
              named in <code className="font-mono text-sm">ortArms</code>), with the tinyMMLU fidelity
              workload per arm, so the outputs compare item by item; every cell records the URL and the
              sha256 of the binary it ran. With{' '}
              <code className="font-mono text-sm">ortModel=smollm2-135m</code> or{' '}
              <code className="font-mono text-sm">ortModel=llama-3.2-1b</code> it runs that one
              secondary model (SmolLM2 135M Instruct or Llama 3.2 1B Instruct, the onnx-community q4
              builds) under every arm instead of the suite&apos;s model, one model per page so each
              starts on a fresh ONNX Runtime heap; the run records the model. The secondary models run
              on the WASM lane in this kind only, never on the WASM lane of a suite or the leaderboard
              (the suites run Llama 3.2 1B on the WebGPU lane). The paired-arm kinds
              need a tier with a language model on their lane (ort-wasm-binaries without ortModel:
              Standard or Thorough).{' '}
              <code className="font-mono text-sm">chrome-ai-tasks</code> is not a suite run: on its own
              page it runs Chrome&apos;s built-in Summarizer, Translator and Language Detector against
              open fallback models run in the page, one item per call, and records each item&apos;s
              timings and output; it is export-only like every kind, its run carries the suite&apos;s
              protocol version, and its fields add to the schema without changing it. Cells, rules, traces and the environment capture are those of a protocol run; the run file
              carries <code className="font-mono text-sm">harness.control</code> (the kind and the order
              used, for wasm-default, wasm-q8 and wasm-threads the WASM lane&apos;s dtype and thread count,
              for wllama-compat the llama.cpp build, for current-releases the runtime versions, and for
              the paired-arm kinds the arms in the order they ran and the rotation). A control run is never uploaded (Export JSON only, and the submission route refuses
              one), never enters the leaderboard and is never scored, so it needs no protocol version.
              Runs and the cool-down work as usual, and a series keeps its control mode across its
              reloads. A study link with the parameter is refused. Every run the page exports is first
              kept in the browser and listed under Saved exports on the run page, so a download the
              browser blocked is not lost.
            </li>
            <li>
              While a run or series is active the page holds a screen wake lock (requested again
              whenever the tab returns to the front) and shows the series progress in the tab
              title, for example <code className="font-mono text-sm">3/10 · LocalMode Bench</code>.
            </li>
            <li>
              <strong className="text-foreground">Safari and every iOS browser.</strong> WebKit grants
              the screen wake lock only on a user interaction. Run 1 of a series starts from the Run
              click and holds it, but every later run starts from the page&apos;s own reload and is
              refused, so without help the device sleeps during the series (Chromium and Firefox grant
              the lock after the reload). On WebKit the page asks again on the next tap or key press
              (&quot;Tap anywhere to keep the screen awake&quot;), and the series box explains how to
              keep the device awake for the whole series: on iPhone or iPad, Settings, Display &amp;
              Brightness, Auto-Lock, Never; on a Mac, <code className="font-mono text-sm">caffeinate -d</code>{' '}
              in Terminal or a display that never turns off. The run file records the outcome in its
              trace: <code className="font-mono text-sm">wakelock-denied</code> with the error name when
              the request at the start of the run is refused, and{' '}
              <code className="font-mono text-sm">wakelock-acquired</code> with the detail{' '}
              <code className="font-mono text-sm">user-activation</code> when a later tap granted it
              (since bench 0.9.2). The page uses no silent video or audio to keep the screen on.
            </li>
          </ul>
        </Section>

        <Section id="stats" title="Statistics">
          <p>
            Per metric: median headline; mean ± SD, IQR, and a Student-t 95% confidence interval in
            the payload. A coefficient of variation above 5% marks the cell high-variance. Geometric
            means are used only within one device&apos;s run; the leaderboard shows the median of
            per-submission medians and marks any (device, runtime, model, workload) group with fewer
            than 3 submissions provisional. Devices group by what the browser discloses, at two
            levels: the coarse class is the platform plus the WebGPU adapter&apos;s vendor and
            architecture (<code className="font-mono text-sm">macos/apple-metal-3</code>,{' '}
            <code className="font-mono text-sm">windows/amd-rdna-2</code>, or{' '}
            <code className="font-mono text-sm">no-webgpu</code>), which every browser can supply
            and which is the unit for cross-device rollups; the subclass splits a class by the GPU
            model where the browser names a specific part (
            <code className="font-mono text-sm">macos/apple-m1-pro</code>,{' '}
            <code className="font-mono text-sm">android/adreno-650</code>) and equals the class
            where it names nothing more specific (Safari&apos;s &quot;Apple GPU&quot;, a
            generation-less &quot;AMD Radeon(TM) Graphics&quot;, Firefox&apos;s masked
            &quot;..., or similar&quot; buckets). Leaderboard rows are subclass rows; the class is
            shown beneath. Nothing typed by a submitter enters either. Rows never mix protocol
            versions: every row carries the version its runs were measured under, and the
            leaderboard shows the current protocol beside the previous one that has runs (v7 beside
            v5, because v6 and v7 changed only the llama.cpp lanes and the Chrome AI lane, every other
            lane measures identically, and v6 received no runs).
            Older archived runs stay in the dataset and never enter a leaderboard row.
          </p>
        </Section>

        <Section id="environment" title="Environment capture">
          <p>
            Every run records what the browser discloses about the device, whether or not the
            leaderboard uses it yet, so later analyses never depend on a field that was not kept.
            Chromium reports UA Client Hints (platform, version, architecture, bitness, model, form
            factors); Firefox and Safari freeze their user-agent strings by design, so their OS
            versions are recorded as unknown rather than guessed, and the raw user-agent string is
            kept verbatim for future parsers. That now includes iPhones: Safari 27 on iOS 27
            advertises &quot;iPhone OS 18_7&quot; (WebKit froze the token there, as macOS froze at
            10_15_7), so a Safari or Firefox for iOS run whose token reads 18_7 under a Safari
            version of 26 or higher is recorded as unknown, while Chrome for iOS still writes the
            real version. The form factor (phone, tablet, desktop) is derived
            from the hints, the user agent, and touch points. WebGPU adapter identity comes from{' '}
            <code className="font-mono text-sm">adapter.info</code> together with the adapter&apos;s
            feature list and limits; the WebGL renderer string is kept as a second GPU identity
            channel and parsed into a GPU model (for example &quot;Apple M4&quot; or &quot;NVIDIA
            GeForce RTX 4070&quot;). Core counts and device memory are recorded but labeled clamped
            (browsers cap or randomize them: Chrome reports memory as a bucket capped at 8 GB on
            Android and older desktop builds and at 32 GB on current desktop builds, so the value
            is a floor, never the size; Safari clamps core counts); the JavaScript heap ceiling, storage quota, battery
            state, CPU pressure support, network type, display and locale tag are captured where the
            APIs exist. The WebAssembly proposal matrix (SIMD, relaxed SIMD, threads,
            exceptions, GC, memory64, tail calls, JSPI and the rest) is probed by validating
            canonical modules, and the availability of every API the runtimes depend on (WebGPU,
            WebNN, OPFS, Cache API, workers, Chrome Built-in AI) is recorded as a presence check.
            The harness stamps the exact versions of the runtime packages it bundled (and wllama&apos;s
            CDN pin), per run and per cell. The resolved execution backend (WebGPU vs WASM vs CPU)
            is probed, never assumed from the request.
          </p>
          <p>
            What a public run file does not carry (schema 3): the time zone, UTC offset and
            calendar (they place a device in a city), the language list, the exact battery
            percentage and time-to-full (they track a device across runs; the level is kept to the
            quarter, and whether it is charging), display preferences such as color scheme, the
            submission nonce, and the submitter&apos;s network address, which the server uses only
            as a rate-limit key and never writes down. A file published before schema 3 that
            carried any of these was rewritten without them and carries{' '}
            <code className="font-mono text-sm">scrubbedAt</code> with a recomputed digest.
          </p>
        </Section>

        <Section id="integrity" title="Submission integrity">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              Verified-tier runs happen on this site and carry a server-issued, time-boxed session
              nonce that accepts exactly one submission (a second upload under the same nonce is
              refused; the page fetches a new one right before every upload, so a run that takes
              most of a day still uploads). Submissions are limited to 20 per hour per network
              address; a refused upload is retried by the page after the wait the server states,
              and nothing about the run is lost in between. A finished run whose upload never went
              through can be added by a maintainer from the file the participant exported: it
              passes the same checks as an upload except the session nonce, and its index entry
              carries <code className="font-mono text-sm">importedAt</code>. A run the page
              assembled after a series had finished, which carried that series&apos; record
              numbered past its count, is imported with the record removed as a publication scrub
              (<code className="font-mono text-sm">scrubbedAt</code> stamped, digest recomputed after
              the participant&apos;s digest verified), and its entry carries{' '}
              <code className="font-mono text-sm">importNote</code>.
            </li>
            <li>
              Submissions contain the raw per-chunk timestamp trace and the full generated text;
              the server recomputes every statistic from the trace and rejects client summaries
              that disagree.
            </li>
            <li>
              Versioned plausibility rules: timestamp monotonicity, decode-rate and end-to-end-rate
              envelopes by model size, text/chunk-length agreement, stream-coherence gating of
              TTFT/decode claims, rejection of an ok cell whose timed iteration generated fewer
              than 16 characters (the degenerate-output gate, re-checked server-side), MMLU score
              recomputation from the stored raw outputs, timer-quantization-grid conformance,
              environment cross-field consistency,
              software/virtual-renderer detection (a GPU-lane result from a SwiftShader/WARP-class
              adapter is rejected - cloud VMs report CPU numbers as GPU numbers), and a mandatory
              deterministic matmul calibration (at least 600&nbsp;ms of single-threaded f32
              matmuls) whose recorded throughput must fall within silicon reality.
            </li>
            <li>
              Flagged runs are quarantined publicly (hidden from charts, never deleted). The entire
              dataset - verified and quarantined - is an open GitHub repository anyone can audit.
            </li>
            <li>
              Residual limits, stated honestly: we cannot detect background native load, virtual
              machines, or browser flags; the min-3-submissions rule and median-of-medians limit
              their influence. Memory is the other edge: a standard suite peaks near 9&nbsp;GB of
              browser memory and a thorough suite above 8&nbsp;GB, so on a 16&nbsp;GB machine with
              other applications open the Transformers.js lanes (one shared ONNX Runtime WASM heap
              per page, which never shrinks) can fail session creation with{' '}
              <code className="font-mono text-sm">std::bad_alloc</code>, after which every later
              Transformers.js cell in that run fails too. Those cells are recorded as errors with
              their cause and a failure-time memory sample, never as data.
            </li>
            <li>
              Known device limitation: on the Galaxy Z Fold 7 (Adreno 830, Chrome 153 on Android)
              the llama.cpp WebGPU lane (<code className="font-mono text-sm">wllama-webgpu</code>)
              generates incoherent SmolLM2 text. All 18 timed chat iterations recorded on that phone
              across six runs and three protocol versions are strings of isolated letters and word
              fragments, and the lane&apos;s MMLU cell fails in every run with &quot;Invalid typed
              array length&quot;. The WASM lane and every other runtime on the same phone produce
              coherent text, and no other device in the dataset shows this. The degenerate-output
              gate is length-based and 17 of the 18 iterations pass it, so those cells are ok and
              the adreno-830 <code className="font-mono text-sm">wllama-webgpu</code> SmolLM2 chat
              rows (about 60 chars/s under v4 and v5, plus a v2 adreno-830 llama.cpp row from before
              the lane split) are kept: they time a backend that is not producing a usable answer.
              The generated text of every iteration is stored in the run files, so anyone can check
              it. An output-coherence check would be a protocol change and is reserved for a future
              version.
            </li>
            <li>
              Known prompt limitation: the Llama 3.2 1B chat template writes the current local date
              into its default system header (&quot;Today Date: 25 Sep 2026&quot;, through the
              template&apos;s <code className="font-mono text-sm">strftime_now</code>). The bench
              sends no system prompt, so on the three Llama lanes that render this template
              (Transformers.js WebGPU, llama.cpp CPU and llama.cpp WebGPU) the prompt changes with
              the device&apos;s local calendar date. Decoding is greedy, so on the Transformers.js
              lane each date yields a different fixed output, and the decode rate follows the text:
              with no change to the model files, the browser or the harness, the pp128 decode rate
              of one machine moved by about 9 to 13% from one date to another, stepping at local
              midnight on the two machines that ran across it, and one tinyMMLU item changed from
              wrong to right. The llama.cpp Llama lanes already produce a different text in every
              iteration, so there the date changes the prompt without leaving a mark in the output.
              The Qwen3, Gemma 4 and SmolLM2 templates carry no date on any lane. WebLLM&apos;s
              templates insert a fixed default system message instead (for Llama 3.2 1B, &quot;You
              are a helpful, respectful and honest assistant.&quot;), so the prompts of one pairing
              already differ across runtimes; runtime-native templating is part of what is measured.
              In practice: same-day comparisons on a Llama lane use identical prompts; comparisons
              across days carry the date effect; and for crowd submissions the local date cannot be
              recovered (schema 3 stopped recording the time zone), so a Llama-lane row aggregates
              runs made with different prompts. The generated text of every iteration is stored in
              the run files, so anyone can partition the Transformers.js Llama cells by output.
              Pinning the date (or sending one fixed system prompt on every lane) and recording a
              digest of the rendered prompt per cell would be a protocol change and are reserved
              for a future version; no run is re-scored.
            </li>
            <li>
              Known model-file limitation: until site build 2.16.16 the bench downloaded the LiteRT
              and llama.cpp model files from each Hugging Face repository&apos;s{' '}
              <code className="font-mono text-sm">main</code> branch, and the providers cache a file
              by its URL without checking it again. On 2026-10-12 and 2026-10-13 the{' '}
              <code className="font-mono text-sm">litert-community/Qwen3-0.6B</code> repository
              replaced <code className="font-mono text-sm">Qwen3-0.6B.litertlm</code> with builds
              made for LiteRT-LM 0.18.0. On the LiteRT-LM 0.12.1 the bench runs, their chat template
              renders an empty user turn and the reply arrives on a channel the provider does not
              read, so a browser that downloaded the file after 2026-10-12 produced empty pp128
              text and pp512 replies that ignore the prompt; browsers that had cached the earlier
              file kept running it. Eleven published v5 Thorough runs (one RTX 3080 Ti, 12 and 13
              October) loaded the replaced file: their LiteRT Qwen3 pp128 and pp512 cells are
              invalid (degenerate output), and their LiteRT Qwen3 MMLU cell is recorded ok with a
              score of 0 at a parse rate of 0, which is not a fidelity reading. The dataset README
              lists the runs, and since site build 2.16.17 those MMLU cells and the one warm-reload
              cell that timed the replaced file are excluded from the leaderboard by erratum (see
              Errata); nothing is re-scored. Since 2.16.16 every model file URL is pinned to
              a repository revision (Qwen3 0.6B to the file every valid v5 LiteRT Qwen3 cell
              measured, unchanged from 2026-07-17 to 2026-10-12; the other files to the revisions
              they have had since before v5), and LiteRT cells record the revision and the bytes
              the engine read. This is not a protocol change: no prompt, budget, policy number or
              integrity rule changes, and the pin restores the file v5 measured. Moving the lane to
              the new file or to a newer LiteRT-LM would change the model and its template contract,
              and would bump the version.
            </li>
          </ul>
        </Section>

        <Section id="errata" title="Errata">
          <p>
            A published cell that turns out not to measure what the protocol describes is
            excluded, never re-scored. The dataset keeps the list in{' '}
            <code className="font-mono text-sm">index/errata.json</code>: one entry per run, naming
            the run, the cells excluded, the reason, the date the erratum was recorded and where the
            evidence is documented. An entry names only cells recorded{' '}
            <code className="font-mono text-sm">ok</code>, because a cell with any other status
            already enters no aggregate. The run file is not changed: the cell keeps its status and
            its values. The leaderboard, the leaderboard API and the analysis tooling leave the listed
            cells out of every median and count them in an &quot;excluded by erratum&quot; tally, per
            row and in total, so an exclusion is never silent; a row whose every cell is excluded
            stays with zero runs. An entry that names a run or a cell the dataset does not hold is
            refused. Errata change no measurement rule, so they never bump the protocol version.
            The first entries exclude twelve cells of the eleven runs that loaded the replaced
            LiteRT Qwen3 file (see Residual limits): each run&apos;s MMLU cell, recorded ok with a
            score of 0 at a parse rate of 0, which is not a fidelity reading, and one run&apos;s
            warm-reload cell, recorded ok but timing the replaced file.
          </p>
        </Section>

        <Section id="changelog" title="Protocol changelog">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-foreground">localmode-bench/7</strong> (2026-12-19) - the
              llama.cpp lanes generate with the sampling settings the workloads ask for. wllama
              forwards a request body verbatim to llama.cpp&apos;s server request parser, which
              ignores any field it does not read, and the provider sent{' '}
              <code className="font-mono text-sm">temp</code> where llama.cpp reads{' '}
              <code className="font-mono text-sm">temperature</code> (and six other sampler options
              under names it ignores). Under v1 to v6 every llama.cpp request therefore sampled at
              llama.cpp&apos;s default temperature 0.8 with a random seed, the workloads&apos;
              temperature 0 included: repeated tinyMMLU runs of one model on one device reproduced a
              median of 3 of 25 raw outputs on these lanes under v5, against 25 of 25 on the
              Transformers.js WASM, LiteRT and WebLLM lanes. v7 runs{' '}
              <code className="font-mono text-sm">@localmode/wllama</code> 4.0.1, which sends{' '}
              <code className="font-mono text-sm">temperature</code> (greedy at 0) and the sampler
              names llama.cpp reads. A greedy decode changes what these lanes generate, so their
              timed and quality cells are not comparable with earlier ones; their settings and the
              rules of v6 are otherwise unchanged. Every other lane measures exactly as under v6. v6
              received no runs, so the leaderboard shows v5 rows beside v7 rows; nothing is
              re-scored. Runs of the llama.cpp lanes on wllama 3.5.1 (v5 and earlier) also carry a
              stale text prefix: after a request stops at its token budget, wllama 3.5.1 delivers
              that request&apos;s last pending text at the start of the next request&apos;s output.
            </li>
            <li>
              <strong className="text-foreground">localmode-bench/6</strong> (2026-12-17) - the
              llama.cpp lanes run wllama 4.1.0 (llama.cpp build b13358-08c00f2) instead of wllama
              3.5.1 (b9640-dd4623a). wllama 4 has no memory64 build: its default build, main, uses
              32-bit memory with wasm SIMD and relaxed-SIMD kernels, and it spreads a GGUF file of
              2.5 GiB or more whose weights and context do not fit one 4 GiB wasm instance over extra
              instances (RPC workers), each with a thread pool of the requested size. With{' '}
              <code className="font-mono text-sm">n_gpu_layers: 0</code> wllama 4 also skips WebGPU
              device initialization, so the CPU lane no longer opens a GPU device. Every llama.cpp
              cell records <code className="font-mono text-sm">wllamaVersion</code>,{' '}
              <code className="font-mono text-sm">libllamaVersion</code> and{' '}
              <code className="font-mono text-sm">rpc_workers_used</code> beside{' '}
              <code className="font-mono text-sm">wllamaBuild</code>. The lanes&apos; settings are
              those of v5 (half the logical thread count, at least two; a 2,048-token context, 512
              for embeddings; the prompt cache off). The Chrome AI lane runs each call (the warm-up,
              each timed request, each tinyMMLU item) on its own clone of a clean Prompt API session,
              where v5 sent every call to one session that kept the earlier prompts and answers; its
              first-text time now includes making the clone. Every other lane measures exactly as
              under v5, so the leaderboard shows v5 rows beside v6 rows; nothing is re-scored.
            </li>
            <li>
              <strong className="text-foreground">localmode-bench/5</strong> (2026-09-22) - the
              llama.cpp lanes request half the browser&apos;s logical thread count (at least two)
              instead of all of it, and load with a 2,048-token context. Under v4 the CPU lane asked
              for every logical thread, and on hybrid and SMT processors a pool that spans the
              efficiency cores or the second hardware threads runs at half speed with high variance:
              natively on an M1 Pro, tg128 was 178 ± 42 tokens/s at 10 threads against 395 ± 16 at
              8, and in the browser the M4 Max&apos;s 16-thread pool decoded a third as fast as the
              M1 Pro&apos;s 10. The browser exposes no core topology, so half the logical count is
              the rule; it lands on the performance or physical cores on every lab device, and both
              the requested count and the pool the runtime built are recorded on the cell. The
              context change sizes the KV cache to what the workloads need (at most about 700
              tokens) instead of the provider&apos;s 8,192 default, which matters most for the
              3.46 GB Gemma 4 E2B GGUF on the CPU lane, under the 4 GiB link-time memory cap of
              wllama&apos;s memory64 build (the compatibility build for browsers without JSPI or
              Memory64, such as Safari, is 32-bit). It does not
              rescue that lane&apos;s Gemma quality cell: with the weights resident, the per-request
              state allocation still fails (<code className="font-mono text-sm">std::bad_alloc</code>)
              and the cell is recorded as an error, as it was under v4. Every other lane measures
              exactly as under v4, so the leaderboard shows v4 rows beside v5 rows; nothing is
              re-scored.
            </li>
            <li>
              <strong className="text-foreground">localmode-bench/4</strong> (2026-09-20) - the
              llama.cpp lanes load every language model as text only. The wllama provider attaches
              the vision projector its catalog lists for Gemma 4 E2B, so under v3 both llama.cpp
              lanes loaded a 557 MB projector the text-only workloads never use: its download and
              CLIP warmup ran inside the untimed warmup, the provider turned wllama&apos;s model
              cache off for the two-file source (so the warmup and the warm reload re-downloaded
              the 3.46 GB weights), and on the CPU lane the pair did not fit under the 4 GiB
              link-time memory cap of wllama&apos;s memory64 build,
              which failed the three Gemma 4 E2B cells on every Thorough run. v4 loads the language
              model alone (<code className="font-mono text-sm">runtimeConfig.mmproj: false</code>);
              the other pairings measure exactly as under v3, and the version is bumped so that no
              leaderboard row mixes the two configurations.
            </li>
            <li>
              <strong className="text-foreground">localmode-bench/3</strong> (2026-09-20) - the
              wllama lane is split in two. Under v2 the lane was documented and recorded as
              llama.cpp on the CPU (WASM), but wllama 3.5 offloads every layer to WebGPU by
              default whenever the browser exposes it, and llama.cpp&apos;s own load log on those
              runs reads &quot;offloaded 31/31 layers to GPU&quot;: every v2 wllama cell measured on a
              WebGPU-capable browser is a llama.cpp-WebGPU number labelled &quot;wasm&quot;, and
              its comparison against the Transformers.js WASM lane was GPU against CPU. v3 pins
              the <code className="font-mono text-sm">wllama</code> lane to the CPU (n_gpu_layers 0)
              and adds <code className="font-mono text-sm">wllama-webgpu</code> (every layer
              offloaded) over the same GGUF files; every cell now carries a{' '}
              <code className="font-mono text-sm">runtimeConfig</code> with the thread count, the
              GPU layers requested, and llama.cpp&apos;s offload report, and the recorded backend
              follows that report, not the request. Archived v2 runs remain published as v2; read
              their wllama cells as WebGPU wherever{' '}
              <code className="font-mono text-sm">environment.gpu.available</code> is true.
            </li>
            <li>
              <strong className="text-foreground">localmode-bench/2</strong> (2026-09-19) - from
              three real-Chrome thorough-suite pilots; the third ran all 51 cells green. (1)
              Stream-coherence gating - LiteRT-LM&apos;s surface flushed all chunks in a terminal
              burst, which v1 scored as a 693,902 chars/s decode rate (correctly quarantined by
              the envelope rule); v2 derives TTFT/decode only from incremental streams and reports
              the end-to-end rate otherwise. (2) Quality lane rebuilt - the 8-token budget scored
              thinking-mode builds (Qwen3) at 0 for format reasons, not fidelity; now a 48-token
              budget, reasoning-block stripping, uniform per-pairing no-think suffixes, stored raw
              outputs, server-side recomputation, and a surfaced parse rate. (3) Degenerate-output
              gate. (4) Uniform user-turn contract with cross-request prompt caching disabled
              (wllama&apos;s prompt-KV reuse had cut repeated-prompt TTFT 40x). (5) A
              deterministic runtime execution order for reproducibility (not a correctness fix:
              the Transformers.js failures that motivated it were primarily a session leak in the
              provider&apos;s preload path, fixed in @localmode/transformers 4.1.2, independent of
              order; the shared ONNX Runtime heap itself remains fragile under memory pressure, see
              Residual limits). Archived
              v1 runs remain published as v1 and are never re-scored.
            </li>
            <li>
              <strong className="text-foreground">localmode-bench/1</strong> (2026-09-18) - initial
              public protocol.
            </li>
          </ul>
        </Section>

        <Section id="reproduce" title="Reproduce it">
          <p>
            The harness is MIT-licensed. Run the suite at{' '}
            <Link className="underline underline-offset-2" href="/bench/run">
              /bench/run
            </Link>
            , export the raw JSON, or wire your own runtimes into{' '}
            <code className="rounded bg-muted px-1 font-mono text-sm">@localmode/bench</code> - the
            adapter interface takes any model exposing a streaming generation method. Aggregation
            and CSV tooling for analysis ship in the same package.
          </p>
        </Section>
      </main>
      <SiteFooter />
    </div>
  );
}
