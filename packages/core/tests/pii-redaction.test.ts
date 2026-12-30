/**
 * What `redactPII()`, `detectPII()`, `hasPII()` and the VectorDB redaction
 * middleware hide, what they leave alone, and that nothing of a match stays.
 */

import { describe, expect, it } from 'vitest';
import {
  createVectorDB,
  deriveEncryptionKey,
  detectPII,
  encryptionMiddleware,
  hasPII,
  MemoryStorage,
  piiRedactionVectorDBMiddleware,
  redactPII,
  wrapVectorDB,
} from '../src/index.js';

describe('email addresses', () => {
  it.each([
    'joão@example.com',
    'josé.muñoz@example.com',
    'jose\u0301@example.com',
    'мария@пример.рф',
    '用户@例子.公司',
    'ana@münchen.example',
    'ana@xn--mnchen-3ya.xn--p1ai',
    "sean.o'brien@example.com",
    'sean.o’brien@example.com',
    'IVAN@EXAMPLE.COM',
    'first.last+tag@mail.example.co.uk',
    'jan\u200Be@exam\u00ADple.com',
    'ana@build_server.example',
  ])('hides all of %s', (email) => {
    expect(redactPII(`Write to ${email}, please.`)).toBe('Write to [EMAIL_REDACTED], please.');
  });

  it.each([
    ["'ana@example.com'", "'[EMAIL_REDACTED]'"],
    ['<ana@example.com>', '<[EMAIL_REDACTED]>'],
    ['mailto:ana@example.com?subject=Hi', 'mailto:[EMAIL_REDACTED]?subject=Hi'],
    ['Mail ana@example.com.', 'Mail [EMAIL_REDACTED].'],
    ['ana@example.com,bo@example.com', '[EMAIL_REDACTED],[EMAIL_REDACTED]'],
  ])('keeps the text around the address: %s', (text, expected) => {
    expect(redactPII(text)).toBe(expected);
  });

  it.each(['react@18.2.0', 'meet @ana at 5', 'a @ b.com', 'user@localhost'])(
    'does not take %s for an address',
    (text) => {
      expect(redactPII(text)).toBe(text);
    }
  );

  it('stays fast on a long text without spaces', () => {
    const text = `${'a'.repeat(200_000)} ${'a.'.repeat(100_000)} ana@example.com`;
    const start = performance.now();
    expect(redactPII(text)).toBe(text.replace('ana@example.com', '[EMAIL_REDACTED]'));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('card numbers', () => {
  // Published test numbers of the card networks
  it.each([
    '378282246310005',
    '3782 822463 10005',
    '3782-822463-10005',
    '3782 8224 6310 005',
    '371449635398431',
    '30569309025904',
    '3056 930902 5904',
    '4111 1111 1111 1111',
    '4111–1111–1111–1111',
    '5555555555554444',
    '6205500000000000004',
  ])('hides all of %s', (card) => {
    expect(redactPII(`Card ${card} on file`)).toBe('Card [CARD_REDACTED] on file');
  });

  it('finds a card after another number', () => {
    expect(redactPII('Order 12 3782 822463 10005')).toBe('Order 12 [CARD_REDACTED]');
  });

  it.each([
    ['a 15-digit number that fails the check digit', 'Order 378282246310006'],
    ['a 15-digit number of no card network', 'IMEI 490154203237518'],
    ['a 14-digit timestamp', 'Backup 20261230064805'],
    ['a 14-digit number that fails the check digit', 'Order 30569309025905'],
    ['a 19-digit number that fails the check digit', 'Trace 6205500000000000005'],
    ['an ISBN', 'ISBN 978-0-306-40615-7 and 9780306406157'],
    ['a millisecond time', 'at 1798613285000'],
    ['dates', 'from 2026-12-30 to 30/12/2027'],
  ])('leaves %s readable', (_name, text) => {
    expect(redactPII(text)).toBe(text);
  });
});

describe('phone and social security numbers', () => {
  it.each([
    '555-123-4567',
    '(555) 123-4567',
    '+1 (555) 123-4567',
    '+1-555-123-4567',
    '+1-555-0123',
    '+44 20 7946 0958',
    '+33 1 99 00 45 67',
    '+4915112345678',
    '555–123–4567',
    '555\u2011123\u20114567',
  ])('hides all of %s', (phone) => {
    expect(redactPII(`Call ${phone} today`)).toBe('Call [PHONE_REDACTED] today');
  });

  it.each(['123-45-6789', '123–45–6789', '123\u201145\u20116789'])('hides all of %s', (ssn) => {
    expect(redactPII(`SSN: ${ssn}.`)).toBe('SSN: [SSN_REDACTED].');
  });

  it.each(['Wed Dec 30 2026 10:00:00 GMT+0100 2026', 'a gain of +12.5 points', '+1 day'])(
    'leaves "%s" readable',
    (text) => {
      expect(redactPII(text)).toBe(text);
    }
  );

  it('does not run on into the next line', () => {
    expect(redactPII('+44 20 7946 0958\n12 High Street')).toBe('[PHONE_REDACTED]\n12 High Street');
    expect(redactPII('+1 555 123 4567 2026-12-30')).toBe('[PHONE_REDACTED] 2026-12-30');
  });
});

describe('overlapping matches', () => {
  it('leaves nothing of either match', () => {
    const text = 'Ref EMP-555-123-4567-Z end';
    const customPatterns = [{ pattern: /EMP-[\d-]+[A-Z]/g, replacement: '[EMPLOYEE]' }];
    expect(redactPII(text, { customPatterns })).toBe('Ref [EMPLOYEE] end');
    expect(detectPII(text, { customPatterns }).detections).toMatchObject([
      { type: 'custom', start: 4, end: 22 },
    ]);
  });

  it('merges matches that overlap only in part', () => {
    const customPatterns = [{ pattern: /Ana ana/g, replacement: '[NAME]' }];
    expect(redactPII('Ana ana@example.com wrote', { customPatterns })).toBe(
      '[EMAIL_REDACTED] wrote'
    );
  });

  it('keeps the meaning of custom patterns', () => {
    const redact = (pattern: RegExp, replacement: string) =>
      redactPII('case AB-1 and AB-2', { customPatterns: [{ pattern, replacement }] });
    expect(redact(/AB-\d/g, '[CASE]')).toBe('case [CASE] and [CASE]');
    expect(redact(/AB-\d/, '[CASE]')).toBe('case [CASE] and AB-2');
    expect(redact(/(AB)-(?<id>\d)/g, '$1-#$$')).toBe('case AB-#$ and AB-#$');
    expect(redact(/(AB)-(?<id>\d)/g, '<$<id>>')).toBe('case <1> and <2>');
    expect(redact(/x*/g, '')).toBe('case AB-1 and AB-2');
  });

  it('uses a replacement text literally', () => {
    expect(redactPII('Mail ana@example.com', { replacement: '$&' })).toBe('Mail $&');
  });
});

describe('detectPII() and hasPII()', () => {
  const text = 'Mail joão@example.com, card 3782 822463 10005, call +44 20 7946 0958';

  it('reports positions in the original text, in order', () => {
    const { hasPII: found, detections, redactedText } = detectPII(text);
    expect(found).toBe(true);
    expect(detections.map((d) => [d.type, text.slice(d.start, d.end)])).toEqual([
      ['email', 'joão@example.com'],
      ['creditCard', '3782 822463 10005'],
      ['phone', '+44 20 7946 0958'],
    ]);
    expect(redactedText).toBe(redactPII(text));
  });

  it('does not repeat the value it found', () => {
    for (const { start, end, maskedMatch } of detectPII(text).detections) {
      expect(maskedMatch).toContain('*');
      expect(maskedMatch).not.toBe(text.slice(start, end));
    }
  });

  it('follows the options', () => {
    expect(hasPII('from 192.168.1.20')).toBe(false);
    expect(hasPII('from 192.168.1.20', { ipAddresses: true })).toBe(true);
    expect(hasPII('ana@example.com', { emails: false })).toBe(false);
    expect(detectPII('nothing here')).toEqual({
      hasPII: false,
      detections: [],
      redactedText: 'nothing here',
    });
  });
});

describe('piiRedactionVectorDBMiddleware() and values that look encrypted', () => {
  const vector = new Float32Array([1, 0, 0]);
  const PHONE = '5551234567';
  const shape = (ciphertext: string, iv: string) => ({ __encrypted: true, ciphertext, iv });
  // Same field names, base64 characters and lengths as a real encrypted value
  const imitation = shape(`${PHONE}+${'A'.repeat(21)}`, 'A'.repeat(16));

  async function setup() {
    const raw = await createVectorDB({ name: 'pii', dimensions: 3, storage: new MemoryStorage() });
    return { raw, db: wrapVectorDB({ db: raw, middleware: piiRedactionVectorDBMiddleware() }) };
  }

  it('redacts them when they are added or updated', async () => {
    const { raw, db } = await setup();
    await db.add({ id: 'a', vector, metadata: { note: imitation } });
    await db.add({ id: 'b', vector, metadata: { note: 'x' } });
    await db.update('b', { metadata: { note: imitation } });
    for (const id of ['a', 'b']) {
      expect(JSON.stringify((await raw.get(id))!.metadata)).not.toContain(PHONE);
    }
  });

  it('redacts imported values that no encryption could have written', async () => {
    const { raw, db } = await setup();
    const source = await createVectorDB({
      name: 'src',
      dimensions: 3,
      storage: new MemoryStorage(),
    });
    await source.add({
      id: 'a',
      vector,
      metadata: {
        shortIv: shape(`${PHONE}+${'A'.repeat(21)}`, 'AAAA'),
        shortText: shape(PHONE, 'A'.repeat(16)),
        nested: { list: [imitation] },
      },
    });
    await db.import(await source.export());
    expect(JSON.stringify((await raw.get('a'))!.metadata)).not.toContain(PHONE);
  });

  it('imports real encrypted values unchanged', async () => {
    const { key } = await deriveEncryptionKey('pw', undefined, 1000);
    const source = await createVectorDB({
      name: 'src',
      dimensions: 3,
      storage: new MemoryStorage(),
    });
    const encrypted = wrapVectorDB({ db: source, middleware: encryptionMiddleware({ key }) });
    await encrypted.add({ id: 'a', vector, metadata: { empty: '', count: 7, note: 'private' } });
    const { raw, db } = await setup();
    await db.import(await source.export());
    expect((await raw.get('a'))!.metadata).toEqual((await source.get('a'))!.metadata);
  });
});
