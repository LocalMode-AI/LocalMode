/**
 * @file coursework.spec.ts
 * @description End-to-end checks for the coursework catalog (/hw) and the
 * instructor-only materials (/hw-sol), against the real production server.
 *
 * Public pages: the catalog lists every item and filters in place, checklist
 * progress survives a reload (localStorage), and the practice-quiz runner marks
 * right and wrong answers with the catalog's own answers.
 *
 * Instructor pages: signed out, every /hw-sol URL serves only the password form
 * (never guide text, also for RSC requests and forged cookies) with noindex +
 * no-store headers; a wrong password is
 * refused; the right one sets an HttpOnly, SameSite=Strict cookie scoped to
 * /hw-sol, after which the index lists every item; signing out ends access.
 * Rendering a guide needs HW_SOL_GITHUB_TOKEN (a read-only token for the private
 * materials repository) in the environment of both the server and this run; that
 * test fails with a clear message when the token is missing.
 *
 * Console errors are collected on every page and must be empty. The only
 * allowlisted noise is the Vercel Analytics / Speed Insights scripts, which a
 * local `next start` does not serve (`/_vercel/*` 404s): on Vercel they exist.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import { E2E_HW_SOL_PASSWORD } from '../hw-sol-env';
import { COURSEWORK_RELEASE, ITEMS } from '../../src/lib/coursework/catalog';

const PASSWORD = process.env.HW_SOL_PASSWORD ?? E2E_HW_SOL_PASSWORD;

/** The distinct text colors inside the code blocks that `code` matches, as the browser paints them. */
const codeColors = (code: Locator) =>
  code.evaluateAll((blocks) => [
    ...new Set(
      blocks.flatMap((block) =>
        [...block.querySelectorAll('span')].filter((s) => s.childElementCount === 0 && s.textContent?.trim()).map((s) => getComputedStyle(s).color),
      ),
    ),
  ]);

/** The gray that both GitHub themes use for comments. */
const COMMENT = 'rgb(106, 115, 125)';

/** Code has several colors in each theme, and the dark theme reuses none of the light one's except for comments. */
async function expectThemedColors(page: Page, code: Locator) {
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  const light = await codeColors(code);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/dark/);
  const dark = await codeColors(code);
  expect(light.length, `light: ${light}`).toBeGreaterThanOrEqual(3);
  expect(dark.length, `dark: ${dark}`).toBeGreaterThanOrEqual(3);
  expect(dark.filter((color) => color !== COMMENT && light.includes(color))).toEqual([]);
}

function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const url = msg.location().url ?? '';
    // Vercel-only scripts: absent from a local `next start` (404), present on Vercel.
    if (url.includes('/_vercel/') || /\/_vercel\/(insights|speed-insights)\//.test(msg.text())) return;
    errors.push(`${msg.text()} @ ${url}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/** Catalog text as the reader sees it: code spans, bold, italic and links without their markup. */
function plain(text: string): string {
  return text.replace(
    /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\([^)\s]+\)/g,
    (_, code, bold, italic, link) => code ?? bold ?? italic ?? link,
  );
}

test.describe('coursework catalog (/hw)', () => {
  test('lists every item and filters by type in place', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.goto('/hw');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const status = page.getByRole('status').filter({ hasText: 'assignments' });
    await expect(status).toContainText(`Showing ${ITEMS.length} of ${ITEMS.length}`);

    const quizzes = ITEMS.filter((i) => i.kind === 'quiz').length;
    await page.getByRole('radiogroup', { name: 'Type' }).getByRole('radio', { name: 'Practice quizzes' }).click();
    await expect(status).toContainText(`Showing ${quizzes} of ${ITEMS.length}`);
    await expect(page).toHaveURL(/kind=quiz/);

    await page.getByRole('searchbox', { name: 'Search assignments' }).fill('zzzz-no-such-assignment');
    await expect(page.getByText('No assignment matches these filters.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(status).toContainText(`Showing ${ITEMS.length} of ${ITEMS.length}`);
    expect(errors).toEqual([]);
  });

  test('a shared filter link opens filtered, and the arrow keys change the filter', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    const labs = ITEMS.filter((i) => i.kind === 'lab').length;
    const homeworks = ITEMS.filter((i) => i.kind === 'homework').length;
    await page.goto('/hw?kind=lab#catalog');
    const status = page.getByRole('status').filter({ hasText: 'assignments' });
    await expect(status).toContainText(`Showing ${labs} of ${ITEMS.length}`);
    await expect(page).toHaveURL(/\/hw\?kind=lab#catalog$/);

    await page.getByRole('radio', { name: 'Labs' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('radio', { name: 'Homework' })).toBeFocused();
    await expect(status).toContainText(`Showing ${homeworks} of ${ITEMS.length}`);
    await expect(page).toHaveURL(/\/hw\?kind=homework#catalog$/);
    expect(errors).toEqual([]);
  });

  test('every item page renders', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    for (const item of ITEMS) {
      const response = await page.goto(`/hw/${item.slug}`);
      expect(response?.status(), item.slug).toBe(200);
      await expect(page.getByRole('heading', { level: 1, name: item.title })).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test('an assignment tied to one release says how to run it and links to that release only', async ({ page }) => {
    const pinned = ITEMS.filter((i) => i.pinned);
    expect(pinned.length).toBeGreaterThan(0);
    const clone = `git clone --branch ${COURSEWORK_RELEASE} --depth 1 https://github.com/LocalMode-AI/LocalMode.git`;
    for (const item of ITEMS) {
      await page.goto(`/hw/${item.slug}`);
      const box = page.getByRole('region', { name: 'Use the coursework release' });
      await expect(box, item.slug).toHaveCount(item.pinned ? 1 : 0);
      for (const path of item.uses.repoPaths) {
        await expect(page.getByRole('link', { name: path, exact: true }).first(), item.slug).toHaveAttribute(
          'href',
          `https://github.com/LocalMode-AI/LocalMode/blob/${item.liveSource ? 'main' : COURSEWORK_RELEASE}/${path}`,
        );
      }
      if (!item.pinned) continue;
      const fetchesTag = item.tasks.findIndex((t) => t.code?.some((c) => c.content.includes(`tag ${COURSEWORK_RELEASE}`)));
      if (fetchesTag >= 0) {
        await expect(box.getByRole('link', { name: `Task ${fetchesTag + 1}` })).toHaveAttribute('href', `#task-${fetchesTag + 1}`);
        await expect(box).not.toContainText('git clone');
      } else if (item.fork) {
        await expect(box.getByRole('link', { name: 'Fork LocalMode' })).toHaveAttribute(
          'href',
          'https://github.com/LocalMode-AI/LocalMode/fork',
        );
        await expect(box).toContainText('git clone https://github.com/<you>/LocalMode.git');
        await expect(box).toContainText(`git switch -c coursework ${COURSEWORK_RELEASE}`);
        await expect(box).toContainText('git push -u origin coursework');
      } else {
        await expect(box).toContainText(clone);
      }
      await expect(box.getByRole('link', { name: 'localhost:3000/blocks' }), item.slug).toHaveCount(item.uses.blocks.length ? 1 : 0);
      for (const block of item.uses.blocks) {
        await expect(page.locator(`aside a[href="${block}"]`), item.slug).toHaveCount(0);
        await expect(page.locator(`aside a[href="http://localhost:3000${block}"]`), item.slug).toHaveCount(1);
      }
    }
  });

  test('every assignment ends with an optional star step whose tick is shared', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    for (const item of ITEMS) {
      await page.goto(`/hw/${item.slug}`);
      const step = page.getByRole('region', { name: 'Give LocalMode a star on GitHub' });
      await expect(step.getByText('Optional, not graded'), item.slug).toBeVisible();
      await expect(step.getByRole('link', { name: 'Star on GitHub' }), item.slug).toHaveAttribute(
        'href',
        'https://github.com/LocalMode-AI/LocalMode',
      );
    }
    const homework = ITEMS.find((i) => i.kind === 'homework')!;
    const steps = homework.tasks.reduce((sum, t) => sum + (t.checklist?.length ?? 0), 0);
    await page.goto(`/hw/${homework.slug}`);
    await page.getByRole('checkbox', { name: 'I gave it a star' }).check();
    await expect(page.getByText(`0 / ${steps} steps`)).toBeVisible();
    await page.goto(`/hw/${ITEMS.find((i) => i.kind === 'quiz')!.slug}`);
    await expect(page.getByRole('checkbox', { name: 'I gave it a star' })).toBeChecked();
    expect(errors).toEqual([]);
  });

  test('checklist progress survives a reload', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    const item = ITEMS.find((i) => i.kind !== 'quiz' && i.tasks.some((t) => t.checklist?.length));
    expect(item, 'an item with a checklist').toBeTruthy();
    const total = item!.tasks.reduce((sum, t) => sum + (t.checklist?.length ?? 0), 0);
    const firstLabel = plain(item!.tasks.find((t) => t.checklist?.length)!.checklist![0]);

    await page.goto(`/hw/${item!.slug}`);
    const box = page.getByRole('checkbox', { name: firstLabel }).first();
    await box.check();
    await expect(page.getByText(`1 / ${total} steps`)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('checkbox', { name: firstLabel }).first()).toBeChecked();
    await expect(page.getByText(`1 / ${total} steps`)).toBeVisible();
    const stored = await page.evaluate((slug) => localStorage.getItem(`localmode-hw-progress:${slug}`), item!.slug);
    expect(JSON.parse(stored ?? '[]')).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  test('practice quiz marks right and wrong answers', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    const quiz = ITEMS.find((i) => i.kind === 'quiz');
    expect(quiz, 'a practice quiz').toBeTruthy();
    const single = quiz!.questions!.filter((q) => !Array.isArray(q.answer));
    expect(single.length).toBeGreaterThanOrEqual(2);

    await page.goto(`/hw/${quiz!.slug}`);
    const cards = page.locator('fieldset');
    await expect(cards).toHaveCount(quiz!.questions!.length);
    await expect(page.getByRole('heading', { name: 'Before you start' })).toBeVisible();

    const [right, wrong] = single;
    // The runner starts in catalog order, so card N is question N.
    const rightCard = cards.nth(quiz!.questions!.indexOf(right));
    await rightCard.getByRole('radio', { name: plain(right.choices[right.answer as number]), exact: true }).check();
    await rightCard.getByRole('button', { name: 'Check answer' }).click();
    await expect(rightCard.getByRole('status')).toContainText('Correct.');
    await expect(rightCard.getByRole('status')).toBeFocused();

    const wrongIndex = wrong.answer === 0 ? 1 : 0;
    const wrongCard = cards.nth(quiz!.questions!.indexOf(wrong));
    await wrongCard.getByRole('radio', { name: plain(wrong.choices[wrongIndex]), exact: true }).check();
    await wrongCard.getByRole('button', { name: 'Check answer' }).click();
    await expect(wrongCard.getByRole('status')).toContainText('Not quite.');

    await expect(page.getByRole('status').filter({ hasText: 'correct of' })).toContainText('1 correct of 2 checked');
    expect(errors).toEqual([]);
  });

  test('code on assignment and quiz pages is colored in both themes, and copies unchanged', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    for (const slug of ['embedding-similarity-threshold', 'core-api-design-quiz']) {
      const item = ITEMS.find((i) => i.slug === slug)!;
      const snippets = [...item.tasks.flatMap((t) => t.code ?? []), ...(item.questions ?? []).flatMap((q) => q.code ?? [])];
      const script = snippets.find((s) => s.lang === 'ts' || s.lang === 'js')!;
      await page.goto(`/hw/${slug}`);
      const figure = page.getByRole('figure').filter({ hasText: script.content.split('\n')[0] }).first();
      await expectThemedColors(page, figure.locator('pre'));
      await figure.getByRole('button', { name: 'Copy code' }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(script.content);
    }
  });

  test('no page scrolls sideways on a phone', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const tooWide: string[] = [];
    for (const path of ['/hw', ...ITEMS.map((i) => `/hw/${i.slug}`)]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const extra = await page.evaluate(() => {
        document.querySelectorAll('details').forEach((d) => (d.open = true));
        return document.documentElement.scrollWidth - window.innerWidth;
      });
      if (extra > 0) tooWide.push(`${path} +${extra}px`);
    }
    expect(tooWide).toEqual([]);
  });

  test('robots and sitemap: /hw indexed, /hw-sol never', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Disallow: /hw-sol');
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('/hw</loc>');
    for (const item of ITEMS) expect(sitemap).toContain(`/hw/${item.slug}</loc>`);
    expect(sitemap).not.toContain('/hw-sol');
  });
});

test.describe('instructor materials (/hw-sol)', () => {
  test('signed out: only the password form, with noindex and no-store', async ({ page, request }) => {
    // Text only a signed-in instructor's page contains, guide or no guide.
    const instructorOnly = /Genuine or not|Common mistakes|Defense answers|Change it next time|Instructor handbook|Open the student page|hw-sol-prose/;
    const forged = { Cookie: `hw_sol_session=${Date.now() + 3_600_000}.${'A'.repeat(43)}` };
    const variants: Record<string, string>[] = [
      {},
      forged,
      { RSC: '1' },
      { RSC: '1', 'Next-Router-Prefetch': '1' },
      { ...forged, RSC: '1' },
    ];

    const index = await request.get('/hw-sol', { maxRedirects: 0 });
    expect(index.status()).toBe(200);
    expect(await index.text()).toContain('Instructor access');
    expect(index.headers()['x-robots-tag']).toContain('noindex');
    expect(index.headers()['cache-control']).toContain('no-store');

    for (const item of ITEMS) {
      const response = await request.get(`/hw-sol/${item.slug}`, { maxRedirects: 0 });
      expect(response.status(), item.slug).toBe(307);
      expect(response.headers().location, item.slug).toBe(`/hw-sol?next=${encodeURIComponent(`/hw-sol/${item.slug}`)}`);
      expect(response.headers()['x-robots-tag'], item.slug).toContain('noindex');
      expect(response.headers()['cache-control'], item.slug).toContain('no-store');
      expect(await response.text(), item.slug).not.toMatch(instructorOnly);
    }
    for (const path of ['/hw-sol', `/hw-sol/${ITEMS[0].slug}`]) {
      for (const headers of variants) {
        const response = await request.get(path, { headers });
        const where = `${path} ${Object.keys(headers).join('+')}`;
        expect(response.status(), where).toBe(200);
        expect(await response.text(), where).not.toMatch(instructorOnly);
      }
    }

    await page.goto(`/hw-sol/${ITEMS[0].slug}`);
    await expect(page).toHaveURL(/\/hw-sol\?next=/);
    await expect(page.getByRole('heading', { name: 'Instructor access' })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('wrong password is refused; right password opens the materials; sign out ends access', async ({ page, context }) => {
    const errors = collectConsoleErrors(page);
    await page.goto('/hw-sol');
    await page.getByLabel('Password').fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'not correct' })).toHaveText('That password is not correct.');
    expect((await context.cookies()).some((c) => c.name === 'hw_sol_session')).toBe(false);

    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Instructor materials' })).toBeVisible();
    for (const item of ITEMS) {
      await expect(page.getByRole('link', { name: item.title, exact: true })).toHaveAttribute('href', `/hw-sol/${item.slug}`);
    }

    const cookie = (await context.cookies()).find((c) => c.name === 'hw_sol_session');
    expect(cookie, 'session cookie').toBeTruthy();
    expect(cookie!.httpOnly).toBe(true);
    expect(cookie!.sameSite).toBe('Strict');
    expect(cookie!.path).toBe('/hw-sol');
    expect(await page.evaluate(() => document.cookie)).not.toContain('hw_sol_session');

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Instructor access' })).toBeVisible();
    await page.goto(`/hw-sol/${ITEMS[0].slug}`);
    await expect(page).toHaveURL(/\/hw-sol\?next=/);
    expect(errors).toEqual([]);
  });

  test('sign-in never leaves the site, and no instructor page lands in Cache Storage', async ({ page }) => {
    await page.goto(`/hw-sol?next=${encodeURIComponent('//example.com/hw-sol')}`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Instructor materials' })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/hw-sol');

    // Load the page again through the active service worker, next to a public
    // page that it does cache (so an empty result cannot come from a dead cache).
    await page.evaluate(async () => void (await navigator.serviceWorker.ready));
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Instructor materials' })).toBeVisible();
    await page.goto('/hw');
    const cachedPaths = () =>
      page.evaluate(async () => {
        const requests = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()));
        return requests.flat().map((r) => new URL(r.url).pathname);
      });
    await expect.poll(cachedPaths).toContain('/hw');
    expect((await cachedPaths()).filter((path) => path.startsWith('/hw-sol'))).toEqual([]);
  });

  test('extra questions stand apart, one line per choice, and guide code is colored', async ({ page }) => {
    await page.goto(`/hw-sol?next=${encodeURIComponent('/hw-sol/monorepo-conventions-quiz')}`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    const guide = page.getByRole('article').first();
    const questions = guide.getByRole('heading', { level: 3, name: /^Question \d+$/ });
    await expect(questions).toHaveCount(12);
    expect(await guide.getByRole('listitem').filter({ hasText: /^A\. / }).count()).toBe(12);
    await expect(guide.getByText(/A\. .* B\. /)).toHaveCount(0);
    expect(await questions.nth(1).evaluate((h) => getComputedStyle(h.parentElement!).borderTopWidth)).toBe('1px');
    await expectThemedColors(page, guide.locator('pre'));
  });

  test('a signed-in instructor reads a guide from the private repository', async ({ page }) => {
    expect(
      process.env.HW_SOL_GITHUB_TOKEN,
      'Set HW_SOL_GITHUB_TOKEN (read-only token for the private materials repository) to run this test.',
    ).toBeTruthy();
    const errors = collectConsoleErrors(page);
    const item = ITEMS.find((i) => i.slug === 'zero-egress-audit')!;
    await page.goto(`/hw-sol?next=${encodeURIComponent(`/hw-sol/${item.slug}`)}`);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(new RegExp(`/hw-sol/${item.slug}$`));
    await expect(page.getByRole('heading', { level: 1, name: `Solution guide: ${item.title}` })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Grading', exact: true })).toBeVisible();
    const sections = page.getByRole('navigation', { name: 'On this page' });
    await sections.getByRole('link', { name: 'Grading', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Grading', exact: true })).toBeInViewport();
    expect(errors).toEqual([]);
  });
});
