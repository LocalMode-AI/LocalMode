/**
 * @file highlighted-code.tsx
 * @description Syntax-colored code snippets for the /hw pages. The colors are
 * computed on the server, so the browser downloads no highlighter. Same themes
 * as the Code tabs of components and blocks.
 */
import type { ReactNode } from 'react';
import { highlight } from 'fumadocs-core/highlight';

import { cn } from '@/lib/utils';
import type { CodeSnippet } from '@/lib/coursework/types';
import { CodeBlock } from './interactive';

/**
 * Colors one snippet.
 *
 * @param snippet - The snippet; `text` snippets have no syntax to color.
 * @returns The rendered `<pre>`, or `undefined` for plain text.
 */
export async function highlightSnippet(snippet: CodeSnippet): Promise<ReactNode | undefined> {
  if (snippet.lang === 'text') return undefined;
  return highlight(snippet.content, {
    lang: snippet.lang,
    themes: { light: 'github-light', dark: 'github-dark' },
    // Both colors as CSS variables, so the page's theme picks one.
    defaultColor: false,
    components: {
      pre: ({ className, children }) => (
        <pre className={cn(className, 'overflow-x-auto py-3 text-[13px] leading-relaxed')}>{children}</pre>
      ),
    },
  });
}

/** A snippet with colors, a language label and a copy button. */
export async function HighlightedCode({ snippet }: { snippet: CodeSnippet }) {
  return <CodeBlock snippet={snippet} highlighted={await highlightSnippet(snippet)} />;
}
