/**
 * @file coursework-sol-cache.test.ts
 * @description The service worker's cleanup removes every cached /hw-sol page
 * and leaves every other cached page alone. Cache Storage (the browser layer
 * below it) is a small in-memory stand-in.
 */
import { describe, expect, it } from 'vitest';

import { forgetInstructorPages, isInstructorPath } from '../src/lib/coursework/sol-cache';

const ORIGIN = 'https://localmode.ai';

function cacheStorage(contents: Record<string, string[]>) {
  const caches = new Map(Object.entries(contents).map(([name, paths]) => [name, new Set(paths.map((p) => ORIGIN + p))]));
  const storage = {
    keys: async () => [...caches.keys()],
    open: async (name: string) => ({
      keys: async () => [...caches.get(name)!].map((url) => new Request(url)),
      delete: async (request: Request) => caches.get(name)!.delete(request.url),
    }),
  } as unknown as CacheStorage;
  return { storage, left: () => Object.fromEntries([...caches].map(([name, urls]) => [name, [...urls]])) };
}

describe('instructor pages in Cache Storage', () => {
  it('recognises exactly the instructor paths', () => {
    for (const path of ['/hw-sol', '/hw-sol/', '/hw-sol/some-guide']) expect(isInstructorPath(path), path).toBe(true);
    for (const path of ['/hw', '/hw/some-guide', '/hw-solutions', '/']) expect(isInstructorPath(path), path).toBe(false);
  });

  it('deletes them from every cache and keeps the rest', async () => {
    const { storage, left } = cacheStorage({
      others: ['/hw', '/hw-sol', '/hw-sol/some-guide', '/blocks'],
      'pages-rsc': ['/hw-sol/some-guide?_rsc=1a2b', '/hw/some-guide?_rsc=1a2b'],
    });
    await forgetInstructorPages(storage);
    expect(left()).toEqual({
      others: [`${ORIGIN}/hw`, `${ORIGIN}/blocks`],
      'pages-rsc': [`${ORIGIN}/hw/some-guide?_rsc=1a2b`],
    });
  });
});
