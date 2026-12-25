'use server';

/**
 * @file actions.ts
 * @description Server actions for the instructor-only /hw-sol pages: sign in
 * with the shared instructor password, and sign out.
 */
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { isSolConfigured, solPassword, solSecret } from '@/lib/coursework/sol-auth';
import {
  SOL_COOKIE,
  SOL_SESSION_TTL_MS,
  clientKey,
  constantTimeEqual,
  createAttemptLimiter,
  createSessionToken,
} from '@/lib/coursework/sol-session';

/** State returned to the sign-in form. */
export interface SignInState {
  error?: string;
}

const limiter = createAttemptLimiter();

function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === 'string' ? value : '';
  return /^\/hw-sol(\/[a-z0-9-]+)?$/.test(next) ? next : '/hw-sol';
}

/**
 * Checks the instructor password and starts a session.
 *
 * @param _prev - Previous form state.
 * @param formData - The submitted form (`password`, optional `next`).
 * @returns An error state; on success it redirects instead.
 */
export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  if (!isSolConfigured()) {
    return { error: 'Instructor access is not configured on this deployment.' };
  }
  const client = clientKey((await headers()).get('x-forwarded-for'));
  if (!limiter.allowed(client)) {
    return { error: 'Too many attempts. Wait 15 minutes and try again.' };
  }
  // Counted before the check, so a burst of parallel guesses cannot all pass
  // the limiter while none has failed yet. A correct password clears the count.
  limiter.fail(client);

  const password = formData.get('password');
  const ok = typeof password === 'string' && (await constantTimeEqual(password, solPassword()));
  if (!ok) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    return { error: 'That password is not correct.' };
  }

  limiter.reset(client);
  (await cookies()).set(SOL_COOKIE, await createSessionToken(solPassword(), solSecret()), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/hw-sol',
    maxAge: Math.floor(SOL_SESSION_TTL_MS / 1000),
  });
  redirect(safeNext(formData.get('next')));
}

/** Ends the instructor session. */
export async function signOut(): Promise<void> {
  (await cookies()).set(SOL_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/hw-sol',
    maxAge: 0,
  });
  redirect('/hw-sol');
}
