/**
 * @file capture-release.spec.ts
 * @description The microphone and camera go off when the visitor stops, cancels
 * or leaves before the browser hands the device over.
 *
 * REAL: the blocks, the browser's own getUserMedia and Chromium's fake capture
 * devices. The page's getUserMedia waits until the test answers it, as it waits
 * for a permission prompt, and every track it hands out is recorded, so the
 * assertions read each track's `readyState`. No model is downloaded.
 *
 * GAP: Chromium's own permission bubble cannot be clicked from Playwright, so
 * the wait stands in for it.
 *
 * Any console error or uncaught page error fails the test; the allowlist is empty.
 */
import { expect, test, type Page } from '@playwright/test';

interface CaptureLog {
  /** Constraints of every getUserMedia call, in order. */
  requests: MediaStreamConstraints[];
  /** Every track handed to the page. */
  tracks: MediaStreamTrack[];
  /** Calls still waiting for an answer. */
  waiting: Array<() => void>;
  /** Answered calls whose stream has reached the page. */
  delivered: number;
}

type CaptureWindow = Window & { __capture: CaptureLog };

let errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(`[pageerror] ${err.message}`));

  await page.addInitScript(() => {
    const log: CaptureLog = { requests: [], tracks: [], waiting: [], delivered: 0 };
    (window as unknown as CaptureWindow).__capture = log;
    const real = MediaDevices.prototype.getUserMedia;
    MediaDevices.prototype.getUserMedia = async function (constraints) {
      log.requests.push(constraints ?? {});
      await new Promise<void>((resolve) => log.waiting.push(resolve));
      const stream = await real.call(this, constraints);
      log.tracks.push(...stream.getTracks());
      log.delivered++;
      return stream;
    };
  });
});

test.afterEach(() => {
  expect(errors, 'console and page errors').toEqual([]);
});

/** Wait until the page has asked for a capture device `count` times. */
async function expectRequests(page: Page, count: number): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as CaptureWindow).__capture.requests.length))
    .toBe(count);
}

/** Answer every waiting request and wait until the page has the streams. */
async function grant(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const log = (window as unknown as CaptureWindow).__capture;
    const expected = log.delivered + log.waiting.length;
    log.waiting.splice(0).forEach((answer) => answer());
    while (log.delivered < expected) await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function trackStates(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as CaptureWindow).__capture.tracks.map((track) => track.readyState),
  );
}

/** Leave for another page of the gallery without reloading, so late answers still arrive. */
async function leave(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Blocks' })
    .getByRole('link', { name: 'All blocks' })
    .click();
  await expect(page).toHaveURL(/\/blocks$/);
  await expect(page.locator('[data-block-preview]')).toHaveCount(0);
}

const status = (page: Page) => page.getByRole('status', { name: 'Status' });

test.describe('voice-notes', () => {
  /** Hold the talk button until the block asks for the microphone, for longer than a click. */
  async function holdToTalk(page: Page, request: number): Promise<void> {
    await page.getByRole('button', { name: /Hold to talk|Try again/ }).hover();
    await page.mouse.down();
    await expect(status(page)).toHaveAttribute('data-status', 'recording');
    await expectRequests(page, request);
    // A release in the first half second is a click, which keeps recording.
    await page.waitForTimeout(700);
  }

  test('released before the microphone is granted: it goes off, and the next recording works', async ({
    page,
  }) => {
    await page.goto('/blocks/audio/voice-notes');
    await expect(status(page)).toHaveAttribute('data-status', 'idle');

    await holdToTalk(page, 1);
    await page.mouse.up();
    await expect(status(page)).toHaveAttribute('data-status', 'idle');
    await grant(page);
    await expect.poll(() => trackStates(page)).toEqual(['ended']);
    await expect(status(page)).toHaveAttribute('data-status', 'idle');
    await expect(page.locator('[data-block-preview]').getByRole('alert')).toHaveCount(0);

    // The next session gets a live microphone of its own.
    await holdToTalk(page, 2);
    await grant(page);
    await expect.poll(() => trackStates(page)).toEqual(['ended', 'live']);
    await expect(status(page)).toHaveAttribute('data-status', 'recording');
  });

  test('left before the microphone is granted: it goes off', async ({ page }) => {
    await page.goto('/blocks/audio/voice-notes');
    await expect(status(page)).toHaveAttribute('data-status', 'idle');
    await page.getByRole('button', { name: 'Hold to talk' }).dispatchEvent('pointerdown');
    await expectRequests(page, 1);

    await leave(page);
    await grant(page);

    await expect.poll(() => trackStates(page)).toEqual(['ended']);
  });

  test('left while recording: the microphone goes off', async ({ page }) => {
    await page.goto('/blocks/audio/voice-notes');
    await expect(status(page)).toHaveAttribute('data-status', 'idle');
    await page.getByRole('button', { name: 'Hold to talk' }).dispatchEvent('pointerdown');
    await expectRequests(page, 1);
    await grant(page);
    await expect.poll(() => trackStates(page)).toEqual(['live']);

    await leave(page);

    await expect.poll(() => trackStates(page)).toEqual(['ended']);
  });
});

test.describe('audio-classifier', () => {
  test('left before the microphone is granted: it goes off', async ({ page }) => {
    await page.goto('/blocks/audio/audio-classifier');
    await page.getByRole('button', { name: 'Record' }).click();
    await expectRequests(page, 1);

    await leave(page);
    await grant(page);

    await expect.poll(() => trackStates(page)).toEqual(['ended']);
  });

  test('two clicks open one microphone, and leaving releases it without classifying', async ({
    page,
  }) => {
    const mediapipeRequests: string[] = [];
    page.on('request', (request) => {
      if (/mediapipe/i.test(new URL(request.url()).pathname) && /\.(tflite|wasm)/.test(request.url())) {
        mediapipeRequests.push(request.url());
      }
    });
    await page.goto('/blocks/audio/audio-classifier');
    const record = page.getByRole('button', { name: 'Record' });
    await record.click();
    await expectRequests(page, 1);
    await record.click();
    await grant(page);
    await expect(status(page)).toHaveAttribute('data-status', 'recording');
    await expectRequests(page, 1);
    expect(await trackStates(page)).toEqual(['live']);

    await leave(page);

    await expect.poll(() => trackStates(page)).toEqual(['ended']);
    await page.waitForTimeout(1000);
    expect(mediapipeRequests, 'nothing may be classified after leaving').toEqual([]);
  });
});

test.describe('camera blocks', () => {
  for (const block of ['live-tracker', 'object-detector']) {
    test(`${block}: left before the camera is granted: it goes off`, async ({ page }) => {
      await page.goto(`/blocks/vision/${block}`);
      await page.getByRole('button', { name: 'Start camera' }).click();
      await expectRequests(page, 1);

      await leave(page);
      await grant(page);

      await expect.poll(() => trackStates(page)).toEqual(['ended']);
    });
  }
});
