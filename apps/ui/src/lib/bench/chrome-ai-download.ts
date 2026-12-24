/**
 * Gemini Nano download shared between the Run button and the Chrome AI lane.
 * Chrome downloads its built-in model once, browser-wide, but only starts
 * that download from a user activation (a click). The Run click therefore
 * kicks it off here, synchronously, before the suite's first await; the
 * chrome-ai adapter waits on the same promise when its cells come up, while
 * the other lanes run in the meantime. No provider package is imported.
 */

export type ChromeAIStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported';

interface PromptApiFactory {
  availability(): Promise<string>;
  create(options?: { monitor?: (m: EventTarget) => void }): Promise<{ destroy(): void }>;
}

function factory(): PromptApiFactory | undefined {
  return (globalThis as { LanguageModel?: PromptApiFactory }).LanguageModel;
}

/**
 * How long the page waits for `LanguageModel.availability()` before it
 * treats Gemini Nano as unavailable: the same 3 s bound as the WebGPU adapter
 * probes. Chrome for Testing 156 launched with `--disable-features=WebGPUService`
 * returned a promise that never settled, which held the page on its capability
 * probe with every lane unavailable and Run disabled.
 */
export const CHROME_AI_PROBE_TIMEOUT_MS = 3_000;

/** What one availability probe found: the folded state, and whether `availability()` ran past the bound. */
export interface ChromeAIProbe {
  status: ChromeAIStatus;
  /** True when `availability()` did not settle within the bound; `status` is then `unavailable`. */
  timedOut: boolean;
}

/**
 * `LanguageModel.availability()` folded to the five states the runner cares
 * about, raced against `timeoutMs`. A call that does not settle in time reads
 * `unavailable` with `timedOut: true`; its promise keeps a handler, so a late
 * rejection is never reported as unhandled, and the timer is cleared once the
 * call settles first.
 *
 * @param timeoutMs - The bound (default `CHROME_AI_PROBE_TIMEOUT_MS`).
 * @returns The state and whether the bound was hit.
 * @example
 * const { status, timedOut } = await probeChromeAIStatus();
 */
export async function probeChromeAIStatus(timeoutMs: number = CHROME_AI_PROBE_TIMEOUT_MS): Promise<ChromeAIProbe> {
  const api = factory();
  if (!api) return { status: 'unsupported', timedOut: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = (async (): Promise<ChromeAIProbe> => {
    try {
      const s = await api.availability();
      if (s === 'available' || s === 'downloadable' || s === 'downloading') return { status: s, timedOut: false };
      return { status: 'unavailable', timedOut: false };
    } catch {
      return { status: 'unsupported', timedOut: false };
    }
  })();
  const timeout = new Promise<ChromeAIProbe>((resolve) => {
    timer = setTimeout(() => resolve({ status: 'unavailable', timedOut: true }), timeoutMs);
  });
  try {
    return await Promise.race([settled, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** `LanguageModel.availability()` folded to the five states the runner cares about (bounded; see `probeChromeAIStatus`). */
export async function chromeAIStatus(timeoutMs?: number): Promise<ChromeAIStatus> {
  return (await probeChromeAIStatus(timeoutMs)).status;
}

/** Why Gemini Nano is not a lane when `availability()` ran past the bound. */
export function chromeAITimeoutReason(timeoutMs: number = CHROME_AI_PROBE_TIMEOUT_MS): string {
  return `Gemini Nano unavailable: LanguageModel.availability() did not settle within ${timeoutMs / 1000} s`;
}

/**
 * The Chrome AI lane as the page's capability probe shows it: a lane when
 * Gemini Nano is ready or downloadable (the Run click starts the download),
 * otherwise unavailable with the reason, including a probe that ran past the
 * bound.
 *
 * @param probe - What `probeChromeAIStatus()` found.
 * @returns `{ ok, reason?, note? }` for the lane list.
 * @example
 * chromeAILaneAvailability(await probeChromeAIStatus());
 */
export function chromeAILaneAvailability(probe: ChromeAIProbe): { ok: boolean; reason?: string; note?: string } {
  if (probe.status === 'available') return { ok: true };
  if (probe.status === 'downloadable' || probe.status === 'downloading') {
    return { ok: true, note: 'Chrome downloads Gemini Nano once when you click Run' };
  }
  if (probe.timedOut) return { ok: false, reason: chromeAITimeoutReason() };
  if (probe.status === 'unavailable') return { ok: false, reason: 'Gemini Nano unavailable on this device' };
  return { ok: false, reason: 'Prompt API not supported' };
}

type ProgressListener = (pct: number) => void;

let inflight: Promise<void> | null = null;
let lastPct = 0;
const listeners = new Set<ProgressListener>();

function notify(pct: number): void {
  lastPct = pct;
  for (const l of listeners) l(pct);
}

/**
 * Start Chrome's one-time Gemini Nano download. Must be called synchronously
 * inside a user-activation handler (the Run click); a later call returns the
 * same in-flight promise. Resolves when the model is ready; rejects with
 * Chrome's error (e.g. `NotAllowedError` without an activation).
 *
 * @example
 * <Button onClick={() => { startChromeAIDownload(); void run(); }}>Run</Button>
 */
export function startChromeAIDownload(): Promise<void> | null {
  const api = factory();
  if (!api) return null;
  if (inflight) return inflight;
  inflight = (async () => {
    const session = await api.create({
      monitor(m) {
        m.addEventListener('downloadprogress', ((evt: Event) => {
          const e = evt as Event & { loaded?: number; total?: number };
          const loaded = e.loaded ?? 0;
          const total = e.total && e.total > 0 ? e.total : 1;
          notify(Math.min(100, Math.round((loaded / total) * 1000) / 10));
        }) as EventListener);
      },
    });
    notify(100);
    // The session was only the download trigger; the lane creates its own.
    try {
      session.destroy();
    } catch {
      // Nothing to release.
    }
  })();
  // A failed download surfaces through the chrome-ai lane's error cell, not
  // as an unhandled rejection here.
  inflight.catch(() => {
    inflight = null;
  });
  return inflight;
}

/** The download started by the Run click, if one is in flight (or finished). */
export function chromeAIDownloadInFlight(): Promise<void> | null {
  return inflight;
}

/** Latest download percentage (0 until a progress event arrives, 100 when done). */
export function chromeAIDownloadPct(): number {
  return lastPct;
}

/** Subscribe to download progress; returns the unsubscribe function. */
export function onChromeAIDownloadProgress(listener: ProgressListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
