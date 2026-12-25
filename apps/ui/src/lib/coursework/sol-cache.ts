/**
 * @file sol-cache.ts
 * @description Keeps the instructor-only /hw-sol pages out of Cache Storage,
 * where anyone using the same browser could read them after the session ends.
 * Used by the service worker.
 */

/** Whether a path belongs to the instructor-only pages. */
export function isInstructorPath(pathname: string): boolean {
  return pathname === '/hw-sol' || pathname.startsWith('/hw-sol/');
}

/**
 * Deletes every cached instructor page. A service worker without the /hw-sol
 * rule stores each page it serves, and it still controls the first visit after
 * an update, so the version that has the rule cleans up when it activates.
 *
 * @param storage - The Cache Storage to clean.
 */
export async function forgetInstructorPages(storage: CacheStorage): Promise<void> {
  for (const name of await storage.keys()) {
    const cache = await storage.open(name);
    for (const request of await cache.keys()) {
      if (isInstructorPath(new URL(request.url).pathname)) await cache.delete(request);
    }
  }
}
