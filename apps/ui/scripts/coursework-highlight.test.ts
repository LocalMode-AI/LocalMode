/**
 * @file coursework-highlight.test.ts
 * @description Every code snippet of the /hw catalog keeps its exact text when
 * colored, and gets real token colors for the light and the dark theme.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { highlightSnippet } from '../src/components/coursework/highlighted-code';
import { ITEMS } from '../src/lib/coursework/catalog';

const decode = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const snippets = ITEMS.flatMap((item) => [
  ...item.tasks.flatMap((task) => task.code ?? []),
  ...(item.questions ?? []).flatMap((question) => question.code ?? []),
]);

describe('coursework code colors', () => {
  it('keeps the text of every snippet and colors every language', async () => {
    const colored = snippets.filter((s) => s.lang !== 'text');
    expect(colored.length).toBeGreaterThan(50);
    for (const snippet of colored) {
      const html = renderToStaticMarkup(await highlightSnippet(snippet));
      expect(decode(html), snippet.content).toBe(snippet.content);
      expect(html, snippet.content).toMatch(/--shiki-light:#[0-9A-F]{6};--shiki-dark:#[0-9A-F]{6}/i);
    }
    for (const lang of new Set(colored.map((s) => s.lang))) {
      const html = (await Promise.all(colored.filter((s) => s.lang === lang).map(highlightSnippet))).map((n) => renderToStaticMarkup(n));
      const colors = new Set(html.join('').match(/--shiki-dark:#[0-9A-F]{6}/gi));
      expect(colors.size, `${lang}: ${[...colors]}`).toBeGreaterThan(1);
    }
  });

  it('leaves plain text without colors', async () => {
    expect(await highlightSnippet({ lang: 'text', content: 'a = b' })).toBeUndefined();
  });
});
