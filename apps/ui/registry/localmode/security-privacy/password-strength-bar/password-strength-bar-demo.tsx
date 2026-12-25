'use client';

import { useState } from 'react';
import { PasswordStrengthBar, estimatePasswordStrength } from './password-strength-bar';

/**
 * Demo for the PasswordStrengthBar component, used by the docs live preview.
 *
 * The score comes from the estimator that ships with the component; an app can
 * pass the result of any other estimator instead.
 */
export default function PasswordStrengthBarDemo() {
  // Seed with a sample password so the preview lands on a populated state
  // (colored fill + label) instead of an empty bar. This is mock UI state —
  // no model fetch — the user can clear/retype to see other strengths.
  const [password, setPassword] = useState('Tr0ub4dour&3');

  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Type a password…"
        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
      <PasswordStrengthBar {...estimatePasswordStrength(password)} />
    </div>
  );
}
