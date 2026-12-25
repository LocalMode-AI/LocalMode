/**
 * @file coursework-readability.test.ts
 * @description Keeps the /hw assignments short enough to read: word limits for
 * every text field, limits on list lengths, and an average sentence length for
 * the running text. Assignments are demanding because of the work they ask
 * for, not because of the text.
 */
import { describe, expect, it } from 'vitest';

import { ITEMS, TRACKS } from '../src/lib/coursework/catalog';

/** Words a reader sees: link targets and markup characters do not count. */
function words(text: string): number {
  return text
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/[*`[\]]/g, '')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Average words per sentence; every list line counts as a sentence. */
function averageSentence(text: string): number {
  const sentences = text
    .replace(/`[^`]*`/g, 'code')
    .split(/\n+|(?<=[.!?:;])\s+/)
    .filter((s) => words(s) > 0);
  return sentences.reduce((sum, s) => sum + words(s), 0) / sentences.length;
}

const MAX = {
  title: 12,
  summary: 32,
  scenario: 90,
  objective: 18,
  prerequisite: 20,
  termMeaning: 25,
  taskTitle: 10,
  taskBody: 75,
  checklistItem: 16,
  note: 40,
  extra: 120,
  deliverable: 35,
  defenseQuestion: 32,
  rubricFullMarks: 32,
  milestone: 45,
  aiUse: 55,
  evidenceNote: 55,
  stretch: 30,
  quizPrompt: 60,
  quizChoice: 28,
  quizExplanation: 65,
} as const;

function expectWithin(field: keyof typeof MAX, text: string, where: string) {
  expect(words(text), `${where}: ${field} has too many words: "${text.slice(0, 80)}…"`).toBeLessThanOrEqual(MAX[field]);
}

describe('coursework readability', () => {
  it('describes each track briefly', () => {
    for (const track of TRACKS) {
      expect(words(track.tagline), track.id).toBeLessThanOrEqual(20);
      expect(words(track.description), track.id).toBeLessThanOrEqual(50);
    }
  });

  for (const item of ITEMS) {
    describe(item.slug, () => {
      it('keeps every text field within its word limit', () => {
        const at = item.slug;
        expectWithin('title', item.title, at);
        expectWithin('summary', item.summary, at);
        expectWithin('scenario', item.scenario, at);
        expectWithin('aiUse', item.aiUse, at);
        expectWithin('evidenceNote', item.evidenceNote, at);
        for (const o of item.objectives) expectWithin('objective', o, at);
        for (const p of item.prerequisites) expectWithin('prerequisite', p, at);
        for (const t of item.terms ?? []) expectWithin('termMeaning', t.meaning, `${at} > ${t.term}`);
        item.tasks.forEach((task, i) => {
          const where = `${at} > task ${i + 1}`;
          expectWithin('taskTitle', task.title, where);
          expectWithin('taskBody', task.body, where);
          if (task.note) expectWithin('note', task.note, where);
          for (const c of task.checklist ?? []) expectWithin('checklistItem', c, where);
          for (const e of task.extras ?? []) expectWithin('extra', e.body, where);
        });
        for (const d of item.deliverables) expectWithin('deliverable', d.detail, `${at} > ${d.title}`);
        for (const q of item.defense) expectWithin('defenseQuestion', q, at);
        for (const r of item.rubric) expectWithin('rubricFullMarks', r.excellent, `${at} > ${r.criterion}`);
        for (const m of item.milestones ?? []) expectWithin('milestone', m.detail, `${at} > ${m.title}`);
        for (const s of item.stretch ?? []) expectWithin('stretch', s, at);
        for (const q of item.questions ?? []) {
          expectWithin('quizPrompt', q.prompt, `${at} > ${q.id}`);
          for (const c of q.choices) expectWithin('quizChoice', c, `${at} > ${q.id}`);
          expectWithin('quizExplanation', q.explanation, `${at} > ${q.id}`);
        }
      });

      it('keeps lists short enough to scan', () => {
        expect(item.objectives.length, 'objectives').toBeLessThanOrEqual(4);
        expect(item.prerequisites.length, 'prerequisites').toBeLessThanOrEqual(4);
        expect(item.terms?.length ?? 0, 'terms').toBeLessThanOrEqual(6);
        expect(item.tasks.length, 'tasks').toBeLessThanOrEqual(6);
        for (const task of item.tasks) {
          expect(task.checklist?.length ?? 0, `${task.title}: checklist`).toBeLessThanOrEqual(5);
          expect(task.extras?.length ?? 0, `${task.title}: extras`).toBeLessThanOrEqual(2);
        }
        expect(item.deliverables.length, 'deliverables').toBeLessThanOrEqual(5);
        expect(item.defense.length, 'defense').toBeLessThanOrEqual(5);
        expect(item.rubric.length, 'rubric').toBeLessThanOrEqual(6);
        expect(item.stretch?.length ?? 0, 'stretch').toBeLessThanOrEqual(3);
        expect(item.uses.repoPaths.length, 'source files').toBeLessThanOrEqual(6);
      });

      it('uses short sentences', () => {
        const running = [item.summary, item.scenario, ...item.tasks.flatMap((t) => [t.body, t.note ?? ''])]
          .filter(Boolean)
          .join('\n');
        expect(averageSentence(running)).toBeLessThanOrEqual(18);
      });
    });
  }
});
