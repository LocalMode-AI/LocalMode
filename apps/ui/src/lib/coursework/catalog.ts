/**
 * @file catalog.ts
 * @description The coursework catalog: tracks plus every assignment, in display
 * order. The /hw pages, the sitemap and llms.txt all read from here.
 */
import type { CourseworkItem, CourseworkKind, CourseworkLevel, CourseworkTrack, TrackId } from './types';
import { AI_ENGINEERING_ITEMS } from './tracks/ai-engineering';
import { AI_SECURITY_ITEMS } from './tracks/ai-security';
import { NETWORKING_ITEMS } from './tracks/networking';
import { PROJECT_STUDIO_ITEMS } from './tracks/project-studio';
import { SECURITY_FOUNDATIONS_ITEMS } from './tracks/security-foundations';

/** The git tag students work with: source links and local copies use it, so later releases never change an assignment. */
export const COURSEWORK_RELEASE = 'coursework-2026';

/** Every track, in display order. */
export const TRACKS: CourseworkTrack[] = [
  {
    id: 'ai-engineering',
    title: 'AI Application Engineering',
    tagline: 'Build AI features that run in the browser, and measure how well they work.',
    description:
      'Search by meaning, answer questions from your own documents, and store it all on the device. You write code with the LocalMode packages and test every choice on your own machine.',
    topics: ['Embeddings', 'Vector search', 'HNSW', 'RAG', 'Storage adapters', 'React hooks', 'Testing'],
  },
  {
    id: 'ai-security',
    title: 'Applied AI Security',
    tagline: 'Attack and defend AI systems that run on your own device.',
    description:
      'Trick an assistant with a poisoned document, test whether an AI agent really asks before it acts, and find out how much personal data a redactor misses. You prove every finding on running software.',
    topics: ['Threat modeling', 'Prompt injection', 'Agent safety', 'Privacy', 'Cryptography review', 'Supply chain'],
  },
  {
    id: 'project-studio',
    title: 'Project Studio',
    tagline: 'Ship a feature, a block or a study in a real open-source AI project.',
    description:
      'Work the way professional teams do: propose, get reviewed, build, test and demo. You are graded on how you got there as much as on the result.',
    topics: ['Open source', 'Design review', 'Benchmarking', 'Accessibility', 'Offline apps', 'Technical writing'],
  },
  {
    id: 'networking',
    title: 'Networks & Traffic Analysis',
    tagline: 'Capture network traffic to see what an AI web app really sends.',
    description:
      'Use Wireshark and browser DevTools on a live AI web app. You follow a model download from DNS lookup to cache, and check a privacy claim with your own captures.',
    topics: ['Wireshark', 'HTTP', 'DNS', 'TLS', 'Caching', 'Range requests', 'Service workers'],
  },
  {
    id: 'security-foundations',
    title: 'Security Foundations',
    tagline: 'Learn the basics of security by taking apart a privacy-first AI app.',
    description:
      'Lock a vault and look at what is stored on disk, crack weak passphrases, and tamper with a log to see if anyone notices. No security background needed.',
    topics: ['CIA triad', 'Threat models', 'Passwords', 'Encryption', 'Hashing', 'Privacy', 'Permissions'],
  },
];

/** Every item, in display order (track order, then authoring order). */
export const ITEMS: CourseworkItem[] = [
  ...AI_ENGINEERING_ITEMS,
  ...AI_SECURITY_ITEMS,
  ...PROJECT_STUDIO_ITEMS,
  ...NETWORKING_ITEMS,
  ...SECURITY_FOUNDATIONS_ITEMS,
];

const BY_SLUG = new Map(ITEMS.map((item) => [item.slug, item]));

/** Looks up an item by slug. */
export function getItem(slug: string): CourseworkItem | undefined {
  return BY_SLUG.get(slug);
}

/** Looks up a track by id. */
export function getTrack(id: TrackId): CourseworkTrack {
  const track = TRACKS.find((t) => t.id === id);
  if (!track) throw new Error(`Unknown coursework track: ${id}`);
  return track;
}

/** Items of one track, in order. */
export function itemsOfTrack(id: TrackId): CourseworkItem[] {
  return ITEMS.filter((item) => item.track === id);
}

/** Display labels. */
export const KIND_LABEL: Record<CourseworkKind, string> = {
  homework: 'Homework',
  lab: 'Lab',
  quiz: 'Practice quiz',
  project: 'Project',
};

export const LEVEL_LABEL: Record<CourseworkLevel, string> = {
  intro: 'Intro',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

/** `[2, 4]` → `2-4 h`. */
export function formatHours([min, max]: [number, number]): string {
  return min === max ? `${min} h` : `${min}-${max} h`;
}
