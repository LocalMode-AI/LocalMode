/**
 * @file page.tsx
 * @description Instructor materials index. Signed-out visitors see the password
 * form; instructors see the handbook and every assignment's guide link.
 */
import Link from 'next/link';
import { LogOut } from 'lucide-react';

import { ITEMS, KIND_LABEL, LEVEL_LABEL, TRACKS, formatHours, itemsOfTrack } from '@/lib/coursework/catalog';
import { isInstructor, isSolConfigured } from '@/lib/coursework/sol-auth';
import { isSolutionSourceConfigured, loadHandbook } from '@/lib/coursework/sol-source';
import { signOut } from './actions';
import { SignInForm } from './sign-in-form';

export default async function SolutionsIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  if (!(await isInstructor())) {
    const { next } = await searchParams;
    return (
      <main className="flex flex-1 items-center justify-center px-4 py-16">
        {isSolConfigured() ? (
          <SignInForm next={typeof next === 'string' ? next : '/hw-sol'} />
        ) : (
          <p role="alert" className="max-w-md text-center text-muted-foreground">
            Instructor access is not configured on this deployment.
          </p>
        )}
      </main>
    );
  }

  const handbook = await loadHandbook();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Instructor materials</h1>
          <p className="max-w-3xl text-muted-foreground">
            Reference walkthroughs, expected observations, authenticity checks, grading notes and model defense answers
            for all {ITEMS.length} assignments. Do not share these pages or their contents with students.
          </p>
        </div>
        <form action={signOut}>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </form>
      </div>

      {!isSolutionSourceConfigured() ? (
        <p role="alert" className="rounded-lg border border-amber-600/40 bg-amber-500/5 p-4 text-sm text-foreground">
          The private materials repository is not connected on this deployment (set <code>HW_SOL_GITHUB_TOKEN</code>).
          Guides will not load until it is.
        </p>
      ) : null}

      {handbook.ok ? (
        <details className="rounded-xl border border-border bg-card p-5">
          <summary className="cursor-pointer text-lg font-semibold text-foreground">Instructor handbook</summary>
          <div
            className="hw-sol-prose prose mt-4 max-w-none dark:prose-invert"
            // GitHub's contents API returns sanitized HTML rendered from our own private repository.
            dangerouslySetInnerHTML={{ __html: handbook.html }}
          />
        </details>
      ) : null}

      {TRACKS.map((track) => (
        <section key={track.id} aria-labelledby={`sol-${track.id}`} className="flex flex-col gap-3">
          <h2 id={`sol-${track.id}`} className="text-xl font-semibold tracking-tight">
            {track.title}
          </h2>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Assignment</th>
                  <th scope="col" className="px-4 py-2 font-medium">Type</th>
                  <th scope="col" className="px-4 py-2 font-medium">Level</th>
                  <th scope="col" className="px-4 py-2 font-medium">Effort</th>
                  <th scope="col" className="px-4 py-2 font-medium">Student page</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {itemsOfTrack(track.id).map((item) => (
                  <tr key={item.slug}>
                    <td className="px-4 py-2.5">
                      <Link href={`/hw-sol/${item.slug}`} className="font-medium text-primary underline-offset-4 hover:underline">
                        {item.title}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{KIND_LABEL[item.kind]}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{LEVEL_LABEL[item.level]}</td>
                    <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{formatHours(item.hours)}</td>
                    <td className="px-4 py-2.5">
                      <Link href={`/hw/${item.slug}`} className="text-muted-foreground underline-offset-4 hover:underline">
                        /hw/{item.slug}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </main>
  );
}
