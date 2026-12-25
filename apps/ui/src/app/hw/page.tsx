/**
 * @file page.tsx
 * @description The public coursework catalog: homeworks, labs, practice quizzes
 * and projects built on LocalMode, grouped into tracks and filterable.
 */
import type { Metadata } from 'next';
import { Bot, FlaskConical, GraduationCap, Mic, ShieldCheck } from 'lucide-react';
import { SiteFooter } from '@/components/site-footer';
import { JsonLd } from '@/components/json-ld';
import { CatalogBrowser, TrackFilterLink, type CatalogCard } from '@/components/coursework/catalog-browser';
import { RichText } from '@/components/coursework/rich-text';
import { ITEMS, KIND_LABEL, LEVEL_LABEL, TRACKS, formatHours, getTrack, itemsOfTrack } from '@/lib/coursework/catalog';
import { breadcrumbGraph } from '@/lib/structured-data';
import { ogImageUrl } from '@/lib/og';

const TITLE = 'Coursework: homeworks, labs, quizzes and projects';
const DESCRIPTION =
  'Free hands-on coursework for university students: homeworks, labs, practice quizzes and projects in AI engineering, AI security, networking and security, all on AI that runs in the browser.';

export const metadata: Metadata = {
  title: `${TITLE} - LocalMode UI`,
  description: DESCRIPTION,
  alternates: { canonical: '/hw' },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/hw',
    type: 'website',
    images: [ogImageUrl({ title: 'Coursework', description: 'Homeworks, labs, quizzes and projects on real in-browser AI.' })],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: [ogImageUrl({ title: 'Coursework', description: 'Homeworks, labs, quizzes and projects on real in-browser AI.' })],
  },
};

const PRINCIPLES = [
  {
    icon: FlaskConical,
    title: 'You work with real software',
    body: 'Run AI models in your browser, watch the network, break things and read the code.',
  },
  {
    icon: ShieldCheck,
    title: 'You hand in your own evidence',
    body: 'Captures, measurements and code from your own machine. No two students get the same numbers.',
  },
  {
    icon: Mic,
    title: 'You explain your work',
    body: 'Most assignments end with a few questions about what you did. If you did the work, this part is easy.',
  },
  {
    icon: Bot,
    title: 'AI tools can help, up to a point',
    body: 'Each assignment says what AI help is fine. A chatbot cannot make your captures or answer for you.',
  },
];

export default function CourseworkPage() {
  const cards: CatalogCard[] = ITEMS.map((item) => {
    const track = getTrack(item.track);
    return {
      slug: item.slug,
      title: item.title,
      summary: item.summary,
      track: item.track,
      trackTitle: track.title,
      kind: item.kind,
      kindLabel: KIND_LABEL[item.kind],
      level: item.level,
      levelLabel: LEVEL_LABEL[item.level],
      hours: formatHours(item.hours),
      team: item.team,
      haystack: [
        item.title,
        item.summary,
        track.title,
        ...item.objectives,
        ...item.uses.packages,
        ...item.uses.blocks,
        ...item.uses.components,
      ]
        .join(' ')
        .toLowerCase(),
    };
  });

  const counts = {
    homework: ITEMS.filter((i) => i.kind === 'homework').length,
    lab: ITEMS.filter((i) => i.kind === 'lab').length,
    quiz: ITEMS.filter((i) => i.kind === 'quiz').length,
    project: ITEMS.filter((i) => i.kind === 'project').length,
  };

  return (
    <div className="flex w-full flex-1 flex-col">
      <JsonLd
        data={breadcrumbGraph(
          [
            { name: 'Home', item: '/' },
            { name: 'Coursework', item: '/hw' },
          ],
          '/hw',
        )}
      />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-14 px-4 py-16">
        <header className="flex flex-col gap-5">
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted-foreground">
            <GraduationCap className="size-3.5" aria-hidden />
            For students and instructors
          </span>
          <h1 className="max-w-3xl text-balance text-4xl font-bold tracking-tight sm:text-5xl">
            Learn AI, security and networking on software that really runs
          </h1>
          <p className="max-w-3xl text-pretty text-lg text-muted-foreground">
            {ITEMS.length} homeworks, labs, practice quizzes and projects. They all use LocalMode, an open-source
            toolkit that runs AI models inside the browser. Pick one and start.
          </p>
          <dl className="flex flex-wrap gap-x-8 gap-y-3 pt-1 text-sm">
            {(
              [
                ['Homeworks', counts.homework],
                ['Labs', counts.lab],
                ['Practice quizzes', counts.quiz],
                ['Projects', counts.project],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex items-baseline gap-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </header>

        <section aria-labelledby="how-heading" className="flex flex-col gap-5">
          <h2 id="how-heading" className="text-2xl font-semibold tracking-tight">
            How this coursework works
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PRINCIPLES.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5">
                <Icon className="size-5 text-primary" aria-hidden />
                <h3 className="font-semibold text-foreground">{title}</h3>
                <p className="text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="tracks-heading" className="flex flex-col gap-5">
          <h2 id="tracks-heading" className="text-2xl font-semibold tracking-tight">
            Tracks
          </h2>
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {TRACKS.map((track) => (
              <li key={track.id} id={track.id} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold text-foreground">{track.title}</h3>
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-foreground/80">
                    {itemsOfTrack(track.id).length} items
                  </span>
                </div>
                <p className="text-sm font-medium text-foreground/80">{track.tagline}</p>
                <RichText text={track.description} className="text-sm" />
                <ul className="flex flex-wrap gap-1.5" aria-label="Topics">
                  {track.topics.map((topic) => (
                    <li key={topic} className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
                      {topic}
                    </li>
                  ))}
                </ul>
                <TrackFilterLink trackId={track.id}>Browse this track</TrackFilterLink>
              </li>
            ))}
          </ul>
        </section>

        <section
          id="catalog"
          tabIndex={-1}
          aria-labelledby="catalog-heading"
          className="flex scroll-mt-20 flex-col gap-5 outline-none"
        >
          <h2 id="catalog-heading" className="text-2xl font-semibold tracking-tight">
            All assignments
          </h2>
          <CatalogBrowser cards={cards} tracks={TRACKS.map((t) => ({ id: t.id, title: t.title }))} />
        </section>

        <section
          aria-labelledby="instructors-heading"
          className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-6"
        >
          <h2 id="instructors-heading" className="text-xl font-semibold tracking-tight">
            For instructors
          </h2>
          <p className="max-w-3xl text-muted-foreground">
            Everything here is free to use and change. Each assignment has learning goals, a 100-point rubric, defense
            questions and an AI-use note you can adjust in your syllabus. Practice quizzes show their answers, so run
            graded quizzes in your own learning platform. Teaching at a university? Ask for the instructor guides at{' '}
            <a href="mailto:info@localmode.ai" className="font-medium text-primary underline underline-offset-4">
              info@localmode.ai
            </a>
            .
          </p>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Students&apos; progress is saved only in their own browser. This site has no accounts and collects no work.
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
