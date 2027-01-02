/**
 * Florence-2 captions and document answers.
 *
 * Transformers.js 4.2 has the Florence-2 model and its processor, but no
 * `image-text-to-text` pipeline. Transformers.js is mocked at its module boundary,
 * and the mocked `pipeline` refuses the task names that the library refuses.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const hub = vi.hoisted(() => ({
  loads: [] as Array<{ id: string; options: Record<string, unknown> }>,
  prompts: [] as string[],
  generations: [] as Array<Record<string, unknown>>,
  failures: 0,
}));

vi.mock('@huggingface/transformers', () => {
  const answers: Record<string, string> = {
    '<MORE_DETAILED_CAPTION>': ' Two men play soccer. ',
    '<DocVQA>What is the number?': '4821',
  };
  return {
    env: { backends: { onnx: { wasm: {} } }, useCustomCache: false },
    RawImage: { read: async (input: unknown) => ({ decoded: input }) },
    pipeline: async (task: string) => {
      if (task !== 'image-to-text' && task !== 'document-question-answering') {
        throw new Error(`Unsupported pipeline: ${task}`);
      }
      return async () => [{ generated_text: 'pipeline caption', answer: 'pipeline answer' }];
    },
    AutoProcessor: {
      from_pretrained: async () =>
        Object.assign(
          async (image: { decoded: unknown }, prompt: string) => {
            if (!image.decoded) throw new Error('the processor needs a decoded image');
            hub.prompts.push(prompt);
            return { pixel_values: image, input_ids: prompt };
          },
          {
            batch_decode: (ids: string[], options: { skip_special_tokens?: boolean }) =>
              ids.map((id) => (options.skip_special_tokens ? id : `</s><s>${id}</s>`)),
          }
        ),
    },
    Florence2ForConditionalGeneration: {
      from_pretrained: async (id: string, options: Record<string, unknown>) => {
        if (hub.failures > 0) {
          hub.failures--;
          throw new Error('network');
        }
        hub.loads.push({ id, options });
        return {
          generate: async (inputs: Record<string, unknown>) => {
            hub.generations.push(inputs);
            return [answers[inputs.input_ids as string] ?? ''];
          },
        };
      },
    },
  };
});

import { transformers as t } from '../src/index.js';

const ID = 'onnx-community/Florence-2-base-ft';
const IMAGE = 'https://example.com/photo.png';

describe('Florence-2', () => {
  beforeEach(() => {
    hub.loads.length = hub.prompts.length = hub.generations.length = 0;
    hub.failures = 0;
  });

  it('captions images and loads the model once', async () => {
    const model = t.captioner(ID, { device: 'wasm' });
    const { captions } = await model.doCaption({ images: [IMAGE, new Blob(['x'])] });
    expect(captions).toEqual(['Two men play soccer.', 'Two men play soccer.']);
    expect(hub.loads).toEqual([
      { id: ID, options: expect.objectContaining({ device: 'wasm', dtype: 'fp32', revision: 'main' }) },
    ]);
  });

  it('limits the caption with `maxLength`', async () => {
    await t.captioner(ID).doCaption({ images: [IMAGE], maxLength: 12 });
    expect(hub.generations[0]!.max_new_tokens).toBe(12);
  });

  it('answers each question about a document', async () => {
    const { answers } = await t
      .documentQA(ID)
      .doAskDocument({ document: IMAGE, questions: ['What is the number?', 'Unknown?'] });
    expect(hub.prompts).toEqual(['<DocVQA>What is the number?', '<DocVQA>Unknown?']);
    expect(answers.map((a) => a.answer)).toEqual(['4821', 'No answer found']);
  });

  it('loads the 8-bit files with the QDQ optimizations off', async () => {
    await t.captioner(ID, { quantized: true }).doCaption({ images: [IMAGE] });
    expect(hub.loads[0]!.options).toMatchObject({
      dtype: 'q8',
      session_options: { extra: { session: { disable_quant_qdq: '1' } } },
    });
  });

  it('loads again after a failed load', async () => {
    hub.failures = 1;
    const model = t.captioner(ID);
    await expect(model.doCaption({ images: [IMAGE] })).rejects.toThrow('network');
    expect((await model.doCaption({ images: [IMAGE] })).captions).toEqual(['Two men play soccer.']);
  });

  it('leaves other models on their pipelines', async () => {
    const caption = await t.captioner('Xenova/vit-gpt2-image-captioning').doCaption({ images: [IMAGE] });
    const answer = await t
      .documentQA('Xenova/donut-base-finetuned-docvqa')
      .doAskDocument({ document: IMAGE, questions: ['q'] });
    expect(caption.captions).toEqual(['pipeline caption']);
    expect(answer.answers[0]!.answer).toBe('pipeline answer');
    expect(hub.loads).toEqual([]);
  });
});
