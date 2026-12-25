/**
 * @file move-to.ts
 * @description In-page jumps for the /hw pages, for controls that are not
 * plain hash links.
 */

/**
 * Scrolls to an element and moves keyboard focus there, as following a hash
 * link would. Scrolls smoothly unless the reader asked for reduced motion.
 *
 * @param id - Id of a focusable element (`tabIndex={-1}` is enough).
 */
export function moveTo(id: string): void {
  const target = document.getElementById(id);
  if (!target) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}
