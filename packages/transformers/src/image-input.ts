/**
 * Image Input Conversion
 *
 * @packageDocumentation
 */

import type { RawImage } from '@huggingface/transformers';
import type { ImageInput } from '@localmode/core';

/**
 * Convert an image input to a form that Transformers.js can read.
 *
 * Its pipelines and `RawImage.read()` take a URL, a `Blob` or a `RawImage`, and
 * reject `ArrayBuffer` and `ImageData`.
 *
 * @param image - Image as a URL, data URI, `Blob`, `ArrayBuffer` or `ImageData`
 * @returns The same image as a string, `Blob` or `RawImage`
 */
export async function toReadableImage(image: ImageInput): Promise<string | Blob | RawImage> {
  if (image instanceof ArrayBuffer) {
    return new Blob([image]);
  }
  if (typeof ImageData !== 'undefined' && image instanceof ImageData) {
    const { RawImage } = await import('@huggingface/transformers');
    return new RawImage(image.data, image.width, image.height, 4);
  }
  return image as string | Blob;
}

/**
 * Decode an image input to pixels, for code that calls an image processor itself
 * instead of a pipeline.
 *
 * @param image - Image as a URL, data URI, `Blob`, `ArrayBuffer` or `ImageData`
 * @returns The decoded image
 */
export async function decodeImage(image: ImageInput): Promise<RawImage> {
  const { RawImage } = await import('@huggingface/transformers');
  return RawImage.read(await toReadableImage(image));
}
