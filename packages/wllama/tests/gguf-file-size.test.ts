/**
 * `parseGGUFMetadata()` reports the size of the file it inspected.
 *
 * Each case encodes a real GGUF v3 file, serves it through a `fetch` stand-in
 * that honours `Range`, and compares the reported size with the byte length of
 * that file. The GGUF parser (`@huggingface/gguf`) is the real one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GGMLFileQuantizationType, GGMLQuantizationType } from '@huggingface/gguf';
import { mapQuantizationType, parseGGUFMetadata } from '../src/index.js';

const URL = 'https://example.com/model.gguf';

interface TestTensor {
  name: string;
  /** Element count per dimension */
  shape: number[];
  /** `ggml_type` of the tensor, as the file stores it */
  type: GGMLQuantizationType;
  /** Encoded size, from the block layout ggml documents for the type */
  bytes: number;
}

/** Encodes a GGUF v3 file: header, metadata, tensor table and zeroed tensor data. */
function encodeGGUF(fileType: number, tensors: TestTensor[], alignment = 32): Uint8Array {
  const out: number[] = [];
  const u32 = (n: number) => out.push(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
  const u64 = (n: number) => {
    u32(n >>> 0);
    u32(Math.floor(n / 2 ** 32));
  };
  const str = (s: string) => {
    const bytes = new TextEncoder().encode(s);
    u64(bytes.length);
    out.push(...bytes);
  };
  const pad = (n: number) => Math.ceil(n / alignment) * alignment;

  out.push(0x47, 0x47, 0x55, 0x46);
  u32(3);
  u64(tensors.length);
  u64(4);
  str('general.architecture');
  u32(8);
  str('llama');
  str('general.file_type');
  u32(4);
  u32(fileType);
  str('general.alignment');
  u32(4);
  u32(alignment);
  str('llama.context_length');
  u32(4);
  u32(4096);

  let offset = 0;
  for (const tensor of tensors) {
    str(tensor.name);
    u32(tensor.shape.length);
    tensor.shape.forEach(u64);
    u32(tensor.type);
    u64(offset);
    offset += pad(tensor.bytes);
  }

  const file = new Uint8Array(pad(out.length) + offset);
  file.set(out);
  return file;
}

/** Serves `file` with HTTP Range support and records the ranges asked for. */
function serve(file: Uint8Array): string[] {
  const ranges: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('Range');
    ranges.push(range ?? 'none');
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(range ?? '') ?? [];
    return new Response(file.slice(Number(from), Number(to) + 1), { status: 206 });
  });
  return ranges;
}

describe('parseGGUFMetadata() file size', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is exact for a Q4_K_M file, which mixes Q4_K, Q6_K and F32 tensors', async () => {
    const T = GGMLQuantizationType;
    const file = encodeGGUF(GGMLFileQuantizationType.Q4_K_M, [
      { name: 'token_embd.weight', shape: [256, 1000], type: T.Q4_K, bytes: 1000 * 144 },
      { name: 'blk.0.attn_norm.weight', shape: [256], type: T.F32, bytes: 256 * 4 },
      { name: 'blk.0.ffn_down.weight', shape: [256, 512], type: T.Q6_K, bytes: 512 * 210 },
      { name: 'output.weight', shape: [256, 1000], type: T.Q6_K, bytes: 1000 * 210 },
    ]);
    serve(file);

    const metadata = await parseGGUFMetadata(URL);

    expect(metadata.quantization).toBe('Q4_K_M');
    expect(metadata.fileSize).toBe(file.length);
  });

  it.each([
    ['F32', GGMLQuantizationType.F32, 1, 4],
    ['F16', GGMLQuantizationType.F16, 1, 2],
    ['BF16', GGMLQuantizationType.BF16, 1, 2],
    ['Q4_0', GGMLQuantizationType.Q4_0, 32, 18],
    ['Q4_1', GGMLQuantizationType.Q4_1, 32, 20],
    ['Q5_0', GGMLQuantizationType.Q5_0, 32, 22],
    ['Q5_1', GGMLQuantizationType.Q5_1, 32, 24],
    ['Q8_0', GGMLQuantizationType.Q8_0, 32, 34],
    ['Q2_K', GGMLQuantizationType.Q2_K, 256, 84],
    ['Q3_K', GGMLQuantizationType.Q3_K, 256, 110],
    ['Q4_K', GGMLQuantizationType.Q4_K, 256, 144],
    ['Q5_K', GGMLQuantizationType.Q5_K, 256, 176],
    ['Q6_K', GGMLQuantizationType.Q6_K, 256, 210],
    ['IQ2_XXS', GGMLQuantizationType.IQ2_XXS, 256, 66],
    ['IQ2_XS', GGMLQuantizationType.IQ2_XS, 256, 74],
    ['IQ2_S', GGMLQuantizationType.IQ2_S, 256, 82],
    ['IQ3_XXS', GGMLQuantizationType.IQ3_XXS, 256, 98],
    ['IQ3_S', GGMLQuantizationType.IQ3_S, 256, 110],
    ['IQ4_NL', GGMLQuantizationType.IQ4_NL, 32, 18],
    ['IQ4_XS', GGMLQuantizationType.IQ4_XS, 256, 136],
    ['IQ1_S', GGMLQuantizationType.IQ1_S, 256, 50],
    ['IQ1_M', GGMLQuantizationType.IQ1_M, 256, 56],
    ['TQ1_0', GGMLQuantizationType.TQ1_0, 256, 54],
    ['TQ2_0', GGMLQuantizationType.TQ2_0, 256, 66],
  ])('is exact when the last tensor is %s', async (_name, type, blockElements, blockBytes) => {
    const file = encodeGGUF(0, [
      { name: 'norm', shape: [8], type: GGMLQuantizationType.F32, bytes: 32 },
      { name: 'last', shape: [512, 30], type, bytes: ((512 * 30) / blockElements) * blockBytes },
    ]);
    serve(file);
    expect((await parseGGUFMetadata(URL)).fileSize).toBe(file.length);
  });

  it('honours the alignment the file declares', async () => {
    const file = encodeGGUF(
      GGMLFileQuantizationType.F32,
      [
        { name: 'a', shape: [3], type: GGMLQuantizationType.F32, bytes: 12 },
        { name: 'b', shape: [5], type: GGMLQuantizationType.F32, bytes: 20 },
      ],
      64
    );
    serve(file);
    expect((await parseGGUFMetadata(URL)).fileSize).toBe(file.length);
  });

  it('reads the file header in 2 MB ranges', async () => {
    const ranges = serve(
      encodeGGUF(0, [{ name: 'a', shape: [8], type: GGMLQuantizationType.F32, bytes: 32 }])
    );
    await parseGGUFMetadata(URL);
    expect(ranges).toEqual(['bytes=0-1999999']);
  });
});

describe('mapQuantizationType()', () => {
  it('names every file type llama.cpp still writes the way llama.cpp does', () => {
    // Types 4 to 6 and 33 to 35 were removed from llama.cpp; numbers from 1000
    // up are naming aliases that no file stores.
    const removed = new Set([4, 5, 6, 33, 34, 35]);
    const expected = Object.entries(GGMLFileQuantizationType)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
      .filter(([, value]) => value < 1000 && !removed.has(value));
    expect(expected.length).toBeGreaterThan(25);
    for (const [name, value] of expected) {
      expect([value, mapQuantizationType(value)]).toEqual([value, name]);
    }
  });
});
