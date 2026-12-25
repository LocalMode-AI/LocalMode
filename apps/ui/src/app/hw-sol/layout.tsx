/**
 * @file layout.tsx
 * @description Layout for the instructor-only /hw-sol pages: no site nav links
 * to it, it is never indexed, and every page renders per request.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Instructor materials - LocalMode Coursework',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export const dynamic = 'force-dynamic';

export default function SolutionsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full flex-col">
      <header className="border-b border-border">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/hw-sol" className="font-semibold tracking-tight">
            <span className="text-primary">Local</span>Mode <span className="text-muted-foreground">/ instructor materials</span>
          </Link>
          <Link href="/hw" className="text-sm text-muted-foreground hover:text-foreground hover:underline">
            Public coursework
          </Link>
        </div>
      </header>
      {children}
    </div>
  );
}
