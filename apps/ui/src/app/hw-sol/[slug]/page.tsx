/**
 * @file page.tsx
 * @description One assignment's instructor guide, loaded from the private
 * materials repository after the instructor session is checked.
 */
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { KIND_LABEL, getItem, getTrack } from '@/lib/coursework/catalog';
import { isInstructor } from '@/lib/coursework/sol-auth';
import { guideSections } from '@/lib/coursework/sol-html';
import { loadSolution } from '@/lib/coursework/sol-source';

const REASON: Record<string, string> = {
  'not-configured': 'The private materials repository is not connected on this deployment (HW_SOL_GITHUB_TOKEN).',
  'not-found': 'No guide has been published for this assignment yet.',
  upstream: 'The materials repository could not be reached. Try again in a minute.',
};

export default async function SolutionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const item = getItem(slug);
  if (!(await isInstructor())) {
    redirect(item ? `/hw-sol?next=${encodeURIComponent(`/hw-sol/${slug}`)}` : '/hw-sol');
  }
  if (!item) notFound();

  const result = await loadSolution(item.slug);
  const track = getTrack(item.track);
  const sections = result.ok ? guideSections(result.html) : [];

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        <Link href="/hw-sol" className="hover:text-foreground hover:underline">
          Instructor materials
        </Link>
        <span aria-hidden>/</span>
        <span>{track.title}</span>
        <span aria-hidden>/</span>
        <span className="text-foreground">{item.title}</span>
      </nav>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-foreground/80">{KIND_LABEL[item.kind]}</span>
        <Link href={`/hw/${item.slug}`} className="text-primary underline underline-offset-4">
          Open the student page
        </Link>
      </div>
      {sections.length > 1 ? (
        <nav aria-label="On this page" className="flex flex-wrap gap-2 text-sm">
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="rounded-full border border-border px-3 py-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {section.title}
            </a>
          ))}
        </nav>
      ) : null}
      {result.ok ? (
        <article
          className="hw-sol-prose prose max-w-none dark:prose-invert"
          // GitHub's contents API returns sanitized HTML rendered from our own private repository.
          dangerouslySetInnerHTML={{ __html: result.html }}
        />
      ) : (
        <p role="alert" className="rounded-lg border border-amber-600/40 bg-amber-500/5 p-4 text-foreground">
          {REASON[result.reason] ?? 'This guide is unavailable.'}
          {result.reason === 'upstream' && result.detail ? ` (${result.detail})` : ''}
        </p>
      )}
    </main>
  );
}
