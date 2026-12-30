/**
 * Named entity recognition: whole words, true positions in the original text,
 * texts longer than the model's token limit, and loading.
 *
 * The real Transformers.js tokenizer and token-classification pipeline run.
 * Only the download and the network are replaced: `fixtures/bert-base-ner.json`
 * holds the raw outputs of the real Xenova/bert-base-NER for these sentences and
 * the part of its vocabulary they use. For the long texts, where no recording
 * exists, the network is a function that labels one name and, like the real
 * one, fails on more than 512 tokens.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import recorded from './fixtures/bert-base-ner.json';

const MAX_LENGTH = 512;
const vocab: Record<string, number> = recorded.vocab;
const id = (token: string) => vocab[token];

const state = vi.hoisted(() => ({ loads: 0, failures: 0, sequences: [] as number[][] }));

/** The network for texts without a recording: it knows only "Maria Okonkwo". */
function labelOneName(ids: number[]): number[][] {
  const labels: Record<string, string> = {
    Maria: 'B-PER',
    Ok: 'I-PER',
    '##on': 'I-PER',
    '##k': 'I-PER',
    '##wo': 'I-PER',
  };
  const byId = new Map(Object.entries(labels).map(([token, label]) => [id(token), label]));
  return ids.map((token) => {
    const label = byId.get(token) ?? 'O';
    return recorded.labels.map((l) => (l === label ? 8 : 0));
  });
}

vi.mock('@huggingface/transformers', async (importOriginal) => {
  const original = await importOriginal<typeof import('@huggingface/transformers')>();
  const special = ['[PAD]', '[UNK]', '[CLS]', '[SEP]', '[MASK]'];
  const cls = { SpecialToken: { id: '[CLS]', type_id: 0 } };
  const sep = { SpecialToken: { id: '[SEP]', type_id: 0 } };

  const createTokenizer = () =>
    new original.PreTrainedTokenizer(
      {
        version: '1.0',
        truncation: null,
        padding: null,
        added_tokens: special.map((content) => ({
          id: id(content),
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
          lowercase: false,
        },
        pre_tokenizer: { type: 'BertPreTokenizer' },
        post_processor: {
          type: 'TemplateProcessing',
          single: [cls, { Sequence: { id: 'A', type_id: 0 } }, sep],
          pair: [
            cls,
            { Sequence: { id: 'A', type_id: 0 } },
            sep,
            { Sequence: { id: 'B', type_id: 1 } },
            sep,
          ],
          special_tokens: {
            '[CLS]': { id: '[CLS]', ids: [id('[CLS]')], tokens: ['[CLS]'] },
            '[SEP]': { id: '[SEP]', ids: [id('[SEP]')], tokens: ['[SEP]'] },
          },
        },
        decoder: { type: 'WordPiece', prefix: '##', cleanup: true },
        model: {
          type: 'WordPiece',
          unk_token: '[UNK]',
          continuing_subword_prefix: '##',
          max_input_chars_per_word: 100,
          vocab,
        },
      },
      {
        tokenizer_class: 'BertTokenizer',
        model_max_length: MAX_LENGTH,
        pad_token: '[PAD]',
        unk_token: '[UNK]',
        cls_token: '[CLS]',
        sep_token: '[SEP]',
        mask_token: '[MASK]',
      }
    );

  const model = Object.assign(
    async ({ input_ids }: { input_ids: { tolist(): bigint[][] } }) => {
      const ids = input_ids.tolist()[0].map(Number);
      state.sequences.push(ids);
      if (ids.length > MAX_LENGTH) throw new Error(`No position for token ${ids.length}`);
      const logits =
        recorded.sequences.find((sequence) => sequence.ids.join() === ids.join())?.logits ??
        labelOneName(ids);
      return {
        logits: new original.Tensor('float32', Float32Array.from(logits.flat()), [
          1,
          ids.length,
          recorded.labels.length,
        ]),
      };
    },
    {
      config: {
        id2label: Object.fromEntries(recorded.labels.map((label, index) => [index, label])),
        max_position_embeddings: MAX_LENGTH,
      },
    }
  );

  return {
    ...original,
    pipeline: async () => {
      state.loads++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (state.failures > 0) {
        state.failures--;
        throw new Error('Failed to fetch');
      }
      return new original.TokenClassificationPipeline({
        task: 'token-classification',
        model: model as never,
        tokenizer: createTokenizer(),
      } as never);
    },
  };
});

import { extractEntities, extractEntitiesMany } from '@localmode/core';
import { createTransformers } from '../src/index.js';

const createModel = () => createTransformers().ner('Xenova/bert-base-NER');

async function extract(text: string) {
  const { entities } = await extractEntities({ model: createModel(), text });
  return entities;
}

/** Replace every entity by its type, using nothing but its position. */
async function redact(text: string) {
  const entities = await extract(text);
  return [...entities]
    .sort((a, b) => b.start - a.start)
    .reduce((out, e) => `${out.slice(0, e.start)}[${e.type}]${out.slice(e.end)}`, text);
}

beforeEach(() => {
  state.loads = 0;
  state.failures = 0;
  state.sequences.length = 0;
});

describe('entities of the recorded model output', () => {
  it('returns the word itself, not its pieces', async () => {
    const entities = await extract('Our new pupil Oluwaseun starts on Monday.');
    expect(entities).toEqual([
      { text: 'Oluwaseun', type: 'PER', start: 14, end: 23, score: expect.any(Number) },
    ]);
    expect(entities[0].score).toBeGreaterThan(0.9);
    expect(entities[0].score).toBeLessThanOrEqual(1);
  });

  it.each([
    [
      'a first and last name',
      'Oluwaseun Mirkovic asked for a refund.',
      '[PER] asked for a refund.',
    ],
    [
      'hyphens and accents',
      'Please call Anne-Marie Lefèvre-Dubois before noon.',
      'Please call [PER] before noon.',
    ],
    [
      'an apostrophe',
      "The nurse spoke to Siobhán O'Brien-Ncube about the results.",
      'The nurse spoke to [PER] about the results.',
    ],
    [
      'two hyphenated first names',
      'Jean-Baptiste will meet Mary-Kate at noon.',
      '[PER] will meet [PER] at noon.',
    ],
    [
      'a repeated first name',
      'Maria Okonkwo emailed Maria Petrov, and then Maria Okonkwo called.',
      '[PER] emailed [PER], and then [PER] called.',
    ],
    [
      'invisible characters',
      'We met Sean\u00adach Mac\u200bDowell near the station.',
      'We met [PER] near the station.',
    ],
    ['a possessive', 'Ngozi’s car is parked outside.', '[PER]’s car is parked outside.'],
    [
      'initials',
      'The report was written by J. R. Hallorsen and reviewed by K. Yıldırım.',
      'The report was written by [PER] and reviewed by [PER].',
    ],
    [
      'line breaks',
      'Dear Mrs. Papadimitriou-Hale,\n\nYour appointment is on Tuesday.\n\nRegards,\nGwenllian Pryce',
      'Dear Mrs. [PER],\n\nYour appointment is on Tuesday.\n\nRegards,\n[PER]',
    ],
    [
      'separate accent characters',
      'Zoe\u0308 Marchetti and Rene\u0301e Kowalczyk signed the lease.',
      '[PER] and [PER] signed the lease.',
    ],
    [
      'places',
      'The train from Paris to Berlin was late, said Matteo.',
      'The train from [LOC] to [LOC] was late, said [PER].',
    ],
    [
      'a special token in the text',
      'Ask Maria Petrov [SEP] not Oluwaseun, or call Matteo.',
      'Ask [PER] [SEP] not [PER], or call [PER].',
    ],
    [
      'names next to emoji',
      'Thanks 🙏 Kahurangi🎈 for the lovely cake',
      'Thanks 🙏 [PER]🎈 for the lovely cake',
    ],
    [
      'a name after an emoji with a variation mark',
      'Thanks 🙏\uFE0FKahurangi🎈 for the lovely cake',
      'Thanks 🙏[PER]🎈 for the lovely cake',
    ],
    [
      'no entity',
      'The quarterly budget was approved without changes.',
      'The quarterly budget was approved without changes.',
    ],
  ])('covers %s', async (_name, text, expected) => {
    expect(await redact(text)).toBe(expected);
  });

  it.each(recorded.sequences.map(({ text }) => text))(
    'gives positions of whole words, in order: %j',
    async (text) => {
      let previousEnd = 0;
      for (const entity of await extract(text)) {
        expect(entity.text).toBe(text.slice(entity.start, entity.end));
        expect(entity.start).toBeGreaterThanOrEqual(previousEnd);
        expect(entity.end).toBeGreaterThan(entity.start);
        const cut = /[\p{Script=Latin}\p{M}\p{N}\p{Cf}]{2}/u;
        expect(text.slice(Math.max(0, entity.start - 1), entity.start + 1)).not.toMatch(cut);
        expect(text.slice(entity.end - 1, entity.end + 1)).not.toMatch(cut);
        previousEnd = entity.end;
      }
    }
  );
});

describe('texts longer than the token limit', () => {
  const NAME = 'Maria Okonkwo';
  const FILLER = 'The quarterly budget was approved without changes. ';

  it.each([80, 150, 400])('finds every name in %i sentences', async (sentences) => {
    const parts = Array.from({ length: sentences }, (_, i) =>
      i % 7 === 6 ? `${NAME} called. ` : FILLER
    );
    parts.push(NAME);
    const text = parts.join('');
    const starts = Array.from(text.matchAll(/Maria/g), (match) => match.index);

    const entities = await extract(text);
    expect(entities.map((e) => [e.start, e.text])).toEqual(starts.map((start) => [start, NAME]));
    expect(state.sequences.length).toBeGreaterThan(1);
    expect(Math.max(...state.sequences.map((s) => s.length))).toBeLessThanOrEqual(MAX_LENGTH);
  });

  it('finds a name wherever the text is divided', async () => {
    for (let words = 480; words < 520; words++) {
      const text = `${'budget '.repeat(words)}${NAME}${' budget'.repeat(200)}`;
      const start = words * 'budget '.length;
      expect(await extract(text)).toMatchObject([{ text: NAME, start, end: start + NAME.length }]);
    }
  });

  it('reads a text without spaces to its end', async () => {
    const text = `${'budget-'.repeat(600)}changes, ${NAME}`;
    expect((await extract(text)).map((e) => e.text)).toEqual([NAME]);
  });

  it('stops between two parts of the text when aborted', async () => {
    const controller = new AbortController();
    const model = createModel();
    await extractEntities({ model, text: NAME });
    state.sequences.length = 0;
    const running = extractEntities({
      model,
      text: FILLER.repeat(400),
      abortSignal: controller.signal,
    });
    const push = state.sequences.push.bind(state.sequences);
    vi.spyOn(state.sequences, 'push').mockImplementation((...sequence) => {
      controller.abort();
      return push(...sequence);
    });
    await expect(running).rejects.toThrow('cancelled');
    expect(state.sequences).toHaveLength(1);
    vi.restoreAllMocks();
  });
});

describe('loading', () => {
  const text = 'The train from Paris to Berlin was late, said Matteo.';

  it('tries the download again after a failure', async () => {
    state.failures = 1;
    const model = createModel();
    await expect(extractEntities({ model, text, maxRetries: 0 })).rejects.toThrow();
    const { entities } = await extractEntities({ model, text, maxRetries: 0 });
    expect(entities.map((e) => e.text)).toEqual(['Paris', 'Berlin', 'Matteo']);
    expect(state.loads).toBe(2);
  });

  it('shares one load between concurrent calls, also when it fails', async () => {
    const model = createModel();
    await Promise.all([
      extractEntities({ model, text }),
      extractEntitiesMany({ model, texts: [text, text] }),
      extractEntities({ model, text }),
    ]);
    expect(state.loads).toBe(1);

    state.loads = 0;
    state.failures = 1;
    const failing = createModel();
    const results = await Promise.allSettled(
      [1, 2, 3].map(() => extractEntities({ model: failing, text, maxRetries: 0 }))
    );
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(state.loads).toBe(1);
  });
});
