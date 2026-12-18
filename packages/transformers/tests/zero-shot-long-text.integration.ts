/**
 * Real zero-shot classification of a text longer than the model's token limit,
 * loaded through the provider (q8, CPU).
 *
 * Downloads the model on a cold cache; run with
 * `pnpm --filter @localmode/transformers test:validate`.
 */
import { describe, it, expect } from 'vitest';
import { classifyZeroShot } from '@localmode/core';
import { createTransformers } from '../src/index.js';

const MODEL_ID = 'Xenova/mobilebert-uncased-mnli';
const LABELS = ['refund request', 'weather report', 'job application'];
const OPENING = 'I want my money back. The headphones arrived broken and I ask for a full refund.';
const FILLER = ' I bought them in your shop and paid with my card.';

describe('zero-shot classification of a long text (real model)', () => {
  it('ranks the labels as for the short text', async () => {
    const model = createTransformers({ device: 'cpu', quantized: true }).zeroShot(MODEL_ID);
    const short = await classifyZeroShot({ model, text: OPENING, candidateLabels: LABELS });
    const long = await classifyZeroShot({
      model,
      text: OPENING + FILLER.repeat(120),
      candidateLabels: LABELS,
    });
    console.log('[zero-shot] short:', short.labels, short.scores);
    console.log('[zero-shot] long :', long.labels, long.scores);

    expect(short.labels[0]).toBe('refund request');
    expect(long.labels[0]).toBe('refund request');
    expect(long.scores[0] - long.scores[2]).toBeGreaterThan(0.1);
  });
});
