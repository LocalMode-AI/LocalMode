/**
 * Every download size printed next to a Transformers.js model id in a block, and
 * every size in the core model registry, must match the files the provider
 * downloads by default. `MEASURED_MB` holds those sums in decimal MB: the ONNX
 * files of the default dtype plus the tokenizer, as listed by the Hugging Face API.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getModelRegistry } from '@localmode/core';
import { describe, expect, it } from 'vitest';

const MEASURED_MB: Record<string, number> = {
  'Xenova/bge-small-en-v1.5': 133.8,
  'Xenova/all-MiniLM-L6-v2': 91.1,
  'Xenova/bge-base-en-v1.5': 436.6,
  'Snowflake/snowflake-arctic-embed-xs': 91,
  // These have no full-precision file; the blocks load the 8-bit one.
  'LocalMode-AI/paraphrase-multilingual-MiniLM-L12-v2-compact': 49.9,
  'LocalMode-AI/multilingual-clip-vit-b-32-text-compact': 49.9,
  'LocalMode-AI/hs-rerank-1-compact': 59.8,
  'Xenova/ms-marco-MiniLM-L-6-v2': 91.7,
  'Xenova/bge-reranker-base': 1130,
  'Xenova/distilbert-base-uncased-finetuned-sst-2-english': 268.6,
  'Xenova/mobilebert-uncased-mnli': 99.8,
  'Xenova/bert-base-NER': 432,
  'Xenova/trocr-small-printed': 251,
  'onnx-community/GLM-OCR-ONNX': 1307,
  'onnx-community/LightOnOCR-2-1B-ONNX': 1320,
  'Xenova/distilbert-base-cased-distilled-squad': 261.6,
  'Xenova/donut-base-finetuned-docvqa': 821,
  'Xenova/whisper-tiny.en': 154,
  'onnx-community/moonshine-tiny-ONNX': 113,
  'onnx-community/moonshine-base-ONNX': 251,
  'Xenova/distilbart-cnn-6-6': 1130,
  'onnx-community/Kokoro-82M-v1.0-ONNX': 93,
  'onnx-community/ModernBERT-base-ONNX': 603,
  'onnx-community/granite-4.0-350m-ONNX-web': 580,
  'onnx-community/Llama-3.2-1B-Instruct-ONNX': 1704,
  // The photo library loads the image and the text encoder of these two apart.
  'Xenova/clip-vit-base-patch32': 1210,
  'Xenova/siglip-base-patch16-224': 1630,
  'Xenova/swin2SR-lightweight-x2-64': 8,
  'Xenova/swin2SR-classical-sr-x4-64': 55,
  'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr': 53,
};

const TOLERANCE = 0.03;
const BLOCKS_DIR = join(import.meta.dirname, '../src/app/blocks');

/** `~1.13 GB` → 1130. */
function toMB(label: string): number {
  const match = /([\d.]+)[\s\u00a0\u202f]*(MB|GB)/.exec(label);
  if (!match) return Number.NaN;
  return Number(match[1]) * (match[2] === 'GB' ? 1000 : 1);
}

/** Pairs each model id in a block source with the size written beside it. */
function sizeLabels(source: string): { id: string; label: string }[] {
  const pairs: { id: string; label: string }[] = [];
  for (const m of source.matchAll(/(?:id|modelId): '([^']+)',[^{}]*?\bsize: '([^']+)'/g)) {
    pairs.push({ id: m[1]!, label: m[2]! });
  }
  for (const m of source.matchAll(/'([\w.-]+\/[\w.-]+)': \{[^{}]*?\bsize: '([^']+)'/g)) {
    pairs.push({ id: m[1]!, label: m[2]! });
  }
  for (const m of source.matchAll(/const (\w+?)(?:_ID)? =\s*'([\w.-]+\/[\w.-]+)'/g)) {
    const size = new RegExp(`const ${m[1]}_SIZE = '([^']+)'`).exec(source);
    if (size) pairs.push({ id: m[2]!, label: size[1]! });
  }
  return pairs;
}

const labels = (readdirSync(BLOCKS_DIR, { recursive: true }) as string[])
  .filter((file) => file.endsWith('.tsx'))
  .flatMap((file) =>
    sizeLabels(readFileSync(join(BLOCKS_DIR, file), 'utf8')).map((pair) => ({ file, ...pair })),
  )
  .filter(({ id }) => id in MEASURED_MB);

describe('model size labels', () => {
  it('finds the labels of the blocks', () => {
    expect(labels.length).toBeGreaterThan(30);
  });

  it.each(labels)('$file: $id says $label', ({ id, label }) => {
    const measured = MEASURED_MB[id]!;
    expect(Math.abs(toMB(label) - measured) / measured).toBeLessThan(TOLERANCE);
  });

  it('core model registry sizes match the default download', () => {
    const wrong = getModelRegistry()
      .filter((entry) => entry.provider === 'transformers' && entry.modelId in MEASURED_MB)
      // The registry lists CLIP and SigLIP for embeddings, one combined file.
      .filter((entry) => !/clip|siglip/i.test(entry.modelId))
      .filter((entry) => {
        const measured = MEASURED_MB[entry.modelId]!;
        return Math.abs(entry.sizeMB - measured) / measured >= TOLERANCE;
      })
      .map((entry) => `${entry.modelId}: ${entry.sizeMB} MB`);
    expect(wrong).toEqual([]);
  });
});
