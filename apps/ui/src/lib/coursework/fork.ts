/**
 * @file fork.ts
 * @description The deliverable shared by assignments whose work has no other
 * repository to hand in.
 */
import type { CourseworkDeliverable } from './types';

/** Branch the setup commands create in a student's fork. */
export const FORK_BRANCH = 'coursework';

export const FORK_DELIVERABLE: CourseworkDeliverable = {
  title: 'Your fork',
  detail: `The link to the branch \`${FORK_BRANCH}\` of your fork, with your files from this assignment. A fork is public: leave out personal data and real passwords.`,
  evidence: 'repo',
};
