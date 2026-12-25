/**
 * @file coursework-sol-session.test.ts
 * @description The instructor-session tokens for /hw-sol: a token verifies only
 * with the password that issued it, only before it expires, and never after
 * any byte of it changes; the attempt limiter blocks after its budget.
 */
import { describe, expect, it } from 'vitest';

import {
  SOL_SESSION_TTL_MS,
  clientKey,
  constantTimeEqual,
  createAttemptLimiter,
  createSessionToken,
  verifySessionToken,
} from '../src/lib/coursework/sol-session';

const PASSWORD = 'correct horse battery staple';
const NOW = 1_800_000_000_000;

describe('instructor session tokens', () => {
  it('verifies a fresh token issued with the same password', async () => {
    const token = await createSessionToken(PASSWORD, '', NOW);
    expect(token).toMatch(/^\d+\.[A-Za-z0-9_-]{43}$/);
    expect(await verifySessionToken(token, PASSWORD, '', NOW + 1000)).toBe(true);
  });

  it('rejects the token once it expires', async () => {
    const token = await createSessionToken(PASSWORD, '', NOW);
    expect(await verifySessionToken(token, PASSWORD, '', NOW + SOL_SESSION_TTL_MS - 1)).toBe(true);
    expect(await verifySessionToken(token, PASSWORD, '', NOW + SOL_SESSION_TTL_MS)).toBe(false);
  });

  it('rejects a token after the password changes', async () => {
    const token = await createSessionToken(PASSWORD, '', NOW);
    expect(await verifySessionToken(token, `${PASSWORD}!`, '', NOW)).toBe(false);
  });

  it('rejects a token after the signing secret changes', async () => {
    const token = await createSessionToken(PASSWORD, 'secret-a', NOW);
    expect(await verifySessionToken(token, PASSWORD, 'secret-a', NOW)).toBe(true);
    expect(await verifySessionToken(token, PASSWORD, 'secret-b', NOW)).toBe(false);
  });

  it('rejects a token whose expiry was pushed forward', async () => {
    const token = await createSessionToken(PASSWORD, '', NOW);
    const [, signature] = token.split('.');
    const forged = `${NOW + 10 * SOL_SESSION_TTL_MS}.${signature}`;
    expect(await verifySessionToken(forged, PASSWORD, '', NOW + 2 * SOL_SESSION_TTL_MS)).toBe(false);
  });

  it('rejects every single-character change to the signature', async () => {
    const token = await createSessionToken(PASSWORD, '', NOW);
    const dot = token.indexOf('.');
    for (let i = dot + 1; i < token.length; i++) {
      const replacement = token[i] === 'A' ? 'B' : 'A';
      const tampered = token.slice(0, i) + replacement + token.slice(i + 1);
      expect(await verifySessionToken(tampered, PASSWORD, '', NOW), `position ${i}`).toBe(false);
    }
  });

  it('rejects malformed, missing and password-less input', async () => {
    const token = await createSessionToken(PASSWORD, '', NOW);
    for (const bad of [undefined, '', '.', 'abc', `.${token}`, 'x.y', '12.', `${token}x`]) {
      expect(await verifySessionToken(bad, PASSWORD, '', NOW), String(bad)).toBe(false);
    }
    expect(await verifySessionToken(token, '', '', NOW)).toBe(false);
  });
});

describe('constantTimeEqual', () => {
  it('compares strings by value', async () => {
    expect(await constantTimeEqual('abc', 'abc')).toBe(true);
    expect(await constantTimeEqual('abc', 'abd')).toBe(false);
    expect(await constantTimeEqual('abc', 'abcd')).toBe(false);
    expect(await constantTimeEqual('', '')).toBe(true);
  });
});

describe('createAttemptLimiter', () => {
  it('blocks a key after its failure budget and resets after the window', () => {
    const limiter = createAttemptLimiter(3, 1000);
    for (let i = 0; i < 3; i++) {
      expect(limiter.allowed('ip', NOW)).toBe(true);
      limiter.fail('ip', NOW);
    }
    expect(limiter.allowed('ip', NOW)).toBe(false);
    expect(limiter.allowed('other', NOW)).toBe(true);
    expect(limiter.allowed('ip', NOW + 1000)).toBe(true);
  });

  it('clears a key on success', () => {
    const limiter = createAttemptLimiter(1, 1000);
    limiter.fail('ip', NOW);
    expect(limiter.allowed('ip', NOW)).toBe(false);
    limiter.reset('ip');
    expect(limiter.allowed('ip', NOW)).toBe(true);
  });

  it('remembers a bounded number of keys, forgetting the oldest first', () => {
    const limiter = createAttemptLimiter(1, 1000, 2);
    limiter.fail('a', NOW);
    limiter.fail('b', NOW + 1);
    expect(limiter.allowed('a', NOW + 2)).toBe(false);
    limiter.fail('c', NOW + 2);
    expect(limiter.allowed('a', NOW + 3)).toBe(true);
    expect(limiter.allowed('b', NOW + 3)).toBe(false);
    expect(limiter.allowed('c', NOW + 3)).toBe(false);
  });

  it('treats a key whose window restarted as the newest', () => {
    const limiter = createAttemptLimiter(1, 1000, 2);
    limiter.fail('a', NOW);
    limiter.fail('b', NOW + 900);
    limiter.fail('a', NOW + 1000);
    limiter.fail('c', NOW + 1001);
    expect(limiter.allowed('a', NOW + 1002)).toBe(false);
    expect(limiter.allowed('b', NOW + 1002)).toBe(true);
  });
});

describe('clientKey', () => {
  it('uses the entry the nearest proxy added, not the ones a client can forge', () => {
    expect(clientKey('203.0.113.7')).toBe('203.0.113.7');
    expect(clientKey('1.2.3.4, 203.0.113.7')).toBe('203.0.113.7');
    expect(clientKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(clientKey('203.0.113.7:51234')).toBe('203.0.113.7');
  });

  it('counts one IPv6 /64 network as one client', () => {
    const key = clientKey('2001:db8:1:2:aaaa::1');
    expect(clientKey('2001:0db8:0001:0002:ffff:ffff:ffff:ffff')).toBe(key);
    expect(clientKey('2001:db8:1:3::1')).not.toBe(key);
    expect(clientKey('2001:db8::1')).toBe(clientKey('2001:db8:0:0:5::'));
  });

  it('returns one short shared key when the address is unknown', () => {
    expect(clientKey(null)).toBe('unknown');
    expect(clientKey(' ')).toBe('unknown');
    expect(clientKey('x'.repeat(10_000)).length).toBeLessThanOrEqual(64);
  });
});
