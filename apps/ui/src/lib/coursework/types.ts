/**
 * @file types.ts
 * @description The coursework catalog's data model: tracks, assignments
 * (homeworks, labs, practice quizzes, projects), rubrics and quiz questions.
 * Pure data types; the catalog is rendered by the /hw pages.
 *
 * Rich text fields (`Rich`) accept a small, safe markup subset rendered by
 * `src/components/coursework/rich-text.tsx`: paragraphs separated by a blank
 * line, `- ` bullet lines, `1. ` numbered lines, inline `code`, **bold**,
 * *italic* and [links](href). No raw HTML.
 */

/** Rich text in the restricted markup described in the file header. */
export type Rich = string;

/** Track identifiers. */
export type TrackId =
  | 'ai-engineering'
  | 'ai-security'
  | 'project-studio'
  | 'networking'
  | 'security-foundations';

/** What kind of assignment an item is. */
export type CourseworkKind = 'homework' | 'lab' | 'quiz' | 'project';

/** Difficulty level. */
export type CourseworkLevel = 'intro' | 'intermediate' | 'advanced';

/** How students work on the item. */
export type TeamSize = 'individual' | 'pairs' | 'teams';

/** A coursework track: a themed sequence of assignments. */
export interface CourseworkTrack {
  id: TrackId;
  title: string;
  /** One sentence. */
  tagline: string;
  /** A short paragraph. */
  description: Rich;
  /** Topic keywords shown as chips. */
  topics: string[];
}

/** A fenced code/command snippet shown with a copy button. */
export interface CodeSnippet {
  /** Language hint for the label, e.g. `ts`, `bash`, `http`, `text`. */
  lang: string;
  /** Optional caption shown above the snippet. */
  caption?: string;
  content: string;
}

/** Optional reading for a task, shown collapsed: a hint, some background, a worked formula. */
export interface TaskExtra {
  /** What the reader gets by opening it, e.g. `Hint: where to look` or `How the hash chain works`. */
  title: string;
  body: Rich;
}

/** A technical word the assignment uses, explained in plain language. */
export interface CourseworkTerm {
  term: Rich;
  /** One plain sentence. */
  meaning: Rich;
}

/** One step of the assignment. */
export interface CourseworkTask {
  title: string;
  /** What to do and why, in two or three short sentences. */
  body: Rich;
  /** Concrete sub-steps the student ticks off (persisted locally). */
  checklist?: Rich[];
  code?: CodeSnippet[];
  /** A short note, shown as a callout (tips, safety notes). */
  note?: Rich;
  /** Hints and background most students can skip, shown collapsed. */
  extras?: TaskExtra[];
}

/** The kind of evidence a deliverable is. */
export type EvidenceKind =
  | 'capture'
  | 'file'
  | 'repo'
  | 'video'
  | 'writeup'
  | 'measurement'
  | 'oral';

/** Something the student hands in. */
export interface CourseworkDeliverable {
  title: string;
  detail: Rich;
  evidence: EvidenceKind;
}

/** One rubric row; the rows of an item sum to 100 points. */
export interface RubricCriterion {
  criterion: string;
  points: number;
  /** What full marks look like. */
  excellent: Rich;
}

/** A project milestone. */
export interface Milestone {
  title: string;
  /** Suggested timing, e.g. `Week 2`. */
  when: string;
  detail: Rich;
}

/** A practice quiz question with instant feedback. */
export interface QuizQuestion {
  id: string;
  prompt: Rich;
  /** Optional code shown under the prompt. */
  code?: CodeSnippet;
  choices: Rich[];
  /** Index of the correct choice, or indices for select-all questions. */
  answer: number | number[];
  /** Why the right answer is right, and why the tempting wrong ones are wrong. */
  explanation: Rich;
}

/** One coursework item (homework, lab, practice quiz or project). */
export interface CourseworkItem {
  /** URL slug: `/hw/<slug>`. Lowercase, hyphenated, unique across the catalog. */
  slug: string;
  track: TrackId;
  kind: CourseworkKind;
  level: CourseworkLevel;
  title: string;
  /** One or two sentences for the card. */
  summary: string;
  /** Estimated effort in hours, as `[min, max]`. */
  hours: [number, number];
  team: TeamSize;
  /** What the student learns, as outcomes ("Explain…", "Measure…"). */
  objectives: string[];
  prerequisites: string[];
  /** What the item uses from LocalMode. */
  uses: {
    /** npm package names, e.g. `@localmode/core`. */
    packages: string[];
    /** Live block routes, e.g. `/blocks/privacy/encrypted-vault`. */
    blocks: string[];
    /** Registry component items, e.g. `ui/security-privacy/passphrase-gate`. */
    components: string[];
    /** Repository paths relative to the repo root, e.g. `packages/core/src/security/audit-log.ts`. */
    repoPaths: string[];
  };
  /** The scenario that frames the work. */
  scenario: Rich;
  /** Words the student may not know yet. */
  terms?: CourseworkTerm[];
  /**
   * True when the expected results depend on how one release of LocalMode
   * behaves, so students must run the coursework release instead of the live site.
   */
  pinned?: boolean;
  /**
   * True when students explain what the live site does from its code: the source
   * links then open the current code instead of the coursework release.
   */
  liveSource?: boolean;
  /**
   * True when students run, change or test the LocalMode repository: they work
   * in their own fork and hand in a link to it. Leave it out where only the
   * live site or npm packages are used, and where the work must stay private.
   */
  fork?: boolean;
  tasks: CourseworkTask[];
  deliverables: CourseworkDeliverable[];
  /** Questions the student answers in a recorded or live defense. */
  defense: string[];
  rubric: RubricCriterion[];
  /** What AI-tool help is allowed for this item. */
  aiUse: Rich;
  /** Why pasting this assignment into a chatbot does not produce a passing submission. */
  evidenceNote: Rich;
  /** Optional extensions for strong students. */
  stretch?: string[];
  /** Projects only. */
  milestones?: Milestone[];
  /** Quizzes only. */
  questions?: QuizQuestion[];
}
