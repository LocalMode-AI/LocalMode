/**
 * @file page.tsx
 * @description One coursework assignment: an at-a-glance summary, scenario,
 * tasks with locally saved checklists, deliverables, defense questions, rubric
 * and the AI-use note. Practice quizzes render the interactive quiz runner.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Camera,
  ChevronRight,
  Clock,
  FileText,
  FolderGit2,
  Gauge,
  Info,
  Mic,
  Network,
  PenLine,
  Users,
  Video,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SiteFooter } from '@/components/site-footer';
import { JsonLd } from '@/components/json-ld';
import { RichInline, RichText } from '@/components/coursework/rich-text';
import { HighlightedCode, highlightSnippet } from '@/components/coursework/highlighted-code';
import { PrintButton, ProgressMeter, QuizRunner, StarStep, TaskChecklist } from '@/components/coursework/interactive';
import {
  COURSEWORK_RELEASE,
  ITEMS,
  KIND_LABEL,
  LEVEL_LABEL,
  formatHours,
  getItem,
  getTrack,
  itemsOfTrack,
} from '@/lib/coursework/catalog';
import { FORK_BRANCH } from '@/lib/coursework/fork';
import type { CourseworkItem, EvidenceKind, TeamSize } from '@/lib/coursework/types';
import { breadcrumbGraph } from '@/lib/structured-data';
import { ogImageUrl } from '@/lib/og';
import { cn } from '@/lib/utils';

const GITHUB_REPO = 'https://github.com/LocalMode-AI/LocalMode';
/** Works for files and folders: GitHub redirects a folder to its tree page. */
const sourceUrl = (item: CourseworkItem, path: string) =>
  `${GITHUB_REPO}/blob/${item.liveSource ? 'main' : COURSEWORK_RELEASE}/${path}`;
/** Where a student's own copy of the site runs (`pnpm --filter ui dev`). */
const LOCAL_SITE = 'http://localhost:3000';

const BUILD_AND_START = `pnpm install
pnpm --filter "./packages/**" build
pnpm --filter ui dev`;

const RELEASE_SETUP = `git clone --branch ${COURSEWORK_RELEASE} --depth 1 ${GITHUB_REPO}.git
cd LocalMode
${BUILD_AND_START}`;

const FORK_SETUP = `git clone https://github.com/<you>/LocalMode.git
cd LocalMode
git fetch ${GITHUB_REPO}.git tag ${COURSEWORK_RELEASE}
git switch -c ${FORK_BRANCH} ${COURSEWORK_RELEASE}
${BUILD_AND_START}`;

const FORK_SAVE = `git add coursework
git commit -m "Coursework"
git push -u origin ${FORK_BRANCH}`;

export const dynamicParams = false;

export function generateStaticParams() {
  return ITEMS.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const item = getItem(slug);
  if (!item) return {};
  const title = `${item.title} (${KIND_LABEL[item.kind]})`;
  const og = ogImageUrl({ title: item.title, description: item.summary, eyebrow: `Coursework · ${KIND_LABEL[item.kind]}` });
  return {
    title: `${title} - LocalMode Coursework`,
    description: item.summary,
    alternates: { canonical: `/hw/${item.slug}` },
    openGraph: { title, description: item.summary, url: `/hw/${item.slug}`, type: 'article', images: [og] },
    twitter: { card: 'summary_large_image', title, description: item.summary, images: [og] },
  };
}

const EVIDENCE: Record<EvidenceKind, { label: string; icon: LucideIcon }> = {
  capture: { label: 'Capture', icon: Network },
  file: { label: 'File', icon: FileText },
  repo: { label: 'Repository', icon: FolderGit2 },
  video: { label: 'Recording', icon: Video },
  writeup: { label: 'Write-up', icon: PenLine },
  measurement: { label: 'Measurements', icon: Gauge },
  oral: { label: 'Oral defense', icon: Mic },
};

const TEAM_LABEL: Record<TeamSize, string> = { individual: 'Individual', pairs: 'Pairs', teams: 'Teams' };

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="flex scroll-mt-20 flex-col gap-4">
      <h2 id={`${id}-heading`} className="text-xl font-semibold tracking-tight text-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The whole assignment in a few lines: the steps, and what gets handed in. */
function AtAGlance({ item }: { item: CourseworkItem }) {
  return (
    <section
      aria-labelledby="glance-heading"
      className="grid grid-cols-1 gap-6 rounded-xl border border-border bg-muted/30 p-5 sm:grid-cols-2 sm:p-6"
    >
      <h2 id="glance-heading" className="sr-only">
        At a glance
      </h2>
      <div className="flex flex-col gap-2.5">
        <h3 className="text-sm font-semibold text-foreground">What you will do</h3>
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
          {item.tasks.map((task, i) => (
            <li key={task.title}>
              <a href={`#task-${i + 1}`} className="underline-offset-4 hover:text-foreground hover:underline">
                {task.title}
              </a>
            </li>
          ))}
          <li>
            <a href="#star" className="underline-offset-4 hover:text-foreground hover:underline">
              Give LocalMode a star on GitHub
            </a>{' '}
            (optional)
          </li>
        </ol>
      </div>
      <div className="flex flex-col gap-2.5">
        <h3 className="text-sm font-semibold text-foreground">What you hand in</h3>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
          {item.deliverables.map((d) => (
            <li key={d.title}>{d.title}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Shown when results depend on one release: how to run that release instead of the live site. */
function ReleaseSetup({ item }: { item: CourseworkItem }) {
  // Assignments done in a fork fetch the tag in one of their own tasks.
  const ownSetup = item.tasks.findIndex((t) => t.code?.some((c) => c.content.includes(`tag ${COURSEWORK_RELEASE}`)));
  return (
    <section
      aria-labelledby="release-heading"
      className="flex flex-col gap-3 rounded-xl border border-amber-600/30 bg-amber-500/5 p-5 text-sm text-muted-foreground"
    >
      <h2 id="release-heading" className="text-base font-semibold text-foreground">
        Use the coursework release
      </h2>
      <p>
        This assignment depends on how one release of LocalMode behaves. Use that release on your computer. Newer versions and
        the live site may behave differently.
      </p>
      {ownSetup >= 0 ? (
        <p>
          <a href={`#task-${ownSetup + 1}`} className="font-medium text-primary underline underline-offset-4">
            Task {ownSetup + 1}
          </a>{' '}
          has the commands.
        </p>
      ) : (
        <>
          <p>You need {item.fork ? 'a GitHub account, ' : ''}Git, Node 22.13 or newer, and pnpm.</p>
          {item.fork ? (
            <>
              <p>
                <a
                  href={`${GITHUB_REPO}/fork`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary underline underline-offset-4"
                >
                  Fork LocalMode
                </a>
                : on that page, press <strong className="text-foreground">Create fork</strong>. A fork is your own copy of the project on
                GitHub. {item.team === 'individual' ? '' : 'One fork per team is enough. '}Then run this, with your GitHub name instead
                of <code className="font-mono text-foreground">&lt;you&gt;</code>:
              </p>
              <HighlightedCode snippet={{ lang: 'bash', caption: 'Download your fork, then build and start the release', content: FORK_SETUP }} />
            </>
          ) : (
            <HighlightedCode snippet={{ lang: 'bash', caption: 'Download, build and start the release', content: RELEASE_SETUP }} />
          )}
        </>
      )}
      {item.uses.blocks.length ? (
        <p>
          Then open{' '}
          <a
            href={`${LOCAL_SITE}/blocks`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary underline underline-offset-4"
          >
            localhost:3000/blocks
          </a>
          . The first page takes a while to appear.
        </p>
      ) : null}
      {item.fork && ownSetup < 0 ? (
        <>
          <p>
            Keep your notes and files in a new folder named <code className="font-mono text-foreground">coursework</code> inside{' '}
            <code className="font-mono text-foreground">LocalMode</code>. Save them to your fork like this. If you also changed
            other files, add their names to the first line; <code className="font-mono text-foreground">git status</code> lists them.
          </p>
          <HighlightedCode snippet={{ lang: 'bash', caption: 'In a second terminal, in the LocalMode folder', content: FORK_SAVE }} />
          <p>
            If Git asks who you are, run the two commands it shows. If it refuses your password, install{' '}
            <a
              href="https://cli.github.com"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary underline underline-offset-4"
            >
              GitHub CLI
            </a>{' '}
            and run <code className="font-mono text-foreground">gh auth login</code> once.
          </p>
        </>
      ) : null}
    </section>
  );
}

/** What to know, install or read first. */
function Prerequisites({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-4">
      <h3 className="text-sm font-semibold text-foreground">Before you start</h3>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        {items.map((p) => (
          <li key={p}>
            <RichInline text={p} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function docsHrefForComponent(name: string): string {
  // `ui/<family>/<component>` is documented at `/docs/<family>/<component>`.
  return `/docs/${name.replace(/^ui\//, '')}`;
}

function UsesPanel({ item }: { item: CourseworkItem }) {
  const { packages, blocks, components, repoPaths } = item.uses;
  const groups: { label: string; entries: { label: string; href: string; external: boolean }[] }[] = [
    {
      label: item.pinned ? 'Blocks on your computer' : 'Live blocks',
      entries: blocks.map((b) => ({
        label: b.replace(/^\/blocks\/?/, '') || 'gallery',
        href: item.pinned ? `${LOCAL_SITE}${b}` : b,
        external: Boolean(item.pinned),
      })),
    },
    {
      label: 'Packages',
      entries: packages.map((p) => ({ label: p, href: `https://www.npmjs.com/package/${p}`, external: true })),
    },
    {
      label: 'Components',
      entries: components.map((c) => ({ label: c.replace(/^ui\//, ''), href: docsHrefForComponent(c), external: false })),
    },
    {
      label: 'Source files',
      entries: repoPaths.map((p) => ({ label: p, href: sourceUrl(item, p), external: true })),
    },
  ];
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">What you will use</h2>
      {groups
        .filter((g) => g.entries.length > 0)
        .map((group) => (
          <div key={group.label} className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{group.label}</h3>
            <ul className="flex flex-col gap-1">
              {group.entries.map((entry) => (
                <li key={entry.href} className="min-w-0">
                  {entry.external ? (
                    <a
                      href={entry.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block truncate font-mono text-xs text-primary underline-offset-4 hover:underline"
                      title={entry.label}
                    >
                      {entry.label}
                    </a>
                  ) : (
                    <Link
                      href={entry.href}
                      className="block truncate font-mono text-xs text-primary underline-offset-4 hover:underline"
                      title={entry.label}
                    >
                      {entry.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
    </div>
  );
}

export default async function CourseworkItemPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = getItem(slug);
  if (!item) notFound();
  const track = getTrack(item.track);
  const highlightedCode = Object.fromEntries(
    await Promise.all(
      (item.questions ?? []).flatMap((q) => (q.code ? [highlightSnippet(q.code).then((node) => [q.id, node] as const)] : [])),
    ),
  );
  const siblings = itemsOfTrack(item.track);
  const index = siblings.findIndex((s) => s.slug === item.slug);
  const prev = index > 0 ? siblings[index - 1] : undefined;
  const next = index < siblings.length - 1 ? siblings[index + 1] : undefined;
  const isQuiz = item.kind === 'quiz';
  const checklistSteps = item.tasks.map((t) => t.checklist?.length ?? 0);

  const toc = isQuiz
    ? [
        { id: 'overview', label: 'Overview' },
        { id: 'quiz', label: 'Questions' },
        { id: 'ai-use', label: 'About this quiz' },
      ]
    : [
        { id: 'overview', label: 'Scenario' },
        { id: 'objectives', label: 'Objectives' },
        ...(item.milestones?.length ? [{ id: 'milestones', label: 'Milestones' }] : []),
        { id: 'tasks', label: 'Tasks' },
        { id: 'deliverables', label: 'Deliverables' },
        { id: 'defense', label: 'Defense' },
        { id: 'rubric', label: 'Rubric' },
        { id: 'ai-use', label: 'AI use and evidence' },
        ...(item.stretch?.length ? [{ id: 'stretch', label: 'Stretch goals' }] : []),
      ];

  return (
    <div className="flex w-full flex-1 flex-col">
      <JsonLd
        data={breadcrumbGraph(
          [
            { name: 'Home', item: '/' },
            { name: 'Coursework', item: '/hw' },
            { name: item.title, item: `/hw/${item.slug}` },
          ],
          `/hw/${item.slug}`,
        )}
      />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10 sm:py-14">
        <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground print:hidden">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              <Link href="/hw" className="hover:text-foreground hover:underline">
                Coursework
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li>
              <Link href={`/hw?track=${track.id}#catalog`} className="hover:text-foreground hover:underline">
                {track.title}
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li aria-current="page" className="text-foreground">
              {item.title}
            </li>
          </ol>
        </nav>

        <header className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-primary px-2.5 py-0.5 font-medium text-primary-foreground">{KIND_LABEL[item.kind]}</span>
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-foreground/80">{LEVEL_LABEL[item.level]}</span>
            <span className="rounded-full border border-border px-2.5 py-0.5 text-muted-foreground">{track.title}</span>
          </div>
          <h1 className="max-w-4xl text-balance text-3xl font-bold tracking-tight sm:text-4xl">{item.title}</h1>
          <p className="max-w-3xl text-pretty text-lg text-muted-foreground">{item.summary}</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-4" aria-hidden />
              {formatHours(item.hours)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-4" aria-hidden />
              {TEAM_LABEL[item.team]}
            </span>
            {isQuiz ? (
              <span>{item.questions?.length ?? 0} questions</span>
            ) : (
              <span>{item.tasks.length} tasks · 100-point rubric</span>
            )}
            <PrintButton />
          </div>
        </header>

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
          <article className="flex min-w-0 flex-col gap-12">
            {!isQuiz ? <AtAGlance item={item} /> : null}
            {item.pinned ? <ReleaseSetup item={item} /> : null}

            <Section id="overview" title={isQuiz ? 'Overview' : 'Scenario'}>
              <RichText text={item.scenario} />
              {isQuiz ? <Prerequisites items={item.prerequisites} /> : null}
              {item.terms?.length ? (
                <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                  <h3 className="text-sm font-semibold text-foreground">Words to know</h3>
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
                    {item.terms.map((t) => (
                      <div key={t.term} className="contents">
                        <dt className="font-medium text-foreground">
                          <RichInline text={t.term} />
                        </dt>
                        <dd className="text-muted-foreground">
                          <RichInline text={t.meaning} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}
            </Section>

            {!isQuiz ? (
              <Section id="objectives" title="Learning objectives">
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground">
                  {item.objectives.map((o) => (
                    <li key={o}>
                      <RichInline text={o} />
                    </li>
                  ))}
                </ul>
                <Prerequisites items={item.prerequisites} />
              </Section>
            ) : null}

            {item.milestones?.length ? (
              <Section id="milestones" title="Milestones">
                <ol className="relative flex flex-col gap-5 border-l border-border pl-6">
                  {item.milestones.map((m, i) => (
                    <li key={m.title} className="relative flex flex-col gap-1.5">
                      <span className="absolute -left-[33px] top-0.5 inline-flex size-5 items-center justify-center rounded-full border border-border bg-background text-[10px] font-semibold tabular-nums text-foreground">
                        {i + 1}
                      </span>
                      <div className="flex flex-wrap items-baseline gap-x-3">
                        <h3 className="font-semibold text-foreground">{m.title}</h3>
                        <span className="text-xs text-muted-foreground">{m.when}</span>
                      </div>
                      <RichText text={m.detail} className="text-sm" />
                    </li>
                  ))}
                </ol>
              </Section>
            ) : null}

            {isQuiz ? (
              <Section id="quiz" title="Questions">
                <QuizRunner slug={item.slug} questions={item.questions ?? []} highlightedCode={highlightedCode} />
                <StarStep repo={GITHUB_REPO} />
              </Section>
            ) : (
              <>
                <Section id="tasks" title="Tasks">
                  <ol className="flex flex-col gap-6">
                    {item.tasks.map((task, i) => (
                      <li
                        key={task.title}
                        id={`task-${i + 1}`}
                        className="flex scroll-mt-20 flex-col gap-3 rounded-xl border border-border bg-card p-5"
                      >
                        <div className="flex items-start gap-3">
                          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold tabular-nums text-primary-foreground">
                            {i + 1}
                          </span>
                          <h3 className="pt-0.5 text-lg font-semibold leading-snug text-foreground">{task.title}</h3>
                        </div>
                        <RichText text={task.body} />
                        {task.code?.map((snippet, j) => <HighlightedCode key={j} snippet={snippet} />)}
                        {task.note ? (
                          <div className="flex gap-2.5 rounded-md border border-amber-600/30 bg-amber-500/5 p-3 text-sm">
                            <Info className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
                            <RichText text={task.note} />
                          </div>
                        ) : null}
                        {task.checklist?.length ? (
                          <TaskChecklist slug={item.slug} taskIndex={i} items={task.checklist} />
                        ) : null}
                        {task.extras?.map((extra) => (
                          <details key={extra.title} className="group rounded-md border border-border bg-muted/30 text-sm">
                            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-3 py-2 font-medium text-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                              <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
                              {extra.title}
                            </summary>
                            <RichText text={extra.body} className="px-3 pb-3 pl-9" />
                          </details>
                        ))}
                      </li>
                    ))}
                  </ol>
                  <StarStep repo={GITHUB_REPO} />
                </Section>

                <Section id="deliverables" title="What you hand in">
                  <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {item.deliverables.map((d) => {
                      const { label, icon: Icon } = EVIDENCE[d.evidence];
                      return (
                        <li key={d.title} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-semibold text-foreground">{d.title}</h3>
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-foreground/80">
                              <Icon className="size-3.5" aria-hidden />
                              {label}
                            </span>
                          </div>
                          <RichText text={d.detail} className="text-sm" />
                        </li>
                      );
                    })}
                  </ul>
                </Section>

                <Section id="defense" title="Defense questions">
                  <p className="text-muted-foreground">
                    Be ready to answer questions like these about your own artifacts, in a recording or live. Your
                    instructor may pick others.
                  </p>
                  <ol className="flex list-decimal flex-col gap-2 pl-5 text-foreground">
                    {item.defense.map((q) => (
                      <li key={q} className="leading-relaxed">
                        <RichInline text={q} />
                      </li>
                    ))}
                  </ol>
                </Section>

                <Section id="rubric" title="Rubric">
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Criterion
                          </th>
                          <th scope="col" className="px-4 py-2.5 text-right font-medium">
                            Points
                          </th>
                          <th scope="col" className="px-4 py-2.5 font-medium">
                            Full marks look like
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {item.rubric.map((r) => (
                          <tr key={r.criterion} className="align-top">
                            <th scope="row" className="px-4 py-3 font-medium text-foreground">
                              {r.criterion}
                            </th>
                            <td className="px-4 py-3 text-right tabular-nums text-foreground">{r.points}</td>
                            <td className="px-4 py-3">
                              <RichText text={r.excellent} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-border bg-muted/30">
                          <th scope="row" className="px-4 py-2.5 font-semibold text-foreground">
                            Total
                          </th>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-foreground">
                            {item.rubric.reduce((sum, r) => sum + r.points, 0)}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </Section>
              </>
            )}

            <Section id="ai-use" title={isQuiz ? 'About this quiz' : 'AI use and evidence'}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
                  <h3 className="inline-flex items-center gap-2 font-semibold text-foreground">
                    <Bot className="size-4 text-primary" aria-hidden />
                    What AI help is fine
                  </h3>
                  <RichText text={item.aiUse} className="text-sm" />
                </div>
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
                  <h3 className="inline-flex items-center gap-2 font-semibold text-foreground">
                    <Camera className="size-4 text-primary" aria-hidden />
                    {isQuiz ? 'How this quiz is used' : 'Why your evidence matters'}
                  </h3>
                  <RichText text={item.evidenceNote} className="text-sm" />
                </div>
              </div>
            </Section>

            {item.stretch?.length ? (
              <Section id="stretch" title="Stretch goals">
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground">
                  {item.stretch.map((s) => (
                    <li key={s}>
                      <RichInline text={s} />
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            <nav aria-label="More in this track" className="grid grid-cols-1 gap-3 border-t border-border pt-6 sm:grid-cols-2 print:hidden">
              {prev ? (
                <Link
                  href={`/hw/${prev.slug}`}
                  className="flex flex-col gap-1 rounded-lg border border-border p-4 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <ArrowLeft className="size-3.5" aria-hidden /> Previous in {track.title}
                  </span>
                  <span className="font-medium text-foreground">{prev.title}</span>
                </Link>
              ) : (
                <span />
              )}
              {next ? (
                <Link
                  href={`/hw/${next.slug}`}
                  className="flex flex-col items-end gap-1 rounded-lg border border-border p-4 text-right hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    Next in {track.title} <ArrowRight className="size-3.5" aria-hidden />
                  </span>
                  <span className="font-medium text-foreground">{next.title}</span>
                </Link>
              ) : null}
            </nav>
          </article>

          <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start print:hidden">
            {!isQuiz ? <ProgressMeter slug={item.slug} steps={checklistSteps} /> : null}
            <nav aria-label="On this page" className="hidden flex-col gap-1 rounded-lg border border-border bg-card p-4 lg:flex">
              <h2 className="mb-1 text-sm font-semibold text-foreground">On this page</h2>
              {toc.map((entry) => (
                <a
                  key={entry.id}
                  href={`#${entry.id}`}
                  className={cn('rounded px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground')}
                >
                  {entry.label}
                </a>
              ))}
            </nav>
            <UsesPanel item={item} />
          </aside>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
