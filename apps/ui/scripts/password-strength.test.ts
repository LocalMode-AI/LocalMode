/**
 * The strength estimate shown by the passphrase gate, the vault block and the
 * docs demos. It may be too strict; it must not praise a password that attackers
 * try early.
 */
import { describe, it, expect } from 'vitest';
import { estimatePasswordStrength } from '../registry/localmode/security-privacy/password-strength-bar/password-strength-bar';

const label = (password: string) => estimatePasswordStrength(password).label;

describe('estimatePasswordStrength()', () => {
  it.each([
    'P@ssw0rd', 'P@ssw0rd!', 'Password123!', 'MyP@ssw0rd2024!', 'Welcome2025!', 'Summer2024!', 'Qwerty123!',
    '!QAZ2wsx3edc', 'Admin@12345678', 'iloveyou1234', 'Letmein!2024', 'aaaaaaaaaaaaaaaaaaaa', 'Ababababababab1!',
    '12345678901234567890', 'abcdefghijklmnop', 'Aa1!Aa1!Aa1!Aa1!', 'short1!', 'passwordpassword', 'Dragon!1987',
  ])('calls %s weak', (password) => {
    expect(label(password)).toBe('Weak');
  });

  it.each(['Tr0ub4dour&3', 'x7#Kp2!vQ', 'mutter bicycle', 'Extraordinary7!'])('does not call %s strong', (password) => {
    expect(label(password)).toBe('Good');
  });

  it.each(['correct horse battery staple', 'violet kettle onion parade', 'f9$Lq!w2Zr#8mTx&Vb'])(
    'calls %s strong',
    (password) => {
      expect(label(password)).toBe('Strong');
    },
  );

  it('gives nothing for an empty field, and a score that matches the label', () => {
    expect(estimatePasswordStrength('')).toEqual({ value: 0, label: undefined, color: 'error' });
    expect(estimatePasswordStrength('P@ssw0rd').value).toBeLessThan(40);
    expect(estimatePasswordStrength('P@ssw0rd').color).toBe('error');
    const strong = estimatePasswordStrength('correct horse battery staple');
    expect(strong.color).toBe('success');
    expect(strong.value).toBeGreaterThanOrEqual(75);
    expect(estimatePasswordStrength('x'.repeat(2000) + 'correct horse battery staple').value).toBeLessThanOrEqual(100);
  });
});
