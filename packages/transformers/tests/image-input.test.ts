// @vitest-environment node
/**
 * Every kind of `ImageInput` reaches the model as a decoded image.
 *
 * The real Transformers.js image decoder and CLIP image processor run here. Only the
 * model weights are replaced: the mocked vision model returns what the processor gave
 * it, so a picture that is not decoded, or decoded wrongly, changes the result.
 */

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { deflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { classifyImage, embedImage, embedManyImages } from '@localmode/core';
import type { ImageInput } from '@localmode/core';

vi.mock('@huggingface/transformers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@huggingface/transformers')>();
  const processor = new actual.CLIPImageProcessor({
    do_resize: false,
    do_center_crop: false,
    do_normalize: false,
    do_rescale: true,
    do_convert_rgb: true,
    image_mean: [0, 0, 0],
    image_std: [1, 1, 1],
  } as never);
  const pixels = (tensor: { data: Float32Array }) => Float32Array.from(tensor.data);
  return {
    ...actual,
    AutoProcessor: { from_pretrained: async () => processor },
    CLIPVisionModelWithProjection: {
      from_pretrained: async () => async (inputs: { pixel_values: { data: Float32Array } }) => {
        const data = pixels(inputs.pixel_values);
        return { image_embeds: { data, dims: [1, data.length] } };
      },
    },
    // Like the real image pipelines, which read their input with `RawImage.read`
    pipeline: async () => async (input: never) => {
      const image = (await actual.RawImage.read(input)).rgb();
      return [{ label: Array.from(image.data).join(','), score: 1 }];
    },
  };
});

import { transformers } from '../src/index.js';

/** Node has no ImageData; this is the part of it that browsers define. */
class NodeImageData {
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
  ) {}
}

const WIDTH = 2;
const HEIGHT = 2;
const RGB = [255, 0, 0, 0, 255, 0, 0, 0, 255, 51, 102, 204];
/** The picture as the vision model must receive it: channels first, 0 to 1, unit length. */
const EXPECTED = (() => {
  const planes = [0, 1, 2].flatMap((c) => [0, 1, 2, 3].map((p) => RGB[p * 3 + c]! / 255));
  const norm = Math.hypot(...planes);
  return planes.map((v) => v / norm);
})();

function crc32(bytes: Buffer): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

/** A real, lossless PNG file of the picture. */
function pngBytes(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.from([0, 0, 0, WIDTH, 0, 0, 0, HEIGHT, 8, 2, 0, 0, 0]);
  const rows = Buffer.from([0, ...RGB.slice(0, 6), 0, ...RGB.slice(6)]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Address of a local web server that sends the picture. */
let address = '';

const inputs: Record<string, () => ImageInput> = {
  'web address': () => address,
  Blob: () => new Blob([new Uint8Array(pngBytes())], { type: 'image/png' }),
  File: () => new File([new Uint8Array(pngBytes())], 'photo.png', { type: 'image/png' }),
  ArrayBuffer: () => new Uint8Array(pngBytes()).buffer,
  ImageData: () =>
    new NodeImageData(
      Uint8ClampedArray.from([0, 1, 2, 3].flatMap((p) => [...RGB.slice(p * 3, p * 3 + 3), 255])),
      WIDTH,
      HEIGHT,
    ) as unknown as ImageInput,
};

beforeAll(async () => {
  vi.stubGlobal('ImageData', NodeImageData);
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'image/png' });
    response.end(pngBytes());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/photo.png`;
  return () => {
    server.close();
    vi.unstubAllGlobals();
  };
});

describe('image inputs', () => {
  it.each(Object.keys(inputs))('embedImage() decodes a %s', async (kind) => {
    const model = transformers.multimodalEmbedding('Xenova/clip-vit-base-patch32');
    const { embedding } = await embedImage({ model, image: inputs[kind]!(), maxRetries: 0 });
    expect(embedding).toHaveLength(EXPECTED.length);
    EXPECTED.forEach((value, i) => expect(embedding[i]).toBeCloseTo(value, 5));
  });

  it('embedManyImages() accepts a mix of kinds', async () => {
    const model = transformers.multimodalEmbedding('Xenova/clip-vit-base-patch32');
    const images = Object.values(inputs).map((make) => make());
    const { embeddings } = await embedManyImages({ model, images, maxRetries: 0 });
    expect(embeddings).toHaveLength(images.length);
    for (const embedding of embeddings) {
      EXPECTED.forEach((value, i) => expect(embedding[i]).toBeCloseTo(value, 5));
    }
  });

  it.each(Object.keys(inputs))('the image pipelines get a readable %s', async (kind) => {
    const model = transformers.imageClassifier('Xenova/mobilevit-small');
    const { predictions } = await classifyImage({ model, image: inputs[kind]!(), maxRetries: 0 });
    expect(predictions[0]!.label).toBe(RGB.join(','));
  });
});
