'use client';

import { cn } from '@/registry/localmode/lib/utils';

/**
 * Semantic strength color token. Maps to a meaning, not a raw color, so the
 * component can theme each state with shadcn/ui CSS variables and your
 * password-policy thresholds decide which token applies.
 */
export type StrengthColor = 'error' | 'warning' | 'success';

/** A strength estimate, ready to spread onto {@link PasswordStrengthBar}. */
export interface PasswordStrength {
  /** `0`–`100`: roughly the number of bits an attacker has to guess. */
  value: number;
  label: 'Weak' | 'Good' | 'Strong' | undefined;
  color: StrengthColor;
}

/** Words, names and keyboard patterns that guessing tools try first. */
const COMMON_PARTS =
  'password passwort passphrase qwertyuiop qwertz qwerty azerty asdf zxcv 1qaz 2wsx 3edc qaz wsx edc letmein welcome iloveyou love ' +
  'administrator admin login master dragon monkey shadow sunshine princess football baseball superman batman trustno1 ' +
  'secret changeme freedom whatever michael jordan hello test user guest root google apple summer winter spring autumn ' +
  'january february march april june july august september october november december';

/** Letters that are often written as another character: `P@ssw0rd`. */
const LOOKALIKES: Record<string, string> = { a: '[a@4]', e: '[e3]', i: '[i1!]', l: '[l1|]', o: '[o0]', s: '[s$5]', t: '[t7]' };

const COMMON_PATTERN = new RegExp(
  COMMON_PARTS.split(' ')
    .sort((a, b) => b.length - a.length)
    .map((part) => part.replace(/[a-z]/g, (letter) => LOOKALIKES[letter] ?? letter))
    .join('|'),
  'g',
);

/** Stands for one guessable part. Not a character anyone types. */
const PART = '\u0000';

/** Replace runs such as `abcd`, `4321` or `7890` by one part. */
function collapseSequences(text: string): string {
  const step = (a: string, b: string) =>
    /[a-z0-9]/.test(a) && /[a-z0-9]/.test(b) ? (a === '9' && b === '0' ? 1 : b.charCodeAt(0) - a.charCodeAt(0)) : 0;
  let out = '';
  for (let i = 0; i < text.length; ) {
    const direction = step(text[i]!, text[i + 1] ?? '');
    let end = i + 1;
    if (Math.abs(direction) === 1) while (end < text.length && step(text[end - 1]!, text[end]!) === direction) end++;
    if (end - i >= 3) {
      out += PART;
      i = end;
    } else {
      out += text[i++];
    }
  }
  return out;
}

/**
 * A rough, dependency-free strength estimate that runs on the device.
 *
 * Common words, years, sequences and repetitions count as one guess each, and
 * letters inside words count less than random ones, so `P@ssw0rd` is weak and
 * four unrelated words are strong. It does not know every dictionary word: for
 * real accounts, use a full estimator such as zxcvbn and check the password
 * against known leaks.
 *
 * @example
 * ```tsx
 * <PasswordStrengthBar {...estimatePasswordStrength(password)} />
 * ```
 */
export function estimatePasswordStrength(password: string): PasswordStrength {
  if (!password) return { value: 0, label: undefined, color: 'error' };
  const text = password.slice(0, 128);

  const pool =
    (/[a-z]/.test(text) ? 26 : 0) +
    (/[A-Z]/.test(text) ? 26 : 0) +
    (/[0-9]/.test(text) ? 10 : 0) +
    (/\s/.test(text) ? 1 : 0) +
    (/[^a-zA-Z0-9\s]/.test(text) ? 32 : 0);

  let parts = collapseSequences(
    text.toLowerCase().replace(COMMON_PATTERN, PART).replace(/(?:19|20)\d\d/g, PART),
  );
  // Repetitions can be nested (`aa1aa1`), so repeat until nothing changes.
  for (let before = ''; before !== parts; ) {
    before = parts;
    parts = parts.replace(/(.+?)\1+/gs, '$1');
  }

  let bits = 0;
  for (const run of parts.match(/[a-z]{4,}|[^]/g) ?? []) {
    bits += run === PART ? 8 : run.length > 1 ? run.length * 3 : Math.log2(pool);
  }
  if (password.length < 8) bits = Math.min(bits, 39);

  const value = Math.min(100, Math.floor(bits));
  if (value < 40) return { value, label: 'Weak', color: 'error' };
  if (value < 75) return { value, label: 'Good', color: 'warning' };
  return { value, label: 'Strong', color: 'success' };
}

/** Props for {@link PasswordStrengthBar}. */
export interface PasswordStrengthBarProps {
  /**
   * Strength score, `0`–`100`. **The caller computes this** (length / entropy /
   * a zxcvbn-style estimator) — the bar only renders it. Values outside the
   * range are clamped. Pairs with `@localmode/core` `deriveKey`/crypto in the
   * consuming key-derivation flow.
   */
  value: number;
  /**
   * Human-readable strength label shown beside the bar (e.g. `"Weak"`,
   * `"Good"`, `"Strong"`). The caller decides the wording; the component does
   * not derive it from `value`.
   */
  label?: string;
  /**
   * Semantic color token for the fill and label. `error` (red) for weak,
   * `warning` (amber) for medium, `success` (green) for strong. The caller
   * picks the token from its own thresholds.
   * @default "warning"
   */
  color?: StrengthColor;
  /**
   * When true, hide the textual label and render the bar only.
   * @default false
   */
  hideLabel?: boolean;
  /** Additional class names merged onto the root element. */
  className?: string;
}

/** Fill + text classes per semantic color token. */
const COLOR_CLASSES: Record<StrengthColor, { fill: string; text: string }> = {
  error: { fill: 'bg-red-500', text: 'text-red-600 dark:text-red-400' },
  warning: { fill: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400' },
  success: {
    fill: 'bg-emerald-500',
    text: 'text-emerald-600 dark:text-emerald-400',
  },
};

/**
 * A presentational password/passphrase strength meter: a themed horizontal bar
 * whose fill and color reflect a **caller-computed** strength score, plus an
 * optional label.
 *
 * The bar only renders the `0`–`100` `value`, the `label` string and the semantic
 * `color` token it is given. Compute them with {@link estimatePasswordStrength}
 * from this file, or with a full estimator such as zxcvbn. Pairs with
 * `@localmode/core` `deriveKey`/crypto in the surrounding key-derivation flow.
 *
 * Styled with shadcn/ui CSS variables so it inherits the consumer's theme.
 *
 * @example
 * ```tsx
 * <PasswordStrengthBar {...estimatePasswordStrength(password)} />
 * ```
 */
export function PasswordStrengthBar({
  value,
  label,
  color = 'warning',
  hideLabel = false,
  className,
}: PasswordStrengthBarProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const colors = COLOR_CLASSES[color];

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div
        role="progressbar"
        aria-label="Password strength"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
        aria-valuetext={label}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn('h-full rounded-full transition-all', colors.fill)}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {!hideLabel && label && (
        <span className={cn('text-xs font-medium', colors.text)}>{label}</span>
      )}
    </div>
  );
}
