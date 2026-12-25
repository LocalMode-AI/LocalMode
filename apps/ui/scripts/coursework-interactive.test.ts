// @vitest-environment jsdom
/**
 * @file coursework-interactive.test.ts
 * @description The /hw client components rendered with React 19 in jsdom:
 * checklist ticks with and without working storage, the progress count, quiz
 * scoring and focus, and the catalog filters' keyboard use and URL state.
 */
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { click, mount, type Mounted } from './_equivalence-dom';
import { CatalogBrowser, TrackFilterLink, type CatalogCard } from '../src/components/coursework/catalog-browser';
import { ProgressMeter, QuizRunner, TaskChecklist } from '../src/components/coursework/interactive';
import type { QuizQuestion } from '../src/lib/coursework/types';

let view: Mounted;

const all = <T extends Element = HTMLElement>(selector: string) => [...view.container.querySelectorAll<T>(selector)];
const button = (name: string) => {
  const found = all('button').filter((b) => b.textContent?.trim() === name);
  if (found.length === 0) throw new Error(`no button "${name}"`);
  return found[0];
};
const press = (target: Element, key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });

/** Node's own (file-less, unusable) `localStorage` global hides jsdom's real one: put jsdom's back. */
const storage = (globalThis as unknown as { jsdom: { window: Window } }).jsdom.window.localStorage;
Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/hw');
  window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await view.unmount();
});

describe('checklist progress', () => {
  const sheet = (slug: string) =>
    createElement(
      'div',
      null,
      createElement(TaskChecklist, { slug, taskIndex: 0, items: ['Record `usage.tokens`', 'Second step'] }),
      createElement(ProgressMeter, { slug, steps: [2, 1] }),
    );

  it('saves a tick, counts it, and resets', async () => {
    view = await mount(sheet('saved'));
    expect(view.container.textContent).toContain('0 / 3 steps');
    await click(all('input')[1]);
    expect(all<HTMLInputElement>('input').map((i) => i.checked)).toEqual([false, true]);
    expect(view.container.textContent).toContain('1 / 3 steps');
    expect(window.localStorage.getItem('localmode-hw-progress:saved')).toBe('["t0.1"]');
    await click(button('Reset'));
    expect(view.container.textContent).toContain('0 / 3 steps');
  });

  it('still ticks when the browser refuses to store', async () => {
    vi.spyOn(Object.getPrototypeOf(storage) as Storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    view = await mount(sheet('refused'));
    await click(all('input')[0]);
    expect(all<HTMLInputElement>('input')[0].checked).toBe(true);
    expect(view.container.textContent).toContain('1 / 3 steps');
    await click(all('input')[0]);
    expect(view.container.textContent).toContain('0 / 3 steps');
  });

  it('does not count saved ticks for steps that no longer exist', async () => {
    window.localStorage.setItem('localmode-hw-progress:stale', '["t0.0","t0.7","t5.0"]');
    view = await mount(sheet('stale'));
    expect(view.container.textContent).toContain('1 / 3 steps');
  });

  it('renders inline code in a step instead of raw backticks', async () => {
    view = await mount(sheet('markup'));
    expect(all('label')[0].textContent).toBe('Record usage.tokens');
    expect(all('label code')[0].textContent).toBe('usage.tokens');
  });
});

describe('practice quiz', () => {
  const questions: QuizQuestion[] = [
    { id: 'one', prompt: 'Pick one', choices: ['`a()`', 'b', 'c'], answer: 0, explanation: 'Because a.' },
    { id: 'many', prompt: 'Pick two', choices: ['x', 'y', 'z'], answer: [0, 2], explanation: 'Because x and z.' },
  ];
  const score = () => all('p[role="status"]')[0].textContent;

  beforeEach(async () => {
    view = await mount(createElement(QuizRunner, { slug: 'quiz', questions }));
  });

  it('scores select-all questions only on the exact set', async () => {
    const [, many] = all('fieldset');
    const boxes = many.querySelectorAll('input');
    await click(boxes[0]);
    await click(many.querySelector('button')!);
    expect(many.textContent).toContain('Not quite.');
    expect(score()).toContain('0 correct of 1 checked');

    await click(button('Restart'));
    for (const i of [0, 1, 2, 1]) await click(all('fieldset')[1].querySelectorAll('input')[i]);
    await click(all('fieldset')[1].querySelector('button')!);
    expect(all('fieldset')[1].textContent).toContain('Correct.');
    expect(score()).toContain('1 correct of 1 checked');
  });

  it('moves focus to the feedback, and back to the quiz on a retry', async () => {
    for (const card of all('fieldset')) {
      await click(card.querySelector('input')!);
      const check = card.querySelector('button')!;
      check.focus();
      await click(check);
      expect(document.activeElement).toBe(card.querySelector('[role="status"]'));
    }
    expect(view.container.textContent).toContain('You scored 1 / 2 (50%).');
    expect(view.container.textContent).toContain('Re-read the explanations for the ones you missed');
    const again = button('Try again, shuffled');
    again.focus();
    await click(again);
    expect(document.activeElement).toBe(document.getElementById('quiz-quiz'));
    expect(score()).toContain('0 correct of 0 checked');
  });

  it('does not mention missed questions after a perfect score', async () => {
    for (const [card, answers] of [[0, [0]], [1, [0, 2]]] as const) {
      for (const i of answers) await click(all('fieldset')[card].querySelectorAll('input')[i]);
      await click(all('fieldset')[card].querySelector('button')!);
    }
    expect(view.container.textContent).toContain('You scored 2 / 2 (100%).');
    expect(view.container.textContent).not.toContain('the ones you missed');
  });

  it('names each question by its prompt and renders inline code in choices', () => {
    const [one] = all('fieldset');
    expect(document.getElementById(one.getAttribute('aria-describedby')!)?.textContent).toBe('Pick one');
    expect(one.querySelector('label')!.textContent).toBe('a()');
  });
});

describe('catalog filters', () => {
  const card = (slug: string, over: Partial<CatalogCard>): CatalogCard => ({
    slug,
    title: slug,
    summary: '',
    track: 'networking',
    trackTitle: 'Networks',
    kind: 'lab',
    kindLabel: 'Lab',
    level: 'intro',
    levelLabel: 'Intro',
    hours: '2 h',
    team: 'individual',
    haystack: slug,
    ...over,
  });
  const cards = [card('net-lab', {}), card('net-quiz', { kind: 'quiz' }), card('ai-lab', { track: 'ai-security' })];
  const tracks = [
    { id: 'networking' as const, title: 'Networks' },
    { id: 'ai-security' as const, title: 'AI security' },
  ];
  const shown = () => all('h3').map((h) => h.textContent);
  const group = (name: string) => view.container.querySelector(`[role="radiogroup"][aria-label="${name}"]`)!;
  const radio = (name: string, label: string) =>
    [...group(name).querySelectorAll<HTMLElement>('[role="radio"]')].find((r) => r.textContent === label)!;
  const browser = createElement(
    'section',
    { id: 'catalog', tabIndex: -1 },
    createElement(CatalogBrowser, { cards, tracks }),
    createElement(TrackFilterLink, { trackId: 'ai-security' } as Parameters<typeof TrackFilterLink>[0], 'Browse'),
  );

  it('opens a shared link with its filters, and never drops them or the hash from the URL', async () => {
    window.history.replaceState(null, '', '/hw?track=networking&kind=quiz#catalog');
    const replace = vi.spyOn(window.history, 'replaceState');
    view = await mount(browser);
    expect(shown()).toEqual(['net-quiz']);
    expect(replace).not.toHaveBeenCalled();
    await click(radio('Type', 'All'));
    expect(shown()).toEqual(['net-lab', 'net-quiz']);
    expect(window.location.search + window.location.hash).toBe('?track=networking#catalog');
  });

  it('is one tab stop per group, moved with the arrow keys', async () => {
    view = await mount(browser);
    const tabStops = () => [...group('Type').querySelectorAll('[tabindex="0"]')].map((r) => r.textContent);
    expect(tabStops()).toEqual(['All']);
    radio('Type', 'All').focus();
    await press(document.activeElement!, 'ArrowLeft');
    expect(document.activeElement).toBe(radio('Type', 'Projects'));
    expect(tabStops()).toEqual(['Projects']);
    expect(shown()).toEqual([]);
    await press(document.activeElement!, 'Home');
    await press(document.activeElement!, 'ArrowRight');
    await press(document.activeElement!, 'ArrowDown');
    expect(radio('Type', 'Labs').getAttribute('aria-checked')).toBe('true');
    expect(shown()).toEqual(['net-lab', 'ai-lab']);
    // Alt+Left is the browser's Back.
    await press(document.activeElement!, 'ArrowLeft', { altKey: true });
    expect(radio('Type', 'Labs').getAttribute('aria-checked')).toBe('true');
  });

  it('moves focus to the catalog when a track link filters it', async () => {
    view = await mount(browser);
    await click(all('a').find((a) => a.textContent === 'Browse')!);
    expect(shown()).toEqual(['ai-lab']);
    expect(document.activeElement).toBe(document.getElementById('catalog'));
  });
});
