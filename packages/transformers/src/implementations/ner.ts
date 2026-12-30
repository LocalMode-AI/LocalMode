/**
 * Transformers NER Model Implementation
 *
 * Implements NERModel interface using Transformers.js
 *
 * @packageDocumentation
 */

import type { NERModel, NERResultItem, Entity, NERUsage } from '@localmode/core';
import type { ModelSettings, TransformersDevice, ModelLoadProgress } from '../types.js';
import { installResilientModelCache } from '../resilient-cache.js';
import { retryableLoad } from '../retryable-load.js';

// Dynamic import types
type TokenClassificationPipeline = Awaited<
  ReturnType<typeof import('@huggingface/transformers').pipeline<'token-classification'>>
>;

/** One token of the raw pipeline output; `index` counts the special tokens too. */
interface TokenPrediction {
  index: number;
  entity: string;
  score: number;
}

/**
 * A stretch of the original text the tokenizer never joins with its neighbors:
 * a word without its hyphens and apostrophes, a Han character (each is a word
 * to these tokenizers), or any other single character.
 */
interface Unit {
  start: number;
  end: number;
  kind: 'word' | 'han' | 'symbol';
  /** What the model reads for this unit. */
  input: string;
}

/** The entity a unit belongs to. */
interface UnitLabel {
  type: string;
  /** Whether the model starts a new entity here. */
  begins: boolean;
  /** Score of its first labeled token; absent when the unit only has the label of its word. */
  score?: number;
}

/**
 * Invisible characters count as part of a word, because the tokenizer drops
 * them. Very long words are cut, so that no unit exceeds the model's limit.
 */
const UNIT =
  /(\p{Script=Han})|((?:(?!\p{Script=Han})(?:[\p{L}\p{M}\p{N}\p{Cf}\p{Co}\uFFFD]|(?!\s)\p{Cc})){1,100})|\S/gu;

/** Characters that join the parts of one word: Anne-Marie, O'Brien, Gal·la. */
const JOINER = /^[-\u2010\u2011'’‘`´·]$/;

/** Characters the tokenizer glues to the word next to them, which makes the word unknown to the model. */
const GLUED_SYMBOL = /[^\p{P}\x21-\x7E]/u;

/** Tokenizer files without a real limit carry a placeholder near 1e30. */
const LARGEST_REAL_TOKEN_LIMIT = 1_000_000;

/** Tokens that two consecutive windows of a long text share, so that every name has context. */
const WINDOW_OVERLAP = 64;

function splitIntoUnits(text: string): Unit[] {
  return Array.from(text.matchAll(UNIT), (match) => {
    const [value, han, word] = match;
    const start = match.index;
    const kind = han !== undefined ? 'han' : word !== undefined ? 'word' : 'symbol';
    let input = value;
    // An emoji can leave an invisible mark (U+FE0F) at the start of the next word
    if (kind === 'word') input = value.normalize('NFC').replace(/^\p{M}+/u, '');
    else if (kind === 'symbol' && GLUED_SYMBOL.test(value)) input = ` ${value} `;
    return { start, end: start + value.length, kind, input };
  });
}

/** The most tokens one sequence may hold, special tokens included. */
function tokenLimit(pipe: TokenClassificationPipeline): number {
  const declared = pipe.tokenizer.model_max_length;
  const positions = (pipe.model?.config as { max_position_embeddings?: unknown } | undefined)
    ?.max_position_embeddings;
  return Math.min(
    declared > 0 && declared <= LARGEST_REAL_TOKEN_LIMIT ? declared : Infinity,
    typeof positions === 'number' && positions > 0 ? positions : Infinity
  );
}

/** Split a label such as `B-PER` into its position prefix and type. */
function parseLabel(label: string): { type: string; begins: boolean } {
  const match = /^([BIES])-(.+)$/.exec(label);
  return match
    ? { type: match[2], begins: match[1] === 'B' || match[1] === 'S' }
    : { type: label, begins: false };
}

/**
 * Run the model over all units and return the label of each, or undefined for
 * units outside every entity.
 *
 * The pipeline cuts a text at the model's token limit without a word, so a long
 * text is read in windows that overlap. In the overlap each window decides the
 * half that is farther from its edge.
 */
async function labelUnits(
  pipe: TokenClassificationPipeline,
  text: string,
  units: Unit[],
  abortSignal?: AbortSignal
): Promise<Array<UnitLabel | undefined>> {
  const { tokenizer } = pipe;
  const encode = (value: string, special = false): number[] =>
    tokenizer(value, { add_special_tokens: special, return_tensor: false }).input_ids as number[];

  const known = new Map<string, number[]>();
  const alone = units.map(({ input }) => {
    let ids = known.get(input);
    if (!ids) known.set(input, (ids = encode(input)));
    return ids;
  });

  const capacity = tokenLimit(pipe) - encode('', true).length;
  const overlap = Math.min(WINDOW_OVERLAP, Math.floor(capacity / 4));
  const labels: Array<UnitLabel | undefined> = new Array(units.length).fill(undefined);

  let from = 0;
  let decided = 0;
  while (decided < units.length) {
    abortSignal?.throwIfAborted();

    let to = from;
    for (let tokens = 0; to < units.length; to++) {
      tokens += alone[to].length;
      if (tokens > capacity && to > from) break;
    }

    // The text of the window, and where each unit ends in it
    let input = '';
    let ids: number[] = [];
    let ends: number[] = [];
    for (;;) {
      input = '';
      ends = [];
      for (let u = from; u < to; u++) {
        if (u > from) input += text.slice(units[u - 1].end, units[u].start);
        input += units[u].input;
        ends.push(input.length);
      }
      ids = encode(input);
      if (ids.length <= capacity || to - from <= 1) break;
      to -= Math.ceil((to - from) / 10);
    }

    // Number of tokens up to the end of each unit. Tokenizers that treat a word
    // differently in context need the longer way.
    const window = alone.slice(from, to);
    const flat = window.flat();
    const additive = flat.length === ids.length && flat.every((id, i) => id === ids[i]);
    let counted = 0;
    const tokenEnds = additive
      ? window.map((own) => (counted += own.length))
      : ends.map((end) => encode(input.slice(0, end)).length);
    // Text such as "[SEP]" is one token, but its beginning alone is several
    for (let u = tokenEnds.length - 2; u >= 0; u--) {
      tokenEnds[u] = Math.min(tokenEnds[u], tokenEnds[u + 1]);
    }

    const last = to === units.length;
    let next = to;
    if (!last) {
      for (let tokens = 0; next - 1 > from; next--) {
        tokens += alone[next - 1].length;
        if (tokens > overlap) break;
      }
    }
    const decideTo = last ? to : Math.max(decided + 1, Math.ceil((next + to) / 2));

    if (ids.length > 0) {
      const sequence = encode(input, true);
      const lead = Math.max(
        0,
        sequence.findIndex((_, i) => ids.every((id, k) => sequence[i + k] === id))
      );
      const output = (await pipe(input, { ignore_labels: [] })) as unknown as TokenPrediction[];
      const byToken = new Map(output.map((token) => [token.index - lead, token]));

      for (let u = decided; u < decideTo; u++) {
        const tokens: TokenPrediction[] = [];
        for (let t = u > from ? tokenEnds[u - from - 1] : 0; t < tokenEnds[u - from]; t++) {
          const token = byToken.get(t);
          if (token) tokens.push(token);
        }
        labels[u] = labelOf(tokens);
      }
    }

    decided = decideTo;
    from = next;
  }

  return labels;
}

/** The label of a unit is that of its first labeled token: models are trained on the start of each word. */
function labelOf(tokens: TokenPrediction[]): UnitLabel | undefined {
  const first = tokens.find(({ entity }) => entity !== 'O');
  return first && { ...parseLabel(first.entity), score: first.score };
}

/**
 * Give all parts of a word the label of its first labeled part, so that no
 * entity ends inside a word. A possessive 's stays outside.
 */
function completeWords(
  text: string,
  units: Unit[],
  labels: Array<UnitLabel | undefined>
): Array<UnitLabel | undefined> {
  const result = [...labels];
  const valueOf = (u: number) => text.slice(units[u].start, units[u].end);
  const isWordAfter = (u: number, end: number) =>
    u < units.length && units[u].kind === 'word' && units[u].start === end;

  for (let first = 0, next = 0; first < units.length; first = next) {
    next = first + 1;
    if (units[first].kind !== 'word') continue;

    let last = first;
    for (;;) {
      if (isWordAfter(last + 1, units[last].end)) {
        last += 1;
      } else if (isWordAfter(last + 2, units[last].end + 1) && JOINER.test(valueOf(last + 1))) {
        last += 2;
      } else break;
    }
    next = last + 1;

    if (last > first && !labels[last] && /^['’‘`´]s$/i.test(valueOf(last - 1) + valueOf(last))) {
      last -= 2;
    }
    const label = labels.slice(first, last + 1).find((l) => l !== undefined);
    if (!label) continue;
    result[first] = label;
    for (let u = first + 1; u <= last; u++) result[u] = { type: label.type, begins: false };
  }
  return result;
}

/** Join neighboring units of one entity. Punctuation can continue an entity but not start one. */
function groupEntities(
  text: string,
  units: Unit[],
  labels: Array<UnitLabel | undefined>
): Entity[] {
  const groups: Array<{ type: string; start: number; end: number; scores: number[] }> = [];
  let previous = -1;
  units.forEach((unit, u) => {
    const label = labels[u];
    if (!label) return;
    const open = previous === u - 1 ? groups[groups.length - 1] : undefined;
    if (open?.type === label.type && (unit.kind === 'symbol' || !label.begins)) {
      open.end = unit.end;
      if (label.score !== undefined) open.scores.push(label.score);
    } else if (unit.kind === 'symbol') {
      return;
    } else {
      groups.push({
        type: label.type,
        start: unit.start,
        end: unit.end,
        scores: label.score === undefined ? [] : [label.score],
      });
    }
    previous = u;
  });

  return groups.map(({ type, start, end, scores }) => ({
    text: text.slice(start, end),
    type,
    start,
    end,
    score: scores.reduce((sum, score) => sum + score, 0) / scores.length,
  }));
}

/**
 * NER model implementation using Transformers.js
 *
 * Every entity covers whole words, and `text` is exactly the stretch of the
 * input between `start` and `end`. Texts of any length are read to their end.
 */
export class TransformersNERModel implements NERModel {
  readonly modelId: string;
  readonly provider = 'transformers';
  readonly entityTypes: string[] = ['PERSON', 'ORG', 'LOC', 'MISC'];

  private pipeline: TokenClassificationPipeline | null = null;
  private loadPromise: Promise<TokenClassificationPipeline> | null = null;

  constructor(
    private baseModelId: string,
    private settings: {
      device?: TransformersDevice;
      revision?: string;
      quantized?: boolean;
      onProgress?: (progress: ModelLoadProgress) => void;
    } = {}
  ) {
    this.modelId = `transformers:${baseModelId}`;
  }

  private async loadPipeline(): Promise<TokenClassificationPipeline> {
    if (this.pipeline) {
      return this.pipeline;
    }

    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = retryableLoad(
      async () => {
        const { pipeline, env } = await import('@huggingface/transformers');

        // Suppress ONNX runtime warnings about node execution providers
        env.backends.onnx.logLevel = 'error';
        installResilientModelCache(env);

        const pipe = await pipeline('token-classification', this.baseModelId, {
          device: this.settings.device ?? 'auto',
          dtype: this.settings.quantized === true ? 'q8' : 'fp32',
          revision: this.settings.revision ?? 'main',
          progress_callback: this.settings.onProgress,
        });

        this.pipeline = pipe;
        return pipe;
      },
      () => {
        this.loadPromise = null;
      }
    );

    return this.loadPromise;
  }

  async doExtract(options: {
    texts: string[];
    abortSignal?: AbortSignal;
    headers?: Record<string, string>;
    providerOptions?: Record<string, Record<string, unknown>>;
  }): Promise<{
    results: NERResultItem[];
    usage: NERUsage;
  }> {
    const { texts, abortSignal } = options;
    const startTime = Date.now();

    abortSignal?.throwIfAborted();

    const pipe = await this.loadPipeline();

    abortSignal?.throwIfAborted();

    const results: NERResultItem[] = [];
    let totalTokens = 0;

    for (const text of texts) {
      abortSignal?.throwIfAborted();

      const units = splitIntoUnits(text);
      const labels = await labelUnits(pipe, text, units, abortSignal);
      const entities = groupEntities(text, units, completeWords(text, units, labels));

      results.push({ entities });

      totalTokens += Math.ceil(text.split(/\s+/).length * 1.3);
    }

    return {
      results,
      usage: {
        inputTokens: totalTokens,
        durationMs: Date.now() - startTime,
      },
    };
  }
}

/**
 * Create a NER model using Transformers.js
 */
export function createNERModel(modelId: string, settings?: ModelSettings): TransformersNERModel {
  return new TransformersNERModel(modelId, settings);
}
