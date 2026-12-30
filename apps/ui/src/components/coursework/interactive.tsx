'use client';

/**
 * @file interactive.tsx
 * @description Client-side pieces of the /hw pages: copyable code snippets,
 * task checklists whose progress persists in this browser's localStorage (no
 * server, no account), a progress meter, and the practice-quiz runner with
 * instant feedback.
 */
import * as React from 'react';
import { flushSync } from 'react-dom';
import { Check, CheckCircle2, Copy, ExternalLink, Printer, RotateCcw, Shuffle, Star, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { moveTo } from './move-to';
import type { CodeSnippet, QuizQuestion } from '@/lib/coursework/types';
import { RichInline, RichText } from './rich-text';

/* ------------------------------------------------------------------ */
/* Local progress store                                                */
/* ------------------------------------------------------------------ */

const EVENT = 'hw-progress-change';
const keyFor = (slug: string) => `localmode-hw-progress:${slug}`;
const EMPTY: readonly string[] = Object.freeze([]);
const snapshotCache = new Map<string, { raw: string | null; value: readonly string[] }>();
/** Progress that localStorage refused to keep (blocked or full); lasts until the tab closes. */
const unsaved = new Map<string, readonly string[]>();

function readProgress(slug: string): readonly string[] {
  const kept = unsaved.get(slug);
  if (kept) return kept;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(keyFor(slug));
  } catch {
    return EMPTY;
  }
  const cached = snapshotCache.get(slug);
  if (cached && cached.raw === raw) return cached.value;
  let value: readonly string[] = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) value = parsed.filter((v): v is string => typeof v === 'string');
  } catch {
    value = EMPTY;
  }
  snapshotCache.set(slug, { raw, value });
  return value;
}

function writeProgress(slug: string, values: string[]) {
  try {
    window.localStorage.setItem(keyFor(slug), JSON.stringify(values));
    unsaved.delete(slug);
  } catch {
    unsaved.set(slug, values);
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: slug }));
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function useProgress(slug: string) {
  const done = React.useSyncExternalStore(
    subscribe,
    () => readProgress(slug),
    () => EMPTY,
  );
  const toggle = React.useCallback(
    (key: string) => {
      const current = new Set(readProgress(slug));
      if (current.has(key)) current.delete(key);
      else current.add(key);
      writeProgress(slug, [...current]);
    },
    [slug],
  );
  const reset = React.useCallback(() => writeProgress(slug, []), [slug]);
  return { done, toggle, reset };
}

/* ------------------------------------------------------------------ */
/* Checklist + progress                                                */
/* ------------------------------------------------------------------ */

const stepKey = (taskIndex: number, step: number) => `t${taskIndex}.${step}`;

/** A task's checklist; each tick persists locally under the item slug. */
export function TaskChecklist({ slug, taskIndex, items }: { slug: string; taskIndex: number; items: string[] }) {
  const { done, toggle } = useProgress(slug);
  const id = React.useId();
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Checklist">
      {items.map((label, i) => {
        const key = stepKey(taskIndex, i);
        const checked = done.includes(key);
        return (
          <li key={key}>
            <label
              htmlFor={`${id}-${i}`}
              className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60"
            >
              <input
                id={`${id}-${i}`}
                type="checkbox"
                checked={checked}
                onChange={() => toggle(key)}
                className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
              <span className={cn('text-foreground', checked && 'text-muted-foreground line-through')}>
                <RichInline text={label} />
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The closing step of every assignment: an invitation to star the repository.
 * It is optional and not part of the progress or the rubric. The tick is shared
 * by all assignments, because a repository can be starred only once.
 */
export function StarStep({ repo }: { repo: string }) {
  const { done, toggle } = useProgress('github-star');
  return (
    <section id="star" aria-labelledby="star-heading" className="flex scroll-mt-20 flex-col gap-3 rounded-xl border border-dashed border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
          <Star className="size-4" aria-hidden />
        </span>
        <h3 id="star-heading" className="text-lg font-semibold leading-snug text-foreground">Give LocalMode a star on GitHub</h3>
        <span className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground">Optional, not graded</span>
      </div>
      <p className="text-muted-foreground">
        LocalMode is free and open source. If this assignment helped you, please star the project so that others can find it.
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <a
          href={repo}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Star className="size-4" aria-hidden />
          Star on GitHub
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
        <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-foreground print:hidden">
          <input
            type="checkbox"
            checked={done.includes('starred')}
            onChange={() => toggle('starred')}
            className="size-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          I gave it a star
        </label>
      </div>
    </section>
  );
}

/**
 * Progress across every checklist of an item. `steps` holds each task's
 * checklist length; saved ticks for steps that no longer exist do not count.
 */
export function ProgressMeter({ slug, steps }: { slug: string; steps: number[] }) {
  const { done, reset } = useProgress(slug);
  const total = steps.reduce((sum, n) => sum + n, 0);
  const saved = new Set(done);
  const count = steps.reduce(
    (sum, n, task) => sum + Array.from({ length: n }, (_, step) => stepKey(task, step)).filter((key) => saved.has(key)).length,
    0,
  );
  const percent = total === 0 ? 0 : Math.round((count / total) * 100);
  if (total === 0) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium text-foreground">Your progress</span>
        <span className="tabular-nums text-muted-foreground">
          {count} / {total} steps
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Checklist progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Saved in this browser only.</span>
        {count > 0 ? (
          <button
            type="button"
            onClick={reset}
            className="rounded px-1.5 py-0.5 underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            Reset
          </button>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Code snippet                                                        */
/* ------------------------------------------------------------------ */

/**
 * A code snippet with a language label and copy button. `highlighted` is the
 * same code with syntax colors, rendered on the server; without it the code is plain.
 */
export function CodeBlock({ snippet, highlighted }: { snippet: CodeSnippet; highlighted?: React.ReactNode }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable in insecure contexts */
    }
  };
  return (
    <figure className="overflow-hidden rounded-lg border border-border bg-muted/40">
      <figcaption className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
        <span>
          <span className="font-mono uppercase">{snippet.lang}</span>
          {snippet.caption ? <span> · <RichInline text={snippet.caption} /></span> : null}
        </span>
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? 'Copied' : 'Copy code'}
          className="inline-flex size-7 items-center justify-center rounded hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {copied ? <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="size-3.5" />}
        </button>
      </figcaption>
      {highlighted ?? (
        <pre className="overflow-x-auto px-4 py-3 text-[13px] leading-relaxed">
          <code className="font-mono text-foreground">{snippet.content}</code>
        </pre>
      )}
    </figure>
  );
}

/** Opens every collapsed hint for the length of a print, so the sheet is complete. */
function useOpenDetailsForPrint() {
  React.useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const before = () => {
      opened = [...document.querySelectorAll<HTMLDetailsElement>('main details:not([open])')];
      for (const el of opened) el.open = true;
    };
    const after = () => {
      for (const el of opened) el.open = false;
      opened = [];
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
}

/** Prints the page (assignment sheets print cleanly). */
export function PrintButton() {
  useOpenDetailsForPrint();
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 print:hidden"
    >
      <Printer className="size-4" aria-hidden />
      Print
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Practice quiz                                                       */
/* ------------------------------------------------------------------ */

const answerSet = (q: QuizQuestion) => new Set(Array.isArray(q.answer) ? q.answer : [q.answer]);

function sameSet(a: Set<number>, b: Set<number>) {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

function shuffled<T>(values: T[]): T[] {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function QuizCard({
  question,
  number,
  selection,
  checked,
  highlighted,
  onSelect,
  onCheck,
}: {
  question: QuizQuestion;
  number: number;
  selection: Set<number>;
  checked: boolean;
  highlighted?: React.ReactNode;
  onSelect: (choice: number) => void;
  onCheck: () => void;
}) {
  const multi = Array.isArray(question.answer);
  const correct = answerSet(question);
  const isRight = checked && sameSet(selection, correct);
  const name = `q-${question.id}`;
  const feedback = React.useRef<HTMLDivElement>(null);
  // The focused "Check answer" button is replaced by the feedback: move focus
  // there, so keyboard users keep their place and screen readers read it out.
  const check = () => {
    flushSync(onCheck);
    feedback.current?.focus({ preventScroll: true });
  };
  return (
    <fieldset aria-describedby={`${name}-prompt`} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:p-5">
      <legend className="sr-only">Question {number}</legend>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums text-foreground">
          {number}
        </span>
        <div id={`${name}-prompt`} className="flex min-w-0 flex-1 flex-col gap-2">
          <RichText text={question.prompt} className="text-foreground" />
          {multi ? <p className="text-xs font-medium text-muted-foreground">Select all that apply.</p> : null}
        </div>
      </div>
      {question.code ? <CodeBlock snippet={question.code} highlighted={highlighted} /> : null}
      <div className="flex flex-col gap-1.5">
        {question.choices.map((choice, i) => {
          const selected = selection.has(i);
          const state = !checked ? 'idle' : correct.has(i) ? 'correct' : selected ? 'wrong' : 'idle';
          return (
            <label
              key={i}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 text-sm transition-colors',
                state === 'idle' && 'border-border hover:bg-muted/60',
                state === 'correct' && 'border-emerald-600/60 bg-emerald-500/10',
                state === 'wrong' && 'border-red-600/60 bg-red-500/10',
                checked && 'cursor-default',
              )}
            >
              <input
                type={multi ? 'checkbox' : 'radio'}
                name={name}
                checked={selected}
                disabled={checked}
                onChange={() => onSelect(i)}
                className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
              <span className="min-w-0 text-foreground">
                <RichInline text={choice} />
              </span>
              {state === 'correct' ? (
                <CheckCircle2 className="ml-auto size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Correct choice" />
              ) : state === 'wrong' ? (
                <XCircle className="ml-auto size-4 shrink-0 text-red-600 dark:text-red-400" aria-label="Incorrect choice" />
              ) : null}
            </label>
          );
        })}
      </div>
      {!checked ? (
        <div>
          <button
            type="button"
            onClick={check}
            disabled={selection.size === 0}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            Check answer
          </button>
        </div>
      ) : (
        <div
          ref={feedback}
          role="status"
          tabIndex={-1}
          className={cn(
            'flex flex-col gap-2 rounded-md border p-3 text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            isRight ? 'border-emerald-600/40 bg-emerald-500/5' : 'border-amber-600/40 bg-amber-500/5',
          )}
        >
          <p className="font-semibold text-foreground">{isRight ? 'Correct.' : 'Not quite.'}</p>
          <RichText text={question.explanation} />
        </div>
      )}
    </fieldset>
  );
}

/**
 * The practice-quiz runner: instant feedback, score, shuffle and retry.
 * `highlightedCode` holds the colored code of the questions that have any, by question id.
 */
export function QuizRunner({
  slug,
  questions,
  highlightedCode = {},
}: {
  slug: string;
  questions: QuizQuestion[];
  highlightedCode?: Record<string, React.ReactNode>;
}) {
  const [order, setOrder] = React.useState(() => questions.map((_, i) => i));
  const [selections, setSelections] = React.useState<Record<string, Set<number>>>({});
  const [checked, setChecked] = React.useState<Record<string, boolean>>({});

  const answered = questions.filter((q) => checked[q.id]).length;
  const right = questions.filter((q) => checked[q.id] && sameSet(selections[q.id] ?? new Set(), answerSet(q))).length;
  const finished = answered === questions.length;

  const select = (q: QuizQuestion, choice: number) => {
    setSelections((prev) => {
      const next = new Set(Array.isArray(q.answer) ? prev[q.id] ?? [] : []);
      if (Array.isArray(q.answer) && next.has(choice)) next.delete(choice);
      else next.add(choice);
      return { ...prev, [q.id]: next };
    });
  };

  const restart = (shuffle: boolean) => {
    setSelections({});
    setChecked({});
    setOrder(shuffle ? shuffled(questions.map((_, i) => i)) : questions.map((_, i) => i));
    moveTo(`quiz-${slug}`);
  };

  return (
    <section id={`quiz-${slug}`} tabIndex={-1} aria-label="Practice quiz" className="flex scroll-mt-24 flex-col gap-4 outline-none">
      <div className="sticky top-14 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/95 px-4 py-2.5 backdrop-blur print:static">
        <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
          <span className="font-semibold tabular-nums text-foreground">{right}</span> correct of{' '}
          <span className="tabular-nums">{answered}</span> checked · {questions.length} questions
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => restart(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Shuffle className="size-3.5" aria-hidden /> Shuffle
          </button>
          <button
            type="button"
            onClick={() => restart(false)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <RotateCcw className="size-3.5" aria-hidden /> Restart
          </button>
        </div>
      </div>
      {order.map((index, position) => {
        const q = questions[index];
        return (
          <QuizCard
            key={q.id}
            question={q}
            number={position + 1}
            selection={selections[q.id] ?? new Set()}
            checked={Boolean(checked[q.id])}
            highlighted={highlightedCode[q.id]}
            onSelect={(choice) => select(q, choice)}
            onCheck={() => setChecked((prev) => ({ ...prev, [q.id]: true }))}
          />
        );
      })}
      {finished ? (
        <div role="status" className="flex flex-col items-start gap-3 rounded-lg border border-border bg-card p-5">
          <p className="text-lg font-semibold text-foreground">
            You scored {right} / {questions.length} ({Math.round((right / questions.length) * 100)}%).
          </p>
          <p className="text-sm text-muted-foreground">
            {right === questions.length
              ? 'All correct. Can you explain each answer without looking?'
              : 'Re-read the explanations for the ones you missed, then try again in a shuffled order.'}
          </p>
          <button
            type="button"
            onClick={() => restart(true)}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            Try again, shuffled
          </button>
        </div>
      ) : null}
    </section>
  );
}
