'use client';

/**
 * @file sign-in-form.tsx
 * @description The instructor password form for /hw-sol.
 */
import { useActionState } from 'react';
import { LockKeyhole } from 'lucide-react';

import { signIn, type SignInState } from './actions';

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, {});
  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-border bg-card p-6">
      <div className="flex items-center gap-2">
        <LockKeyhole className="size-5 text-primary" aria-hidden />
        <h1 className="text-lg font-semibold text-foreground">Instructor access</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        This area holds instructor materials for the coursework at /hw. Enter the instructor password.
      </p>
      <input type="hidden" name="next" value={next} />
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium text-foreground">Password</span>
        <input
          type="password"
          name="password"
          required
          autoComplete="current-password"
          className="rounded-md border border-border bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      </label>
      {state.error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {pending ? 'Checking…' : 'Sign in'}
      </button>
    </form>
  );
}
