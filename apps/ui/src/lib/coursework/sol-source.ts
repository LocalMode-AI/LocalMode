/**
 * @file sol-source.ts
 * @description Server-only loader for instructor solution guides. The guides
 * are kept out of the public repository: they live as Markdown in a private
 * GitHub repository and are fetched at request time through the GitHub
 * contents API, which returns GitHub's sanitized HTML rendering.
 *
 * Env:
 *  - `HW_SOL_GITHUB_TOKEN` — a read-only token for the private repository.
 *  - `HW_SOL_REPO`         — `owner/name`, default `LocalMode-AI/LocalMode-Coursework-Solutions`.
 *  - `HW_SOL_REF`          — branch or tag, default `main`.
 *
 * Only slugs from the public catalog are ever requested, so no request path is
 * built from unchecked input. Responses are cached in memory for five minutes
 * and never in Next's data cache or a CDN. Import from server code only: the
 * module reads secrets from the environment.
 */
import { getItem } from './catalog';

const DEFAULT_REPO = 'LocalMode-AI/LocalMode-Coursework-Solutions';
const CACHE_TTL_MS = 5 * 60 * 1000;

/** Outcome of loading one guide. */
export type SolutionResult =
  | { ok: true; html: string }
  | { ok: false; reason: 'not-configured' | 'not-found' | 'unknown-slug' | 'upstream'; detail?: string };

const cache = new Map<string, { at: number; result: SolutionResult }>();

/** Whether the private-repository token is configured. */
export function isSolutionSourceConfigured(): boolean {
  return Boolean(process.env.HW_SOL_GITHUB_TOKEN);
}

async function fetchRendered(path: string): Promise<SolutionResult> {
  const token = process.env.HW_SOL_GITHUB_TOKEN;
  if (!token) return { ok: false, reason: 'not-configured' };
  const repo = process.env.HW_SOL_REPO || DEFAULT_REPO;
  const ref = process.env.HW_SOL_REF || 'main';
  const url = `https://api.github.com/repos/${repo}/contents/${path}?ref=${encodeURIComponent(ref)}`;

  const cached = cache.get(url);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.result;

  let result: SolutionResult;
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github.html+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'localmode-coursework',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) result = { ok: false, reason: 'not-found' };
    else if (!res.ok) result = { ok: false, reason: 'upstream', detail: `GitHub answered ${res.status}` };
    else result = { ok: true, html: await res.text() };
  } catch (error) {
    // The message is not shown: for a malformed token it quotes the token itself.
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    result = { ok: false, reason: 'upstream', detail: timedOut ? 'timed out' : 'request failed' };
  }
  if (result.ok || result.reason === 'not-found') cache.set(url, { at: Date.now(), result });
  return result;
}

/**
 * Loads the rendered solution guide for one catalog item.
 *
 * @param slug - A catalog slug.
 * @returns The sanitized HTML, or why it is unavailable.
 */
export async function loadSolution(slug: string): Promise<SolutionResult> {
  const item = getItem(slug);
  if (!item) return { ok: false, reason: 'unknown-slug' };
  return fetchRendered(`solutions/${item.track}/${item.slug}.md`);
}

/**
 * Loads the instructor handbook (the private repository's `INSTRUCTORS.md`).
 *
 * @returns The sanitized HTML, or why it is unavailable.
 */
export async function loadHandbook(): Promise<SolutionResult> {
  return fetchRendered('INSTRUCTORS.md');
}
