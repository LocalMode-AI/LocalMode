/**
 * @file sol-html.ts
 * @description Reads the section headings out of a GitHub-rendered guide, so
 * the instructor page can offer an "On this page" list.
 */

/** One `h2` section of a guide. */
export interface GuideSection {
  /** The element id GitHub put next to the heading (`user-content-…`). */
  id: string;
  title: string;
}

const HEADING =
  /<div class="markdown-heading"[^>]*><h2 class="heading-element"[^>]*>([\s\S]*?)<\/h2><a id="([^"]+)"/g;

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

/**
 * Lists the `h2` sections of GitHub-rendered Markdown.
 *
 * @param html - HTML returned by the GitHub contents API.
 * @returns The sections in document order; empty when there are none.
 */
export function guideSections(html: string): GuideSection[] {
  return [...html.matchAll(HEADING)].map(([, inner, id]) => ({
    id,
    title: inner
      .replace(/<[^>]+>/g, '')
      .replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity])
      .trim(),
  }));
}
