/**
 * @file fake-prompt-api.ts
 * @description A stand-in for Chrome's `LanguageModel` global that keeps conversation
 * history the way the Prompt API documents it.
 *
 * Documented behaviour it reproduces:
 * - a session remembers every prompt and answer, and each new prompt sees all of them;
 * - `clone()` copies the initial prompts and the history, then the two sessions are independent;
 * - prompts on one session run one after another;
 * - an aborted or failed prompt is taken out of the history;
 * - a prompt that does not fit evicts the oldest turns and fires `contextoverflow`;
 * - `destroy()`, or aborting the signal given to `create()` / `clone()`, ends a session for
 *   good: running prompts reject with `AbortError`, later ones with `InvalidStateError`;
 * - `create()` needs a user activation only while the model is not downloaded yet.
 *
 * @see https://github.com/webmachinelearning/prompt-api
 */

import type {
  AILanguageModel,
  AILanguageModelCreateOptions,
  ChromeAIAvailability,
} from '../../src/types.js';

/** One entry of a conversation */
export interface Turn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface FakePromptAPIOptions {
  availability?: ChromeAIAvailability;
  /** Leave `clone()` off the sessions, as a browser without it would */
  withoutClone?: boolean;
  /** Tokens one session can hold (1 token = 4 characters) */
  contextWindow?: number;
  /** Delay before `create()` resolves, per streamed chunk, and before `prompt()` resolves */
  delayMs?: number;
  /** The model: gets everything the session holds, the new prompt last */
  respond?: (transcript: Turn[]) => string;
}

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');
const tokens = (text: string) => Math.ceil(text.length / 4);

/**
 * Default model: repeats back every non-system turn it can see, so an answer shows
 * exactly which conversation the call ran in.
 */
export function recite(transcript: Turn[]): string {
  return transcript
    .filter((t) => t.role !== 'system')
    .map((t) => `<${t.role}:${t.content}>`)
    .join(' ');
}

export class FakeSession extends EventTarget {
  readonly history: Turn[];
  readonly initial: Turn[];
  destroyed = false;
  overflows = 0;
  cancelledStreams = 0;
  private readonly lifetime = new AbortController();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly api: FakePromptAPI,
    initial: Turn[],
    history: Turn[],
    readonly origin: 'create' | 'clone',
    signal?: AbortSignal,
  ) {
    super();
    this.initial = initial;
    this.history = history;
    if (api.options.withoutClone) (this as { clone?: unknown }).clone = undefined;
    signal?.addEventListener('abort', () => this.destroy());
  }

  get inputQuota(): number {
    return this.api.options.contextWindow;
  }

  /** Everything held: initial prompts, prompts and answers */
  get inputUsage(): number {
    return [...this.initial, ...this.history].reduce((n, t) => n + tokens(t.content), 0);
  }

  async clone(options?: { signal?: AbortSignal }): Promise<FakeSession> {
    this.assertUsable();
    if (options?.signal?.aborted) throw options.signal.reason;
    await this.api.wait(options?.signal, this.lifetime.signal);
    if (this.api.failNextClone) {
      const error = this.api.failNextClone;
      this.api.failNextClone = null;
      throw error;
    }
    return this.api.track(
      new FakeSession(this.api, [...this.initial], [...this.history], 'clone', options?.signal),
    );
  }

  async prompt(input: string, options?: { signal?: AbortSignal }): Promise<string> {
    let text = '';
    for await (const chunk of this.run(input, options?.signal)) text += chunk;
    return text;
  }

  promptStreaming(input: string, options?: { signal?: AbortSignal }): ReadableStream<string> {
    this.assertUsable();
    const chunks = this.run(input, options?.signal);
    return new ReadableStream<string>(
      {
        pull: async (controller) => {
          try {
            const { value, done } = await chunks.next();
            if (done) controller.close();
            else controller.enqueue(value);
          } catch (err) {
            controller.error(err);
          }
        },
        cancel: async () => {
          this.cancelledStreams += 1;
          await chunks.return(undefined);
        },
      },
      { highWaterMark: 0 },
    );
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.lifetime.abort(abortError());
  }

  private assertUsable(): void {
    if (this.destroyed) throw new DOMException('The model execution session has been destroyed.', 'InvalidStateError');
  }

  private async *run(input: string, signal?: AbortSignal): AsyncGenerator<string, void, undefined> {
    this.assertUsable();
    if (signal?.aborted) throw signal.reason;

    // One prompt at a time per session.
    const before = this.queue;
    let release!: () => void;
    this.queue = new Promise<void>((resolve) => (release = resolve));
    await before;

    const turn: Turn = { role: 'user', content: input };
    try {
      this.makeRoomFor(turn);
      this.history.push(turn);
      const transcript = [...this.initial, ...this.history];
      this.api.prompts.push({ session: this, transcript });
      await this.api.wait(signal, this.lifetime.signal);
      if (this.api.failNextPrompt) {
        const error = this.api.failNextPrompt;
        this.api.failNextPrompt = null;
        throw error;
      }
      const answer = this.api.options.respond(transcript);
      for (const chunk of answer.match(/[\s\S]{1,8}/g) ?? []) {
        await this.api.wait(signal, this.lifetime.signal);
        yield chunk;
      }
      this.history.push({ role: 'assistant', content: answer });
    } finally {
      // An unfinished prompt leaves nothing behind.
      if (this.history[this.history.length - 1] === turn) this.history.pop();
      release();
    }
  }

  private makeRoomFor(turn: Turn): void {
    let overflowed = false;
    while (this.inputUsage + tokens(turn.content) > this.inputQuota) {
      if (this.history.length === 0) {
        throw new DOMException('The input is too large.', 'QuotaExceededError');
      }
      this.history.splice(0, 2);
      overflowed = true;
    }
    if (overflowed) {
      this.overflows += 1;
      this.dispatchEvent(new Event('contextoverflow'));
    }
  }
}

export class FakePromptAPI {
  readonly options: Required<FakePromptAPIOptions>;
  /** Every session ever handed out */
  readonly sessions: FakeSession[] = [];
  /** Every prompt that reached a session, with all the text that session held */
  readonly prompts: { session: FakeSession; transcript: Turn[] }[] = [];
  readonly createCalls: AILanguageModelCreateOptions[] = [];
  downloadsStarted = 0;
  /** Whether the page currently has a user activation (a recent click) */
  userActivation = false;
  failNextPrompt: Error | null = null;
  failNextClone: Error | null = null;

  constructor(options: FakePromptAPIOptions = {}) {
    this.options = {
      availability: 'available',
      withoutClone: false,
      contextWindow: 6144,
      delayMs: 1,
      respond: recite,
      ...options,
    };
  }

  /** The object to install as `self.LanguageModel` */
  readonly factory = {
    availability: async (): Promise<ChromeAIAvailability> => this.options.availability,
    create: async (options: AILanguageModelCreateOptions = {}): Promise<AILanguageModel> => {
      this.createCalls.push(options);
      if (this.options.availability === 'unavailable') {
        throw new DOMException('The device is unable to create a session.', 'NotSupportedError');
      }
      if (this.options.availability !== 'available') {
        if (!this.userActivation) {
          throw new DOMException('Requires a user gesture when availability is "downloadable".', 'NotAllowedError');
        }
        this.downloadsStarted += 1;
      }
      if (options.signal?.aborted) throw options.signal.reason;
      await this.wait(options.signal);
      this.options.availability = 'available';
      return this.track(
        new FakeSession(this, (options.initialPrompts ?? []) as Turn[], [], 'create', options.signal),
      ) as unknown as AILanguageModel;
    },
  };

  /** Sessions that were never destroyed */
  live(): FakeSession[] {
    return this.sessions.filter((s) => !s.destroyed);
  }

  track(session: FakeSession): FakeSession {
    this.sessions.push(session);
    return session;
  }

  /** Wait `delayMs`, rejecting as soon as one of the signals aborts */
  wait(...signals: (AbortSignal | undefined)[]): Promise<void> {
    return new Promise((resolve, reject) => {
      const finish = (settle: () => void) => {
        clearTimeout(timer);
        for (const s of signals) s?.removeEventListener('abort', onAbort);
        settle();
      };
      const onAbort = () => finish(() => reject(signals.find((s) => s?.aborted)!.reason));
      const timer = setTimeout(() => finish(resolve), this.options.delayMs);
      for (const s of signals) {
        if (s?.aborted) return onAbort();
        s?.addEventListener('abort', onAbort);
      }
    });
  }
}
