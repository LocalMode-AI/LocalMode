/**
 * Chrome AI Language Model Implementation
 *
 * Implements LanguageModel using Chrome's built-in Prompt API
 * (`window.LanguageModel` / Gemini Nano).
 *
 * @packageDocumentation
 */

import {
  GenerationError,
  type ChatMessage,
  type ContentPart,
  type DoGenerateOptions,
  type DoGenerateResult,
  type DoStreamOptions,
  type FinishReason,
  type GenerationUsage,
  type LanguageModel,
  type StreamChunk,
} from '@localmode/core';
import type {
  AILanguageModel,
  AILanguageModelCreateOptions,
  AILanguageModelFactory,
  ChromeAILanguageModelSettings,
} from '../types.js';
import { estimateTokens } from '../utils.js';

/** Provider-options namespace recognised under `providerOptions.chromeAI` */
interface ChromeAIProviderOptions {
  topK?: number;
  allowDownload?: boolean;
  warnOnUnsupported?: boolean;
  monitor?: (m: EventTarget) => void;
}

/** What identifies the kept session; a change of any of it needs a new one */
interface SessionKeyPayload {
  systemPrompt?: string;
  messages?: { role: ChatMessage['role']; content: string }[];
  temperature?: number;
  topK?: number;
}

/** What a Prompt API session is created with */
interface SessionOptions {
  systemPrompt?: string;
  messages?: ChatMessage[];
  temperature?: number;
  topK?: number;
  allowDownload?: boolean;
  monitor?: (m: EventTarget) => void;
}

/**
 * The session kept for the current settings. It is never prompted, so it holds only the
 * system prompt and the caller's `messages`; each call runs on its own copy of it.
 */
interface BaseSession {
  readonly key: string;
  /** Cancels the creation while it is pending */
  readonly controller: AbortController;
  readonly promise: Promise<AILanguageModel>;
  /** Set once `promise` has resolved */
  session: AILanguageModel | null;
  /** Calls that wait for this session or are copying it */
  users: number;
  /** No longer the current session: destroyed as soon as `users` is 0 */
  retired: boolean;
}

/** Destroy a session, ignoring errors from one that is already gone. */
function destroyQuietly(session: AILanguageModel): void {
  try {
    session.destroy();
  } catch {
    // best-effort
  }
}

/**
 * Settle with `work`, or reject with the abort reason as soon as one of the signals aborts.
 * A value that arrives after that goes to `onLate`, so it can be released.
 */
function untilAborted<T>(
  work: Promise<T>,
  signals: (AbortSignal | undefined)[],
  onLate?: (value: T) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (settle: () => void): void => {
      settled = true;
      for (const signal of signals) signal?.removeEventListener('abort', onAbort);
      settle();
    };
    const onAbort = (): void => {
      if (!settled) finish(() => reject(signals.find((signal) => signal?.aborted)?.reason));
    };
    for (const signal of signals) signal?.addEventListener('abort', onAbort);
    if (signals.some((signal) => signal?.aborted)) onAbort();
    work.then(
      (value) => {
        if (settled) onLate?.(value);
        else finish(() => resolve(value));
      },
      (err) => {
        if (!settled) finish(() => reject(err));
      },
    );
  });
}

/**
 * Chrome AI Language Model — implements `LanguageModel` from `@localmode/core`.
 *
 * Wraps Chrome 148+ `window.LanguageModel` (Gemini Nano). Your application ships and
 * fetches no model files: Chrome supplies the model, downloading it once browser-wide
 * on first use (opt in via `allowDownload`). Text generation with `doGenerate()` and
 * streaming `doStream()`. Supports the model-warmup protocol via `warmUp()` / `isReady()`.
 *
 * Calls are independent of each other: each one sees the system prompt, the `messages` it
 * was given and its own prompt, never an earlier call's prompt or answer. Pass `messages`
 * to continue a conversation.
 *
 * Multimodal `ImagePart` content is rejected with `GenerationError`
 * (`code: 'chrome-ai-multimodal-not-supported'`) — Chrome's multimodal Prompt
 * input is behind an origin trial and out of scope for this implementation.
 *
 * @example Basic usage with `generateText()`
 * ```ts
 * import { generateText } from '@localmode/core';
 * import { chromeAI } from '@localmode/chrome-ai';
 *
 * const { text } = await generateText({
 *   model: chromeAI.languageModel({ systemPrompt: 'You are concise.' }),
 *   prompt: 'Explain quantum tunnelling.',
 * });
 * ```
 *
 * @example Streaming
 * ```ts
 * import { streamText } from '@localmode/core';
 * import { chromeAI } from '@localmode/chrome-ai';
 *
 * const { stream } = await streamText({
 *   model: chromeAI.languageModel(),
 *   prompt: 'Write a haiku about TypeScript.',
 * });
 * for await (const chunk of stream) {
 *   process.stdout.write(chunk.text);
 * }
 * ```
 *
 * @throws {GenerationError} with one of the following codes:
 *   - `chrome-ai-not-supported` — `window.LanguageModel` is missing entirely
 *   - `chrome-ai-model-not-available` — Gemini Nano is unavailable on this device
 *   - `chrome-ai-download-required` — model is downloadable but `allowDownload` was not set
 *   - `chrome-ai-permissions-denied` — user-gesture / origin requirement not met
 *   - `chrome-ai-multimodal-not-supported` — `ImagePart` was supplied
 *   - `chrome-ai-quota-exceeded` — input exceeded Gemini Nano's token budget
 */
/**
 * Chrome ends a response that hits its output cap by rejecting the prompt
 * (streaming or not) with a `QuotaExceededError` whose message reads "The
 * response exceeded output limits and was truncated." (seen on Chrome 153).
 * That is a truncated output, not an oversized input, and in the streaming
 * path the text up to the cut has already been delivered.
 */
function isOutputTruncationError(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | null;
  const msg = e?.message ?? String(err);
  return /response exceeded output limits|output limits? and was truncated/i.test(msg);
}

export class ChromeAILanguageModel implements LanguageModel {
  readonly modelId = 'chrome-ai:gemini-nano';
  readonly provider = 'chrome-ai';
  readonly contextLength: number;
  readonly supportsVision = false;

  private base: BaseSession | null = null;
  /** Sessions of the calls that are running now */
  private readonly callSessions = new Set<AILanguageModel>();
  /** Aborted and replaced by `destroy()` */
  private lifetime = new AbortController();
  private settings: ChromeAILanguageModelSettings;
  private hasWarnedTopP = false;

  /**
   * Construct a new Chrome AI language model.
   *
   * Construction is cheap — `window.LanguageModel.create()` is NOT called here. The
   * underlying Gemini Nano session is created lazily on the first `doGenerate()`,
   * `doStream()`, or `warmUp()` call.
   *
   * @param settings - Optional defaults for `systemPrompt`, `temperature`, `topK`,
   *   `contextLength`, and download `onProgress` callback.
   *
   * @example
   * ```ts
   * const model = new ChromeAILanguageModel({
   *   systemPrompt: 'You are a concise assistant.',
   *   temperature: 0.3,
   *   topK: 40,
   * });
   * ```
   */
  constructor(settings: ChromeAILanguageModelSettings = {}) {
    this.settings = settings;
    this.contextLength = settings.contextLength ?? 6144;
  }

  /**
   * Resolve the Chrome Prompt API factory across stable and legacy surfaces.
   * @internal
   */
  private getFactory(): AILanguageModelFactory | null {
    if (typeof self === 'undefined') return null;
    const top = (self as { LanguageModel?: AILanguageModelFactory }).LanguageModel;
    if (top) return top;
    const legacy = (self as any).ai?.languageModel as AILanguageModelFactory | undefined;
    return legacy ?? null;
  }

  /**
   * Reject any messages containing non-text `ContentPart` entries. Chrome's
   * Prompt API does not yet accept multimodal input on the stable channel.
   * @internal
   */
  private assertNoImageParts(messages: ChatMessage[] | undefined): void {
    if (!messages || messages.length === 0) return;
    for (const msg of messages) {
      if (typeof msg.content === 'string') continue;
      for (const part of msg.content) {
        if (part.type !== 'text') {
          throw this.createError(
            'Chrome AI does not support multimodal Prompt input. Image content is not accepted by the stable Prompt API.',
            'chrome-ai-multimodal-not-supported',
            'Use @localmode/webllm with a vision model (e.g., Phi-3.5-vision-instruct) or @localmode/wllama with a vision GGUF for image input.',
          );
        }
      }
    }
  }

  /**
   * Flatten a possibly-multimodal `ContentPart[]` content into a single string.
   * Image parts must already be rejected via {@link assertNoImageParts}.
   * @internal
   */
  private flattenContent(content: string | ContentPart[]): string {
    if (typeof content === 'string') return content;
    return content
      .map((p) => (p.type === 'text' ? p.text : ''))
      .join('');
  }

  /**
   * Build `initialPrompts` from `systemPrompt` + history `messages` for
   * `LanguageModel.create()`.
   * @internal
   */
  private buildInitialPrompts(
    systemPrompt: string | undefined,
    messages: ChatMessage[] | undefined,
  ): AILanguageModelCreateOptions['initialPrompts'] {
    const out: NonNullable<AILanguageModelCreateOptions['initialPrompts']> = [];
    if (systemPrompt) {
      out.push({ role: 'system', content: systemPrompt });
    }
    if (messages && messages.length > 0) {
      for (const msg of messages) {
        out.push({ role: msg.role, content: this.flattenContent(msg.content) });
      }
    }
    return out.length > 0 ? out : undefined;
  }

  /**
   * Materialise a normalised payload for the session cache key.
   * Strips function references and reduces messages to plain `{ role, content: string }`.
   * @internal
   */
  private buildKeyPayload(
    systemPrompt: string | undefined,
    messages: ChatMessage[] | undefined,
    temperature: number | undefined,
    topK: number | undefined,
  ): SessionKeyPayload {
    return {
      systemPrompt,
      messages: messages?.map((m) => ({ role: m.role, content: this.flattenContent(m.content) })),
      temperature,
      topK,
    };
  }

  /**
   * The kept session for the given options, created on first use. Concurrent calls share
   * one in-flight `LanguageModel.create()`. When the options change, the previous one is
   * retired. Creation uses its own signal: aborting a signal given to `create()` destroys
   * the session, so one caller's signal must not govern a session that other calls use.
   * @internal
   */
  private acquireBase(options: SessionOptions): BaseSession {
    const key = JSON.stringify(
      this.buildKeyPayload(options.systemPrompt, options.messages, options.temperature, options.topK),
    );
    if (this.base && this.base.key !== key) this.retireBase(this.base);
    if (this.base) return this.base;

    const controller = new AbortController();
    const base: BaseSession = {
      key,
      controller,
      session: null,
      users: 0,
      retired: false,
      promise: this.createSession({ ...options, monitor: this.buildMonitor(options.monitor) }, controller.signal).then(
        (session) => {
          base.session = session;
          this.releaseBaseIfUnused(base);
          return session;
        },
        (err) => {
          // The next call retries.
          this.retireBase(base);
          throw err;
        },
      ),
    };
    // Each waiting call reports the failure; with none left it is nobody's error.
    base.promise.catch(() => undefined);
    this.base = base;
    return base;
  }

  /**
   * Stop using a kept session. It is destroyed once no call is copying it.
   * @internal
   */
  private retireBase(base: BaseSession): void {
    if (this.base === base) this.base = null;
    base.retired = true;
    this.releaseBaseIfUnused(base);
  }

  /** @internal */
  private releaseBaseIfUnused(base: BaseSession): void {
    if (!base.retired || base.users > 0) return;
    if (base.session) destroyQuietly(base.session);
    else base.controller.abort();
  }

  /**
   * Open the session one call runs on, holding nothing but the system prompt and
   * `messages`. End it with {@link closeCallSession}.
   * @internal
   */
  private async openCallSession(
    options: SessionOptions,
    abortSignal: AbortSignal | undefined,
  ): Promise<AILanguageModel> {
    const destroyed = this.lifetime.signal;
    const signals = [abortSignal, destroyed];
    const base = this.acquireBase(options);
    base.users += 1;
    try {
      const clean = await untilAborted(base.promise, signals);
      const session = await untilAborted(
        this.copySession(base, clean, options, signals),
        signals,
        destroyQuietly,
      );
      if (destroyed.aborted) {
        destroyQuietly(session);
        throw destroyed.reason;
      }
      this.callSessions.add(session);
      return session;
    } finally {
      base.users -= 1;
      // Every call that waited for the creation has gone: cancel it.
      if (base.users === 0 && !base.session) this.retireBase(base);
      else this.releaseBaseIfUnused(base);
    }
  }

  /**
   * Copy the kept session with `clone()`, or create an equal one where `clone()` is missing
   * or fails. Only the kept session may start a model download, so this never needs a user
   * activation.
   * @internal
   */
  private async copySession(
    base: BaseSession,
    clean: AILanguageModel,
    options: SessionOptions,
    [abortSignal, destroyed]: (AbortSignal | undefined)[],
  ): Promise<AILanguageModel> {
    if (typeof clean.clone === 'function') {
      try {
        return await clean.clone(abortSignal ? { signal: abortSignal } : undefined);
      } catch (err) {
        if (abortSignal?.aborted || destroyed?.aborted) throw err;
        // Chrome can no longer copy it (it may have shut the model down): replace it.
        this.retireBase(base);
      }
    }
    return this.createSession({ ...options, allowDownload: false, monitor: undefined }, abortSignal);
  }

  /**
   * Destroy the session of a finished call.
   * @internal
   */
  private closeCallSession(session: AILanguageModel): void {
    if (this.callSessions.delete(session)) destroyQuietly(session);
  }

  /**
   * Combine the per-call `monitor` with the `onProgress` setting.
   * @internal
   */
  private buildMonitor(
    userMonitor: ((m: EventTarget) => void) | undefined,
  ): ((m: EventTarget) => void) | undefined {
    const onProgress = this.settings.onProgress;
    if (!userMonitor && !onProgress) return undefined;
    return (m: EventTarget) => {
      if (userMonitor) {
        try {
          userMonitor(m);
        } catch {
          // ignore monitor errors
        }
      }
      if (onProgress) {
        m.addEventListener('downloadprogress', ((evt: Event) => {
          const e = evt as Event & { loaded?: number; total?: number };
          onProgress({ loaded: e.loaded ?? 0, total: e.total ?? 0 });
        }) as EventListener);
      }
    };
  }

  /**
   * Check the model's availability and call `LanguageModel.create()`.
   * @internal
   */
  private async createSession(
    options: SessionOptions,
    signal: AbortSignal | undefined,
  ): Promise<AILanguageModel> {
    const factory = this.getFactory();
    if (!factory) {
      throw this.createError(
        'Chrome AI Prompt API is not available. `window.LanguageModel` is undefined.',
        'chrome-ai-not-supported',
        'The Prompt API requires Chrome 148+ stable on desktop (Chrome 138 shipped it for extensions only). See https://localmode.dev/docs/chrome-ai/language-model for setup.',
      );
    }

    // Availability gate.
    try {
      const availability = await factory.availability();
      if (availability === 'unavailable' || (availability as string) === 'no') {
        throw this.createError(
          'Chrome AI Gemini Nano is reported as unavailable on this device.',
          'chrome-ai-model-not-available',
          'Enable on-device Gemini Nano via chrome://flags/#optimization-guide-on-device-model and chrome://flags/#prompt-api-for-gemini-nano, then restart Chrome. See https://localmode.dev/docs/chrome-ai for full setup.',
        );
      }
      if ((availability === 'downloadable' || availability === 'downloading') && !options.allowDownload) {
        throw this.createError(
          `Gemini Nano needs to be downloaded before use (status: ${availability}).`,
          'chrome-ai-download-required',
          'Pass `providerOptions: { chromeAI: { allowDownload: true } }` to opt in, or call `LanguageModel.create()` after a user gesture so Chrome can download the model.',
        );
      }
    } catch (err) {
      if (err instanceof GenerationError) throw err;
      // availability() can throw on some unsupported builds — treat as not-supported.
      throw this.createError(
        'Failed to query Chrome AI availability.',
        'chrome-ai-not-supported',
        'Update to Chrome 148+ stable on desktop, where the Prompt API ships for web pages.',
        err as Error,
      );
    }

    const createOptions: AILanguageModelCreateOptions = {};
    const initialPrompts = this.buildInitialPrompts(options.systemPrompt, options.messages);
    if (initialPrompts) createOptions.initialPrompts = initialPrompts;
    if (options.temperature !== undefined) createOptions.temperature = options.temperature;
    if (options.topK !== undefined) createOptions.topK = options.topK;
    if (signal) createOptions.signal = signal;
    if (options.monitor) createOptions.monitor = options.monitor;

    try {
      return await factory.create(createOptions);
    } catch (err) {
      // Map Chrome create() errors.
      const e = err as Error;
      if (signal?.aborted) throw e;
      if (e?.name === 'NotAllowedError') {
        throw this.createError(
          'Chrome AI denied permission to create a Prompt API session.',
          'chrome-ai-permissions-denied',
          'Call `chromeAI.languageModel()` flows from a user-gesture handler (click, tap, key) and ensure the origin is allowed by your browser policy.',
          e,
        );
      }
      throw this.createError(
        `Chrome AI failed to create a Prompt API session: ${e?.message ?? String(e)}`,
        'chrome-ai-not-supported',
        'Verify Chrome 148+ stable on desktop, the on-device model is enabled, and the page is not in Incognito mode.',
        e,
      );
    }
  }

  /**
   * Construct a `GenerationError` with a custom code and an actionable hint.
   * @internal
   */
  private createError(
    message: string,
    code: string,
    hint: string,
    cause?: Error,
  ): GenerationError {
    const err = new GenerationError(message, { hint, cause });
    (err as { code: string }).code = code;
    return err;
  }

  /**
   * Map an unknown error thrown by `session.prompt()` / `session.promptStreaming()`
   * to a `GenerationError` with the right `code`. AbortErrors are returned as-is
   * so callers can detect cancellation via the standard `error.name === 'AbortError'`.
   * @internal
   */
  private mapError(err: unknown): Error {
    if (err instanceof GenerationError) return err;
    const e = err as Error;
    const msg = e?.message ?? String(err);

    // Preserve aborts so callers can detect them via standard `AbortError`.
    if (e?.name === 'AbortError') {
      return e;
    }
    if (isOutputTruncationError(err)) {
      return this.createError(
        `Gemini Nano's response exceeded Chrome's output limit and was cut off: ${msg}`,
        'chrome-ai-output-truncated',
        'Ask for a shorter answer, or stream with doStream(): the text Chrome produced before the cut is kept and the stream ends with finishReason "length".',
        e,
      );
    }
    if (/quota|too long|input.*too|exceed/i.test(msg)) {
      return this.createError(
        `Chrome AI input exceeded Gemini Nano's token budget: ${msg}`,
        'chrome-ai-quota-exceeded',
        'Gemini Nano has a small context window (~6K tokens). Use @localmode/webllm with Llama-3.2-1B or larger for long-context generation.',
        e,
      );
    }
    if (e?.name === 'NotAllowedError') {
      return this.createError(
        'Chrome AI denied permission for the Prompt API call.',
        'chrome-ai-permissions-denied',
        'Trigger generation from a user-gesture handler (click, tap, or keypress) on a same-origin page.',
        e,
      );
    }
    return this.createError(
      `Chrome AI generation failed: ${msg}`,
      'chrome-ai-generation-failed',
      'Inspect `error.cause` for the underlying Chrome error. Consider falling back to @localmode/webllm or @localmode/wllama.',
      e,
    );
  }

  /**
   * Apply `stopSequences` to a generated text by truncating at the earliest
   * occurrence of any sequence. Returns the trimmed text and whether truncation
   * happened.
   * @internal
   */
  private applyStopSequences(text: string, stopSequences?: string[]): { text: string; stopped: boolean } {
    if (!stopSequences || stopSequences.length === 0) return { text, stopped: false };
    let earliest = -1;
    for (const stop of stopSequences) {
      if (!stop) continue;
      const idx = text.indexOf(stop);
      if (idx !== -1 && (earliest === -1 || idx < earliest)) {
        earliest = idx;
      }
    }
    if (earliest === -1) return { text, stopped: false };
    return { text: text.slice(0, earliest), stopped: true };
  }

  /**
   * Pre-flight invariants shared by `doGenerate()` and `doStream()`.
   * @internal
   */
  private parseInvariants(options: DoGenerateOptions | DoStreamOptions): {
    chromeOpts: ChromeAIProviderOptions;
    temperature: number | undefined;
    topK: number | undefined;
  } {
    if ('topP' in options && options.topP !== undefined) {
      const warnOnUnsupported =
        (options.providerOptions?.chromeAI as ChromeAIProviderOptions | undefined)?.warnOnUnsupported ?? true;
      if (warnOnUnsupported && !this.hasWarnedTopP) {
        this.hasWarnedTopP = true;
        // eslint-disable-next-line no-console
        console.warn(
          '[chrome-ai] `topP` is not supported by Chrome\'s Prompt API and will be ignored. Use `temperature` and `topK` instead. Set `providerOptions.chromeAI.warnOnUnsupported = false` to silence this warning.',
        );
      }
    }
    const chromeOpts = (options.providerOptions?.chromeAI as ChromeAIProviderOptions | undefined) ?? {};
    const temperature = options.temperature ?? this.settings.temperature;
    const topK = chromeOpts.topK ?? this.settings.topK;
    return { chromeOpts, temperature, topK };
  }

  /**
   * Generate a single completion using Chrome's Prompt API.
   *
   * @param options - Generation options. Supports `prompt`, `systemPrompt`,
   *   `messages`, `temperature`, `topK` (via `providerOptions.chromeAI`),
   *   `stopSequences` (post-processed client-side), `abortSignal`, and
   *   `providerOptions.chromeAI.{ allowDownload, monitor, warnOnUnsupported }`.
   * @returns `Promise<DoGenerateResult>` with `text`, `finishReason`, and `usage`
   *   (input/output/total tokens, durationMs).
   *
   * @throws {GenerationError} with `code` set to one of:
   *   `chrome-ai-not-supported`, `chrome-ai-model-not-available`,
   *   `chrome-ai-download-required`, `chrome-ai-permissions-denied`,
   *   `chrome-ai-multimodal-not-supported`, `chrome-ai-quota-exceeded`,
   *   `chrome-ai-aborted`, or `chrome-ai-generation-failed`.
   *
   * @example
   * ```ts
   * const result = await model.doGenerate({ prompt: 'Hello!' });
   * console.log(result.text, result.usage.durationMs);
   * ```
   */
  async doGenerate(options: DoGenerateOptions): Promise<DoGenerateResult> {
    const { prompt, systemPrompt, messages, stopSequences, abortSignal } = options;

    abortSignal?.throwIfAborted();
    this.assertNoImageParts(messages);

    const { chromeOpts, temperature, topK } = this.parseInvariants(options);

    const session = await this.openCallSession(
      {
        systemPrompt: systemPrompt ?? this.settings.systemPrompt,
        messages,
        temperature,
        topK,
        allowDownload: chromeOpts.allowDownload,
        monitor: chromeOpts.monitor,
      },
      abortSignal,
    );
    try {
      abortSignal?.throwIfAborted();

      const inputUsageBefore = session.inputUsage ?? null;
      const startTime = performance.now();

      let rawText: string;
      try {
        rawText = await session.prompt(prompt, abortSignal ? { signal: abortSignal } : undefined);
      } catch (err) {
        throw this.mapError(err);
      }

      const durationMs = performance.now() - startTime;

      const { text } = this.applyStopSequences(rawText, stopSequences);
      // Chrome's Prompt API doesn't expose token-limit truncation — finishReason
      // is always 'stop' (either stop-sequence match or natural end-of-generation).
      const finishReason: FinishReason = 'stop';

      const inputUsageAfter = session.inputUsage ?? null;
      const inputTokens =
        inputUsageBefore !== null && inputUsageAfter !== null
          ? Math.max(0, inputUsageAfter - inputUsageBefore)
          : estimateTokens(prompt) + (systemPrompt ? estimateTokens(systemPrompt) : 0);
      const outputTokens = estimateTokens(text);

      const usage: GenerationUsage = {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        durationMs,
      };

      return { text, finishReason, usage };
    } finally {
      this.closeCallSession(session);
    }
  }

  /**
   * Stream a completion as an async iterable of `StreamChunk` deltas.
   *
   * Yields one `{ text, done: false }` chunk per delta from Chrome's
   * `ReadableStream<string>`, then a final `{ text: '', done: true, finishReason, usage }`
   * chunk with cumulative timing and token counts. If a stop sequence appears
   * in the accumulated text, iteration ends early with `finishReason: 'stop'`
   * and the stop sequence is excluded from the cumulative text.
   *
   * @param options - Same as {@link doGenerate}.
   * @returns Async iterable of `StreamChunk`.
   *
   * @throws {GenerationError} same codes as {@link doGenerate}, surfaced via the iteration.
   *
   * @example
   * ```ts
   * for await (const chunk of model.doStream({ prompt: 'Tell a joke' })) {
   *   if (!chunk.done) process.stdout.write(chunk.text);
   * }
   * ```
   */
  async *doStream(options: DoStreamOptions): AsyncIterable<StreamChunk> {
    const { prompt, systemPrompt, messages, stopSequences, abortSignal } = options;

    abortSignal?.throwIfAborted();
    this.assertNoImageParts(messages);

    const { chromeOpts, temperature, topK } = this.parseInvariants(options);

    const session = await this.openCallSession(
      {
        systemPrompt: systemPrompt ?? this.settings.systemPrompt,
        messages,
        temperature,
        topK,
        allowDownload: chromeOpts.allowDownload,
        monitor: chromeOpts.monitor,
      },
      abortSignal,
    );
    try {
      abortSignal?.throwIfAborted();

      const startTime = performance.now();
      const inputUsageBefore = session.inputUsage ?? null;

      let stream: ReadableStream<string>;
      try {
        stream = session.promptStreaming(prompt, abortSignal ? { signal: abortSignal } : undefined);
      } catch (err) {
        throw this.mapError(err);
      }

      let accumulated = '';
      let truncatedByChrome = false;

      try {
        // Browser ReadableStreams are async-iterable in modern Chrome but the
        // TS DOM lib does not yet declare `Symbol.asyncIterator` on them.
        for await (const chunk of stream as unknown as AsyncIterable<string>) {
          abortSignal?.throwIfAborted();

          // Apply stop-sequence detection on the cumulative text. Compute the
          // delta to yield and check whether the new content tripped a stop seq.
          const next = accumulated + chunk;
          const { text: truncated, stopped } = this.applyStopSequences(next, stopSequences);

          const deltaText = truncated.slice(accumulated.length);
          accumulated = truncated;

          if (deltaText) {
            yield { text: deltaText, done: false };
          }

          if (stopped) {
            break;
          }
        }
      } catch (err) {
        // Chrome's output cap: the text up to the cut has been delivered, so the
        // stream ends as a truncated answer. With nothing delivered it is an error.
        if (isOutputTruncationError(err) && accumulated.length > 0) {
          truncatedByChrome = true;
        } else {
          throw this.mapError(err);
        }
      }

      const durationMs = performance.now() - startTime;
      const inputUsageAfter = session.inputUsage ?? null;
      const inputTokens =
        inputUsageBefore !== null && inputUsageAfter !== null
          ? Math.max(0, inputUsageAfter - inputUsageBefore)
          : estimateTokens(prompt) + (systemPrompt ? estimateTokens(systemPrompt) : 0);
      const outputTokens = estimateTokens(accumulated);

      const finishReason: FinishReason = truncatedByChrome ? 'length' : 'stop';
      const usage: GenerationUsage = {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        durationMs,
      };

      // Before the final chunk: a consumer may never ask for anything after it.
      this.closeCallSession(session);
      yield { text: '', done: true, finishReason, usage };
    } finally {
      // Also reached when the consumer leaves early, after the stream was cancelled.
      this.closeCallSession(session);
    }
  }

  /**
   * Eagerly create the underlying Chrome `LanguageModelSession` with the
   * configured defaults so the next `doGenerate()` / `doStream()` call has
   * zero session-creation latency.
   *
   * Conforms to the model-warmup protocol — pairs with the `useModelWarmup()`
   * React hook from `@localmode/react`. Concurrent or repeat calls share a
   * single in-flight `LanguageModel.create()`.
   *
   * @returns Promise that resolves once the session is ready.
   *
   * @throws {GenerationError} same codes as {@link doGenerate} (without `chrome-ai-quota-exceeded`).
   *
   * @example
   * ```ts
   * await model.warmUp();
   * console.log(model.isReady()); // true
   * ```
   */
  async warmUp(): Promise<void> {
    const base = this.acquireBase({
      systemPrompt: this.settings.systemPrompt,
      temperature: this.settings.temperature,
      topK: this.settings.topK,
    });
    base.users += 1;
    try {
      await base.promise;
    } finally {
      base.users -= 1;
      this.releaseBaseIfUnused(base);
    }
  }

  /**
   * Synchronous readiness check.
   *
   * @returns `true` once a Chrome `LanguageModelSession` is cached on this
   *   instance; `false` otherwise.
   */
  isReady(): boolean {
    return this.base?.session != null;
  }

  /**
   * Destroy the cached session and release resources. Calls that are still running, or
   * waiting for a session, end with an `AbortError`.
   *
   * Idempotent — safe to call multiple times. After `destroy()`, subsequent
   * `doGenerate()` / `doStream()` / `warmUp()` calls will recreate a fresh
   * session.
   *
   * @example
   * ```ts
   * model.destroy();
   * ```
   */
  destroy(): void {
    this.lifetime.abort(new DOMException('The Chrome AI language model was destroyed.', 'AbortError'));
    this.lifetime = new AbortController();
    for (const session of [...this.callSessions]) this.closeCallSession(session);
    if (this.base) this.retireBase(this.base);
  }
}
