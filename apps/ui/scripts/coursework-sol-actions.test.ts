/**
 * @file coursework-sol-actions.test.ts
 * @description The /hw-sol server code (sign-in and sign-out actions, both
 * pages, the guide loader) run unmodified over stand-ins for Next's request
 * APIs and GitHub (the layers below it): what a session cookie looks like,
 * where sign-in redirects, how many guesses one client gets, and that nothing
 * is even requested from the materials repository without a valid session.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => ({
  forwardedFor: '203.0.113.1' as string | null,
  session: undefined as string | undefined,
  setCookies: [] as { name: string; value: string; options: Record<string, unknown> }[],
}));

vi.mock('next/headers', () => ({
  headers: async () => new Headers(request.forwardedFor === null ? {} : { 'x-forwarded-for': request.forwardedFor }),
  cookies: async () => ({
    get: (name: string) => (name === 'hw_sol_session' && request.session ? { value: request.session } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      request.setCookies.push({ name, value, options });
    },
  }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error('NOT FOUND');
  },
}));

import { signIn, signOut } from '../src/app/hw-sol/actions';
import SolutionsIndexPage from '../src/app/hw-sol/page';
import SolutionPage from '../src/app/hw-sol/[slug]/page';
import { ITEMS } from '../src/lib/coursework/catalog';
import { SOL_COOKIE, createSessionToken, verifySessionToken } from '../src/lib/coursework/sol-session';
import { loadHandbook, loadSolution } from '../src/lib/coursework/sol-source';

const PASSWORD = 'unit-test-instructor-password';
const TOO_MANY = 'Too many attempts. Wait 15 minutes and try again.';
const WRONG = 'That password is not correct.';

function form(password: string, next?: string): FormData {
  const data = new FormData();
  data.set('password', password);
  if (next !== undefined) data.set('next', next);
  return data;
}

beforeEach(() => {
  request.setCookies.length = 0;
  request.session = undefined;
  vi.stubEnv('HW_SOL_PASSWORD', PASSWORD);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('signIn()', () => {
  it('starts a session whose cookie scripts and other sites cannot use', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    request.forwardedFor = '203.0.113.1';
    await expect(signIn({}, form(PASSWORD, '/hw-sol/some-guide'))).rejects.toThrow(/^REDIRECT \/hw-sol\/some-guide$/);
    expect(request.setCookies).toHaveLength(1);
    const [{ name, value, options }] = request.setCookies;
    expect(name).toBe(SOL_COOKIE);
    expect(await verifySessionToken(value, PASSWORD)).toBe(true);
    expect(options).toEqual({ httpOnly: true, secure: true, sameSite: 'strict', path: '/hw-sol', maxAge: 43_200 });
  });

  it('never redirects outside /hw-sol', async () => {
    request.forwardedFor = '203.0.113.2';
    for (const next of [
      'https://evil.example/hw-sol',
      '//evil.example',
      '/\\evil.example',
      '/hw-sol//evil.example',
      '/hw-sol/../hw',
      '/hw-sol/a\n//evil.example',
      '/hw-solutions',
      '/hw',
      '',
    ]) {
      await expect(signIn({}, form(PASSWORD, next)), next).rejects.toThrow(/^REDIRECT \/hw-sol$/);
    }
  });

  it('sets no cookie for a wrong password or an unconfigured deployment', async () => {
    request.forwardedFor = '203.0.113.3';
    expect(await signIn({}, form(`${PASSWORD}x`))).toEqual({ error: WRONG });
    vi.stubEnv('HW_SOL_PASSWORD', 'short');
    expect((await signIn({}, form('short'))).error).toContain('not configured');
    vi.stubEnv('HW_SOL_PASSWORD', '');
    expect((await signIn({}, form(''))).error).toContain('not configured');
    expect(request.setCookies).toEqual([]);
  });

  it('gives a burst of parallel guesses no more tries than sequential ones', async () => {
    request.forwardedFor = '203.0.113.4';
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => signIn({}, form(`guess-${i}`))));
    expect(results.filter((r) => r.error === WRONG)).toHaveLength(8);
    expect(results.filter((r) => r.error === TOO_MANY)).toHaveLength(22);
    // Locked out now, even with the right password.
    expect(await signIn({}, form(PASSWORD))).toEqual({ error: TOO_MANY });
    expect(request.setCookies).toEqual([]);
  });

  it('counts a client that forges earlier X-Forwarded-For entries as one client', async () => {
    const results = [];
    for (let i = 0; i < 9; i++) {
      request.forwardedFor = `198.51.100.${i}, 203.0.113.5`;
      results.push(signIn({}, form('guess')));
      await Promise.resolve();
    }
    const errors = (await Promise.all(results)).map((r) => r.error);
    expect(errors.filter((e) => e === TOO_MANY)).toHaveLength(1);
  });
});

describe('signOut()', () => {
  it('expires the cookie on the path it was set on', async () => {
    await expect(signOut()).rejects.toThrow(/^REDIRECT \/hw-sol$/);
    expect(request.setCookies).toHaveLength(1);
    expect(request.setCookies[0]).toMatchObject({ name: SOL_COOKIE, value: '', options: { path: '/hw-sol', maxAge: 0 } });
  });
});

describe('pages and guide loader', () => {
  const SECRET = 'GUIDE-BODY-ONLY-INSTRUCTORS-SEE';
  const github = vi.fn(async () => new Response(`<p>${SECRET}</p>`, { status: 200 }));
  const index = async () => renderToStaticMarkup(await SolutionsIndexPage({ searchParams: Promise.resolve({}) }));
  const guide = async (slug: string) =>
    renderToStaticMarkup(await SolutionPage({ params: Promise.resolve({ slug }) }));

  beforeEach(() => {
    github.mockClear();
    vi.stubGlobal('fetch', github);
    vi.stubEnv('HW_SOL_GITHUB_TOKEN', 'test-token');
    // Loaded guides are cached per URL: a ref of its own keeps each test cold.
    vi.stubEnv('HW_SOL_REF', `ref-${Math.random()}`);
  });

  it('shows the handbook and a guide to a valid session', async () => {
    request.session = await createSessionToken(PASSWORD);
    expect(await index()).toContain(SECRET);
    expect(await guide(ITEMS[0].slug)).toContain(SECRET);
    expect(github).toHaveBeenCalledTimes(2);
  });

  it('requests and renders nothing for a missing, forged, expired or foreign session', async () => {
    const valid = await createSessionToken(PASSWORD);
    const sessions = [
      undefined,
      `${Date.now() + 1e9}.${valid.split('.')[1]}`,
      await createSessionToken(PASSWORD, '', Date.now() - 24 * 60 * 60 * 1000),
      await createSessionToken('another-long-password'),
      await createSessionToken(''),
    ];
    for (const session of sessions) {
      request.session = session;
      const html = await index();
      expect(html).toContain('Instructor access');
      expect(html).not.toContain(SECRET);
      expect(html).not.toContain(ITEMS[0].title);
      await expect(guide(ITEMS[0].slug)).rejects.toThrow(
        `REDIRECT /hw-sol?next=${encodeURIComponent(`/hw-sol/${ITEMS[0].slug}`)}`,
      );
      await expect(guide('no-such-guide')).rejects.toThrow(/^REDIRECT \/hw-sol$/);
    }
    expect(github).not.toHaveBeenCalled();
  });

  it('accepts no session at all when no password is configured', async () => {
    vi.stubEnv('HW_SOL_PASSWORD', '');
    request.session = await createSessionToken('');
    expect(await index()).toContain('not configured');
    await expect(guide(ITEMS[0].slug)).rejects.toThrow('REDIRECT');
    expect(github).not.toHaveBeenCalled();
  });

  it('never builds a repository path from an unknown slug', async () => {
    expect(await loadSolution('../INSTRUCTORS')).toEqual({ ok: false, reason: 'unknown-slug' });
    expect(github).not.toHaveBeenCalled();
  });

  it('does not repeat a malformed repository token in its error', async () => {
    // Real fetch: the header is refused before anything is sent.
    vi.unstubAllGlobals();
    vi.stubEnv('HW_SOL_GITHUB_TOKEN', 'ghp_first\nsecond');
    const result = await loadHandbook();
    expect(result).toMatchObject({ ok: false, reason: 'upstream' });
    expect(JSON.stringify(result)).not.toMatch(/ghp_first|second/);
  });
});
