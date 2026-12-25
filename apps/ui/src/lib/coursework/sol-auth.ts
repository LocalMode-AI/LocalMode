/**
 * @file sol-auth.ts
 * @description Request-time helpers for the instructor-only /hw-sol pages:
 * reads the instructor password from the environment and checks the session
 * cookie. Server code only.
 */
import { cookies } from 'next/headers';

import { SOL_COOKIE, verifySessionToken } from './sol-session';

/** The configured instructor password, or empty when not configured. */
export function solPassword(): string {
  return process.env.HW_SOL_PASSWORD ?? '';
}

/** The optional extra session-signing secret. */
export function solSecret(): string {
  return process.env.HW_SOL_SESSION_SECRET ?? '';
}

/** Whether an instructor password is configured (at least 12 characters). */
export function isSolConfigured(): boolean {
  return solPassword().length >= 12;
}

/** Whether the current request carries a valid instructor session. */
export async function isInstructor(): Promise<boolean> {
  if (!isSolConfigured()) return false;
  const token = (await cookies()).get(SOL_COOKIE)?.value;
  return verifySessionToken(token, solPassword(), solSecret());
}
