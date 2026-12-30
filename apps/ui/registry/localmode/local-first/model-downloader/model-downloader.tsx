'use client';

import { CheckCircle2, CloudDownload, Cpu, HardDriveDownload } from 'lucide-react';

import { cn } from '@/registry/localmode/lib/utils';

/** A normalized download progress snapshot, provider-agnostic. */
export interface DownloadProgressValue {
  /** Bytes loaded so far (optional — percent is used when absent). */
  loaded?: number;
  /** Total bytes to load (optional). */
  total?: number;
  /** Completion fraction in the 0–1 range. Derived from loaded/total when omitted. */
  percent?: number;
  /** True when the model is being read from cache rather than downloaded fresh. */
  cached?: boolean;
}

/** Props for {@link DownloadProgress}. */
export interface DownloadProgressProps {
  /** Progress value (a 0–1 fraction, or a {@link DownloadProgressValue}). */
  value: number | DownloadProgressValue;
  /**
   * Render the completed appearance: a full emerald bar with a "Ready" label
   * instead of a percentage. Never inferred from the value: once every byte is
   * in, the model still has to start, and that can fail.
   * @default false
   */
  complete?: boolean;
  /** Additional class names merged onto the root element. */
  className?: string;
}

/** Resolve a 0–100 integer percentage from a fraction or progress object. */
function resolvePercent(value: number | DownloadProgressValue): number {
  if (typeof value === 'number') return clampPercent(value * 100);
  if (typeof value.percent === 'number') return clampPercent(value.percent * 100);
  if (value.total && value.total > 0 && typeof value.loaded === 'number') {
    return clampPercent((value.loaded / value.total) * 100);
  }
  return 0;
}

function clampPercent(p: number): number {
  if (!Number.isFinite(p)) return 0;
  return Math.max(0, Math.min(100, Math.round(p)));
}

/** Whether every byte is in (the model itself may still have to start). */
export function isDownloaded(value: number | DownloadProgressValue): boolean {
  return resolvePercent(value) >= 100;
}

/**
 * The lowest-level download primitive: a labeled bar + percentage rendered from
 * a single progress value. Bind it to `useModelLoad`'s `progressValue` (which
 * matches {@link DownloadProgressValue}) or its 0–1 `progress` fraction — or
 * any provider `onProgress` callback. Presentational only.
 *
 * @example
 * ```tsx
 * <DownloadProgress value={0.42} />
 * ```
 */
export function DownloadProgress({
  value,
  complete = false,
  className,
}: DownloadProgressProps) {
  const percent = resolvePercent(value);

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className={cn(
          'relative h-2 w-full overflow-hidden rounded-full',
          complete ? 'bg-emerald-500/20' : 'bg-primary/20',
        )}
      >
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300',
            complete ? 'bg-emerald-500' : 'bg-primary',
          )}
          style={{ width: `${complete ? 100 : percent}%` }}
        />
      </div>
      <span
        className={cn(
          'text-right text-xs tabular-nums',
          complete ? 'text-emerald-500' : 'text-muted-foreground',
        )}
      >
        {complete ? 'Ready' : `${percent}%`}
      </span>
    </div>
  );
}

/** Props for {@link ModelDownloader}. */
export interface ModelDownloaderProps {
  /** Display name of the model (e.g. "Llama 3.2 1B Instruct"). */
  name: string;
  /** Human-readable download size (e.g. "1.2 GB"). */
  size?: string;
  /** Context window length in tokens (e.g. 8192). */
  contextLength?: number;
  /** Category / family label (e.g. "Chat", "Vision"). */
  category?: string;
  /**
   * Progress value (a 0–1 fraction, or a {@link DownloadProgressValue}).
   * When the value reports `cached`, the copy switches to a cache-load message.
   */
  progress: number | DownloadProgressValue;
  /**
   * Whether the model is being loaded from cache (first-time download vs cache).
   * Overrides `progress.cached` when set explicitly.
   */
  cached?: boolean;
  /**
   * Whether the model has finished loading and is ready for inference. The card
   * says "Model ready" only when this is true, not when the bytes are in.
   */
  ready?: boolean;
  /** Additional class names merged onto the root element. */
  className?: string;
}

/** Format a context-window token count as a short label (e.g. 4096 → "4K"). */
export function formatContext(tokens: number): string {
  if (tokens >= 1024 && tokens % 1024 === 0) return `${tokens / 1024}K`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
  return String(tokens);
}

/**
 * The headline local-first primitive: the card a user sees while their model
 * loads on-device. Renders model name, size, context length, and category
 * alongside a live progress bar, distinguishing a first-time download
 * ("Downloading…") from a cache load ("Loading from cache…"), the start-up after
 * the last byte ("Starting the model…"), and a ready state.
 *
 * Lifted out of a chat empty-state so any feature (search, QA, vision) can reuse
 * it. Presentational and hook-driven — bind `progress` to `useModelLoad`'s
 * `progressValue` and pass model metadata from `useModelRecommendations`/your
 * catalog. It does not initiate or own the download (`useModelLoad().load()` does).
 *
 * @example
 * ```tsx
 * <ModelDownloader name="Llama 3.2 1B" size="808 MB" contextLength={8192} progress={0.4} />
 * ```
 */
export function ModelDownloader({
  name,
  size,
  contextLength,
  category,
  progress,
  cached,
  ready = false,
  className,
}: ModelDownloaderProps) {
  const isCached =
    cached ?? (typeof progress === 'object' ? Boolean(progress.cached) : false);

  const status: 'ready' | 'start' | 'cache' | 'download' = ready
    ? 'ready'
    : isDownloaded(progress)
      ? 'start'
      : isCached
        ? 'cache'
        : 'download';

  const Icon =
    status === 'ready'
      ? CheckCircle2
      : status === 'start'
        ? Cpu
        : status === 'cache'
          ? HardDriveDownload
          : CloudDownload;

  const headline =
    status === 'ready'
      ? 'Model ready'
      : status === 'start'
        ? 'Starting the model…'
        : status === 'cache'
          ? 'Loading from cache…'
          : 'Downloading…';

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex w-full max-w-md flex-col gap-4 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg',
            status === 'ready'
              ? 'bg-emerald-500/10 text-emerald-500'
              : 'bg-primary/10 text-primary',
          )}
        >
          <Icon
            className={cn('size-5', (status === 'download' || status === 'start') && 'animate-pulse')}
            aria-hidden="true"
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="text-xs text-muted-foreground">{headline}</p>
        </div>
      </div>

      {(size || contextLength != null || category) && (
        <div className="flex flex-wrap gap-1.5">
          {size && (
            <span className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {size}
            </span>
          )}
          {contextLength != null && (
            <span className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {formatContext(contextLength)} ctx
            </span>
          )}
          {category && (
            <span className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {category}
            </span>
          )}
        </div>
      )}

      <DownloadProgress value={progress} complete={ready} />
    </div>
  );
}
