/**
 * Zero-shot classification of texts longer than the model's token limit.
 *
 * The real Transformers.js tokenizer and zero-shot pipeline run; only the
 * download is replaced. The tokenizer is built from the small vocabulary below,
 * and the network is replaced by a function that, like a real NLI model, can
 * only judge the label from the label tokens it receives.
 */

import { describe, it, expect, vi } from 'vitest';

const MAX_LENGTH = 32;
/** Tokenizer files without a real limit carry this placeholder instead. */
const NO_LIMIT = 1e30;
const VOCAB = ['[PAD]', '[UNK]', '[CLS]', '[SEP]', 'this', 'example', 'is', '.', 'refund', 'weather', 'word', '😀'];
const id = (token: string) => VOCAB.indexOf(token);

/** Token ids of every sequence that reached the model. */
const sequences: number[][] = [];

/** The `model_max_length` the next loaded tokenizer declares. */
const tokenizerLimit = vi.hoisted(() => ({ value: 32 }));

vi.mock('@huggingface/transformers', async (importOriginal) => {
  const original = await importOriginal<typeof import('@huggingface/transformers')>();

  const createTokenizer = () => new original.PreTrainedTokenizer(
    {
      version: '1.0',
      truncation: null,
      padding: null,
      added_tokens: VOCAB.slice(0, 4).map((content, index) => ({
        id: index,
        content,
        single_word: false,
        lstrip: false,
        rstrip: false,
        normalized: false,
        special: true,
      })),
      normalizer: {
        type: 'BertNormalizer',
        clean_text: true,
        handle_chinese_chars: true,
        strip_accents: null,
        lowercase: true,
      },
      pre_tokenizer: { type: 'BertPreTokenizer' },
      post_processor: {
        type: 'TemplateProcessing',
        single: [
          { SpecialToken: { id: '[CLS]', type_id: 0 } },
          { Sequence: { id: 'A', type_id: 0 } },
          { SpecialToken: { id: '[SEP]', type_id: 0 } },
        ],
        pair: [
          { SpecialToken: { id: '[CLS]', type_id: 0 } },
          { Sequence: { id: 'A', type_id: 0 } },
          { SpecialToken: { id: '[SEP]', type_id: 0 } },
          { Sequence: { id: 'B', type_id: 1 } },
          { SpecialToken: { id: '[SEP]', type_id: 1 } },
        ],
        special_tokens: {
          '[CLS]': { id: '[CLS]', ids: [2], tokens: ['[CLS]'] },
          '[SEP]': { id: '[SEP]', ids: [3], tokens: ['[SEP]'] },
        },
      },
      decoder: { type: 'WordPiece', prefix: '##', cleanup: true },
      model: {
        type: 'WordPiece',
        unk_token: '[UNK]',
        continuing_subword_prefix: '##',
        max_input_chars_per_word: 100,
        vocab: Object.fromEntries(VOCAB.map((token, index) => [token, index])),
      },
    },
    {
      tokenizer_class: 'BertTokenizer',
      model_max_length: tokenizerLimit.value,
      pad_token: '[PAD]',
      unk_token: '[UNK]',
      cls_token: '[CLS]',
      sep_token: '[SEP]',
    }
  );

  const model = Object.assign(
    async ({ input_ids }: { input_ids: { tolist(): bigint[][] } }) => {
      const ids = input_ids.tolist()[0].map(Number);
      sequences.push(ids);
      // Like a real encoder, the network has no position past its last one
      if (ids.length > MAX_LENGTH) {
        throw new Error(`Attempting to broadcast an axis by a dimension other than 1. ${MAX_LENGTH} by ${ids.length}`);
      }
      // Entailment when the premise and the hypothesis name the same topic
      const separator = ids.indexOf(id('[SEP]'));
      const premise = separator === -1 ? ids : ids.slice(0, separator);
      const hypothesis = separator === -1 ? [] : ids.slice(separator + 1);
      const entailed = [id('refund'), id('weather')].some(
        (topic) => premise.includes(topic) && hypothesis.includes(topic)
      );
      const logits = new original.Tensor(
        'float32',
        Float32Array.from(entailed ? [-3, 0, 3] : [1, 0, -1]),
        [1, 3]
      );
      return { logits };
    },
    {
      config: {
        label2id: { contradiction: 0, neutral: 1, entailment: 2 },
        max_position_embeddings: MAX_LENGTH,
      },
    }
  );

  return {
    ...original,
    pipeline: async () =>
      new original.ZeroShotClassificationPipeline({
        task: 'zero-shot-classification',
        model: model as never,
        tokenizer: createTokenizer(),
      } as never),
  };
});

import { classifyZeroShot } from '@localmode/core';
import { createTransformers } from '../src/index.js';

const LABELS = ['weather', 'refund'];

async function classify(text: string, candidateLabels = LABELS, limit = MAX_LENGTH) {
  sequences.length = 0;
  tokenizerLimit.value = limit;
  return classifyZeroShot({
    model: createTransformers().zeroShot('test/nli'),
    text,
    candidateLabels,
  });
}

describe('zero-shot classification at the token limit', () => {
  it('classifies a short text', async () => {
    const { labels, scores } = await classify('refund word');
    expect(labels[0]).toBe('refund');
    expect(scores[0]).toBeGreaterThan(scores[1]);
  });

  it('still tells the labels apart when the text is longer than the limit', async () => {
    const { labels, scores } = await classify(`refund ${'word '.repeat(500)}`);
    expect(labels[0]).toBe('refund');
    expect(scores[0]).toBeGreaterThan(scores[1] + 0.5);
  });

  it('keeps every label whole and uses the rest of the limit for the text', async () => {
    await classify(`refund ${'word '.repeat(500)}`, ['weather', 'refund word word']);
    expect(sequences).toHaveLength(2);
    const endings = [
      ['this', 'example', 'is', 'weather', '.', '[SEP]'],
      ['this', 'example', 'is', 'refund', 'word', 'word', '.', '[SEP]'],
    ].map((tokens) => tokens.map(id));
    for (const ending of endings) {
      expect(sequences.some((s) => s.slice(-ending.length).join() === ending.join())).toBe(true);
    }
    expect(Math.max(...sequences.map((s) => s.length))).toBe(MAX_LENGTH);
  });

  it('uses the model\'s positions when the tokenizer declares no limit', async () => {
    const { labels, scores } = await classify(`refund ${'word '.repeat(500)}`, LABELS, NO_LIMIT);
    expect(labels[0]).toBe('refund');
    expect(scores[0]).toBeGreaterThan(scores[1] + 0.5);
    expect(Math.max(...sequences.map((s) => s.length))).toBe(MAX_LENGTH);
  });

  it('does not change a text that just fits', async () => {
    // [CLS] text [SEP] this example is <label> . [SEP]
    const words = MAX_LENGTH - 8;
    await classify(`refund ${'word '.repeat(words - 1)}`.trim());
    for (const sequence of sequences) {
      expect(sequence).toHaveLength(MAX_LENGTH);
      expect(sequence.filter((token) => token === id('word'))).toHaveLength(words - 1);
    }
  });
});
