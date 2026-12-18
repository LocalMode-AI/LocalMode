/**
 * WebGPU queue counts for the llama.cpp CPU lane on the `wllama-webgpu-idle`
 * control kind.
 *
 * wllama runs llama.cpp in a module worker it builds from a Blob URL. While
 * armed, the page's `Worker` constructor wraps every Blob-URL module worker
 * in a module that imports a small probe module first, then wllama's worker
 * code. The probe module runs before wllama's code, so it reads whether the
 * worker exposes `navigator.gpu` before wllama could hide it, and wraps
 * `GPUQueue.prototype.onSubmittedWorkDone`: every call is counted, and the
 * time from the call to the settling of the promise it returned is kept.
 * llama.cpp's WebGPU backend waits on that promise when it synchronizes, so
 * on a CPU lane every call is the idle WebGPU backend taking part in a
 * synchronization. The probe patches the worker's `postMessage` and adds
 * `__lmq: { calls, settled, gpu, hidden }` to every reply that carries a
 * `callbackId` (wllama ignores unknown fields): `calls` is cumulative,
 * `settled` the latencies settled since the previous reply, `gpu` whether the
 * worker had `navigator.gpu` before wllama's code ran, and `hidden` whether
 * `navigator.gpu` has since been replaced (wllama 3.6 and later install a
 * stub that returns no adapter when `n_gpu_layers` is 0). Nothing else in
 * wllama changes. Pure functions turn a request's replies into the
 * per-iteration statistics a run file carries.
 */

import { LLAMACPP_PROFILE_BIN_EDGES_MS, summarizeGaps, type WebGpuQueueIteration } from '@localmode/bench';

/** Source of the module a probed worker imports before wllama's worker code. */
export const WORKER_QUEUE_SOURCE = `
const now = () => performance.now();
const initialGpu = globalThis.navigator ? globalThis.navigator.gpu : undefined;
let calls = 0;
let settled = [];
const Queue = globalThis.GPUQueue;
if (Queue && typeof Queue.prototype.onSubmittedWorkDone === 'function') {
  const original = Queue.prototype.onSubmittedWorkDone;
  Queue.prototype.onSubmittedWorkDone = function (...args) {
    calls++;
    const start = now();
    const result = original.apply(this, args);
    const done = () => { settled.push(now() - start); };
    Promise.resolve(result).then(done, done);
    return result;
  };
}
const post = globalThis.postMessage.bind(globalThis);
globalThis.postMessage = function (data, transfer) {
  if (data && typeof data === 'object' && data.callbackId !== undefined) {
    const gpu = initialGpu !== undefined && initialGpu !== null;
    const hidden = globalThis.navigator ? globalThis.navigator.gpu !== initialGpu : false;
    data.__lmq = { calls, settled, gpu, hidden };
    settled = [];
  }
  return post(data, transfer);
};
`;

/** What one reply of a probed worker carried. */
export interface QueueReply {
  /** `onSubmittedWorkDone` calls in the worker so far (cumulative). */
  calls: number;
  /** Call-to-settle latencies (ms, worker clock) settled since the previous reply. */
  settled: number[];
  /** Whether the worker had `navigator.gpu` before wllama's code ran. */
  gpu: boolean;
  /** Whether `navigator.gpu` was replaced after the probe read it (wllama's stub). */
  hidden: boolean;
}

/** The replies of one request, and the chunks the provider handed to the runner. */
export interface QueueRequest {
  /** Cumulative call count at the last reply before the request (0 for the first request). */
  callsBefore: number;
  replies: QueueReply[];
  chunks: number;
}

/**
 * The queue statistics of one request.
 *
 * @param request - The request's replies.
 * @returns The iteration entry of a `webgpu-queue` profile.
 */
export function queueIterationProfile(request: QueueRequest): WebGpuQueueIteration {
  const last = request.replies.at(-1);
  const calls = last ? Math.max(0, last.calls - request.callsBefore) : 0;
  const settled = request.replies.flatMap((r) => r.settled);
  return { chunks: request.chunks, workDoneCalls: calls, resolveMs: summarizeGaps(settled.slice(0, Math.max(calls, 0))) };
}

/** What the worker said about WebGPU, from its latest reply. */
export interface WorkerWebGpu {
  gpu: boolean;
  hidden: boolean;
}

/**
 * The queue probe of one llama.cpp model: arm it before wllama starts its
 * worker, disarm it once the worker exists, and record each profiled request
 * between `startRequest()` and `endRequest()`.
 */
export interface WebGpuQueueProbe {
  /** Patch the page's `Worker` so every Blob-URL module worker created until `disarm()` is probed. */
  arm(): void;
  /** Restore the page's `Worker` (the probed worker keeps its probe). */
  disarm(): void;
  /** Whether a worker was probed. */
  readonly attached: boolean;
  /** WebGPU in the probed worker, once it replied; null before. */
  readonly worker: WorkerWebGpu | null;
  startRequest(): void;
  /** Count a non-empty chunk of the open request. */
  chunk(): void;
  /** Close the open request and return its replies. */
  endRequest(): QueueRequest | null;
}

/**
 * Create a WebGPU queue probe (browser only).
 *
 * @returns The probe.
 */
export function createWebGpuQueueProbe(): WebGpuQueueProbe {
  let original: typeof Worker | null = null;
  let probedWorkers = 0;
  let probeUrl: string | null = null;
  let open: QueueRequest | null = null;
  let lastCalls = 0;
  let worker: WorkerWebGpu | null = null;

  const onReply = (reply: QueueReply) => {
    worker = { gpu: reply.gpu, hidden: reply.hidden };
    if (open) open.replies.push(reply);
    else lastCalls = reply.calls;
  };

  return {
    arm() {
      if (original || typeof Worker === 'undefined') return;
      const Base = Worker;
      original = Base;
      probeUrl ??= URL.createObjectURL(new Blob([WORKER_QUEUE_SOURCE], { type: 'text/javascript' }));
      const moduleUrl = probeUrl;
      class ProbedWorker extends Base {
        constructor(url: string | URL, options?: WorkerOptions) {
          const href = String(url);
          const probed = options?.type === 'module' && href.startsWith('blob:');
          const target = probed
            ? URL.createObjectURL(
                new Blob([`import ${JSON.stringify(moduleUrl)};\nimport ${JSON.stringify(href)};\n`], { type: 'text/javascript' }),
              )
            : url;
          super(target, options);
          if (!probed) return;
          probedWorkers++;
          this.addEventListener('message', (e: MessageEvent) => {
            const data = e.data as { callbackId?: unknown; __lmq?: QueueReply } | null;
            if (!data || data.callbackId === undefined || !data.__lmq) return;
            onReply(data.__lmq);
          });
        }
      }
      (globalThis as { Worker: typeof Worker }).Worker = ProbedWorker;
    },
    disarm() {
      if (!original) return;
      (globalThis as { Worker: typeof Worker }).Worker = original;
      original = null;
    },
    get attached() {
      return probedWorkers > 0;
    },
    get worker() {
      return worker;
    },
    startRequest() {
      open = { callsBefore: lastCalls, replies: [], chunks: 0 };
    },
    chunk() {
      if (open) open.chunks++;
    },
    endRequest() {
      const done = open;
      open = null;
      const last = done?.replies.at(-1);
      if (last) lastCalls = last.calls;
      return done;
    },
  };
}

/** Histogram bin edges every queue profile carries. */
export const QUEUE_BIN_EDGES_MS = LLAMACPP_PROFILE_BIN_EDGES_MS;
