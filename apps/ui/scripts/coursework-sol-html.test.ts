/**
 * @file coursework-sol-html.test.ts
 * @description The section list of an instructor guide is read from the markup
 * the GitHub contents API really returns (heading, then a permalink anchor).
 */
import { describe, expect, it } from 'vitest';

import { guideSections } from '../src/lib/coursework/sol-html';

/** One heading as the contents API renders it (icon path shortened). */
const heading = (level: 1 | 2 | 3, inner: string, slug: string) =>
  `<div class="markdown-heading" dir="auto"><h${level} class="heading-element" dir="auto">${inner}</h${level}>` +
  `<a id="user-content-${slug}" class="anchor" aria-label="Permalink: x" href="#${slug}"><svg class="octicon octicon-link"></svg></a></div>`;

describe('guideSections()', () => {
  it('lists h2 headings in order, with the ids GitHub assigned', () => {
    const html =
      heading(1, 'Solution guide: Demo', 'solution-guide-demo') +
      '<p dir="auto">Intro</p>' +
      heading(2, 'At a glance', 'at-a-glance') +
      heading(3, '1. Capture', '1-capture') +
      heading(2, 'Answers', 'answers');
    expect(guideSections(html)).toEqual([
      { id: 'user-content-at-a-glance', title: 'At a glance' },
      { id: 'user-content-answers', title: 'Answers' },
    ]);
  });

  it('strips inline markup and decodes entities in titles', () => {
    const html = heading(2, 'Use <code class="notranslate">embed()</code> &amp; &quot;search&quot;', 'use-embed--search');
    expect(guideSections(html)).toEqual([{ id: 'user-content-use-embed--search', title: 'Use embed() & "search"' }]);
  });

  it('returns nothing when there are no sections', () => {
    expect(guideSections('<p dir="auto">Only text</p>')).toEqual([]);
  });
});
