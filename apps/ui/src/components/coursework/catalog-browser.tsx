'use client';

/**
 * @file catalog-browser.tsx
 * @description The /hw index's filterable card grid: filter by track, kind and
 * level, or search titles, summaries and the packages/blocks an item uses.
 * Filter state is mirrored into the URL query so a filtered view can be shared.
 */
import * as React from 'react';
import Link from 'next/link';
import { Clock, Search, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { moveTo } from './move-to';
import type { CourseworkKind, CourseworkLevel, TeamSize, TrackId } from '@/lib/coursework/types';

/** The card data the browser needs (a serializable subset of an item). */
export interface CatalogCard {
  slug: string;
  title: string;
  summary: string;
  track: TrackId;
  trackTitle: string;
  kind: CourseworkKind;
  kindLabel: string;
  level: CourseworkLevel;
  levelLabel: string;
  hours: string;
  team: TeamSize;
  /** Lower-cased text the search box matches against. */
  haystack: string;
}

const SET_TRACK_EVENT = 'hw-set-track';

/** A link that filters the catalog to one track in place (plain link without JS). */
export function TrackFilterLink({ trackId, children }: { trackId: TrackId; children: React.ReactNode }) {
  return (
    <a
      href={`/hw?track=${trackId}#catalog`}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        window.dispatchEvent(new CustomEvent(SET_TRACK_EVENT, { detail: trackId }));
        moveTo('catalog');
      }}
      className="mt-auto w-fit text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {children}
    </a>
  );
}

type Option<T extends string> = { value: T | 'all'; label: string };

const TEAM_LABEL: Record<TeamSize, string> = { individual: 'Individual', pairs: 'Pairs', teams: 'Teams' };

const KIND_STYLE: Record<CourseworkKind, string> = {
  homework: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  lab: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  quiz: 'bg-amber-500/10 text-amber-800 dark:text-amber-300',
  project: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
};

function FilterGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Option<T>[];
  value: T | 'all';
  onChange: (value: T | 'all') => void;
}) {
  const group = React.useRef<HTMLDivElement>(null);
  // A radio group is one tab stop; arrow keys move the selection and the focus.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const current = options.findIndex((option) => option.value === value);
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % options.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + options.length) % options.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    else return;
    event.preventDefault();
    onChange(options[next].value);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              active
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Filterable grid of coursework cards. */
export function CatalogBrowser({
  cards,
  tracks,
}: {
  cards: CatalogCard[];
  tracks: { id: TrackId; title: string }[];
}) {
  const [track, setTrack] = React.useState<TrackId | 'all'>('all');
  const [kind, setKind] = React.useState<CourseworkKind | 'all'>('all');
  const [level, setLevel] = React.useState<CourseworkLevel | 'all'>('all');
  const [query, setQuery] = React.useState('');

  // Read the initial filters from the URL once on mount.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('track');
    if (t && tracks.some((x) => x.id === t)) setTrack(t as TrackId);
    const k = params.get('kind');
    if (k && ['homework', 'lab', 'quiz', 'project'].includes(k)) setKind(k as CourseworkKind);
    const l = params.get('level');
    if (l && ['intro', 'intermediate', 'advanced'].includes(l)) setLevel(l as CourseworkLevel);
    const q = params.get('q');
    if (q) setQuery(q);
  }, [tracks]);

  // Track links elsewhere on the page select a track without a reload.
  React.useEffect(() => {
    const onSetTrack = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (tracks.some((x) => x.id === id)) {
        setTrack(id as TrackId);
        setKind('all');
        setLevel('all');
        setQuery('');
      }
    };
    window.addEventListener(SET_TRACK_EVENT, onSetTrack);
    return () => window.removeEventListener(SET_TRACK_EVENT, onSetTrack);
  }, [tracks]);

  // Mirror filters into the URL without adding history entries. The first run
  // still sees the unfiltered defaults, so it must not touch the URL.
  const mirrored = React.useRef(false);
  React.useEffect(() => {
    if (!mirrored.current) {
      mirrored.current = true;
      return;
    }
    const params = new URLSearchParams();
    if (track !== 'all') params.set('track', track);
    if (kind !== 'all') params.set('kind', kind);
    if (level !== 'all') params.set('level', level);
    if (query.trim()) params.set('q', query.trim());
    const search = params.toString();
    if ((search ? `?${search}` : '') === window.location.search) return;
    window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`);
  }, [track, kind, level, query]);

  const needle = query.trim().toLowerCase();
  const visible = cards.filter(
    (c) =>
      (track === 'all' || c.track === track) &&
      (kind === 'all' || c.kind === kind) &&
      (level === 'all' || c.level === level) &&
      (!needle || c.haystack.includes(needle)),
  );

  const clear = () => {
    setTrack('all');
    setKind('all');
    setLevel('all');
    setQuery('');
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search assignments, packages, blocks, topics…"
            aria-label="Search assignments"
            className="w-full rounded-md border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        </div>
        <FilterGroup
          label="Track"
          value={track}
          onChange={setTrack}
          options={[{ value: 'all', label: 'All' }, ...tracks.map((t) => ({ value: t.id, label: t.title }))]}
        />
        <FilterGroup
          label="Type"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'all', label: 'All' },
            { value: 'homework', label: 'Homework' },
            { value: 'lab', label: 'Labs' },
            { value: 'quiz', label: 'Practice quizzes' },
            { value: 'project', label: 'Projects' },
          ]}
        />
        <FilterGroup
          label="Level"
          value={level}
          onChange={setLevel}
          options={[
            { value: 'all', label: 'All' },
            { value: 'intro', label: 'Intro' },
            { value: 'intermediate', label: 'Intermediate' },
            { value: 'advanced', label: 'Advanced' },
          ]}
        />
      </div>

      <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
        Showing <span className="font-semibold tabular-nums text-foreground">{visible.length}</span> of{' '}
        <span className="tabular-nums">{cards.length}</span> assignments
      </p>

      {visible.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border p-8">
          <p className="text-foreground">No assignment matches these filters.</p>
          <button
            type="button"
            onClick={clear}
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((card) => (
            <li key={card.slug}>
              <Link
                href={`/hw/${card.slug}`}
                className="group flex h-full flex-col gap-3 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className={cn('rounded-full px-2 py-0.5 font-medium', KIND_STYLE[card.kind])}>{card.kindLabel}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-foreground/80">{card.levelLabel}</span>
                </div>
                <h3 className="font-semibold leading-snug text-foreground group-hover:text-primary">{card.title}</h3>
                <p className="line-clamp-3 text-sm text-muted-foreground">{card.summary}</p>
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground">
                  <span>{card.trackTitle}</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" aria-hidden />
                    {card.hours}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="size-3.5" aria-hidden />
                    {TEAM_LABEL[card.team]}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
