/**
 * @file coursework-catalog.test.ts
 * @description Integrity checks for the /hw coursework catalog: every slug is
 * unique and URL-safe, every rubric sums to 100, every referenced block route,
 * registry component, npm package and repository path really exists, every
 * quiz question has a valid answer, and no public text names a specific course
 * offering or reveals instructor-only material.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { COURSEWORK_RELEASE, ITEMS, TRACKS } from '../src/lib/coursework/catalog';
import { canonicalRoute, categoryRoute, routeServedCategories } from '../src/app/blocks/category-map';

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = join(here, '..');
const repoRoot = join(appRoot, '..', '..');

const registry = JSON.parse(readFileSync(join(appRoot, 'registry.json'), 'utf8')) as {
  items: { name: string }[];
};
const componentNames = new Set(registry.items.map((i) => i.name));

const packageNames = new Set(
  readdirSync(join(repoRoot, 'packages'))
    .filter((d) => existsSync(join(repoRoot, 'packages', d, 'package.json')))
    .map((d) => (JSON.parse(readFileSync(join(repoRoot, 'packages', d, 'package.json'), 'utf8')) as { name: string }).name),
);

/** Files students get when they clone: tracked by git, never a file that only exists on a maintainer's disk. */
const trackedPaths = new Set<string>();
for (const file of execFileSync('git', ['ls-files', '--cached'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n')) {
  for (let path = file; path && path !== '.'; path = dirname(path)) trackedPaths.add(path);
}

const blockRoutes = new Set<string>(['/blocks']);
for (const category of routeServedCategories()) {
  blockRoutes.add(categoryRoute(category.category));
  for (const block of category.blocks) blockRoutes.add(canonicalRoute(block.slug));
}

const itemRoutes = new Set(['/hw', ...ITEMS.map((item) => `/hw/${item.slug}`)]);

/** Every string anywhere inside a value. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

describe('coursework catalog', () => {
  it('links to LocalMode source at a fixed version, never at a moving branch', () => {
    const refs = strings(ITEMS).flatMap((text) =>
      [...text.matchAll(/github\.com\/LocalMode-AI\/LocalMode\/(?:blob|tree)\/([^/)\s]+)/g)].map((m) => m[1]),
    );
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(ref === COURSEWORK_RELEASE || /^[0-9a-f]{7,40}$/.test(ref), ref).toBe(true);
  });

  it('never links from an assignment tied to one release to the live blocks', () => {
    for (const item of ITEMS.filter((i) => i.pinned)) {
      const links = strings({ ...item, uses: null }).flatMap((text) => text.match(/\]\(\/blocks[^)]*\)/g) ?? []);
      expect(links, item.slug).toEqual([]);
    }
  });

  it('shows current code only for assignments that test the live site', () => {
    const live = ITEMS.filter((i) => i.liveSource);
    expect(live.length).toBeGreaterThan(0);
    for (const item of live) {
      expect(item.pinned ?? false, item.slug).toBe(false);
      expect(item.uses.blocks.length, item.slug).toBeGreaterThan(0);
    }
  });

  it('uses a fork wherever students work in the repository, except where findings must stay private', () => {
    const forks = ITEMS.filter((i) => i.fork);
    expect(ITEMS.filter((i) => i.pinned && !i.fork).map((i) => i.slug)).toEqual(['local-ai-security-assessment']);
    for (const item of forks) {
      expect(item.kind, item.slug).not.toBe('quiz');
      // The link to the fork is something the student hands in, or the item starts the fork others continue.
      const handedIn = item.deliverables.some((d) => /\bfork\b/i.test(`${d.title} ${d.detail}`));
      const inTasks = item.tasks.some((t) => /\bfork\b/i.test(t.body));
      expect(handedIn || inTasks, item.slug).toBe(true);
    }
  });

  it('has no comments in commands to paste: the default macOS shell passes them on as arguments', () => {
    const snippets = ITEMS.flatMap((i) => i.tasks.flatMap((t) => (t.code ?? []).map((c) => ({ slug: i.slug, ...c }))));
    const commands = snippets.filter((c) => c.lang === 'bash' && !c.content.startsWith('#!'));
    expect(commands.length).toBeGreaterThan(0);
    for (const { slug, content } of commands) expect(content, slug).not.toMatch(/(^|\s)#/m);
  });

  it('never makes a star part of the grade', () => {
    for (const item of ITEMS) {
      const graded = [...item.deliverables, ...item.rubric, ...item.tasks.flatMap((t) => t.checklist ?? [])];
      expect(strings(graded).filter((text) => /\bstar(red)?\b.*github|github.*\bstar/i.test(text)), item.slug).toEqual([]);
    }
  });

  it('has five tracks, each with items', () => {
    expect(TRACKS.map((t) => t.id)).toEqual([
      'ai-engineering',
      'ai-security',
      'project-studio',
      'networking',
      'security-foundations',
    ]);
    for (const track of TRACKS) {
      expect(ITEMS.filter((i) => i.track === track.id).length, track.id).toBeGreaterThan(0);
    }
  });

  it('uses unique, URL-safe slugs', () => {
    const slugs = ITEMS.map((i) => i.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  for (const item of ITEMS) {
    describe(item.slug, () => {
      it('has the required content', () => {
        expect(item.title.length).toBeGreaterThan(5);
        expect(item.summary.length).toBeGreaterThan(20);
        // Titles and summaries are shown as plain text on cards and in page metadata.
        expect(`${item.title} ${item.summary}`).not.toMatch(/[`*]|\]\(/);
        expect(item.objectives.length).toBeGreaterThanOrEqual(3);
        expect(item.hours[0]).toBeGreaterThan(0);
        expect(item.hours[1]).toBeGreaterThanOrEqual(item.hours[0]);
        expect(item.aiUse.length).toBeGreaterThan(20);
        expect(item.evidenceNote.length).toBeGreaterThan(20);
        if (item.kind !== 'quiz') {
          expect(item.tasks.length).toBeGreaterThanOrEqual(3);
          expect(item.deliverables.length).toBeGreaterThanOrEqual(2);
          expect(item.defense.length).toBeGreaterThanOrEqual(3);
        }
      });

      it('has a rubric that sums to 100', () => {
        if (item.kind === 'quiz') return;
        expect(item.rubric.reduce((sum, r) => sum + r.points, 0)).toBe(100);
        for (const row of item.rubric) expect(row.points).toBeGreaterThan(0);
      });

      it('has milestones when it is a project', () => {
        if (item.kind !== 'project') return;
        expect(item.milestones?.length ?? 0).toBeGreaterThanOrEqual(3);
      });

      it('has valid questions when it is a quiz', () => {
        if (item.kind !== 'quiz') {
          expect(item.questions).toBeUndefined();
          return;
        }
        const questions = item.questions ?? [];
        expect(questions.length).toBeGreaterThanOrEqual(10);
        expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length);
        for (const q of questions) {
          expect(q.choices.length, q.id).toBeGreaterThanOrEqual(3);
          expect(new Set(q.choices).size, q.id).toBe(q.choices.length);
          const answers = Array.isArray(q.answer) ? q.answer : [q.answer];
          expect(answers.length, q.id).toBeGreaterThan(0);
          expect(new Set(answers).size, q.id).toBe(answers.length);
          for (const a of answers) {
            expect(Number.isInteger(a), q.id).toBe(true);
            expect(a, q.id).toBeGreaterThanOrEqual(0);
            expect(a, q.id).toBeLessThan(q.choices.length);
          }
          expect(q.explanation.length, q.id).toBeGreaterThan(30);
        }
      });

      it('does not give quiz answers away by position or length', () => {
        const single = (item.questions ?? []).filter((q) => !Array.isArray(q.answer));
        if (!single.length) return;
        const longest = single.filter((q) => {
          const lengths = q.choices.map((c) => c.length);
          return lengths[q.answer as number] === Math.max(...lengths);
        });
        expect(longest.length / single.length, 'share of questions whose longest choice is correct').toBeLessThanOrEqual(0.5);
        const positions = [0, 1, 2, 3].map((p) => single.filter((q) => q.answer === p).length);
        expect(Math.max(...positions) / single.length, 'share of correct answers in one position').toBeLessThanOrEqual(0.5);
      });

      it('references only real blocks, components, packages and paths', () => {
        for (const route of item.uses.blocks) expect(blockRoutes.has(route), route).toBe(true);
        for (const name of item.uses.components) {
          expect(componentNames.has(name), name).toBe(true);
          // The item page links each component to its docs page.
          const docs = join(appRoot, 'content', 'docs', `${name.replace(/^ui\//, '')}.mdx`);
          expect(existsSync(docs), docs).toBe(true);
        }
        for (const name of item.uses.packages) expect(packageNames.has(name), name).toBe(true);
        for (const path of item.uses.repoPaths) expect(trackedPaths.has(path.replace(/\/$/, '')), path).toBe(true);
      });

      it('links only to real internal routes', () => {
        const links = strings(item).flatMap((s) => [...s.matchAll(/\]\((\/[^)\s#?]*)/g)].map((m) => m[1]));
        for (const href of links) {
          const ok = blockRoutes.has(href) || href.startsWith('/docs') || itemRoutes.has(href) || href.startsWith('/bench') || href === '/capabilities' || href === '/';
          expect(ok, href).toBe(true);
        }
      });
    });
  }

  it('never names a course offering or leaks instructor-only material', () => {
    const forbidden = [
      /\bfall\s+20\d\d\b/i,
      /\bspring\s+20\d\d\b/i,
      /\bsemester\s+20\d\d\b/i,
      /introduction to (computer networks|cybersecurity)/i,
      /\b(under)?graduate[- ]level\b/i,
      /\b(CS|CSE|CSC|CIS|COMP|ECE|EE|INFO|CYB|CYBR|NETW?|ITSC?)\s?-?\d{3,4}\b/, // course codes such as CS 101
      /\bpaper\b/i,
      /\bhw-sol\b/i,
      /solution guide/i,
      /answer key/i,
      /\b(CLAUDE|AGENTS)\.md\b/, // git-ignored: students who clone the repository do not have them
    ];
    const text = [...strings(TRACKS), ...strings(ITEMS)];
    for (const s of text) {
      for (const pattern of forbidden) expect(pattern.test(s), `${pattern} in: ${s.slice(0, 120)}`).toBe(false);
    }
  });

  it('has no link to the instructor area in any public page source', () => {
    const roots = ['src/app/hw', 'src/components', 'src/app/llms.txt', 'src/app/sitemap.ts', 'src/lib/layout.shared.tsx'];
    const files = roots.flatMap((root) => {
      const path = join(appRoot, root);
      if (path.endsWith('.ts') || path.endsWith('.tsx')) return [path];
      return readdirSync(path, { recursive: true, encoding: 'utf8' })
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => join(path, f));
    });
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) expect(readFileSync(file, 'utf8').includes('hw-sol'), file).toBe(false);
  });
});
