/**
 * @file ai-engineering.ts
 * @description AI Application Engineering track: embeddings, vector search,
 * retrieval, storage adapters and React hooks, built on the LocalMode packages
 * and measured on the student's own machine and data.
 */
import type { CourseworkItem } from '../types';

export const AI_ENGINEERING_ITEMS: CourseworkItem[] = [
  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'embedding-similarity-threshold',
    track: 'ai-engineering',
    kind: 'homework',
    level: 'intro',
    title: 'Embeddings and a similarity threshold you can defend',
    summary:
      'Write your own sentence pairs, score them with two small AI models, and pick the score above which two sentences "mean the same thing".',
    hours: [5, 7],
    team: 'individual',
    objectives: [
      'Explain what a sentence embedding is and what cosine similarity measures.',
      'Embed text with `embedMany()` and compute cosine similarity yourself.',
      'Choose a threshold from labeled data using precision and recall.',
      'Explain why a threshold for one model does not work for another.',
    ],
    prerequisites: [
      'Basic JavaScript and Git, with Node.js 22 or newer installed.',
      'Dot product and length of a vector. No machine-learning background needed.',
      'About 1 GB of free disk space.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/transformers'],
      blocks: ['/blocks/text-insights/threshold-calibrator'],
      components: [],
      repoPaths: [
        'packages/core/src/embeddings/calibrate-threshold.ts',
        'packages/core/src/embeddings/threshold-presets.ts',
        'packages/transformers/src/implementations/embedding.ts',
        'apps/ui/src/app/blocks/text-insights/threshold-calibrator/threshold-calibrator.tsx',
      ],
    },
    scenario:
      'A student help desk wants a "Did you mean…?" feature. When a student types a question, the app shows an existing answer if someone already asked the same thing. A small AI model on the device scores how close two questions are.\n\nSomeone has to choose the score that counts as "the same". Too low, and students get wrong answers. Too high, and the feature never appears. You will choose it, using data you write yourself.',
    terms: [
      { term: 'Embedding', meaning: 'A list of numbers that stands for the meaning of a text. Similar texts get similar lists.' },
      { term: 'Cosine similarity', meaning: 'A score for how much two vectors point the same way. 1 means the same direction, 0 means unrelated.' },
      { term: 'Threshold', meaning: 'The lowest score you still accept as "same meaning".' },
      { term: 'Precision', meaning: 'Of the pairs you called "same", the share that really are.' },
      { term: 'Recall', meaning: 'Of the pairs that really are the same, the share you found.' },
      { term: 'F1', meaning: 'One number that combines precision `P` and recall `R`: `2PR / (P + R)`.' },
    ],
    tasks: [
      {
        title: 'Write 40 sentence pairs',
        body:
          'Pick a topic you know well: your campus, a game, a hobby. Write 40 pairs of sentences and label each one `1` (same meaning) or `0` (different meaning). Do this before you run any model, so the labels are your own judgment.\n\nEasy pairs teach you nothing. Most of yours should be hard to decide by looking at shared words alone.',
        code: [
          {
            lang: 'bash',
            caption: 'Create the repository first',
            content: 'mkdir threshold\ncd threshold\ngit init\necho node_modules > .gitignore',
          },
        ],
        note: 'In a CSV file, put double quotes around a sentence that contains a comma.',
        checklist: [
          '15 paraphrases with few shared words, label 1',
          '10 `hard-negative` pairs: almost the same words, different meaning, label 0',
          '10 `same-topic` pairs: same subject, different question, label 0',
          '5 `unrelated` pairs, label 0',
          '`pairs.csv` (columns `a,b,label,category`) committed before any code',
        ],
        extras: [
          {
            title: 'One example of each kind',
            body:
              '- `paraphrase`: "Where can I print?" / "Is there a printer I can use on campus?"\n- `hard-negative`: "The exam is postponed" / "The exam is not postponed"\n- `same-topic`: "When does the library open?" / "When does the library close?"\n- `unrelated`: "Where can I print?" / "The soup is cold"',
          },
        ],
      },
      {
        title: 'Turn the sentences into vectors and score them',
        body:
          'Embed every sentence with two models: `Xenova/bge-small-en-v1.5` and `Xenova/all-MiniLM-L6-v2`. The first run downloads them, about 130 MB and 90 MB.\n\nWrite your own `cosine(a, b)`: the dot product divided by the product of the two lengths. Score every pair with it, and compare with `cosineSimilarity()` from the library.',
        code: [
          {
            lang: 'bash',
            caption: 'Install exactly these versions, then save the script below and run it',
            content: 'npm init -y\nnpm install --save-exact @localmode/core@2.8.0 @localmode/transformers@4.2.1\nnode score.mjs',
          },
          {
            lang: 'js',
            caption: 'score.mjs, to start from',
            content:
              "import { embedMany, cosineSimilarity } from '@localmode/core';\nimport { transformers } from '@localmode/transformers';\n\nconst model = transformers.embedding('Xenova/bge-small-en-v1.5');\nconst { embeddings } = await embedMany({\n  model,\n  values: ['Where can I print?', 'Is there a printer I can use on campus?'],\n});\nconsole.log(embeddings[0].length, cosineSimilarity(embeddings[0], embeddings[1]));",
          },
        ],
        note: 'On a Mac you may see `Context leak detected, CoreAnalytics returned false`. You can ignore it.',
        checklist: [
          '`scores.csv` with both models\' score for every pair',
          'Largest difference between your cosine and the library\'s',
          'Length (norm) of one embedding, and the source line that explains it',
          'Time of the first and second run, with your CPU model',
        ],
      },
      {
        title: 'Choose your threshold',
        body:
          'For each model, plot the scores of both labels and mark the hard negatives. A spreadsheet is fine. Then try every observed score as the threshold, plus one above the highest ("never suggest"). Compute precision, recall and F1 for label 1. Do this twice: with all 40 pairs, and without the hard negatives.\n\nDecide which mistake hurts the help desk more: a wrong suggestion, or none. Then pick your thresholds.',
        note: 'With no suggestions at all, precision is 0/0. Write `n/a`.',
        checklist: [
          'One score plot per model',
          'Table or curve of precision, recall and F1 by threshold, per model and per set',
          'Your threshold per model, why, and whether you would ship it',
          'The three pairs furthest on the wrong side of your threshold, and why',
        ],
      },
      {
        title: 'Compare it with two ready-made thresholds',
        body:
          'The library offers two shortcuts. `getDefaultThreshold(id)` looks up a published value. `calibrateThreshold({ model, corpus, percentile: 90 })` computes one from a list of texts. Read the source of [the first](https://github.com/LocalMode-AI/LocalMode/blob/c86df6d/packages/core/src/embeddings/threshold-presets.ts) and [the second](https://github.com/LocalMode-AI/LocalMode/blob/c86df6d/packages/core/src/embeddings/calibrate-threshold.ts). Then test both thresholds on your pairs, with all your sentences as the corpus.\n\nThen press **Calibrate** in the [Threshold Calibrator](/blocks/text-insights/threshold-calibrator) with *BGE Small* and *General Knowledge*. Repeat that calibration in your script. The sentences are in the block\'s **Code** tab, under `SAMPLE_CORPORA`.',
        checklist: [
          '`getDefaultThreshold()` called with `model.modelId` and with the plain model name; both results explained',
          'What `calibrateThreshold()` computes, in your own words',
          'Table: 2 models × 3 thresholds (yours, looked up, calibrated), precision and recall on both sets',
          'Block screenshot next to your script\'s number for the same corpus',
        ],
      },
    ],
    deliverables: [
      {
        title: 'Git repository',
        detail: '`pairs.csv`, your script, `scores.csv` and `package-lock.json`. The history shows the pairs were committed first. The README has the one command that reproduces every number.',
        evidence: 'repo',
      },
      {
        title: 'Report (2 pages)',
        detail: 'Plots, your thresholds and reasons, the comparison table, the block screenshot and your three worst pairs.',
        evidence: 'writeup',
      },
      {
        title: 'Defense (5 minutes)',
        detail: 'Rerun part of your script, live or recorded, and answer questions about your own pairs.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Show your hard negative with the highest score. Why does the model think the two sentences are close?',
      'What does `getDefaultThreshold(model.modelId)` return, and which source lines cause it?',
      'The two models give very different calibrated thresholds on the same sentences. What does that tell you?',
      'A wrong suggestion is now three times worse than a missing one. Does your threshold move? Show it with and without the hard negatives.',
    ],
    rubric: [
      {
        criterion: 'Sentence pairs',
        points: 20,
        excellent: '40 original pairs on a topic you know, with truly hard negatives, committed before the code.',
      },
      {
        criterion: 'Embedding and cosine code',
        points: 20,
        excellent: 'Both models run, your cosine matches the library, and the norm is explained from the source.',
      },
      {
        criterion: 'Your threshold',
        points: 25,
        excellent: 'Correct precision and recall for label 1 on both sets, and a choice that follows from the cost of each mistake.',
      },
      {
        criterion: 'Comparison with ready-made thresholds',
        points: 20,
        excellent: 'Both shortcuts explained from the source, the table is complete, and block and script agree or the gap is explained.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'You rerun your code and answer from your own data.',
      },
    ],
    aiUse:
      'You may ask an AI assistant to explain embeddings, precision and recall, or to help debug. The sentence pairs and labels must be written by you, and every number must come from your own runs.',
    evidenceNote:
      'Your pairs are yours, so your scores, plots and threshold are too. Your instructor reruns your command and asks about your own worst pairs. Pairs copied from a benchmark or written by a chatbot earn no points.',
    stretch: [
      'Call `precision()` from `@localmode/core` on your predictions. Read its source and explain why it differs from your number.',
      'Write 10 pairs in another language. How do the two English models handle them?',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'core-api-design-quiz',
    track: 'ai-engineering',
    kind: 'quiz',
    level: 'intro',
    title: 'Practice quiz: how the core API is designed',
    summary:
      'Twelve questions on how the functions of a real AI library take options, return results, retry, cancel and report errors. Most show code to read.',
    hours: [1, 1],
    team: 'individual',
    objectives: [
      'Explain why core functions take one options object.',
      'Predict what happens when an operation is cancelled or fails.',
      'Say what middleware can change around a model or a database.',
    ],
    prerequisites: [
      'You have called `embed()` once, for example in [the threshold homework](/hw/embedding-similarity-threshold).',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react'],
      blocks: [],
      components: [],
      repoPaths: [
        'packages/core/src/embeddings/embed.ts',
        'packages/core/src/embeddings/middleware.ts',
        'packages/core/src/cache/semantic-cache.ts',
        'packages/core/src/errors/index.ts',
        'packages/core/src/middleware/vectordb.ts',
        'packages/react/src/core/use-operation.ts',
      ],
    },
    scenario:
      'Good library design is easiest to learn by reading a real one. Answer each question before you look anything up. If you get one wrong, open the source file and find the lines that decide it.',
    terms: [
      { term: 'AbortSignal', meaning: 'A browser object that tells running code "please stop". The code must check it.' },
      { term: 'Middleware', meaning: 'Code that wraps a model or database and runs before or after each call.' },
      { term: 'Provider', meaning: 'A package that supplies the actual model, for example `@localmode/transformers`.' },
    ],
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'This is self-study, so use any help you like. You learn most if you answer first and check afterwards.',
    evidenceNote:
      'The answers are visible in your browser, so this quiz is only for practice. Your instructor sets graded quizzes separately.',
    questions: [
      {
        id: 'api-options-object',
        prompt: 'Core functions take one options object, as in `embed({ model, value, abortSignal })`. What does this design give you?',
        choices: [
          'Calls run faster, because JavaScript copies one reference and not three values.',
          'TypeScript can check the type of each option, which it cannot do for positional arguments.',
          'Build tools can remove the options your app never uses from the bundle.',
          'A new option can be added later without changing any existing call.',
        ],
        answer: 3,
        explanation:
          'Adding `maxRetries` to an options object breaks no old call, and named options are easy to read. The speed is about the same. TypeScript checks positional arguments too. Build tools remove unused functions, not unused options.',
      },
      {
        id: 'api-retries',
        prompt: 'The model\'s `doEmbed()` always fails. How many times does this call run it?',
        code: {
          lang: 'ts',
          caption: 'Shortened from packages/core/src/embeddings/embed.ts',
          content:
            "const { model, value, maxRetries = 2 } = options;\nfor (let attempt = 0; attempt <= maxRetries; attempt++) {\n  try {\n    return await model.doEmbed({ values: [value] });\n  } catch (error) {\n    if (attempt === maxRetries) break;\n  }\n}\nthrow new Error('Embedding failed');\n\n// The call:\nawait embed({ model: failingModel, value: 'hello' });",
        },
        choices: ['1', '2', '3', 'Until the user cancels'],
        answer: 2,
        explanation:
          'The loop runs for attempts 0, 1 and 2, so three times: one first try plus two retries. The answer 2 counts only the retries.',
      },
      {
        id: 'api-cancel-ignored',
        prompt: 'The user cancels while the model is working. This model ignores the signal and finishes normally. What does `embed()` do?',
        code: {
          lang: 'ts',
          caption: 'One attempt, shortened from packages/core/src/embeddings/embed.ts',
          content:
            "abortSignal?.throwIfAborted();\ntry {\n  const result = await model.doEmbed({ values: [value], abortSignal });\n  return { embedding: result.embeddings[0], usage: result.usage, response: result.response };\n} catch (error) {\n  if (abortSignal?.aborted) {\n    throw new Error('Embedding was cancelled', { cause: error });\n  }\n}",
        },
        choices: [
          'It returns the embedding, as if nobody had cancelled.',
          'It throws `Error(\'Embedding was cancelled\')` and drops the embedding.',
          'It throws the `AbortError` that comes from the signal.',
          'It runs the model again, because the first result does not count.',
        ],
        answer: 0,
        explanation:
          'The signal is checked before the model starts and inside `catch`. A model that finishes normally passes neither check, so `return` runs. If a late result would hurt, test `signal.aborted` yourself before you use it.',
      },
      {
        id: 'api-structured-result',
        prompt: 'The model turns each text into 384 numbers. Which expressions are **not** `undefined` after this call?',
        code: { lang: 'ts', content: "const result = await embed({ model, value: 'Hello' });" },
        choices: [
          '`result[0]`',
          '`result.embedding[0]`',
          '`result.usage.tokens`',
          '`result.embeddings`',
          '`result.response.modelId`',
        ],
        answer: [1, 2, 4],
        explanation:
          'Core functions return an object with the result, `usage` and `response`, so new fields can be added later. `embeddings`, with an s, belongs to `embedMany()`. With some providers `usage.tokens` is an estimate, not an exact count.',
      },
      {
        id: 'api-missing-preset',
        prompt: '`getDefaultThreshold()` returns `undefined` for a model it does not know. How many scores does this JavaScript code accept?',
        code: {
          lang: 'js',
          content:
            "const threshold = getDefaultThreshold('my-org/my-model'); // not in the table\nconst accepted = scores.filter((score) => score >= threshold);",
        },
        choices: ['All of them', 'None of them', 'Only those above 0.5', 'It throws an error.'],
        answer: 1,
        explanation:
          'Comparing a number with `undefined` is always false, so every score is rejected and JavaScript does not warn you. TypeScript in strict mode reports this line. Check for `undefined` first, then for example calibrate your own threshold.',
      },
      {
        id: 'api-float32',
        prompt: 'Core stores a vector as a `Float32Array`, not as a `number[]`. Which statements are true?',
        choices: [
          'A `Float32Array` is more precise, because it can only hold floats.',
          '384 values take 1,536 bytes, half of what 64-bit numbers need.',
          'IndexedDB cannot store a `number[]` unless you convert it first.',
          'WebGPU accepts a `Float32Array` directly, without converting each value.',
        ],
        answer: [1, 3],
        explanation:
          'Each value takes 4 bytes, and 384 × 4 = 1,536. The price is precision: 0.1 is stored as about 0.1000000015, which is good enough for embeddings. IndexedDB can store both kinds. WebGPU needs raw memory, so a `number[]` must be converted.',
      },
      {
        id: 'api-batching',
        prompt: 'A model has `maxEmbeddingsPerCall = 128`. You call `embedMany()` with 300 texts and nothing fails. How often does `doEmbed()` run?',
        choices: ['300 times', '128 times', '3 times', '2 times'],
        answer: 2,
        explanation: '`embedMany()` cuts the list into batches of at most 128 texts: 128 + 128 + 44. The last batch is smaller, but it still needs its own call.',
      },
      {
        id: 'api-use-operation-cancel',
        prompt: 'A React hook has this `cancel()`. What happens when you call it while a model is working?',
        code: {
          lang: 'ts',
          caption: 'Shortened from packages/react/src/core/use-operation.ts',
          content:
            'const cancel = useCallback(() => {\n  abortControllerRef.current?.abort();\n  if (mountedRef.current) {\n    setIsLoading(false);\n  }\n}, []);',
        },
        choices: [
          '`isLoading` becomes `false` at once, but the model may keep working.',
          'The model stops first, and only then does `isLoading` become `false`.',
          '`isLoading` stays `true` until the model has noticed the signal.',
          'The hook sets `error` to an `AbortError`, so the page can show it.',
        ],
        answer: 0,
        explanation:
          'The hook updates the page immediately. `abort()` only sends a signal, and the running code must check it. What the page shows and what the computer does can differ for a while. The hook does not report a cancel as an error.',
      },
      {
        id: 'api-catch-by-name',
        prompt: 'Your app runs this code. The user cancels, and `embed()` throws a plain `Error(\'Embedding was cancelled\')`. What does the user see?',
        code: {
          lang: 'js',
          content:
            "try {\n  await embed({ model, value: text, abortSignal: controller.signal });\n} catch (err) {\n  if (err.name === 'AbortError') return; // cancelled: stay silent\n  showErrorMessage(err.message);\n}",
        },
        choices: [
          'Nothing, because the `if` line catches every kind of cancel.',
          '"Embedding was cancelled", shown as if something had failed.',
          'Nothing, because the error leaves the `catch` block again.',
          'The embedding, because `embed()` tries again after an error.',
        ],
        answer: 1,
        explanation:
          'The `name` of a plain `Error` is `Error`, not `AbortError`, so the code treats the cancel as a failure. Testing `controller.signal.aborted` works for both kinds of error.',
      },
      {
        id: 'api-error-code',
        prompt: 'Your app should build a new cache after this error, but not after other cache errors. Which test is the most reliable?',
        code: {
          lang: 'ts',
          caption: 'Shortened from packages/core/src/cache/semantic-cache.ts',
          content:
            "// class SemanticCacheError extends LocalModeError\n// constructor(message, code, { hint, cause })\n\nthrow new SemanticCacheError('Semantic cache has been destroyed', 'CACHE_DESTROYED', {\n  hint: 'Create a new cache instance with createSemanticCache() ...',\n});",
        },
        choices: [
          '`err instanceof SemanticCacheError`',
          '`err.message.includes(\'destroyed\')`',
          '`err.hint !== undefined`',
          '`err.code === \'CACHE_DESTROYED\'`',
        ],
        answer: 3,
        explanation:
          '`code` is made for programs and names one exact problem. The class also covers failed lookups and failed writes, and those errors have a hint too. The message is text for people, so its wording may change in any release.',
      },
      {
        id: 'api-embedding-middleware',
        prompt: 'Which text does the model see when you embed "Mail jane@example.com" with `wrapped`?',
        code: {
          lang: 'ts',
          content:
            "const wrapped = wrapEmbeddingModel({\n  model,\n  middleware: {\n    transformParams: async ({ values }) => ({\n      values: values.map((v) => redactPII(v)), // hides e-mail addresses\n    }),\n  },\n});",
        },
        choices: [
          'The original text, because middleware only sees the finished embedding.',
          'The original text, because `redactPII()` returns a copy that nobody uses.',
          'The text without the address, because `values` is replaced first.',
          'Both texts, because the middleware adds one more value to the list.',
        ],
        answer: 2,
        explanation:
          '`transformParams` replaces the values before `doEmbed()` runs, so the model gets "Mail [EMAIL_REDACTED]". The wrapped model has the same interface as the original, so you can use it in every function that takes a model.',
      },
      {
        id: 'api-vectordb-onerror',
        prompt: 'The database behind `wrapped` fails during a search. What does the caller of `wrapped.search()` get?',
        code: {
          lang: 'ts',
          caption: 'Shortened from packages/core/src/middleware/vectordb.ts',
          content:
            "const wrapped = wrapVectorDB({ db, middleware: { onError: () => 'yes' } });\n\n// Inside wrapVectorDB(), when search() fails:\nif ((await middleware.onError(error, 'search')) === true) {\n  return [];\n}\nthrow error;",
        },
        choices: ['An empty array, `[]`', 'The string `\'yes\'`', '`null`', 'The original error'],
        answer: 3,
        explanation:
          'The check uses `===`, so `\'yes\'` is not enough and the error is thrown again. A handler must return `true` on purpose to hide an error. After that, the caller cannot tell a failed search from a search without matches.',
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'custom-storage-adapter',
    track: 'ai-engineering',
    kind: 'homework',
    level: 'intermediate',
    title: 'Write a storage adapter that survives a restart',
    summary:
      'Write the class that saves a vector database to a place you choose, and make it pass the same 23 tests as LocalMode\'s own adapters.',
    hours: [6, 8],
    team: 'individual',
    objectives: [
      'Implement a TypeScript interface against a fixed set of tests.',
      'Explain why typed arrays and optional fields get lost when data is saved as text.',
      'Show why some bugs only appear after a restart.',
      'Measure what vector compression saves in your own format.',
    ],
    prerequisites: [
      'TypeScript: classes, interfaces, `async`/`await`, `Map`.',
      'Git, and Node.js 22.13 or newer.',
      'You know what an [embedding](/hw/embedding-similarity-threshold) is.',
    ],
    uses: {
      packages: ['@localmode/core'],
      blocks: [],
      components: [],
      repoPaths: [
        'packages/core/src/storage/types.ts',
        'packages/core/src/types.ts',
        'packages/core/src/testing/storage-adapter-conformance.ts',
        'packages/idb/tests/conformance.test.ts',
        'packages/core/src/storage/compression.ts',
      ],
    },
    scenario:
      'Your team puts LocalMode\'s vector search into a desktop note-taking app. The app cannot use the browser\'s database, so the vectors must be saved somewhere else. The search code does not care where: it talks to a `StorageAdapter`.\n\nSaving data is the easy part. The hard part is getting back exactly what you saved after the app restarts.',
    terms: [
      { term: 'Storage adapter', meaning: 'The class that reads and writes the data. The database only calls its methods.' },
      { term: 'Conformance suite', meaning: 'A ready-made set of tests that every adapter must pass.' },
      { term: 'Typed array', meaning: 'An array of numbers with a fixed type, such as `Float32Array` or `Uint8Array`.' },
      { term: 'SQ8', meaning: 'A compression that stores each number of a vector in 1 byte instead of 4.' },
    ],
    tasks: [
      {
        title: 'Choose where the data lives and plan',
        body:
          'Pick one: a single JSON file, one file per record, or SQLite (Node has it built in as `node:sqlite`). Do not wrap an existing LocalMode adapter.\n\nStart a Git repository. Read the `StorageAdapter` interface and the `Collection` type. Then write half a page before you code: how will you store a `Float32Array`, a `Uint8Array` and every field of `Collection`?',
        checklist: [
          '`node_modules` listed in `.gitignore`',
          'Plan committed before the adapter code',
          'Every `Collection` field listed, with how you will store it',
        ],
      },
      {
        title: 'Connect the tests and watch them fail',
        body:
          'Set up the project with the commands below. Write a class whose methods all throw an error, connect the test suite to it and run it.\n\n`reopen()` plays the role of a restart. It must create a new object that reads the same saved data. Returning the old object would hide the bugs you are looking for.',
        code: [
          {
            lang: 'bash',
            caption: 'Once, in the project folder',
            content:
              'npm init -y\nnpm pkg set type=module\nnpm install @localmode/core@2.8.0\nnpm install -D vitest@4 tsx@4 typescript@5 @types/node@22',
          },
          {
            lang: 'json',
            caption: 'tsconfig.json',
            content:
              '{\n  "compilerOptions": {\n    "strict": true,\n    "target": "es2022",\n    "module": "esnext",\n    "moduleResolution": "bundler",\n    "types": ["node"],\n    "skipLibCheck": true,\n    "noEmit": true\n  }\n}',
          },
          {
            lang: 'ts',
            caption: 'tests/conformance.test.ts',
            content:
              "import { describe, it } from 'vitest';\nimport { createStorageAdapterConformanceSuite } from '@localmode/core';\nimport { MyStorage } from '../src/my-storage';\n\nconst suite = createStorageAdapterConformanceSuite(async () => {\n  const location = newLocation(); // your code: a different place for each test\n  const adapter = new MyStorage(location);\n  await adapter.open();\n  return {\n    adapter,\n    reopen: async () => {\n      const again = new MyStorage(location);\n      await again.open();\n      return again;\n    },\n  };\n});\n\ndescribe('MyStorage', () => {\n  for (const c of suite) it(c.name, () => c.run(), 30_000);\n});",
          },
          {
            lang: 'bash',
            caption: 'Check the types, then run the tests and save the output with all test names and errors',
            content: 'npx tsc\nnpx vitest run --reporter=verbose > red.txt 2>&1',
          },
        ],
        checklist: ['All 23 tests run', 'The failing run saved as `red.txt` and committed'],
      },
      {
        title: 'Make all 23 tests pass',
        body:
          'Implement the methods step by step, and commit each time more tests pass. When a test fails for a reason you did not expect, find out which value came back different before you change code. Write each such failure in a log. One real entry is worth more than three invented ones.',
        checklist: [
          '23 of 23 tests pass, output saved as `green.txt`',
          'Commits show the progress',
          'Failure log: error text, your guess, the fix, the commit',
        ],
        note: 'Do not edit or skip tests, and do not write code that recognizes the test data.',
      },
      {
        title: 'Measure plain and compressed storage',
        body:
          'Write a script `measure.ts` that adds 500 random vectors of 384 numbers with `addMany()`, closes the database, opens it again and runs 20 searches. Do it once plain and once with SQ8. Also search for a vector you stored: it must come first, with a score close to 1.\n\nSQ8 turns 4 bytes into 1. Did your saved data become 4 times smaller? Explain the ratio you got.',
        code: [
          {
            lang: 'ts',
            caption: 'measure.ts (part of it), run with: npx tsx measure.ts',
            content:
              "const vector = normalize(Float32Array.from({ length: 384 }, () => Math.random() * 2 - 1));\n\nconst db = await createVectorDB({\n  name: 'notes',\n  dimensions: 384,\n  storage: new MyStorage(location),\n  compression: { type: 'sq8' }, // leave this line out for the plain run\n});",
          },
        ],
        checklist: [
          'Table, plain and SQ8: saved bytes after `close()`, time to add, to reopen, to search',
          'Your CPU, memory and Node version',
          'Bytes per vector in your format, and bytes used by everything else',
          'Ratio explained from those numbers',
        ],
      },
      {
        title: 'Break it on purpose',
        body:
          'Check that the tests can really catch mistakes. Make each change below on its own, run the suite and the SQ8 part of `measure.ts`, then undo it. For each one, explain which tests fail, which still pass, and what a real user would notice the next day.\n\n1. Save only `id`, `name`, `dimensions` and `createdAt` of a collection.\n2. Load every vector as a `Float32Array`, whatever it was before.',
        checklist: [
          'Test output saved as `change1.txt` and `change2.txt`',
          'For each change: score of the stored vector after reopening, next to the correct score',
          'Explanation for each, backed by these results',
        ],
      },
    ],
    deliverables: [
      {
        title: 'Git repository',
        detail: 'Plan, adapter, tests, `measure.ts` and the four test outputs. The README says how to run everything.',
        evidence: 'repo',
      },
      {
        title: 'Failure log',
        detail: 'Your unexpected failures with the real error text, plus the two changes you made on purpose.',
        evidence: 'writeup',
      },
      {
        title: 'Measurements',
        detail: 'The plain and SQ8 table, the byte counts and your explanation of the ratio, half a page.',
        evidence: 'measurement',
      },
      {
        title: 'Defense (10 minutes)',
        detail: 'Run the suite live. Your instructor picks one line to break, and you explain what fails.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Change one line so that a `reopen` test fails but all other tests still pass. Why is that possible?',
      'Show how your adapter stores a `Uint8Array`, and how it knows the type when it loads it.',
      'Which `Collection` field surprised you, and what breaks if it is lost?',
      'The app crashes in the middle of a save. What is left on disk?',
    ],
    rubric: [
      {
        criterion: 'Working adapter',
        points: 35,
        excellent: '23 of 23 tests pass, each test has its own location, `reopen()` returns a new object, and nothing is special-cased.',
      },
      {
        criterion: 'Plan and failure log',
        points: 25,
        excellent: 'Plan written first and covers every field. The log quotes real errors and matches the commits.',
      },
      {
        criterion: 'Measurements',
        points: 15,
        excellent: 'Complete table from your machine, and a ratio explained from the byte counts of your own format.',
      },
      {
        criterion: 'Breaking it on purpose',
        points: 10,
        excellent: 'Both changes run. Failing tests and changed scores are listed and explained.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'You break and repair the adapter live and explain each failure.',
      },
    ],
    aiUse:
      'You may ask an AI assistant to explain the interface, typed arrays or file functions, and to help debug. The plan, the failure log and the measurements must be your own, and you must be able to repair the adapter live.',
    evidenceNote:
      'A pasted adapter has no history from red to green, no log of your real errors and no numbers from your machine. Your instructor compares commits, logs and test output, and asks you to break a line on the spot.',
    stretch: [
      'Make a save crash-safe: write to a temporary file, then rename it. Prove it by killing the process during a save.',
      'Adding 5,000 vectors may be slow. Find out why from your design, and make it faster.',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'react-local-model-lab',
    track: 'ai-engineering',
    kind: 'lab',
    level: 'intermediate',
    title: 'A local-first React feature: loading, first result and cancel',
    summary:
      'Build a small FAQ search page that runs an AI model in the browser. Then measure how long users wait, and what the Cancel button really stops.',
    hours: [4, 6],
    team: 'individual',
    objectives: [
      'Install LocalMode components into your own app with the shadcn CLI.',
      'Load a model with `useModelLoad()` only when the user asks for it.',
      'Measure first load, later loads and query time in the browser.',
      'Explain what cancelling does and does not stop.',
    ],
    prerequisites: [
      'React components and hooks (`useState`, `useEffect`).',
      'Node.js 22 or newer, and Chrome or Edge.',
      'You know what an [embedding](/hw/embedding-similarity-threshold) is.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks/text-insights/threshold-calibrator'],
      components: ['ui/local-first/model-downloader', 'ui/results/scored-result-bar-list'],
      repoPaths: [
        'packages/react/src/utilities/use-model-load.ts',
        'packages/react/src/core/use-operation.ts',
        'packages/react/src/hooks/use-embed.ts',
        'packages/react/src/hooks/use-embed-many.ts',
        'packages/core/src/embeddings/embed.ts',
        'packages/transformers/src/implementations/embedding.ts',
      ],
    },
    scenario:
      'You add a "find the closest FAQ" box to a website. The model runs in the visitor\'s browser, so the visitor waits for a download first. Does the page say what is happening? Is the second visit faster? Does Cancel really cancel? You will build the page and find out with measurements.',
    terms: [
      { term: 'First (cold) load', meaning: 'The model is not on the device yet, so it must be downloaded.' },
      { term: 'Later (warm) load', meaning: 'The model files are already in the browser\'s storage.' },
      { term: 'Main thread', meaning: 'The part of the browser that runs your code and handles clicks. While it is busy, the page freezes.' },
      { term: 'WebGPU', meaning: 'A browser feature that lets a page compute on the graphics card. Not every device has it.' },
      { term: 'WASM', meaning: 'WebAssembly: fast compiled code that runs on the processor (CPU). Used when WebGPU is missing.' },
    ],
    tasks: [
      {
        title: 'Create the app and install two components',
        body:
          'Create a Next.js app and add two LocalMode components to it. `shadcn add` copies plain source files into your project, so you own them. Commit just before that command, then use `git status` and `git diff` to see what it changed.\n\nPress Enter at every question the tools ask. Keep the version numbers below, so that your results match the source code you will read.',
        code: [
          {
            lang: 'bash',
            content:
              'npx create-next-app@latest faq-local --ts --tailwind --app\ncd faq-local\nnpx shadcn@latest init\nnpx shadcn@latest registry add "@localmode=https://localmode.ai/r/{name}.json"\ngit add -A && git commit -m "Set up shadcn"\nnpx shadcn@latest add @localmode/ui/local-first/model-downloader @localmode/ui/results/scored-result-bar-list\nnpm install --save-exact @localmode/core@2.8.0 @localmode/react@2.4.0 @localmode/transformers@4.2.1',
          },
        ],
        checklist: ['App starts with `npm run dev`', 'List of files and packages that `shadcn add` added or changed'],
      },
      {
        title: 'Build the FAQ search',
        body:
          'Write 30 FAQ questions about a topic you know. The page has a **Load model** button, a progress display, a question box and a **Cancel** button. It embeds your FAQs with `useEmbedMany()` and the visitor\'s question with `useEmbed()`. It then shows the five closest FAQs with their scores.\n\nStart from the file below and show `<FaqSearch />` in `app/page.tsx`.',
        code: [
          {
            lang: 'tsx',
            caption: 'components/faq-search.tsx',
            content:
              "'use client';\nimport { embed, type EmbeddingModel } from '@localmode/core';\nimport { useModelLoad, useEmbedMany, type UseModelLoadReturn } from '@localmode/react';\nimport { transformers } from '@localmode/transformers';\nimport { ModelDownloader } from '@/components/model-downloader';\n\nconst MODEL_ID = 'Xenova/all-MiniLM-L6-v2';\n\nexport function FaqSearch() {\n  const load = useModelLoad<EmbeddingModel>({\n    key: MODEL_ID,\n    create: (onProgress) => transformers.embedding(MODEL_ID, { onProgress }),\n    warmup: (model) => embed({ model, value: 'ready' }),\n  });\n  if (!load.model) return null;\n  return <FaqPanel model={load.model} load={load} />;\n}\n\nfunction FaqPanel({ model, load }: { model: EmbeddingModel; load: UseModelLoadReturn<EmbeddingModel> }) {\n  const faq = useEmbedMany({ model });\n  // your code: FAQ embedding, question box, Cancel button, results\n  if (load.status === 'idle') return <button onClick={() => load.load()}>Load model</button>;\n  return <ModelDownloader name=\"MiniLM\" progress={load.progressValue} ready={load.status === 'ready'} />;\n}",
          },
        ],
        checklist: [
          'No model file is requested before **Load model** is pressed (DevTools, Network tab)',
          'Progress is visible during the download',
          'Five closest FAQs shown with scores',
          'Cancel button for the FAQ embedding',
        ],
        extras: [
          {
            title: 'Hint: from texts to scores',
            body: '`execute()` of both hooks returns the result, so you can write `const result = await faq.execute(FAQS)`. The vectors are in `result.embeddings`, or in `result.embedding` for one text. `cosineSimilarity(a, b)` from `@localmode/core` compares two of them.',
          },
          {
            title: 'A working example to compare with',
            body: 'The [Threshold Calibrator](/blocks/text-insights/threshold-calibrator) uses the same `useModelLoad()` pattern. Its **Code** tab shows the full source.',
          },
        ],
      },
      {
        title: 'Measure how long users wait',
        body:
          'Add `performance.now()` around loading the model and around one question. Measure three first loads and three later loads. The model is about 90 MB, so expect a wait.\n\nFor a true first load, press **Clear site data** in DevTools (Application, Storage), tick **Disable cache** (Network) and reload. The box alone does not remove the model. Untick it for later loads: reload the page and load the model again.',
        checklist: [
          'Table: 3 first loads and 3 later loads',
          'Time of the first question, and the median of 10 more',
          'CPU, browser version, network, and whether [WebGPU](/capabilities) is available',
          'Screenshot of the model files in DevTools (Application, Cache Storage)',
        ],
      },
      {
        title: 'Find out what Cancel really stops',
        body:
          'Test three things:\n- **Many texts:** give `useEmbedMany()` 600 questions (your list 20 times) and click Cancel halfway.\n- **One text:** a click is too slow here. Give `useEmbed()` one text of about 400 words and cancel it from a timer.\n- **The download:** let Cancel also call `loadAbort.abort()`, and click it during a first load.\n\nRecord the first two in the DevTools Performance tab. If your browser has WebGPU, repeat them with `device: \'wasm\'` next to `onProgress`.',
        code: [
          {
            lang: 'tsx',
            content:
              "// One text: start the timer first, then the work\nsetTimeout(() => one.cancel(), 10);\nconst result = await one.execute(longText);\n\n// The download: outside the component, then in useModelLoad()\nconst loadAbort = new AbortController();\nwarmup: (model) => embed({ model, value: 'ready', abortSignal: loadAbort.signal }),",
          },
        ],
        checklist: [
          'For each hook: `isLoading`, `error` and `data` before and after Cancel',
          'For each hook: milliseconds from Cancel until `execute()` returned, with a Performance screenshot',
          'Download: what the Network tab and your page show after Cancel',
          'WebGPU and WASM compared, if you have both',
          'Each result explained with a file and line of the [release you installed](https://github.com/LocalMode-AI/LocalMode/tree/coursework-2026)',
        ],
        extras: [
          {
            title: 'Hint: find Cancel in a recording',
            body: 'Call `performance.mark(\'cancel\')` where you cancel, and `performance.mark(\'returned\')` when `execute()` returns. Both marks appear in the Timings track of the recording. They can be close together, so zoom in.',
          },
          {
            title: 'If a test does not do what you expect',
            body: 'Reload the page after every change to the model options. The hook keeps the model it has already made, so the old settings stay until you reload. `loadAbort` also works only once per page load.\n\nIf the single text finishes before the timer, that is a result too. Write it down, then try a shorter timer or a longer text.',
          },
        ],
      },
    ],
    deliverables: [
      {
        title: 'Git repository',
        detail: 'Your app, your FAQ list and the timing code, with commits from the first step on.',
        evidence: 'repo',
      },
      {
        title: 'Lab report (2 pages)',
        detail: 'The load and question times, and what Cancel did for each hook, with Performance screenshots and source lines.',
        evidence: 'measurement',
      },
      {
        title: 'Screen recording (3 minutes)',
        detail: 'Page opened with an empty Network tab, model load, one question, one Cancel.',
        evidence: 'video',
      },
      {
        title: 'Defense (5 minutes)',
        detail: 'Clear the site data, load the model again while your instructor watches, and answer questions.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Which line guarantees that nothing is downloaded before the button is pressed?',
      'A later load downloads nothing, but it still takes time. What is the browser doing?',
      'After Cancel, the CPU can stay busy. Why can an `AbortSignal` not stop it at once?',
      'What did the two hooks do differently after Cancel? Show the lines.',
    ],
    rubric: [
      {
        criterion: 'Working app',
        points: 30,
        excellent: 'Components installed with the CLI, your own FAQs, clear progress, and no download before the button is pressed.',
      },
      {
        criterion: 'Measurements',
        points: 25,
        excellent: 'All loads and question times recorded with device and network details, and first and later loads compared.',
      },
      {
        criterion: 'What Cancel stops',
        points: 30,
        excellent: 'Both hooks and the download tested with recordings, and each difference explained from the source.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'You repeat a first load live and answer from your own recordings.',
      },
    ],
    aiUse:
      'You may use an AI assistant for React, Next.js and debugging questions. The FAQ list, the measurements, the recordings and the explanation of Cancel must be your own.',
    evidenceNote:
      'Your times depend on your device, browser and network, and the recordings show your own page. A chatbot cannot see what your page did after you pressed Cancel. You can, and you will show it live.',
    stretch: [
      'Move the embedding into a Web Worker. Does the page stay responsive now?',
      'Make both hooks behave the same after Cancel, in your own copy of the code. How many lines did you change?',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'hnsw-recall-latency',
    track: 'ai-engineering',
    kind: 'homework',
    level: 'advanced',
    title: 'Exact vs approximate search: recall, latency and quantization',
    summary:
      'Measure how many correct results a fast vector index misses on your own data, find out why by reading its code, and test what compression costs.',
    hours: [7, 8],
    team: 'individual',
    objectives: [
      'Compute exact nearest neighbors and use them to measure recall@10.',
      'Measure the trade-off between recall and speed in a randomized index.',
      'Explain a measured result from the source code of the index.',
      'Measure recall and storage of quantized vectors before and after a restart.',
    ],
    prerequisites: [
      '[Embeddings and a similarity threshold you can defend](/hw/embedding-similarity-threshold), or the same knowledge.',
      'Graph search (BFS), and a plotting tool you know.',
      'Node.js 22 or newer, and about 1 GB of free disk space.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/transformers'],
      blocks: [],
      components: [],
      repoPaths: [
        'packages/core/src/hnsw/index.ts',
        'packages/core/src/db.ts',
        'packages/core/src/quantization/types.ts',
        'packages/core/src/quantization/pq.ts',
        'packages/core/src/storage/memory.ts',
      ],
    },
    scenario:
      'Comparing a question with every stored vector is exact but slow for large collections. An approximate index looks at only a few vectors, so it is fast, but it can miss results. Compressing the vectors saves space and may lose more.\n\nYour team wants to ship semantic search on ordinary laptops. How much will users miss? The answer depends on the data, so you will measure it on yours.',
    terms: [
      { term: 'HNSW', meaning: 'A search index that links each vector to a few neighbors and walks along these links.' },
      { term: 'Recall@10', meaning: 'Of the 10 true nearest neighbors, the share that the index returned.' },
      { term: '`m`', meaning: 'How many links each vector may keep.' },
      { term: '`efSearch`', meaning: 'How many candidates the index keeps in mind during a search. More is slower.' },
      { term: 'Quantization', meaning: 'Storing vectors with fewer bytes. SQ8 keeps 1 byte per number. PQ replaces groups of numbers with 1 byte.' },
    ],
    tasks: [
      {
        title: 'Build two text collections and the exact answers',
        body:
          'Collect 2,100 different texts of one to five sentences for each collection. Collection A covers one subject. Collection B mixes four unrelated subjects in equal parts. Shuffle each collection, but keep the subject of every text. Then embed it once and save the vectors.\n\nThe first 100 vectors are your queries. The other 2,000 go into the index. For every query, find the true top 10 by comparing it with all 2,000.',
        code: [
          {
            lang: 'bash',
            caption: 'Install exactly these versions',
            content:
              'mkdir recall\ncd recall\ngit init\necho node_modules > .gitignore\nnpm init -y\nnpm install --save-exact @localmode/core@2.8.0 @localmode/transformers@4.2.1',
          },
          {
            lang: 'js',
            caption: 'embed.mjs, run as: node embed.mjs a (then b)',
            content:
              "import { readFileSync, writeFileSync } from 'node:fs';\nimport { embedMany } from '@localmode/core';\nimport { transformers } from '@localmode/transformers';\n\nconst name = process.argv[2];\n// a.json: [\"first text\", \"second text\", …], already shuffled\nconst values = JSON.parse(readFileSync(`${name}.json`, 'utf8'));\nconst model = transformers.embedding('Xenova/all-MiniLM-L6-v2');\nconst { embeddings } = await embedMany({ model, values });\nconst numbers = new Float32Array(values.length * 384);\nembeddings.forEach((vector, i) => numbers.set(vector, i * 384));\nwriteFileSync(`${name}.f32`, new Uint8Array(numbers.buffer));",
          },
          {
            lang: 'js',
            caption: 'load.mjs: reads the saved vectors',
            content:
              "import { readFileSync } from 'node:fs';\n\nexport function load(name) {\n  const bytes = new Uint8Array(readFileSync(`${name}.f32`));\n  const numbers = new Float32Array(bytes.buffer);\n  const all = [];\n  for (let i = 0; i < numbers.length; i += 384) all.push(numbers.slice(i, i + 384));\n  return { queries: all.slice(0, 100), vectors: all.slice(100) };\n}",
          },
        ],
        note: 'The first run downloads the model, about 90 MB. Embedding takes one to a few minutes per collection.',
        checklist: [
          'Source and license of each collection noted',
          'No text appears twice, and no query is in the index',
          'Exact search tested on a tiny example you can check by hand',
          'Mean time of one exact search at 500, 1,000 and 2,000 vectors',
        ],
        extras: [
          {
            title: 'Where to find texts',
            body:
              'Open datasets for text classification work well: user questions, news items, reviews or short article summaries. Look on Hugging Face or GitHub. Their labels give you the subjects. Titles and abstracts of open-access articles are fine too.\n\nDownload one whole file instead of sending many small requests, because servers limit those. Check that the license allows your use.',
          },
        ],
      },
      {
        title: 'Measure recall and speed of the index',
        body:
          'Use the `HNSWIndex` class directly. For each collection, test `m` = 8, 16 and 32 with `efSearch` = 10, 50 and 200. The index uses random numbers while it is built, so build each `m` three times and report the spread.\n\nSearch with all queries once before you measure time, because the first searches are slower. All 18 builds take a few minutes.',
        code: [
          {
            lang: 'js',
            caption: 'index.mjs, to start from',
            content:
              "import { HNSWIndex } from '@localmode/core';\nimport { load } from './load.mjs';\n\nconst { queries, vectors } = load('a');\nconst index = new HNSWIndex(384, { m: 16 });\nvectors.forEach((vector, i) => index.add(`d${i}`, vector));\nindex.setEfSearch(50);\nconsole.log(index.search(queries[0], 10)); // [{ id, score }, …]",
          },
        ],
        checklist: [
          'Raw results saved: collection, `m`, build number, `efSearch`, recall@10, median time',
          'Plot per collection: recall against median time, a line per `m`, exact search as a point',
          'Mean and spread over the three builds',
          'Build time for each `m`',
        ],
      },
      {
        title: 'Explain your curves from the code',
        body:
          'In theory, a larger `efSearch` moves recall toward 1.0. How far does it get on your collections, and what holds it back?\n\nFirst run the three small experiments in the checklist. Then read [the source of `HNSWIndex`](https://github.com/LocalMode-AI/LocalMode/blob/c86df6d/packages/core/src/hnsw/index.ts): how it picks links, how it removes them, and when a search stops. Use that code to explain your curves and your experiments.',
        checklist: [
          'Share of vectors you can reach from the entry point, for every build',
          'Recall with `efSearch` = 2,000, so that no search stops early',
          'The same two numbers for collection B at `m` = 8, added one subject after the other',
          'Explanation that names the functions responsible and fits your numbers',
        ],
        extras: [
          {
            title: 'How to read the graph',
            body:
              '`index.serialize()` returns the graph. `entryPointId` is where a search starts. Each entry in `nodes` has an `id` and `connections`, a list of `[layer, neighborIds]` pairs. Layer 0 contains every vector, higher layers contain few.\n\nRun a normal BFS from the entry point and follow the links of all layers. Follow each link only in the direction it is stored.',
          },
        ],
      },
      {
        title: 'Test compression before and after a restart',
        body:
          'Now use the full database on collection B, in three modes: no quantization, `{ type: \'scalar\' }` (SQ8) and `{ type: \'pq\' }`. Measure recall@10 right after adding the vectors. Close the database, open a new one on the same storage object, and measure again.\n\nCompare the two numbers of the same database, because each database builds its own random index. Explain them from [`db.ts`](https://github.com/LocalMode-AI/LocalMode/blob/c86df6d/packages/core/src/db.ts).',
        code: [
          {
            lang: 'js',
            caption: 'restart.mjs, to start from',
            content:
              "import { createVectorDB, MemoryStorage } from '@localmode/core';\nimport { load } from './load.mjs';\n\nconst { queries, vectors } = load('b');\nconst storage = new MemoryStorage(); // keep this object for the second open\nconst options = {\n  name: 'b', dimensions: 384, storage,\n  quantization: { type: 'pq' }, // leave this line out for no quantization\n};\nlet db = await createVectorDB(options);\nawait db.addMany(vectors.map((vector, i) => ({ id: `d${i}`, vector })));\nconsole.log(await db.search(queries[0], { k: 10 })); // measure here\nconsole.log(await storage.estimateSize()); // bytes of all stored vectors\nawait db.close();\n\ndb = await createVectorDB(options);\n// measure again here\nawait db.close(); // without this, Node does not exit",
          },
        ],
        checklist: [
          'Table: 3 modes × bytes per vector, recall before and after the restart, three databases each',
          'Bytes per vector derived by hand, and what else each mode must store',
          'Explanation with file and line',
        ],
      },
      {
        title: 'Recommend a setup',
        body:
          'Write one page for a team that will index 50,000 text chunks like your collection B on a 4-core laptop. Give `m`, `efSearch` and the quantization mode, and the recall and speed they should expect. The database takes the first two as `indexOptions: { m, efSearch }`. Say which of your numbers you trust at that size and what you would measure next.',
      },
    ],
    deliverables: [
      {
        title: 'Git repository',
        detail: 'Scripts, saved vectors or a script that rebuilds them, and raw results as CSV. The README has a command for every figure.',
        evidence: 'repo',
      },
      {
        title: 'Report (4 pages)',
        detail: 'Plots, tables of the three experiments and of the compression, your explanations and the one-page recommendation. State your machine and Node version.',
        evidence: 'writeup',
      },
      {
        title: 'Defense (10 minutes)',
        detail: 'Rerun one configuration live and defend your recommendation.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Why must the 100 queries stay out of the index?',
      'Pick the curve that surprised you most. Which lines of code explain it?',
      'What changed when you added the texts one subject after the other, and why?',
      'Why can recall differ before and after the restart? Which number do users get?',
      'Build the same index again. Why is the recall not identical, and how did you handle that?',
    ],
    rubric: [
      {
        criterion: 'Collections and exact search',
        points: 15,
        excellent: 'Two clearly different, documented collections, separate queries, and a tested exact search.',
      },
      {
        criterion: 'Index measurements',
        points: 20,
        excellent: 'All settings, three builds each, spread shown, readable plots, raw data included.',
      },
      {
        criterion: 'Explanation from the code',
        points: 30,
        excellent: 'All three experiments measured, tied to the right functions, and consistent with your recall and timing.',
      },
      {
        criterion: 'Compression and recommendation',
        points: 20,
        excellent: 'Bytes derived, both recall numbers explained from the source, and a recommendation that follows from your data.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'You rerun a configuration live and your answers follow from your measurements.',
      },
    ],
    aiUse:
      'You may ask an AI assistant about HNSW, quantization and statistics, and for help with plots and debugging. The collections, the measurements, the explanation of your curves and the recommendation must be yours.',
    evidenceNote:
      'Recall depends on your texts, speed depends on your machine, and the index is random. A chatbot can describe HNSW in general, but not your curves. Your instructor reruns one configuration from your repository.',
    stretch: [
      'Write a subclass of `HNSWIndex` that picks and removes links in a different way. Does recall improve on either collection?',
      'Repeat the restart measurement with `compression: { type: \'sq8\' }` instead of `quantization`. What is different?',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'rag-retrieval-lab',
    track: 'ai-engineering',
    kind: 'lab',
    level: 'intermediate',
    title: 'Measure RAG retrieval on your own notes',
    summary:
      'Write 20 questions about your own notes, then measure how often a search finds the right passage and why the AI answer is sometimes still wrong.',
    hours: [5, 6],
    team: 'pairs',
    objectives: [
      'Build a fair test set before you see any result.',
      'Compare ways of cutting text into chunks with hit@1, hit@5 and MRR.',
      'Check that a setting really changed something before you compare it.',
      'Tell a search failure from a writing failure in an AI answer.',
    ],
    prerequisites: [
      '[Embeddings and a similarity threshold you can defend](/hw/embedding-similarity-threshold), or the same knowledge.',
      'Your own notes as a Markdown file with `#` headings: at least 2,500 words, in English.',
      'Node.js 22 or newer, Chrome or Edge, and about 2 GB of free disk space.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/transformers'],
      blocks: ['/blocks/knowledge/semantic-search', '/blocks/knowledge/rag-chat'],
      components: [],
      repoPaths: [
        'packages/core/src/rag/ingest.ts',
        'packages/core/src/rag/types.ts',
        'packages/core/src/rag/chunkers/index.ts',
        'packages/core/src/embeddings/semantic-search.ts',
        'packages/core/src/evaluation/metrics.ts',
      ],
    },
    scenario:
      'You want an assistant that answers questions from your own notes, offline, the night before an exam. It works in two steps. First it searches your notes for passages that fit the question. Then a small language model writes an answer from them.\n\nIf the search misses the right passage, the answer cannot be right. So you will measure the search first.',
    terms: [
      { term: 'RAG', meaning: 'Retrieval-augmented generation: search first, then let a language model answer from what was found.' },
      { term: 'Chunk', meaning: 'A piece of a document that is stored and found as one unit.' },
      { term: 'Gold phrase', meaning: 'A few exact words from your notes that contain the answer.' },
      { term: 'hit@5', meaning: 'The share of questions whose gold phrase is in one of the first 5 results.' },
      { term: 'MRR', meaning: 'The mean of 1 / rank of the first correct result. No correct result in the first 10 counts as 0.' },
      { term: 'Reranking', meaning: 'A second, slower model that sorts the search results again.' },
    ],
    tasks: [
      {
        title: 'Write 20 test questions first',
        body:
          'Agree on one set of notes. Each partner writes 10 questions a classmate might ask about them. For each one, copy a gold phrase of 3 to 10 words from the notes. It must come from one sentence on one line, and occur only once. A search result counts as correct if it contains the gold phrase.\n\nCommit the questions before you run any search. Otherwise you will pick questions that happen to work.',
        code: [
          {
            lang: 'bash',
            caption: 'Create the repository. Put your notes in it as notes.md',
            content: 'mkdir retrieval\ncd retrieval\ngit init\necho node_modules > .gitignore\necho notes.md >> .gitignore',
          },
          {
            lang: 'json',
            caption: 'questions.json, one entry as an example',
            content:
              '[\n  {\n    "kind": "rephrased",\n    "question": "How hot does the oven have to be?",\n    "gold": "bake at 230 degrees"\n  }\n]',
          },
        ],
        checklist: [
          '10 questions that use the words of the notes',
          '10 questions that say the same thing in other words',
          '`questions.json` committed before any search',
        ],
      },
      {
        title: 'Look at your chunks in the browser',
        body:
          'Open [Semantic Search](/blocks/knowledge/semantic-search) and paste your notes. They stay in your browser. Move the *Chunk size* slider and watch the preview: it shows how each chunk starts. Take your screenshot, because the preview disappears afterwards. Then set the slider to 512 and press **Add to corpus**.\n\nIn the *Search* tab, ask 5 of your rephrased questions with *Rerank stage* off, and again with it on.',
        checklist: [
          'Screenshot of the preview, with one good cut and one bad cut marked',
          'Position of the right chunk (1 to 5, or missing) per question, with and without reranking',
          'Time shown for search and for reranking, without the first run',
        ],
        note: 'Each result shows only two lines. Triple-click the text and copy it to get the whole chunk. The page hides results below its *Minimum score*. The first reranked search also downloads a model, about 90 MB.',
      },
      {
        title: 'Compare chunking in code',
        body:
          'Write a script that runs all 20 questions against four setups: recursive with size 300, then recursive, markdown and semantic with size 1000. Compute hit@1, hit@5 and MRR for each one.\n\nBefore you compare scores, look at the chunks themselves. Is each setup what you asked for, and is all your text still there? If something is off, find the reason in [the source](https://github.com/LocalMode-AI/LocalMode/tree/c86df6d/packages/core/src/rag) and work around it.',
        code: [
          {
            lang: 'bash',
            caption: 'Install exactly these versions, then save the script below and run it',
            content: 'npm init -y\nnpm install --save-exact @localmode/core@2.8.0 @localmode/transformers@4.2.1\nnode search.mjs',
          },
          {
            lang: 'js',
            caption: 'search.mjs, to start from: one setup, one question',
            content:
              "import { readFileSync } from 'node:fs';\nimport { createVectorDB, ingest, semanticSearch } from '@localmode/core';\nimport { transformers } from '@localmode/transformers';\n\nconst notes = readFileSync('notes.md', 'utf8');\nconst questions = JSON.parse(readFileSync('questions.json', 'utf8'));\nconst model = transformers.embedding('Xenova/bge-small-en-v1.5');\nconst db = await createVectorDB({ name: 'recursive-300', dimensions: 384, storage: 'memory' });\nconst { chunksCreated } = await ingest({\n  db,\n  model,\n  documents: [{ id: 'notes', text: notes }],\n  chunking: { strategy: 'recursive', size: 300, overlap: 50 },\n});\nconst { results } = await semanticSearch({ db, model, query: questions[0].question, k: 10 });\nconsole.log(chunksCreated, 'chunks');\nconsole.log(results[0]); // id, score, text, metadata\nawait db.close();",
          },
        ],
        note: 'The first run downloads a model, about 130 MB. On a Mac you may see `Context leak detected, CoreAnalytics returned false`. You can ignore it.',
        checklist: [
          'One command reproduces every number',
          'Two full sample chunks with their metadata, per setup',
          'Table: 4 setups × number of chunks, average length, hit@1, hit@5, MRR',
          'Anything that did not work as expected, with the cause and your workaround',
        ],
        extras: [
          {
            title: 'Functions you can use',
            body:
              '`ingest()` cuts, embeds and stores in one call. You can also do the steps yourself:\n\n- `chunk()`, `recursiveChunk()`, `markdownChunk()` and `semanticChunk()` cut text\n- `embedMany()` embeds the chunks\n- `ingestChunks()` stores chunks you made yourself\n- `mrr()` computes MRR from lists of result ids',
          },
        ],
      },
      {
        title: 'Find out why answers are wrong',
        body:
          'Add your notes to [RAG Chat](/blocks/knowledge/rag-chat), keep the chunk size at 512, and ask 8 of your questions. The first question downloads the language model, about 580 MB. It is a small model, so expect mistakes.\n\nFor each wrong answer, check the sources under it and decide: did the search miss the passage, did the model misuse it, or was your question unclear?',
        checklist: [
          'Table: question, passage found?, answer correct?, reason if wrong',
          'Three answers sentence by sentence: which source supports it, if any, and is it cited?',
          'Screenshots of these three answers with their sources',
        ],
        extras: [
          {
            title: 'How to read the full sources',
            body: 'The page shows only the start of each source. Run the same question in your script with the recursive strategy, `size: 512` and `k: 4`. It should print the same four chunks in full.\n\nIf they start differently, the page runs a newer release than your packages. Then find the first words of each source in your notes and read on from there.',
          },
        ],
      },
    ],
    deliverables: [
      {
        title: 'Git repository',
        detail: '`questions.json` from before the first run, your script, `package-lock.json` and the raw output. Leave private notes out, but bring them to the defense.',
        evidence: 'repo',
      },
      {
        title: 'Lab report (3 pages)',
        detail: 'Both tables, your screenshots, the chunking you would choose and why, and two missed questions explained in detail.',
        evidence: 'measurement',
      },
      {
        title: 'Defense (10 minutes)',
        detail: 'Both partners: run one question in your script and one in RAG Chat, live.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Pick a question where two setups gave different results. Show the chunks and explain why.',
      'How did you check that each setup really cut the text differently?',
      'Show a wrong answer. Was it the search or the language model, and how do you know?',
      'Why did you write the gold phrases before the first search?',
    ],
    rubric: [
      {
        criterion: 'Test questions',
        points: 15,
        excellent: '20 questions with exact gold phrases, half of them rephrased, committed first.',
      },
      {
        criterion: 'Chunk preview and reranking',
        points: 10,
        excellent: 'Cuts judged on your own text, and reranking compared on the same 5 questions.',
      },
      {
        criterion: 'Chunking comparison in code',
        points: 35,
        excellent: 'Correct metrics, chunks inspected for every setup, and every problem found, explained and worked around.',
      },
      {
        criterion: 'Diagnosis of wrong answers',
        points: 20,
        excellent: 'Every wrong answer has a reason backed by its sources, and unsupported sentences are marked.',
      },
      {
        criterion: 'Defense',
        points: 20,
        excellent: 'Both partners run the script and explain results from their own notes.',
      },
    ],
    aiUse:
      'You may ask an AI assistant about RAG and ranking metrics, or for debugging help. The questions and gold phrases must be written by you from your own notes, and every number must come from your own runs.',
    evidenceNote:
      'The notes and questions are yours, so the chunks, scores and mistakes are too. Your instructor reruns your script or asks you to, and checks your gold phrases against the notes.',
    stretch: [
      'Combine word search and vector search with `createHybridSearch()`. Does it help questions with rare names or codes?',
      'Rewrite one section of your notes so that a missed question is found. What did you change?',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'vector-search-rag-quiz',
    track: 'ai-engineering',
    kind: 'quiz',
    level: 'intermediate',
    title: 'Practice quiz: vectors, HNSW, quantization and RAG',
    summary:
      'Twelve questions on similarity scores, fast vector search, compressed vectors and finding the right passage for an AI answer.',
    hours: [1, 1],
    team: 'individual',
    objectives: [
      'Explain why similarity thresholds do not carry over between models.',
      'Predict how index settings, filters and quantization change search results.',
      'Compute MRR and tell a search failure from a language-model failure.',
    ],
    prerequisites: [
      'Best after [the threshold homework](/hw/embedding-similarity-threshold) and one of [the HNSW homework](/hw/hnsw-recall-latency) or [the RAG lab](/hw/rag-retrieval-lab).',
    ],
    uses: {
      packages: ['@localmode/core'],
      blocks: ['/blocks/knowledge/semantic-search', '/blocks/text-insights/threshold-calibrator'],
      components: [],
      repoPaths: [
        'packages/core/src/embeddings/calibrate-threshold.ts',
        'packages/core/src/hnsw/index.ts',
        'packages/core/src/db.ts',
        'packages/core/src/quantization/types.ts',
        'packages/core/src/evaluation/metrics.ts',
      ],
    },
    scenario:
      'Use this quiz to check what you took away from the vector search and RAG assignments. Answer first, then read the explanation. When a question shows code, the code decides the answer.',
    terms: [
      { term: 'HNSW', meaning: 'A fast, approximate search index that walks along links between similar vectors. Layer 0 holds every vector, higher layers hold few.' },
      { term: '`efSearch`', meaning: 'How many candidates the index keeps in mind during a search.' },
      { term: 'Recall@10', meaning: 'The share of the 10 true nearest neighbors that a search returned.' },
      { term: 'MRR', meaning: 'Mean reciprocal rank: the mean, over all questions, of 1 / rank of the first correct result.' },
      { term: 'Chunk', meaning: 'A piece of a document that is stored and found as one unit.' },
      { term: 'Gold phrase', meaning: 'The exact words in the source text that contain the answer.' },
    ],
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'This is self-study, so use any help you like. You learn most if you answer first and check afterwards.',
    evidenceNote:
      'The answers are visible in your browser, so this quiz is only for practice. Your instructor sets graded quizzes separately.',
    questions: [
      {
        id: 'vec-normalized-dot',
        prompt: 'Vectors `a` and `b` both have length 1. Which expression gives their cosine similarity?',
        choices: ['`1 - dot(a, b)`', '`dot(a, b) / 2`', '`dot(a, b)`', '`Math.sqrt(2 - 2 * dot(a, b))`'],
        answer: 2,
        explanation:
          'Cosine similarity is the dot product divided by the product of both lengths, here 1 × 1. `1 - dot(a, b)` is the cosine *distance*, and the last choice is the straight-line distance. Dividing by 2 would use the sum of the lengths.',
      },
      {
        id: 'vec-anisotropy',
        prompt:
          'Two models score the same 20 sentences about different subjects, every pair once. The mean similarity is 0.47 for model X and 0.07 for model Y. What follows?',
        choices: [
          'Model Y is the better one, because it gives unrelated sentences low scores.',
          'Model X finds connections that model Y misses.',
          'Model X needs a lower threshold than Y, because its scores are higher.',
          'A threshold that works for X will probably not work for Y.',
        ],
        answer: 3,
        explanation:
          'Some models give every pair a fairly high score. That is not a mistake. What counts is the gap between related and unrelated pairs within one model. X will usually need the higher threshold of the two, not the lower one.',
      },
      {
        id: 'vec-calibrate-what',
        prompt: 'You call `calibrateThreshold({ model, corpus, percentile: 90 })`. What is true of the threshold it returns?',
        code: {
          lang: 'ts',
          caption: 'Shortened from packages/core/src/embeddings/calibrate-threshold.ts, core 2.8.0',
          content:
            '// samples: the texts of the corpus, at most 200\nconst { embeddings } = await embedMany({ model, values: samples });\nconst scores = computePairwiseScores(embeddings, cosineSimilarity);\nscores.sort((a, b) => a - b);\nconst threshold = scores[Math.ceil((percentile / 100) * scores.length) - 1];',
        },
        choices: [
          'It is the threshold with the best F1 for the texts in this corpus.',
          'About 90% of the scored pairs are at or below it.',
          'About 90% of the pairs above it really have the same meaning.',
          'It can change when you use another model on the same texts.',
        ],
        answer: [1, 3],
        explanation:
          'The code sorts the scores of all pairs and takes one near the top. It never sees labels, so it knows nothing about F1 or about pairs with the same meaning. That is why the result can differ a lot from a threshold you choose with labeled pairs.',
      },
      {
        id: 'vec-hnsw-params',
        prompt: 'What does this code tell you about one index and its searches?',
        code: {
          lang: 'ts',
          caption: 'Shortened from packages/core/src/hnsw/index.ts, core 2.8.0',
          content:
            'this.mMax = this.m * 2;\n\nsetEfSearch(ef) { this.efSearch = ef; }\n\n// in add(): how many links a vector keeps on layer l\nconst maxConnections = l === 0 ? this.mMax : this.m;\n\n// in search()\nconst candidates = this.searchLayer(query, currNodeId, Math.max(k, this.efSearch), 0);\nreturn candidates.slice(0, k); // nearest first',
        },
        choices: [
          'With `k = 100`, setting `efSearch` to 50 or to 80 gives the same results.',
          'After you change `efSearch`, you must add all vectors again.',
          'A vector can keep twice as many links on layer 0 as on a higher layer.',
          'With `efSearch = 5` and `k = 10`, a search returns at most 5 results.',
        ],
        answer: [0, 2],
        explanation:
          'A search keeps `max(k, efSearch)` candidates. That is 100 for both values in the first choice, and 10 in the last one. `efSearch` is read only while searching. The links do not depend on it, so nothing has to be added again.',
      },
      {
        id: 'vec-hnsw-choose',
        prompt:
          'In your test, `efSearch` 10 gives recall 0.72 in 0.2 ms, 50 gives 0.93 in 0.5 ms, and 200 gives 0.98 in 1.6 ms. Your page runs 3 searches, one after the other. It needs recall of at least 0.9 and less than 2 ms in total. Which value fits?',
        choices: ['`efSearch` = 10', '`efSearch` = 50', '`efSearch` = 200', 'None of these three values'],
        answer: 1,
        explanation:
          'With 50, three searches take 1.5 ms. With 200, one search stays under 2 ms, but three take 4.8 ms. 10 is fast, but its recall is too low. The numbers belong to one machine and one set of texts, so measure again when either changes.',
      },
      {
        id: 'vec-filter-oversample',
        prompt:
          'A database holds 100,000 notes, and 3% of them have the tag `exam`. The tag has nothing to do with your question. You search with `k = 10` and a filter for this tag. How many results can you expect?',
        code: {
          lang: 'ts',
          caption: 'Shortened from packages/core/src/db.ts, core 2.8.0',
          content:
            'const searchK = filter ? k * 10 : k;\nconst rawResults = await this.index!.search(vector, searchK);\n// then: drop every result that does not match the filter, stop at k matches',
        },
        choices: [
          'About 3, because the filter sees only 100 notes',
          '10, because 3,000 notes have the tag',
          'None, because the tag does not fit the question',
          'About 30, because 3% of 1,000 notes have the tag',
        ],
        answer: 0,
        explanation:
          'The index returns about the 100 nearest notes, and the filter runs afterwards. 3% of 100 is 3. The other tagged notes were never among the 100. A search that filters first would return 10.',
      },
      {
        id: 'vec-pq-lossy',
        prompt:
          'Product quantization (PQ) cuts a vector into groups of 8 numbers. For each group it stores only which of 256 typical groups is the closest. You turn this code back into a vector. What do you get?',
        choices: [
          'The original vector, because every group can be looked up again',
          'A vector of the same length that is similar to the original',
          'A shorter vector, with one number per group',
          'The original vector, as long as no other vector has the same code',
        ],
        answer: 1,
        explanation:
          'Each group comes back as its typical group. The exact numbers are lost, even when no other vector has the same code. A search on such vectors can rank close neighbors in the wrong order. How much recall this costs depends on your data.',
      },
      {
        id: 'vec-bytes',
        prompt:
          'A vector has 384 `Float32` numbers. SQ8 stores 1 byte per number. PQ cuts the vector into 48 groups and stores 1 byte per group. How many times smaller does the stored vector get?',
        choices: [
          '4 times with SQ8, 8 times with PQ',
          '8 times with SQ8, 64 times with PQ',
          '4 times with SQ8, 32 times with PQ',
          '384 times with SQ8, 48 times with PQ',
        ],
        answer: 2,
        explanation:
          '`Float32` uses 4 bytes per number: 4 × 384 = 1,536 bytes. SQ8 needs 384 bytes (1,536 / 384 = 4) and PQ needs 48 (1,536 / 48 = 32). PQ also stores its table of typical groups once, which matters when you have few vectors.',
      },
      {
        id: 'vec-silent-default',
        prompt: 'You want to compare the search modes `contains` and `fuzzy`. What does this function do when `mode` is `fuzzy`?',
        code: {
          lang: 'ts',
          content:
            "function search(text, mode) {\n  switch (mode) {\n    case 'exact': return exactSearch(text);\n    case 'contains':\n    default: return containsSearch(text);\n  }\n}",
        },
        choices: [
          'It throws an error, because `fuzzy` has no `case` of its own.',
          'It returns `undefined`.',
          'It runs `exactSearch` first and then `containsSearch`.',
          'It returns the same as for `contains`.',
        ],
        answer: 3,
        explanation:
          'A name without its own `case` lands in `default`, and nothing tells the caller. Your comparison would show two equal results. Look at what a setting really does before you compare its scores.',
      },
      {
        id: 'vec-mrr',
        prompt: 'You test a search with three questions. The first correct result is at rank 1, at rank 4, and missing. What is the MRR?',
        choices: ['About 0.42', 'About 0.63', 'About 0.67', 'Exactly 0.4'],
        answer: 0,
        explanation:
          'MRR is the mean of 1 / rank over all questions, and a miss counts as 0: (1 + 1/4 + 0) / 3. Leaving out the miss gives 0.63, which looks better than it is. 2 / 3 is the share of questions with a hit. 0.4 is 1 divided by the mean rank of the two hits.',
      },
      {
        id: 'vec-rag-diagnosis',
        prompt: 'An AI answer about your notes is wrong. Which observations show that the **search** failed, and not the language model?',
        choices: [
          'The gold phrase is in passage [2] of 3, but the answer says the opposite of it.',
          'None of the retrieved passages contains the gold phrase.',
          'The right passage was retrieved, but the answer uses another one.',
          'With 10 passages instead of 3, the right one is there and the answer is correct.',
        ],
        answer: [1, 3],
        explanation:
          'If the language model never saw the right passage, the search failed. A passage that appears only when you ask for 10 was ranked too low. If the model saw the passage and still answered wrongly, the language model failed.',
      },
      {
        id: 'vec-chunk-size',
        prompt: 'You cut the same notes into very large chunks instead of small ones. What usually gets worse?',
        choices: [
          'More answers are cut in two at the end of a chunk.',
          'A question about one detail matches its chunk less clearly.',
          'Each vector gets longer, so the database needs more space.',
          'The search compares more vectors, so every question takes longer.',
        ],
        answer: 1,
        explanation:
          'One vector must stand for everything in the chunk, so a single detail counts less. The vector keeps its length, there are fewer vectors, and fewer answers are cut in two. Neither size is always best, so measure on your own notes.',
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────────
  {
    slug: 'local-first-app-project',
    track: 'ai-engineering',
    kind: 'project',
    level: 'advanced',
    title: 'Ship a local-first AI app with its own evaluation',
    summary:
      'As a team, build a browser app whose AI runs entirely on the user\'s device. Prove that it works with your own test set, real measurements and a live demo.',
    hours: [30, 40],
    team: 'teams',
    objectives: [
      'Choose a useful AI feature that a normal laptop can run.',
      'Build it with clear loading, cancel, saved data and offline use.',
      'Evaluate it against a simple baseline, on a test set your team made.',
      'Measure it on two real devices and report the results honestly.',
    ],
    prerequisites: [
      'React, TypeScript, and Git with pull requests.',
      'One of [the RAG lab](/hw/rag-retrieval-lab) or [the threshold homework](/hw/embedding-similarity-threshold).',
      'A team of 3 or 4.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks', '/blocks/knowledge', '/blocks/device/model-advisor'],
      components: ['ui/local-first/model-downloader', 'ui/local-first/storage-meter', 'ui/local-first/network-badge'],
      repoPaths: ['packages/core/src/storage/quota.ts', 'packages/core/src/evaluation/metrics.ts', 'apps/ui/README.md'],
    },
    scenario:
      'Some people cannot send their data to a server, or have no connection when they need help. Think of a student revising on a train, or a volunteer nurse looking something up in a handbook.\n\nPick one such user and one problem. Build an app for them that runs every AI model in the browser. You may start from a [LocalMode block](/blocks) or from empty files. Then show with evidence how well it works, and where it does not.',
    terms: [
      { term: 'Local-first', meaning: 'The app runs and keeps its data on the user\'s device. No server is needed.' },
      { term: 'Baseline', meaning: 'A simple solution to compare with, such as plain keyword search.' },
      { term: 'Test set', meaning: 'Examples with known correct answers, used to score the app.' },
      { term: 'HAR file', meaning: 'A recording of all network requests, saved from the Network tab of DevTools.' },
      { term: 'WebGPU', meaning: 'A browser feature that lets a page compute on the graphics card. Not every device has it.' },
    ],
    milestones: [
      {
        title: 'Proposal',
        when: 'Week 2',
        detail:
          'Two pages: the user, the problem, two user stories, the data and its license, two candidate models with download sizes, and how you will test. Your instructor approves it before you build.',
      },
      {
        title: 'Test set and baseline',
        when: 'Week 3',
        detail:
          '50 labeled examples, written before you run the AI on them. Two people label the same 20 of them without talking. Count how often they agree, then settle the rest together. The baseline already has a score.',
      },
      {
        title: 'First working version',
        when: 'Week 5',
        detail: 'One user story works from start to finish on a real device. Another team tries it and files three issues. You try theirs.',
      },
      {
        title: 'Final demo',
        when: 'Week 8',
        detail: 'App, evaluation, measurements and report are done. Live demo on a device your team did not develop on.',
      },
    ],
    tasks: [
      {
        title: 'Choose the model with numbers',
        body:
          'Look for the smallest model that is good enough. Compare two candidates on your own devices and drop one. The [Model Advisor](/blocks/device/model-advisor) suggests models for the device it runs on.\n\nAlso decide what a user without WebGPU gets: a smaller model, a slower one, or a clear message. [This page](/capabilities) shows what a browser supports.',
        checklist: [
          'Table for both models: downloaded MB (from the Network tab), load time, result on 10 examples',
          'The 10 examples are not in your test set',
          'Written decision, and the plan for devices without WebGPU',
        ],
        extras: [
          {
            title: 'Hint: a smaller version of the same model',
            body: 'Many models also come as 8-bit files, which are about four times smaller. In `@localmode/transformers`, write `transformers.embedding(id, { quantized: true })`. Most other model types take the same option; language models use `dtype`. Compare the results too, not only the size.',
          },
        ],
      },
      {
        title: 'Build the app',
        body:
          'Build for someone who opens your app for the first time, on a slow connection. They should always know what is being downloaded, be able to stop long work, and find their data again tomorrow.\n\nWork with issues and pull requests, and have a teammate review each one.',
        code: [
          {
            lang: 'bash',
            caption: 'In a React app where you already ran "npx shadcn@latest init". Press Enter at every question. The three components are optional.',
            content:
              'npm install --save-exact @localmode/core@2.8.0 @localmode/react@2.4.0 @localmode/transformers@4.2.1\nnpx shadcn@latest registry add "@localmode=https://localmode.ai/r/{name}.json"\nnpx shadcn@latest add @localmode/ui/local-first/model-downloader @localmode/ui/local-first/storage-meter @localmode/ui/local-first/network-badge',
          },
        ],
        note: 'Put the app on a host with HTTPS early, for example GitHub Pages. On a plain `http://` address, other devices get no offline use, no stored models and no WebGPU. Only `localhost` works without HTTPS.',
        checklist: [
          'No model is downloaded before the user agrees, and the size is shown',
          'Long AI work after the download has a Cancel button',
          'Data is still there after a reload',
          'After the first use, the app works offline, including a reload',
          'The user sees how much storage is used, also right after the download',
        ],
        extras: [
          {
            title: 'Offline reload needs one more step',
            body: 'The models stay in the browser, but the page itself comes from a server. To open the app without a network, a service worker must cache its files too. Look up "progressive web app" for your framework.\n\nLeave the model and `.wasm` files out of the service worker, because Transformers.js already stores them. Test with the built app, not the development server. A network switched off does not block `localhost`, so stop your server too.\n\nIf the page is blank on GitHub Pages, set the base path of your build tool to the name of the repository.',
          },
          {
            title: 'If Cancel or a download causes trouble',
            body: 'The library cannot stop a download that has started, so tell the user before it begins. Without WebGPU, the model blocks the page while it computes. Work in small batches with a short pause after each, so that a click on Cancel gets through.\n\nAfter a failed download, reload the page before you try again.',
          },
        ],
      },
      {
        title: 'Test it against the baseline',
        body:
          'Run your test set through the code the app really uses, not a separate copy. Run the baseline on the same examples. Choose metrics that match what your user needs, and split the results by type of example. Change settings only with the 10 examples from task 1.\n\nThen study the mistakes. They tell you more than the average does.',
        checklist: [
          'One command or button reproduces the results',
          'Share of the 20 double-labeled examples on which both people agreed',
          'App and baseline compared, by type of example',
          'Five mistakes traced to their cause',
        ],
      },
      {
        title: 'Measure it on two devices',
        body: 'Use two clearly different devices, such as a new laptop and an old one, or a laptop and a phone. Use the same network for both. Clear the site data before each first load. Repeat each measurement three times and explain the differences.',
        checklist: [
          'First load, later load and time to the first result on each device',
          'Storage used',
          'Device, browser and WebGPU support noted',
        ],
      },
      {
        title: 'Show it',
        body:
          'Give the demo on a device your team did not develop on, with an empty cache, so the audience sees a real first visit. Then turn the network off and keep going. The report says what works, what does not, and what the numbers are.',
      },
    ],
    deliverables: [
      {
        title: 'Repository',
        detail: 'App, test set, evaluation code and raw results, with issues, pull requests and reviews. The README covers the app\'s address, setup, models and download sizes.',
        evidence: 'repo',
      },
      {
        title: 'Proposal',
        detail: 'The approved two pages.',
        evidence: 'writeup',
      },
      {
        title: 'Report (6 pages)',
        detail: 'Design decisions, evaluation, measurements, limits and AI tools used. On top of the 6 pages, each member adds half a page about their own part.',
        evidence: 'writeup',
      },
      {
        title: 'Offline proof',
        detail: 'A HAR file from opening the app to the first result, and a short recording of the app working without a network.',
        evidence: 'capture',
      },
      {
        title: 'Live demo and questions',
        detail: '10 minutes of demo, then 10 minutes of questions to every member.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Which model did you drop, and which measurement decided it?',
      'Show one mistake from your evaluation. Which step of the app caused it?',
      'Where does the baseline do as well as the AI, or better? Why?',
      'Each member: open one of your pull requests and explain a decision in it.',
    ],
    rubric: [
      {
        criterion: 'Proposal and teamwork',
        points: 15,
        excellent: 'A real user and a realistic plan. Reviewed pull requests from every member, and the other team\'s issues answered.',
      },
      {
        criterion: 'The app',
        points: 30,
        excellent: 'Solves the user\'s problem. Clear downloads, cancel, saved data and offline use are all shown with evidence.',
      },
      {
        criterion: 'Evaluation',
        points: 25,
        excellent: 'Own test set with agreement reported, fitting metrics, a fair baseline and five mistakes traced to their cause.',
      },
      {
        criterion: 'Device measurements',
        points: 10,
        excellent: 'Two clearly different devices, three runs each, differences explained.',
      },
      {
        criterion: 'Report, demo and questions',
        points: 20,
        excellent: 'The demo works from an empty cache and offline, limits are stated openly, and every member explains their own work.',
      },
    ],
    aiUse:
      'AI coding tools are allowed if the report says which ones and for what. The test set, the labels, the measurements and the design decisions must come from the team. Every member must be able to explain the code they committed.',
    evidenceNote:
      'You are graded on things only your team can produce: examples you labeled, results from your app, times from your devices, weeks of commits and reviews, and a live demo on a device you did not prepare.',
    stretch: [
      'Add a second model runtime and let the app choose by device. Measure both.',
      'Run the evaluation automatically on every pull request.',
    ],
  },
];
