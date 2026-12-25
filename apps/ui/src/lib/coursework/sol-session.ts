/**
 * @file sol-session.ts
 * @description Session tokens for the instructor-only /hw-sol pages. The
 * instructor password lives in the `HW_SOL_PASSWORD` env var; a correct
 * password earns a signed, expiring token stored in an HttpOnly cookie.
 *
 * Token format: `<expiryMs>.<base64url HMAC-SHA256(expiryMs)>`. The HMAC key is
 * derived from the password (plus the optional `HW_SOL_SESSION_SECRET`), so
 * changing the password invalidates every issued session. Pure Web Crypto, so
 * the module runs in Node and edge runtimes alike.
 */

/** Cookie that carries the session token. */
export const SOL_COOKIE = 'hw_sol_session';

/** Session lifetime: 12 hours. */
export const SOL_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const encoder = new TextEncoder();

function base64url(bytes: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmacKey(password: string, secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(`hw-sol-v1\u0000${secret}\u0000${password}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

async function sign(payload: string, password: string, secret: string): Promise<string> {
  const key = await hmacKey(password, secret);
  return base64url(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
}

/**
 * Compares two strings in time independent of where they differ, by comparing
 * their SHA-256 digests byte by byte.
 *
 * @param a - First string.
 * @param b - Second string.
 * @returns Whether the strings are equal.
 */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/**
 * Issues a session token that expires `ttlMs` after `now`.
 *
 * @param password - The configured instructor password.
 * @param secret - Optional extra signing secret (`HW_SOL_SESSION_SECRET`).
 * @param now - Current time in ms.
 * @param ttlMs - Lifetime in ms.
 * @returns The token string.
 */
export async function createSessionToken(
  password: string,
  secret = '',
  now = Date.now(),
  ttlMs = SOL_SESSION_TTL_MS,
): Promise<string> {
  const expiry = String(now + ttlMs);
  return `${expiry}.${await sign(expiry, password, secret)}`;
}

/**
 * Checks a session token's signature and expiry.
 *
 * @param token - The cookie value, or undefined when absent.
 * @param password - The configured instructor password.
 * @param secret - Optional extra signing secret.
 * @param now - Current time in ms.
 * @returns Whether the token is authentic and unexpired.
 */
export async function verifySessionToken(
  token: string | undefined,
  password: string,
  secret = '',
  now = Date.now(),
): Promise<boolean> {
  if (!token || !password) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const expiry = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!/^\d{1,16}$/.test(expiry)) return false;
  if (Number(expiry) <= now) return false;
  return constantTimeEqual(signature, await sign(expiry, password, secret));
}

/**
 * The key failed sign-ins are counted under, from an `X-Forwarded-For` value.
 *
 * Vercel replaces the header with the one real client address. Elsewhere a
 * client can send its own header and the nearest proxy appends to it, so only
 * the last entry can be trusted. IPv6 clients are counted per /64 network,
 * because one subscriber controls every address in it.
 *
 * @param forwardedFor - The header value, or null when absent.
 * @returns A short, stable key.
 */
export function clientKey(forwardedFor: string | null): string {
  const address = (forwardedFor ?? '').split(',').pop()!.trim().toLowerCase().slice(0, 64);
  if (!address) return 'unknown';
  const ipv4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)(?::\d+)?$/.exec(address);
  if (ipv4) return ipv4[1];
  if (!address.includes(':')) return address;

  const [head, tail] = address.split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(':') : [];
    while (groups.length + rest.length < 8) groups.push('0');
    groups.push(...rest);
  }
  const network = groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, ''));
  return `${network.join(':')}::/64`;
}

/** Failed-attempt limiter: at most `max` failures per key per window. */
export interface AttemptLimiter {
  /** Whether the key may try again now. */
  allowed(key: string, now?: number): boolean;
  /** Records a failed attempt. */
  fail(key: string, now?: number): void;
  /** Clears the key after a success. */
  reset(key: string): void;
}

/**
 * Creates an in-memory failed-attempt limiter. On serverless hosts each
 * instance keeps its own counts, so it slows guessing rather than stopping it;
 * the password itself must be long and random.
 *
 * @param max - Failures allowed per window.
 * @param windowMs - Window length in ms.
 * @param maxKeys - Most keys remembered; the oldest are forgotten first.
 * @returns The limiter.
 */
export function createAttemptLimiter(max = 8, windowMs = 15 * 60 * 1000, maxKeys = 10_000): AttemptLimiter {
  // Keys are inserted when their window starts, so the oldest window is first.
  const counts = new Map<string, { failures: number; resetAt: number }>();
  return {
    allowed(key, now = Date.now()) {
      const entry = counts.get(key);
      if (!entry || entry.resetAt <= now) return true;
      return entry.failures < max;
    },
    fail(key, now = Date.now()) {
      const entry = counts.get(key);
      if (entry && entry.resetAt > now) {
        entry.failures += 1;
        return;
      }
      counts.delete(key);
      counts.set(key, { failures: 1, resetAt: now + windowMs });
      for (const [oldest, { resetAt }] of counts) {
        if (resetAt > now && counts.size <= maxKeys) break;
        counts.delete(oldest);
      }
    },
    reset(key) {
      counts.delete(key);
    },
  };
}
