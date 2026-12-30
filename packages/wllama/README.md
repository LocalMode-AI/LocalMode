# @localmode/wllama

wllama provider for [LocalMode](https://localmode.dev) -- run any GGUF model in the browser via llama.cpp compiled to WebAssembly.

[![npm](https://img.shields.io/npm/v/@localmode/wllama)](https://www.npmjs.com/package/@localmode/wllama)
[![license](https://img.shields.io/npm/l/@localmode/wllama)](../../LICENSE)

[![Docs](https://img.shields.io/badge/Docs-LocalMode.dev-red)](https://localmode.dev/docs/wllama)
[![UI Components](https://img.shields.io/badge/UI_Components-LocalMode.ai-green)](https://localmode.ai)
[![Blocks & Apps](https://img.shields.io/badge/Blocks_&_Apps-LocalMode.ai-purple)](https://localmode.ai/blocks)

## Features

- Run any of the 160,000+ GGUF models from HuggingFace
- Works in all modern browsers (no WebGPU required, only WASM)
- 30 curated models: 25 language (including 4 vision-language, 2 reasoning), 3 embedding, 2 reranker
- **True streaming** via `createChatCompletion({ stream: true })` for real token-by-token output, for `messages` and bare `prompt` alike
- **Structured output / JSON mode** via `response_format` (text, json_object, json_schema)
- **Reranking** via `wllama.reranker()` with cross-encoder GGUF models (Jina, BGE)
- **Embedding models** via `wllama.embedding()` (nomic-embed, mxbai-embed, bge-small)
- **WebGPU acceleration** on by default where WebGPU exists (`useWebGPU: false` pins the CPU; `nGpuLayers` for layer counts; `gpuAccelerated`/`offloadedLayers` report what llama.cpp did)
- **Tool calling** via `providerOptions.wllama.tools` and `tool_choice`
- **Vision/multimodal** input with `mmprojUrl` for VLMs (Holo2 4B/8B, Gemma 4 E2B/E4B)
- **Reasoning mode** for DeepSeek-R1 style chain-of-thought thinking
- **Performance tuning** -- KV cache quantization, flash attention, speculative decoding
- **Grammar sampling** via GBNF for constrained text output
- **LoRA adapters** for fine-tuned model loading
- **Jinja chat templates** enabled by default for accurate prompt formatting
- **Model management** -- list cached models, clear cache
- GGUF metadata inspection via HTTP Range requests (2 to 10 MB, never the weights)
- **Model discovery** -- search the 160,000+ GGUF repos on HuggingFace and list a repo's `.gguf` files (`searchGGUFModels` / `listGGUFFiles`)
- Browser compatibility checking before downloading multi-GB files
- Auto-detects CORS isolation for multi-threaded inference
- Chrome MV3 extension support (auto-resolves bundled WASM binaries)
- Full AbortSignal cancellation support

## Installation

```bash
pnpm install @localmode/wllama @localmode/core
```

## Quick Start

```typescript
import { generateText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.languageModel(
  'bartowski/Llama-3.2-1B-Instruct-GGUF:Llama-3.2-1B-Instruct-Q4_K_M.gguf'
);

const { text } = await generateText({
  model,
  prompt: 'Explain quantum computing in simple terms.',
});

console.log(text);
```

## True Streaming

`doStream()` uses `createChatCompletion({ stream: true })` for real token-by-token streaming. Each token is yielded as it arrives from the WASM backend -- no buffering. A bare `prompt` (no `messages` or `systemPrompt`) is sent as a single user turn through the GGUF's chat template, so it streams the same way. Only raw untemplated completion (`providerOptions.wllama.raw`, or a base GGUF that ships no chat template) has no streaming surface and is delivered as a single chunk via `doGenerate()`. See [Prompt Handling](#prompt-handling).

```typescript
import { streamText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M');

const result = await streamText({
  model,
  messages: [{ role: 'user', content: 'Write a haiku about the sea.' }],
});

for await (const chunk of result.stream) {
  process.stdout.write(chunk.text); // real token-by-token output
}
```

## Prompt Handling

A bare `prompt` is one user turn, exactly as the webllm, transformers, and litert providers treat it: `doGenerate()` and `doStream()` wrap it in the GGUF's chat template via `createChatCompletion`, so an instruct model sees the same formatting it was trained on and streams token by token. Raw untemplated completion (`createCompletion`, single-chunk delivery) is used only when you ask for it with `providerOptions.wllama.raw`, or automatically when the GGUF ships no chat template (`getChatTemplate()` is null -- a base model, where wrapping the prompt would be wrong).

```typescript
import { generateText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M');

// A bare prompt is a single user turn through the chat template
const { text } = await generateText({ model, prompt: 'Summarize the plot of Hamlet.' });

// Raw untemplated completion (base models, or a prompt you formatted yourself)
const { text: continuation } = await generateText({
  model,
  prompt: 'Once upon a time',
  providerOptions: { wllama: { raw: true } },
});
```

Two non-sampling chat-completion options pass through `providerOptions.wllama` verbatim on both the generate and stream paths:

```typescript
const { text } = await generateText({
  model,
  prompt: 'Plan the library move.',
  providerOptions: {
    wllama: {
      cache_prompt: false,                              // disable llama.cpp's prompt-KV reuse across requests (on by default)
      chat_template_kwargs: { enable_thinking: false }, // variables the model's Jinja chat template reads (Qwen3's enable_thinking, for example)
    },
  },
});
```

`cache_prompt: false` makes a repeated prompt pay prefill on every request instead of reusing the cached KV state -- required for honest latency measurements, unnecessary for normal chat.

## GGUF Metadata Inspection

Inspect any GGUF model before downloading:

```typescript
import { parseGGUFMetadata } from '@localmode/wllama';

const metadata = await parseGGUFMetadata(
  'bartowski/Llama-3.2-1B-Instruct-GGUF:Llama-3.2-1B-Instruct-Q4_K_M.gguf'
);

console.log(metadata.architecture);   // 'llama'
console.log(metadata.quantization);   // 'Q4_K_M'
console.log(metadata.contextLength);  // 131072
console.log(metadata.parameterCount); // ~1.24B
```

## GGUF Model Discovery

Search the 160,000+ GGUF repos on HuggingFace and list a repo's `.gguf` files -- an anonymous, cancellable browse surface with no model download:

```typescript
import { searchGGUFModels, listGGUFFiles, HFApiError } from '@localmode/wllama';

// Search GGUF-tagged repos (an empty query browses the top models for the sort).
const { results, nextCursor } = await searchGGUFModels({
  query: 'llama 1b',
  sort: 'downloads', // 'downloads' | 'likes' | 'lastModified'
});

for (const repo of results) {
  console.log(repo.repoId, repo.downloads, repo.likes);
}

// Paginate: pass nextCursor back (with the same query + sort) for page two.
// nextCursor === null means the last page.

// List a repo's .gguf files with byte sizes and parsed quant labels.
const files = await listGGUFFiles('bartowski/Llama-3.2-1B-Instruct-GGUF');
// → [{ filename: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf', sizeBytes: 807694464, quantLabel: 'Q4_K_M' }, …]
```

Both functions support `AbortSignal` (`{ abortSignal }`) so stale searches can be cancelled on keystroke or model switch. Abort rejections propagate untouched (the original `AbortError`, never wrapped). Failures throw a typed `HFApiError`:

```typescript
try {
  await searchGGUFModels({ query, sort: 'downloads' });
} catch (err) {
  if (err instanceof HFApiError) {
    // err.kind is 'rate-limit' (HTTP 429), 'not-found' (404/401/403), or 'network'
    console.warn(err.kind, err.message);
  }
}
```

Pair with `checkGGUFBrowserCompatFromURL` (below) to verify a discovered file can run on the current device before downloading.

## Embedding Models

Generate text embeddings from GGUF embedding models using `wllama.embedding()`:

```typescript
import { embed } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.embedding('nomic-embed-text-v1.5-Q4_K_M');

const { embedding } = await embed({ model, value: 'Hello world' });
console.log(embedding.length); // 768
```

Three curated embedding models are included in the catalog:

| Model | Size | Dimensions | Description |
| ----- | ---- | ---------- | ----------- |
| `nomic-embed-text-v1.5-Q4_K_M` | 84MB | 768 | High-quality text embeddings for semantic search |
| `mxbai-embed-large-v1-Q4_K_M` | 197MB | 1024 | Top-quality English embeddings |
| `bge-small-en-v1.5-Q8_0` | 37MB | 384 | Lightweight English embeddings |

Dimensions are auto-detected from GGUF metadata when not specified.

## Reranking

Rerank search results using cross-encoder GGUF models via `wllama.reranker()`:

```typescript
import { rerank } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.reranker('jina-reranker-v2-base-multilingual-Q4_K_M');

const { results } = await rerank({
  model,
  query: 'machine learning frameworks',
  documents: [
    'PyTorch is a deep learning framework',
    'A recipe for chocolate cake',
    'TensorFlow supports distributed training',
    'The weather forecast for tomorrow',
  ],
});

// Results sorted by relevance score
for (const r of results) {
  console.log(`[${r.score.toFixed(3)}] ${r.text}`);
}
```

Two curated reranker models are included in the catalog:

| Model | Size | Context | Description |
| ----- | ---- | ------- | ----------- |
| `jina-reranker-v2-base-multilingual-Q4_K_M` | 222MB | 1K | Jina Reranker v2, multilingual cross-encoder |
| `bge-reranker-v2-m3-Q4_K_M` | 438MB | 8K | BAAI BGE Reranker v2 M3, long-context multilingual |

## Tool Calling

Models that support tool calling (marked with `supportsToolCalling` in the catalog) can use tools via `providerOptions`:

```typescript
import { generateText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M');

const result = await generateText({
  model,
  prompt: 'What is the weather in Tokyo?',
  providerOptions: {
    wllama: {
      tools: [{
        type: 'function',
        function: {
          name: 'get_weather',
          description: 'Get current weather for a city',
          parameters: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
      }],
      tool_choice: 'auto',
    },
  },
});
```

The result includes a `toolCalls` array when the model invokes tools.

## Structured Output / JSON Mode

Constrain model output to valid JSON via `providerOptions.wllama.response_format`. Three modes are available:

```typescript
import { generateText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.languageModel('Qwen2.5-3B-Instruct-Q4_K_M');

// Free-form JSON output
const { text } = await generateText({
  model,
  messages: [{ role: 'user', content: 'List 3 planets as JSON with name and diameter.' }],
  providerOptions: {
    wllama: {
      response_format: { type: 'json_object' },
    },
  },
});

// Schema-constrained JSON output
const { text: structured } = await generateText({
  model,
  messages: [{ role: 'user', content: 'Give me info about Mars.' }],
  providerOptions: {
    wllama: {
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'planet',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              diameter_km: { type: 'number' },
              moons: { type: 'integer' },
            },
            required: ['name', 'diameter_km'],
          },
          strict: true,
        },
      },
    },
  },
});
```

The `WllamaResponseFormat` type is exported for TypeScript consumers.

## Vision / Multimodal

Vision-language models (e.g., Holo2) accept image input alongside text. The model requires an `mmprojUrl` pointing to the vision projection GGUF. Catalog entries for vision models include `mmprojUrl` automatically:

```typescript
import { generateText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

// Catalog entries include mmprojUrl automatically
const model = wllama.languageModel('Holo2-4B-Q4_K_M');
console.log(model.supportsVision); // true

// Pass images as multimodal content parts (base64-encoded)
const { text } = await generateText({
  model,
  messages: [{
    role: 'user',
    content: [
      { type: 'text', text: 'Describe this screenshot.' },
      { type: 'image', data: base64ImageData, mimeType: 'image/png' },
    ],
  }],
});
```

For custom vision models, pass `mmprojUrl` in the model settings:

```typescript
const model = wllama.languageModel('my-repo/my-vlm-GGUF:model.gguf', {
  mmprojUrl: 'https://huggingface.co/my-repo/my-vlm-GGUF/resolve/main/mmproj-f16.gguf',
});
```

To use a vision model for text only, pass `vision: false`. The language model then loads alone: no projector download (557 MB for Gemma 4 E2B), no projector memory (both of wllama's builds use 32-bit memory, so one wasm instance holds at most 4 GiB, and a 3.46 GB GGUF plus its projector did not fit on the CPU in one), and wllama's model cache stays enabled (it is switched off for multi-file sources, which otherwise re-downloads the weights on every load). `supportsVision` reports false and image parts are rejected.

```typescript
const textOnly = wllama.languageModel('Gemma-4-E2B-IT-Q4_K_M', { vision: false });
```

## Audio Input (Experimental)

Models that accept audio content parts can receive audio alongside text. Audio data is passed as base64-encoded strings and converted to ArrayBuffer internally:

```typescript
import { generateText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.languageModel('my-audio-model');

const { text } = await generateText({
  model,
  messages: [{
    role: 'user',
    content: [
      { type: 'text', text: 'Transcribe this audio.' },
      { type: 'audio', data: base64AudioData, mimeType: 'audio/wav' },
    ],
  }],
});
```

> **Note:** Audio support depends on the underlying GGUF model's capabilities. No curated catalog models currently support audio input.

## WebGPU Acceleration

wllama offloads every transformer layer to WebGPU **by default** whenever
the browser exposes `navigator.gpu`; a page that never mentions WebGPU is
already running llama.cpp's WebGPU backend on a WebGPU-capable browser. The
settings decide, and the model reports what llama.cpp actually did:

```typescript
// Default ('auto'): GPU when WebGPU is available, WASM on the CPU otherwise
const model = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M');

// Pure WASM on the CPU, even on a WebGPU browser (n_gpu_layers: 0)
const cpuModel = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M', {
  useWebGPU: false,
});

// Fine-grained control: offload a specific number of layers
const model3 = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M', {
  nGpuLayers: 20, // offload 20 layers; use -1 for all layers, 0 for none
});

// gpuAccelerated and offloadedLayers are on the concrete classes. Before the
// model loads, gpuAccelerated is the prediction from the settings and
// navigator.gpu; after the load it follows llama.cpp's own report
// ("load_tensors: offloaded 31/31 layers to GPU").
import { WllamaLanguageModel } from '@localmode/wllama';
const wllamaModel = new WllamaLanguageModel('Llama-3.2-1B-Instruct-Q4_K_M');
await wllamaModel.doGenerate({ prompt: 'hi' });
console.log(wllamaModel.gpuAccelerated); // true when layers were offloaded
console.log(wllamaModel.offloadedLayers); // { gpu: 17, total: 17 } or null
```

WebGPU settings also work with embedding models:

```typescript
const embedModel = wllama.embedding('nomic-embed-text-v1.5-Q4_K_M', {
  useWebGPU: 'auto',
});
```

## Jinja Chat Templates

wllama uses the model's built-in Jinja chat template for accurate prompt formatting. This is enabled by default (`useJinja: true`). If a model's template causes errors, wllama automatically falls back to raw completion mode.

```typescript
const model = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M', {
  useJinja: false, // disable Jinja templates (use raw completion)
});
```

## Reasoning Mode

Enable chain-of-thought reasoning for DeepSeek-R1 style thinking models:

```typescript
import { generateText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.languageModel('DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M', {
  reasoning: true,
  reasoningFormat: 'deepseek',       // 'none' | 'deepseek-legacy' | 'deepseek'
  reasoningBudgetTokens: 1024,       // limit thinking tokens
});

const { text } = await generateText({
  model,
  messages: [{ role: 'user', content: 'Solve: if 3x + 7 = 22, what is x?' }],
});
```

When streaming, reasoning content is surfaced via `reasoning_content` delta chunks alongside regular content.

## Performance Configuration

### KV Cache Quantization

Reduce memory usage for long contexts by quantizing the KV cache:

```typescript
const model = wllama.languageModel('Llama-3.1-8B-Instruct-Q4_K_M', {
  cacheTypeK: 'q4_0',  // quantize key cache (f32, f16, q8_0, q5_1, q5_0, q4_1, q4_0)
  cacheTypeV: 'q4_0',  // quantize value cache
});
```

### Flash Attention

```typescript
const model = wllama.languageModel('Llama-3.2-3B-Instruct-Q4_K_M', {
  flashAttention: true,
});
```

### Speculative Decoding

Use a smaller draft model for 2-3x faster inference:

```typescript
const model = wllama.languageModel('Llama-3.1-8B-Instruct-Q4_K_M', {
  specDraftModel: 'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf',
  specDraftNgl: -1,     // GPU layers for draft model
  specDraftNMin: 2,     // min draft tokens
  specDraftNMax: 8,     // max draft tokens
  specDraftPMin: 0.5,   // min probability threshold
});
```

## Grammar Sampling

Constrain output to a GBNF grammar for structured text beyond JSON mode:

```typescript
import { generateText } from '@localmode/core';
import { wllama } from '@localmode/wllama';

const model = wllama.languageModel('Qwen2.5-3B-Instruct-Q4_K_M');

const { text } = await generateText({
  model,
  prompt: 'Generate a valid email address',
  providerOptions: {
    wllama: {
      grammar: `root ::= [a-zA-Z0-9._%+-]+ "@" [a-zA-Z0-9.-]+ "." [a-zA-Z]{2,}`,
    },
  },
});
```

## Model Management

List and clear cached GGUF models stored in the browser's OPFS:

```typescript
import { listCachedModels, clearAllModelCache, deleteModelCache, isModelCached, refreshModel } from '@localmode/wllama';

// List all cached models
const cached = await listCachedModels();
for (const m of cached) {
  console.log(`${m.name}: ${(m.size / 1024 / 1024).toFixed(1)}MB`);
}

// Delete a specific model
await deleteModelCache('Llama-3.2-1B-Instruct-Q4_K_M');

// Re-download a model (replaces corrupted cache)
await refreshModel('SmolLM2-135M-Instruct-Q4_K_M', {
  onProgress: (p) => console.log(`${p.progress}%`),
});

// Clear everything
await clearAllModelCache();
```

## LoRA Adapters

Load fine-tuned LoRA adapters alongside the base model:

```typescript
const model = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M', {
  loraAdapters: [
    { path: 'https://example.com/my-lora-adapter.gguf', scale: 1.0 },
  ],
});
```

Set `loraInitWithoutApply: true` to initialize adapters without applying them (for manual control).

## Extended Sampling Parameters

Fine-grained control over generation via `providerOptions.wllama`:

```typescript
const { text } = await generateText({
  model,
  prompt: 'Write a creative story.',
  providerOptions: {
    wllama: {
      top_k: 40,                    // top-K sampling (limit token pool)
      repeat_penalty: 1.1,          // repetition penalty
      repeat_last_n: 64,            // window for repetition penalty
      min_p: 0.05,                  // minimum probability threshold
      seed: 42,                     // reproducible generation
      penalty_freq: 0.5,            // frequency penalty
      penalty_present: 0.5,         // presence penalty
      typ_p: 0.95,                  // locally typical sampling
      dynatemp_range: 0.2,          // dynamic temperature range
      dynatemp_exponent: 1.0,       // dynamic temperature exponent
      mirostat: 2,                  // Mirostat sampling (0=off, 1=v1, 2=v2)
      mirostat_tau: 5.0,            // Mirostat target entropy
      mirostat_eta: 0.1,            // Mirostat learning rate
      logit_bias: [[128, -100]],    // bias specific token logits
      samplers_sequence: 'tkpm',    // custom sampler order
      n_probs: 5,                   // return top-N token probabilities
    },
  },
});
```

## Curated Model Catalog

The package ships 30 curated GGUF models optimized for browser use: 25 language models (including 4 vision-language and 2 reasoning), 3 embedding models, and 2 reranker models. Use catalog keys as shorthand model IDs:

```typescript
import { wllama } from '@localmode/wllama';

// Use a catalog key directly
const model = wllama.languageModel('Llama-3.2-1B-Instruct-Q4_K_M');
```

### Vision-Language Models

| Model | Size | Context | Vision | Description |
| ----- | ---- | ------- | ------ | ----------- |
| `Holo2-4B-Q4_K_M` | 2.72GB | 256K | Yes | Hcompany Holo2 4B UI-grounding VLM, best for browser-agent / GUI navigation |
| `Holo2-8B-Q4_K_M` | 5.03GB | 256K | Yes | Hcompany Holo2 8B premium UI-grounding VLM, highest-quality grounding |
| `Gemma-4-E2B-IT-Q4_K_M` | 3.46GB | 131K | Yes | Google Gemma 4 E2B IT, 5.1B params (2.3B effective PLE), vision + tool calling |
| `Gemma-4-E4B-IT-Q4_K_M` | 5.41GB | 131K | Yes | Google Gemma 4 E4B IT, 8B params (~4B effective PLE), vision + tool calling |

### Text Models (Selected)

| Model | Size | Context | Description |
| ----- | ---- | ------- | ----------- |
| `SmolLM2-135M-Instruct-Q4_K_M` | 105MB | 8K | Tiniest GGUF model, instant loading |
| `Llama-3.2-1B-Instruct-Q4_K_M` | 808MB | 128K | Llama 3.2 1B, great for simple tasks |
| `Qwen2.5-3B-Instruct-Q4_K_M` | 2.1GB | 32K | High quality multilingual generation |
| `Phi-4-mini-instruct-Q4_K_M` | 2.49GB | 4K | Microsoft Phi-4, strong reasoning |
| `Llama-3.1-8B-Instruct-Q4_K_M` | 4.92GB | 128K | Best quality for capable devices |

### Embedding Models

| Model | Size | Dimensions | Description |
| ----- | ---- | ---------- | ----------- |
| `nomic-embed-text-v1.5-Q4_K_M` | 84MB | 768 | Nomic Embed Text v1.5, high-quality semantic search |
| `mxbai-embed-large-v1-Q4_K_M` | 197MB | 1024 | MxBai Embed Large v1, top-quality English embeddings |
| `bge-small-en-v1.5-Q8_0` | 37MB | 384 | BAAI BGE Small, lightweight on-device embeddings |

See `WLLAMA_MODELS` in the source for the full catalog of all 30 models.

### Catalog Fields

Each `WllamaModelEntry` has optional capability fields:
- `vision?: boolean` + `mmprojUrl?: string` — multimodal (text + image) models with vision projection
- `supportsToolCalling?: boolean` — models verified for OAI-compatible tool calling
- `isEmbeddingModel?: boolean` + `dimensions?: number` — embedding-only models
- `isRerankerModel?: boolean` — cross-encoder reranker models (used with `wllama.reranker()`)
- `supportsReasoning?: boolean` — reasoning/thinking models (e.g., DeepSeek-R1)
- `nGpuLayers?: number` — recommended GPU layer count for WebGPU acceleration

## Browser Compatibility Check

Check if a model can run on the current device:

```typescript
import { checkGGUFBrowserCompatFromURL } from '@localmode/wllama';

const result = await checkGGUFBrowserCompatFromURL(
  'bartowski/Llama-3.2-1B-Instruct-GGUF:Llama-3.2-1B-Instruct-Q4_K_M.gguf'
);

if (result.canRun) {
  console.log('Ready to run!', result.estimatedSpeed);
} else {
  console.log('Warnings:', result.warnings);
  console.log('Suggestions:', result.recommendations);
}
```

## CORS Multi-Threading

For 2-4x faster inference, add these HTTP headers to your server:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Without these headers, wllama falls back to single-threaded mode automatically.

### Thread count

On a cross-origin-isolated page every model (language, embedding and reranker) loads with half the logical processors the browser reports, `floor(navigator.hardwareConcurrency / 2)` and at least 1, which is also wllama's own default; without isolation it loads with 1 thread. `hardwareConcurrency` counts every logical processor, including the second hardware thread of an SMT core and the efficiency cores of a hybrid CPU, and a llama.cpp thread pool over all of them runs slower and less steadily than one over half. `defaultThreadCount()` returns the value the provider uses. Pass `numThreads` on the provider or on a model to choose another count; the thread pool is sized when the model loads and cannot change afterwards, so load the model again to change it:

```typescript
import { createWllama, defaultThreadCount } from '@localmode/wllama';

defaultThreadCount(); // 5 on an isolated page that reports 10 logical processors

const provider = createWllama({ numThreads: 4 }); // every model of this provider
const model = provider.languageModel('Qwen3-0.6B-Q4_K_M', { numThreads: 6 }); // this model only
```

`threadPool` on a loaded language or embedding model reports the pool wllama built (`{ multithread, threads }`).

## Safari / iOS Compatibility

wllama 4's main build uses JSPI and wasm relaxed SIMD, which Safari and iOS browsers do not support. wllama then starts its compatibility build (`@wllama/wllama-compat`: no JSPI, no relaxed SIMD) by itself; the provider loads it from the jsDelivr CDN, pinned to the same version as the runtime, so no code change and no install is needed. To bundle it instead, install the package at the same version as `@wllama/wllama`:

```bash
pnpm add @wllama/wllama-compat
```

Both builds use 32-bit wasm memory, so one wasm instance holds at most 4 GiB (weights and KV cache). This is why the default context length inferred from the catalog or the GGUF metadata is capped at 8192 (an explicit `contextLength` is never capped). For a GGUF file of 2.5 GiB or more that does not fit one instance with its context, wllama 4 starts extra wasm instances (RPC workers) on a cross-origin-isolated page with JSPI or the compatibility build; each runs its own thread pool of the same size, and `rpcWorkers` on the loaded model reports how many it started (0 when the model fit one instance). `rpcWorkerCount` on `languageModel()` or `embedding()` pins the count instead (`0`: one instance, never RPC workers). `libllamaVersion` reports the llama.cpp build the runtime bundles (for example `b13358-08c00f2`).

Two further WebKit requirements, verified 2026-09-19: the page must be cross-origin isolated (both WASM builds import a shared 4 GB WebAssembly memory, which needs SharedArrayBuffer; Safari does not implement `COEP: credentialless`, so serve `require-corp` to WebKit), and the Origin Private File System must be available (wllama's model cache lives there; a WebKit context that cannot open it fails with `DOMException UnknownError: The operation failed for an unknown transient reason (e.g. out of memory)` before any WASM runs). Probe `navigator.storage.getDirectory()` and `new WebAssembly.Memory({ initial: 16, maximum: 65536, shared: true })` up front to report the lane as unavailable instead of failing every request.

wllama 4 starts the compatibility build only where the browser lacks JSPI or relaxed SIMD (on Firefox, only without relaxed SIMD). To start it in any browser, for example to measure the difference, pass `wasmBuild: 'compat'` to `languageModel()` or `embedding()`; the provider then starts the worker on `@wllama/wllama-compat` from the jsDelivr CDN, pinned to the runtime's version (`WLLAMA_COMPAT_CDN`). The compatibility build is slower. Either way, `loadedBuild` on the model reports the build the worker started on (`'main'` or `'compat'`; null before load):

```typescript
const model = wllama.languageModel('Qwen3-0.6B-Q4_K_M', { wasmBuild: 'compat' });
await generateText({ model, prompt: 'Hello' });
console.log(model.loadedBuild); // 'compat'
```

| Browser | Status |
|---------|--------|
| Chrome 80+ | Supported |
| Edge 80+ | Supported |
| Firefox 141+ | Supported (Windows), 147+ (macOS Apple Silicon) |
| Safari | Requires `@wllama/wllama-compat` |
| iOS Safari | Requires `@wllama/wllama-compat` |

Known issue: on Firefox, unloading a model on the main build logs `uncaught exception: undefined` once per extra worker thread (`numThreads - 1`). Firefox reports this when it terminates a worker that is waiting inside a JSPI call, and wllama 4.1 leaves its thread pool waiting at unload. It is console output only; loading, generation and unloading work. The compatibility build and Chrome log nothing.

## Chrome Extension Support (MV3)

The wllama WASM binaries can be bundled in Chrome Manifest V3 extensions. When `chrome.runtime.getURL` is available, the provider automatically resolves WASM paths via the extension runtime instead of fetching from a CDN (which would be blocked by MV3's "no remotely hosted code" rule).

Bundle the WASM file under `wllama-wasm/` in your extension:

```
your-extension/
  wllama-wasm/
    wllama.wasm
```

No additional configuration is needed -- the provider detects the extension context automatically. Bundle the `esm/wasm/wllama.wasm` file of the same `@wllama/wllama` release the provider loads (`WLLAMA_VERSION`): wllama 4 refuses a wasm built from a different llama.cpp commit.

## Output Token IDs

> **Note:** Since wllama v3, per-token IDs are no longer exposed via the OAI-compatible API. The `outputTokenIds` extension is not available. If you need raw token access for cross-modal use cases (e.g., Orpheus TTS), consider using a provider that exposes token-level output.

## Documentation

Full documentation at [localmode.dev/docs/wllama](https://localmode.dev/docs/wllama).

## Acknowledgments

This package is built on [wllama](https://github.com/ngxson/wllama) by [ngxson](https://github.com/ngxson) and [llama.cpp](https://github.com/ggml-org/llama.cpp) by [Georgi Gerganov](https://github.com/ggerganov) — GGUF model inference via llama.cpp compiled to WebAssembly. GGUF metadata parsing uses [@huggingface/gguf](https://github.com/huggingface/huggingface.js/tree/main/packages/gguf) by [HuggingFace](https://huggingface.co/).

## License

MIT
