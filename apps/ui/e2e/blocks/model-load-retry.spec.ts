/**
 * @file model-load-retry.spec.ts
 * @description A model download that fails can be tried again without reloading
 * the page. The browser loses its connection to the model host while the real
 * MobileBERT weights are requested, then gets it back; Retry must download the
 * weights and answer. Only the connection is cut: model and inference are real.
 *
 * Console errors: the test itself causes failed requests to the weights file, so
 * exactly those are expected. Any other console error fails the test.
 */
import { expect, test } from '@playwright/test';

const WEIGHTS = /\/onnx\/model[^/]*\.onnx/;
const EMAIL = 'There is a billing error on my account: my credit card was charged twice for the same invoice.';

test('Retry and Dismiss work after a failed model download', async ({ page }) => {
  test.setTimeout(10 * 60 * 1000);

  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${m.text()} ${m.location().url}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  let offline = true;
  let refused = 0;
  let served = 0;
  // On the context, not the page: in production the service worker sends these requests.
  await page.context().route(WEIGHTS, (route) => {
    if (offline) {
      refused++;
      return route.abort('internetdisconnected');
    }
    served++;
    return route.continue();
  });

  await page.goto('/blocks/text-insights/text-classifier');
  const block = page.locator('[data-block-preview]');
  await block.getByLabel('Email or message to route').fill(EMAIL);
  await block.getByRole('button', { name: 'Classify' }).click();

  const alert = block.getByRole('alert');
  await expect(alert).toBeVisible({ timeout: 2 * 60 * 1000 });
  expect(refused, 'the weights were requested and refused').toBeGreaterThan(0);

  await alert.getByRole('button', { name: /dismiss/i }).click();
  await expect(alert).toBeHidden();

  // Still offline: a new attempt sends a new request and reports the failure again.
  const refusedBefore = refused;
  await block.getByRole('button', { name: 'Classify' }).click();
  await expect(alert).toBeVisible({ timeout: 2 * 60 * 1000 });
  expect(refused, 'the second attempt asked again').toBeGreaterThan(refusedBefore);

  offline = false;
  await alert.getByRole('button', { name: /retry/i }).click();
  await expect(block.getByRole('status', { name: 'Top routing result' })).toContainText('Billing', {
    timeout: 8 * 60 * 1000,
  });
  expect(served, 'the weights were downloaded by the retry').toBeGreaterThan(0);
  await expect(alert).toBeHidden();

  expect(errors.filter((e) => !WEIGHTS.test(e))).toEqual([]);
});
