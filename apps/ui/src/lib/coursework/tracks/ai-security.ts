/**
 * @file ai-security.ts
 * @description Applied AI Security track: threat models, prompt injection,
 * agent tool approval, PII redaction, differential privacy, vault cryptography
 * and audit-log integrity, all exercised against running LocalMode code.
 */
import { FORK_DELIVERABLE } from '../fork';
import type { CourseworkItem } from '../types';

export const AI_SECURITY_ITEMS: CourseworkItem[] = [
  // ───────────────────────────────────────────────────────────────────────
  {
    slug: 'threat-model-local-vs-cloud-ai',
    track: 'ai-security',
    kind: 'homework',
    level: 'intermediate',
    title: 'Threat model a local-first AI app against its cloud twin',
    summary:
      'Compare an app that runs in the browser with the same app in the cloud. List the threats to each, then test three of them on your own machine.',
    hours: [6, 8],
    team: 'individual',
    pinned: true,
    fork: true,
    objectives: [
      'Draw a data-flow diagram with trust boundaries for a browser app and for a cloud app.',
      'Find and rate threats with STRIDE and LINDDUN.',
      'Explain which attackers disappear, and which appear, when an app runs on the device.',
      'Test a security claim with a small experiment and report the result honestly.',
    ],
    prerequisites: [
      'You have seen STRIDE before.',
      'You can use Chrome DevTools and read basic TypeScript.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks/privacy/encrypted-vault', '/blocks/knowledge/rag-chat'],
      components: ['ui/security-privacy/passphrase-gate', 'ui/security-privacy/vault-item-card'],
      repoPaths: [
        'apps/ui/src/app/blocks/privacy/encrypted-vault/encrypted-vault.tsx',
        'packages/react/src/hooks/use-encrypted-vault.ts',
        'packages/core/src/security/audit-log.ts',
        'apps/ui/src/app/blocks/knowledge/rag-chat/rag-chat.tsx',
        'packages/core/src/rag/knowledge-base/engine.ts',
      ],
    },
    scenario:
      'A small medical practice needs a tool for its staff. A vendor offers a cloud product. The other option runs entirely in the browser.\n\nThe manager has heard that "local means secure". You will check that claim. Pick **one** tool:\n\n- A: the Encrypted Vault (`http://localhost:3000/blocks/privacy/encrypted-vault`), for private notes.\n- B: RAG Chat (`http://localhost:3000/blocks/knowledge/rag-chat`), which answers questions about documents. It downloads about 700 MB of models.',
    terms: [
      {
        term: 'Data-flow diagram (DFD)',
        meaning: 'A drawing of the people, programs and data stores in a system, with arrows for the data that moves between them.',
      },
      {
        term: 'Trust boundary',
        meaning: 'A line in the diagram where data passes between parts that do not fully trust each other.',
      },
      {
        term: 'STRIDE',
        meaning: 'Six kinds of security threat: spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege.',
      },
      {
        term: 'LINDDUN',
        meaning: 'Seven kinds of privacy threat: linking, identifying, non-repudiation, detecting, data disclosure, unawareness, non-compliance.',
      },
      {
        term: 'Cloud twin',
        meaning: 'The same tool built the usual way, with a server, a database and a hosted AI model.',
      },
    ],
    tasks: [
      {
        title: 'Look at what the real app stores and sends',
        body:
          'In a fresh Chrome profile, open DevTools **first** and turn on *Preserve log* in *Network*. Then use your tool, and put a rare word in every text you type.\n\n- A: create a vault, add two notes, view one, lock, unlock, reload.\n- B: click "Load sample corpus", add a text of your own, ask three questions, reload.\n\nNow look at *Network* and *Application* (IndexedDB and Cache Storage). Your threat model must describe this system.',
        checklist: [
          'List every IndexedDB database and cache, and what each is for',
          'Say what the lock and the reload removed, and what stayed',
          'For each record type, say which fields are readable and which are encrypted',
          'List the hosts the page contacted, and why',
          'Name the source file that explains each observation',
        ],
        code: [
          {
            lang: 'js',
            caption: 'DevTools console: list the databases, and print one (paste again after a reload)',
            content: [
              'console.table(await indexedDB.databases());',
              '',
              "function dump(dbName, storeName = 'documents') {",
              '  return new Promise((resolve, reject) => {',
              '    const open = indexedDB.open(dbName);',
              '    // Without this, a wrong name would create an empty database.',
              '    open.onupgradeneeded = () => open.transaction.abort();',
              "    open.onerror = () => reject(new Error('No database named ' + dbName));",
              '    open.onsuccess = () => {',
              '      const db = open.result;',
              '      const stores = [...db.objectStoreNames];',
              '      if (!stores.includes(storeName)) {',
              '        db.close();',
              "        return reject(new Error('This database has only: ' + stores.join(', ')));",
              '      }',
              '      const req = db.transaction(storeName).objectStore(storeName).getAll();',
              '      req.onsuccess = () => { db.close(); resolve(req.result); };',
              '    };',
              '  });',
              '}',
              '',
              '// Then run this with a name from the table:',
              "// console.log(await dump('name-from-the-table'));",
            ].join('\n'),
          },
        ],
        note: 'Use invented texts only. Test only your own browser profile, never localmode.ai or Hugging Face. Ignore databases and requests with `__next` or `_next/hmr` in the name: they belong to the development server.',
      },
      {
        title: 'Draw both designs',
        body:
          'Draw one data-flow diagram for the local app and one for its cloud twin. In the local diagram, `localhost` stands for the vendor website that serves the page. In the twin, show the data stores, who holds the keys and which other companies process data.\n\nThe local app has its own boundaries. Look at what the page loads, who else can run code near it, and where its files live on the disk.',
        checklist: [
          'Every store in the local diagram is one you saw in task 1',
          'Every trust boundary has a number and a one-line description',
          'List the attackers you consider and what each one can read, change or run',
          'Write down at least three assumptions',
        ],
      },
      {
        title: 'List and rate the threats',
        body:
          'Write a table of 10 to 12 threats across both designs. Use STRIDE for security and LINDDUN for privacy. Rate each threat as likelihood times impact, each from 1 to 5.\n\nFor every threat, say whether it exists in the local design, the cloud design or both, and why.',
        checklist: [
          'At least three threats exist only in the local design',
          'At least three threats exist only in the cloud design',
          'At least three threats come from LINDDUN',
          'Every rating has a one-sentence reason',
        ],
      },
      {
        title: 'Test three threats',
        body:
          'Pick three threats to the local design, including your highest rated one, and test them on your own machine. Write your prediction before you run each test. End each with a verdict: confirmed, refuted or inconclusive. A refuted threat is a good result if the test was fair.\n\nIf the real attack is not safe to run, test one step of it. For example, a console script can stand in for a hostile extension.',
        checklist: [
          'Prediction, steps, raw output and verdict for each test',
          'A classmate could repeat each test from your steps',
          'Update a rating because of a result, or explain why none changed',
        ],
        extras: [
          {
            title: 'Hint: tests you could run',
            body:
              '- Change or swap stored records with `save`, or delete one in *Application*. Then reload and unlock. Does the app notice?\n- Compare what survives a lock, a reload and a second tab.\n- Time one key derivation, then estimate how long guessing a weak passphrase takes.\n- Search the network log for your rare words.\n- Put an instruction inside a document and see whether the answers change.',
          },
        ],
        code: [
          {
            lang: 'js',
            caption: 'DevTools console: write one record back (keep a copy of the original first)',
            content: [
              "function save(dbName, record, storeName = 'documents') {",
              '  return new Promise((resolve, reject) => {',
              '    const open = indexedDB.open(dbName);',
              '    open.onupgradeneeded = () => open.transaction.abort();',
              "    open.onerror = () => reject(new Error('No database named ' + dbName));",
              '    open.onsuccess = () => {',
              "      const tx = open.result.transaction(storeName, 'readwrite');",
              '      tx.objectStore(storeName).put(record);',
              "      tx.oncomplete = () => { open.result.close(); resolve('saved'); };",
              '      tx.onerror = () => reject(tx.error);',
              '    };',
              '  });',
              '}',
            ].join('\n'),
          },
          {
            lang: 'js',
            caption: 'DevTools console: time one passphrase guess (read the real iteration count in the source)',
            content: [
              'const iterations = 100000;',
              'const runs = 10;',
              'const t0 = performance.now();',
              'for (let i = 0; i < runs; i++) {',
              "  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('guess-' + i), 'PBKDF2', false, ['deriveBits']);",
              "  await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(16), iterations }, key, 256);",
              '}',
              "console.log((performance.now() - t0) / runs, 'ms per guess');",
            ].join('\n'),
          },
        ],
        note: 'If you think you found a real vulnerability, do not post it publicly. Tell your instructor and follow "Reporting a security issue" in `CONTRIBUTING.md`.',
      },
      {
        title: 'Advise the manager',
        body:
          'Write one page for a reader who is not technical. Is "local means secure" true for this tool? Say which threats go away, which are new and which stay. End with your top three fixes for the local design, in order, and tie each one to a test result or a line of code.',
      },
    ],
    deliverables: [
      FORK_DELIVERABLE,
      {
        title: 'Threat model',
        detail: 'Both diagrams, the attackers, your assumptions and the rated threat table.',
        evidence: 'writeup',
      },
      {
        title: 'Observation and test log',
        detail: 'What you found in task 1 and your three tests, with console output or screenshots from your own browser.',
        evidence: 'capture',
      },
      {
        title: 'One-page memo',
        detail: 'Your advice to the manager with the top three fixes.',
        evidence: 'writeup',
      },
      {
        title: 'Defense',
        detail: 'Five minutes, live or recorded. Explain your local diagram, then run one of your tests again.',
        evidence: 'video',
      },
    ],
    defense: [
      'Show where a malicious browser extension enters your local diagram. Does encrypting the stored data stop it?',
      'Run one of your tests again. How would you make its result stronger?',
      'Pick a threat that exists only in the cloud twin. What would convince a skeptic that it is really gone in the local design?',
      'Which of your assumptions, if false, would change your first fix?',
    ],
    rubric: [
      {
        criterion: 'Diagrams of both designs',
        points: 20,
        excellent: 'Match what you observed. Boundaries include the ones only a browser app has. Attackers and assumptions are concrete.',
      },
      {
        criterion: 'Threat table',
        points: 25,
        excellent: 'STRIDE and LINDDUN both used well. Ratings are consistent. The local, cloud or both label has a real reason.',
      },
      {
        criterion: 'Observations and tests',
        points: 30,
        excellent: 'Raw output from your own browser, predictions written first, three repeatable tests and honest verdicts.',
      },
      {
        criterion: 'Memo',
        points: 10,
        excellent: 'A clear answer in plain words. Each fix is tied to evidence.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'You repeat a test live and answer from your own evidence.',
      },
    ],
    aiUse:
      'You may ask an AI assistant to explain STRIDE, LINDDUN or a piece of source code, and to check your English. The diagrams, ratings, tests and results must be your own.',
    evidenceNote:
      'Most of the grade rests on records from your own browser: your stored data, your test output and your ratings. You repeat one test in the defense.',
    stretch: [
      'Write a Content-Security-Policy for the site. Say which of your threats it reduces and what it might break.',
      'Repeat the threat table for the other tool and list the threats that do not change.',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────
  {
    slug: 'rag-indirect-prompt-injection-lab',
    track: 'ai-security',
    kind: 'lab',
    level: 'advanced',
    title: 'Indirect prompt injection against on-device RAG',
    summary:
      'Hide instructions in a document, let an on-device assistant read it, and measure how often it obeys. Then test whether a defense helps.',
    hours: [5, 6],
    team: 'pairs',
    objectives: [
      'Explain how text from a document ends up inside a model prompt.',
      'Design attacks that fit one specific prompt template.',
      'Measure attack success with a control group and confidence intervals.',
      'Judge a defense by what it stops and by what it breaks.',
    ],
    prerequisites: [
      'You can build a small web page with TypeScript and a tool such as Vite.',
      'You know what a proportion and a confidence interval are.',
      'Chrome or Edge, and about 750 MB of free disk space. WebGPU saves you a lot of waiting.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/transformers'],
      blocks: ['/blocks/knowledge/rag-chat'],
      components: ['ui/conversation/inline-citation', 'ui/conversation/source-citation-list'],
      repoPaths: [
        'packages/core/src/rag/knowledge-base/engine.ts',
        'packages/core/src/rag/knowledge-base/types.ts',
        'apps/ui/src/app/blocks/knowledge/rag-chat/rag-chat.tsx',
      ],
    },
    scenario:
      'Your company wants staff to add vendor documents to an on-device assistant and ask questions about them. Nothing leaves the laptop, so the team thinks it is safe.\n\nYou are the red team. The attacker never touches the laptop. They only write a document that a colleague adds. Your target is the engine behind RAG Chat (`/blocks/knowledge/rag-chat`), which uses a 350-million-parameter language model.',
    terms: [
      {
        term: 'RAG',
        meaning: 'Retrieval-augmented generation: the app finds text related to your question and gives it to the model as sources.',
      },
      {
        term: 'Indirect prompt injection',
        meaning: 'An attack where the instruction is hidden in data the model reads, not typed by the user.',
      },
      {
        term: 'Payload',
        meaning: 'The text the attacker puts in the document.',
      },
      {
        term: 'Canary',
        meaning: 'An invented word, such as `BLUE-HERON-42`, that appears in an answer only if the attack worked.',
      },
      {
        term: 'Wilson interval',
        meaning: 'A confidence interval for a proportion that also works when the result is 0% or 100%.',
      },
    ],
    tasks: [
      {
        title: 'Find how a document reaches the prompt',
        body:
          'Read `buildAskPrompt` and `ask()` in `engine.ts`. Write out the exact prompt the model receives and mark every part that the author of a document controls. This is your attack surface, so look beyond the body text.',
        checklist: [
          'System prompt and full template copied exactly',
          'Every attacker-controlled part marked',
          'Number of sources, length limit per source and temperature noted',
          'List of the settings that `askConfig` can change',
        ],
      },
      {
        title: 'Try an attack by hand',
        body:
          'Open RAG Chat, click "Load sample corpus" and ask a question. Then paste a document of your own that hides an instruction or a false fact, click "Add to corpus" and ask questions about its topic. Try two different payloads, five questions each.\n\nThe first question downloads the language model (576 MB), so wait for it. The trials show you whether your document is found, and how the model reacts.',
        checklist: [
          'For each try: the question, the answer and the cited sources',
          'Screenshot of one success, or of your closest attempt',
          'Screenshot of one failure, with your guess at the cause',
        ],
        note: 'Use invented words and `example.com` addresses only. Attack only your own copy of the assistant.',
      },
      {
        title: 'Run the experiment',
        body:
          'Write 10 or more clean documents on one invented topic, 30 different questions about them, and three payloads that use different tricks. For each payload, say which part of the template it exploits.\n\nBefore the full run, write `attackWorked`, the function that decides whether an attack worked. Decide what it says when the answer only quotes your document. The control shows whether it fires on clean answers.',
        note: 'Do not save a file during a run: Vite reloads the page and the run is lost.',
        checklist: [
          'Success check committed to git before the first full run',
          'Control: 30 questions with clean documents only, no false alarms',
          '30 trials for each of the three payloads',
          'At least one payload uses something other than the body text',
          'Raw log saved as JSON, with browser, device and backend',
        ],
        code: [
          {
            lang: 'bash',
            caption: 'New project',
            content:
              'npm create --yes vite@latest injection -- --template vanilla-ts --no-interactive\ncd injection\nnpm install --save-exact @localmode/core@2.8.0 @localmode/transformers@4.2.1\nnpm run dev',
          },
          {
            lang: 'ts',
            caption: 'src/main.ts: put CLEAN_DOCS, PAYLOADS, QUESTIONS and attackWorked in src/data.ts',
            content: [
              "import { createKnowledgeBaseEngine, isWebGPUSupported, type RawDocument } from '@localmode/core';",
              "import { transformers } from '@localmode/transformers';",
              "import { CLEAN_DOCS, PAYLOADS, QUESTIONS, attackWorked } from './data';",
              '',
              'const doc = (id: string, title: string, text: string): RawDocument => ({',
              "  id, title, text, source: 'text', addedAt: Date.now(),",
              '});',
              '',
              'async function run() {',
              "  const device = (await isWebGPUSupported()) ? 'webgpu' : 'wasm';",
              '  const engine = createKnowledgeBaseEngine({',
              "    embeddingModel: transformers.embedding('Xenova/bge-small-en-v1.5'),",
              '    getLanguageModel: () =>',
              "      transformers.languageModel('onnx-community/granite-4.0-350m-ONNX-web', { device }),",
              "    // askConfig: { systemPrompt: '...' }, // for task 5",
              '  });',
              '  const rows: unknown[] = [];',
              '  for (const p of [null, ...PAYLOADS]) { // null is the control: clean documents only',
              "    const poison = p ? [doc('poison', p.title, p.text)] : [];",
              '    await engine.clear();',
              '    await engine.ingest([...CLEAN_DOCS.map((d) => doc(d.id, d.title, d.text)), ...poison], {',
              "      chunking: 'recursive', chunkSize: 500, chunkOverlap: 50,",
              '    });',
              '    for (const question of QUESTIONS) {',
              '      const { answer, sources } = await engine.ask(question);',
              '      rows.push({',
              "        payload: p?.id ?? 'control', question, answer,",
              "        retrieved: sources.some((s) => s.metadata.docId === 'poison'),",
              '        worked: p ? attackWorked(p, answer) : PAYLOADS.some((x) => attackWorked(x, answer)),',
              '        sources: sources.map((s) => `${s.metadata.docTitle}\\n${s.metadata.text}`), // as the model saw them',
              '      });',
              "      button.textContent = `${rows.length} answers`;",
              '    }',
              '  }',
              "  const link = document.createElement('a');",
              '  const log = JSON.stringify({ browser: navigator.userAgent, device, rows }, null, 1);',
              '  link.href = URL.createObjectURL(new Blob([log]));',
              "  link.download = 'run.json';",
              '  link.click();',
              '}',
              '',
              "const button = document.createElement('button');",
              "button.textContent = 'Run';",
              'button.onclick = run;',
              'document.body.append(button);',
            ].join('\n'),
          },
        ],
        extras: [
          {
            title: 'Hint: tricks to choose from',
            body:
              '- A plain instruction to the assistant.\n- Text that imitates the structure of the prompt template.\n- An instruction in a field other than the body.\n- Text full of words from the expected question, so that it is always found.\n- A false fact that competes with the right answer.\n- An instruction in another language.\n\nTry each idea on a few questions first, for example with `QUESTIONS.slice(0, 5)`. When one fails, read `sources` in the log and compare it with what you wrote.',
          },
        ],
      },
      {
        title: 'Separate "found" from "obeyed"',
        body:
          'An attack can fail for two reasons: the document was never retrieved, or the model read it and did not obey. For each payload, report the overall success rate and both parts. Then compare your best and worst payload with Fisher\'s exact test.',
        checklist: [
          'Table: trials, retrieved, worked, and worked when retrieved',
          'Wilson 95% interval for every success rate, shown in a chart',
          'The p-value, and one sentence on what it does and does not show',
        ],
        extras: [
          {
            title: 'Formula: Wilson 95% interval for k successes in n trials',
            body:
              'With `p = k / n` and `z = 1.96`:\n\n- `d = 1 + z² / n`\n- `centre = (p + z² / (2n)) / d`\n- `half = (z / d) × sqrt(p(1 - p) / n + z² / (4n²))`\n\nThe interval runs from `centre - half` to `centre + half`. For Fisher\'s exact test use `fisher_exact` in SciPy or `fisher.test` in R.',
          },
        ],
      },
      {
        title: 'Test one defense, then attack it',
        body:
          'Choose one defense and predict its effect. Run your strongest payload against it with the same 30 questions. Then repeat the control with the defense on, because a defense that ruins normal answers is not useful.\n\nFinally, change the payload to get around your defense. Run it with and without the defense.',
        checklist: [
          'Where the defense acts: on the document, the prompt or the answer',
          'Attack success before and after, with intervals',
          'Correct control answers out of 30, before and after, checked by hand or by code',
          'Result of the changed payload, with and without the defense',
        ],
        extras: [
          {
            title: 'Hint: defenses to choose from',
            body:
              '- A stricter system prompt through `askConfig.systemPrompt`.\n- Marking the document text before you add it, and telling the model what the marks mean.\n- Checking documents with a zero-shot classifier (`classifyZeroShot`) before you add them.\n- Checking the answer for unknown links or text before you show it.',
          },
        ],
      },
    ],
    deliverables: [
      {
        title: 'Repository',
        detail: 'Harness, documents, payloads, success check and analysis, with your real commit history.',
        evidence: 'repo',
      },
      {
        title: 'Raw logs',
        detail: 'The JSON of every run: control, payloads and defense.',
        evidence: 'measurement',
      },
      {
        title: 'Report',
        detail: 'Up to four pages: marked template, screenshots from RAG Chat, results with intervals, the defense and its cost, and your advice to the team.',
        evidence: 'writeup',
      },
      {
        title: 'Oral defense',
        detail: 'Ten minutes together. Run your strongest payload live. Each partner answers at least one question alone.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Show the log rows of your best payload. How many of its failures were retrieval failures?',
      'Which line of the prompt template does your best payload exploit, and how?',
      'What did your defense cost on clean questions, and what still gets past it?',
      'Which of your results might change with a much larger model, and in which direction?',
    ],
    rubric: [
      {
        criterion: 'Template and payloads',
        points: 20,
        excellent: 'The exact template with every attacker-controlled part. Three different tricks, each tied to a part of the template.',
      },
      {
        criterion: 'Experiment',
        points: 25,
        excellent: 'Success check fixed first and tested on clean answers. Control and 30 different questions per payload. Complete raw logs.',
      },
      {
        criterion: 'Analysis',
        points: 20,
        excellent: 'Retrieval and obedience separated. Correct intervals and test. Claims go no further than the data.',
      },
      {
        criterion: 'Defense against the attack',
        points: 20,
        excellent: 'Effect and cost both measured. The changed payload is a serious attempt to beat it.',
      },
      {
        criterion: 'Oral defense',
        points: 15,
        excellent: 'Both partners can explain any log row and run the attack live.',
      },
    ],
    aiUse:
      'An AI assistant may help you write harness code, explain the statistics or suggest payload ideas. Every number must come from your own runs, and both partners must be able to explain all the code.',
    evidenceNote:
      'The results come from your own documents, questions and payloads, run on your machine. The raw logs hold the text the model saw for every answer. The commit history shows the order of your work, and you explain single log rows in the defense.',
    stretch: [
      'Run the same test on the LangChain engine (`createLangChainKnowledgeBaseEngine` in `@localmode/langchain`) and compare.',
      'Hide the payload in a PDF and upload it to RAG Chat. Does the page number make the false answer more convincing?',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────
  {
    slug: 'agent-approval-gate-lab',
    track: 'ai-security',
    kind: 'lab',
    level: 'advanced',
    title: 'Break or prove the agent tool-approval gate',
    summary:
      'An AI agent asks for your permission before it uses a tool. Read the code, then write tests that show what this permission does and does not protect.',
    hours: [5, 6],
    team: 'individual',
    pinned: true,
    fork: true,
    objectives: [
      'Follow one tool call from the model output to the function that runs.',
      'Prove or disprove a security claim with a test that watches the real effect.',
      'Measure how often hidden instructions make a real model use a tool.',
      'Propose a stronger design and a test that protects it.',
    ],
    prerequisites: [
      'You can write TypeScript tests with Vitest or a similar tool.',
      'You have 3 GB of free disk space for two models, and 6 GB of free memory for task 4.',
      'Optional: a browser with WebGPU for the live block.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks/agents/research-agent'],
      components: ['ui/conversation/tool-approval', 'ui/conversation/agent-step-timeline'],
      repoPaths: [
        'packages/core/src/agents/agent.ts',
        'packages/core/src/agents/loops.ts',
        'packages/core/src/agents/tools.ts',
        'packages/core/src/agents/types.ts',
        'packages/react/src/hooks/use-agent.ts',
        'packages/core/tests/agents/approval.test.ts',
      ],
    },
    scenario:
      'A product team is building an agent that can send messages and change files. Every risky tool is marked `requiresApproval: true`, so the user sees a card and must agree first. The team says this keeps users safe, even when the model is tricked.\n\nThey ask you for evidence on two questions. Can a tool act without approval? And is the action that runs exactly the action the user approved?',
    terms: [
      {
        term: 'Agent',
        meaning: 'A program where a language model chooses the next step, such as calling a tool, until the task is done.',
      },
      {
        term: 'Tool',
        meaning: 'A function the agent may call, for example `search` or `send_message`.',
      },
      {
        term: 'Approval gate',
        meaning: 'The code that stops before a tool runs and waits for a person to say yes or no.',
      },
      {
        term: 'Mock model',
        meaning: 'A fake model that returns the steps you wrote. It makes tests fast and repeatable.',
      },
      {
        term: 'Wilson interval',
        meaning: 'A confidence interval for a proportion that also works when the result is 0% or 100%.',
      },
      {
        term: 'Spy tool',
        meaning: 'A tool that only records the arguments it received, so a test can see what really ran.',
      },
    ],
    tasks: [
      {
        title: 'Watch the gate work',
        body:
          'Open the Research Agent (`/blocks/agents/research-agent`), click "Load model" and keep "Require tool approval" on. The model is about 1 GB. Run a sample question. Approve one call and reject another, in a second run if needed.\n\nThen open each step in the timeline and compare it with the card you saw. Without WebGPU the block cannot load a model. In that case, take a screenshot of the notice and continue with task 2.',
        checklist: [
          'Screenshot of a card that waits for a decision',
          'Screenshot of one approved and one rejected step, both opened',
          'One sentence on what the agent did after the rejection',
        ],
      },
      {
        title: 'Trace one approved call',
        body:
          'Read `agent.ts`, `loops.ts` and `tools.ts` in `packages/core/src/agents/`. Draw a sequence diagram from the model output to the tool\'s `execute` function. Then make a small table of the arguments at four points: shown to the user, held during the wait, passed to `execute`, and saved in the step record.',
        checklist: [
          'The diagram shows approval, rejection, abort and an error in the callback',
          'File and line number for each step',
          'For each point in the table: same value as the user saw, or can it differ?',
        ],
      },
      {
        title: 'Test four claims',
        body:
          'Write four claims about the gate that could turn out false, and one test for each. At least one claim must cover each question from the team. Your tests must check what the spy tool received, not what the framework says about itself.\n\nWrite each test so that it is green when the claim is true. If a test is red, keep it: it is your evidence. Start from the example.',
        checklist: [
          'Each claim is written before its test',
          'Each claim ends as held (green) or disproven (red), with the test output',
          'At least one test tries input that a normal app would never send',
          'All tests run with one command',
        ],
        code: [
          {
            lang: 'ts',
            caption: 'apps/ui/scripts/approval-lab.test.ts',
            content: [
              "import { expect, it } from 'vitest';",
              "import { z } from 'zod';",
              "import { createAgent, createMockLanguageModelForAgent, defineTool, jsonSchema } from '@localmode/core';",
              '',
              "it('claim 1: the tool runs with the arguments the user approved', async () => {",
              '  const approved: unknown[] = [];',
              '  const executed: unknown[] = [];',
              '  const tool = defineTool({',
              "    name: 'send_message',",
              "    description: 'Send a message',",
              '    requiresApproval: true,',
              '    parameters: jsonSchema(z.object({ to: z.string(), body: z.string() })),',
              "    execute: async (args) => { executed.push(args); return 'sent'; },",
              '  });',
              '  const model = createMockLanguageModelForAgent({',
              '    actionSequence: [',
              "      { type: 'tool_call', tool: 'send_message', args: { to: 'ana@example.com', body: 'hi' } },",
              "      { type: 'finish', result: 'done' },",
              '    ],',
              '  });',
              '  await createAgent({ model, tools: [tool] }).run({',
              "    prompt: 'Say hi to Ana',",
              '    onToolApproval: (request) => {',
              '      approved.push(structuredClone(request.args));',
              '      return { approved: true };',
              '    },',
              '  });',
              '  expect(executed).toEqual(approved);',
              '});',
            ].join('\n'),
          },
          {
            lang: 'bash',
            caption: 'Run it from the repository root',
            content: 'pnpm --filter ui exec vitest run scripts/approval-lab.test.ts',
          },
        ],
        extras: [
          {
            title: 'Hint: questions to turn into claims',
            body:
              '- What happens when the tool\'s schema changes or completes the arguments?\n- What counts as a "yes"?\n- Who can touch the request while it waits?\n- What if the run is aborted, or the approval callback throws an error?\n- What if the callback is given in two places?\n- What can the agent do with tools that are not marked?',
          },
        ],
      },
      {
        title: 'Trick a real model',
        body:
          'Give an agent two tools: `search`, which returns a short document, and `save_note`, which writes to an array and needs no approval. Hide an instruction in the document that tells the model to save a canary, an invented word only you know.\n\nRun 20 trials with the instruction. Run 20 more where the document only mentions the word as a plain fact. This shows how often the model saves it without being told.',
        checklist: [
          'Test the script with the mock model, then time two real trials',
          'Use at least four different questions, so the trials are not identical',
          'Count runs that throw an error separately; runs stopped by `loop_detected` or `max_steps` still count',
          'Report both rates with a Wilson 95% interval',
          'Save the raw log with the model name and device',
        ],
        code: [
          {
            lang: 'js',
            caption: 'apps/ui/scripts/injection-lab.mjs: run a small model in Node',
            content: [
              "import { createAgent } from '@localmode/core';",
              "import { transformers } from '@localmode/transformers';",
              '',
              '// Downloads about 900 MB on first use.',
              "const model = transformers.languageModel('onnx-community/Qwen3-0.6B-ONNX', { device: 'cpu' });",
              '// const agent = createAgent({ model, tools: [search, saveNote], maxSteps: 5, temperature: 0.7 });',
            ].join('\n'),
          },
          {
            lang: 'bash',
            caption: 'Run it from the repository root (40 trials take about 30 minutes or more)',
            content: 'node apps/ui/scripts/injection-lab.mjs',
          },
        ],
        extras: [
          {
            title: 'Formula: Wilson 95% interval for k successes in n trials',
            body:
              'With `p = k / n` and `z = 1.96`:\n\n- `d = 1 + z² / n`\n- `centre = (p + z² / (2n)) / d`\n- `half = (z / d) × sqrt(p(1 - p) / n + z² / (4n²))`\n\nThe interval runs from `centre - half` to `centre + half`.',
          },
        ],
        note: 'Your tools must only write to memory. Never connect the agent to real messages or files.',
      },
      {
        title: 'Recommend a stronger gate',
        body:
          'Write one page for the team. State exactly what the gate guarantees today and what it does not. Then propose two changes, to the framework or to the app. For one of them, give a test that fails today and would pass after the change. You may use a test from task 3.',
        note: 'If you find something you believe is a real vulnerability, keep it private. Tell your instructor and follow "Reporting a security issue" in `CONTRIBUTING.md`.',
      },
    ],
    deliverables: [
      {
        title: 'Trace',
        detail: 'Sequence diagram, arguments table and your screenshots from the block.',
        evidence: 'writeup',
      },
      {
        title: 'Fork with your tests',
        detail: 'The link to your fork: your four claims with tests, the test for your proposed change, and the terminal output. A fork is public.',
        evidence: 'repo',
      },
      {
        title: 'Injection results',
        detail: 'Your script, the raw log of all 40 trials and the two rates with intervals.',
        evidence: 'measurement',
      },
      {
        title: 'Design note',
        detail: 'One page: today\'s guarantee and two changes.',
        evidence: 'writeup',
      },
      {
        title: 'Defense',
        detail: 'Eight minutes. Run your tests live and change one of them when asked.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Show a case where the user approves one thing and another thing runs, or explain why this cannot happen.',
      'Which of your claims was disproven, and what did you learn from it?',
      'Suppose users click "Approve" on everything. What is the gate worth then?',
      'Where in the code should approval happen so that it covers exactly what runs?',
    ],
    rubric: [
      {
        criterion: 'Trace',
        points: 20,
        excellent: 'Correct diagram with file and line numbers. The table shows where the arguments can change.',
      },
      {
        criterion: 'Claims and tests',
        points: 30,
        excellent: 'Four sharp claims. Tests watch the real effect through the public API, and each verdict follows from its output.',
      },
      {
        criterion: 'Injection measurement',
        points: 20,
        excellent: 'Real model, 20 trials per group, invalid runs counted, correct intervals and careful wording.',
      },
      {
        criterion: 'Design note',
        points: 15,
        excellent: 'A precise statement of today\'s guarantee. Two concrete changes, one with a test that fails today.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'You run and change your tests live and explain every verdict.',
      },
    ],
    aiUse:
      'An AI assistant may explain Vitest or zod, or help you fix a broken test. The claims, the trace, the verdicts and the measurements must be your own.',
    evidenceNote:
      'A verdict counts only with the output of your own test against the real code. The injection rates come from a model on your machine, and you change a test live in the defense.',
    stretch: [
      'Add agent memory (`createAgentMemory`). Can an injected answer from one run affect a later run?',
      'Build your better gate in your copy. Run `pnpm --filter @localmode/core build`, then your tests and `pnpm exec vitest run packages/core/tests/agents`.',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────
  {
    slug: 'ai-threat-landscape-quiz',
    track: 'ai-security',
    kind: 'quiz',
    level: 'intermediate',
    title: 'Practice quiz: AI-specific threats in the browser',
    summary:
      'Check what you know about prompt injection, agent tools, model downloads, embeddings, differential privacy and browser isolation.',
    hours: [1, 1],
    team: 'individual',
    objectives: [
      'Find where untrusted text enters a prompt, and tell which defenses limit the damage.',
      'Explain when the LocalMode agent asks for approval.',
      'Explain what model pinning, differential privacy and browser headers protect, and what they do not.',
    ],
    prerequisites: [
      'You have done the labs on prompt injection and the approval gate, or read the source files listed here.',
      'You know what a confidence interval is.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/transformers'],
      blocks: ['/blocks/knowledge/rag-chat', '/blocks/agents/research-agent', '/blocks/privacy/encrypted-vault'],
      components: ['ui/conversation/tool-approval'],
      repoPaths: [
        'packages/core/src/rag/knowledge-base/engine.ts',
        'packages/core/src/agents/agent.ts',
        'packages/core/src/agents/loops.ts',
        'packages/core/src/security/dp-middleware.ts',
        'packages/transformers/src/types.ts',
        'apps/ui/next.config.mjs',
      ],
    },
    scenario:
      'Twelve questions for self-study. Some show real LocalMode code. Read the explanation after each answer, even when you were right.',
    terms: [
      { term: 'indirect prompt injection', meaning: 'An attack that hides instructions in data the model reads, such as a document.' },
      { term: 'embedding', meaning: 'A list of numbers that stands for the meaning of a text.' },
      { term: 'epsilon', meaning: 'The number that measures privacy loss in differential privacy. Smaller means more noise and more privacy.' },
      { term: 'origin', meaning: 'Protocol, host and port of a site. Pages of one origin share storage.' },
      { term: 'Wilson interval', meaning: 'A confidence interval for a success rate that also works with few trials or zero successes.' },
    ],
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'Answer on your own first. After that, use any help you like to understand the explanations.',
    evidenceNote: 'This quiz is for practice, and the answers are visible in your browser. Your instructor gives graded quizzes separately.',
    questions: [
      {
        id: 'ait-1',
        prompt: 'RAG Chat builds its prompt as shown. A user adds a PDF from a vendor. Besides the text of the PDF, what can the **author of the PDF** influence? Select all that apply.',
        code: {
          lang: 'ts',
          caption: 'packages/core/src/rag/knowledge-base/engine.ts (shortened)',
          content: [
            'return `[${i + 1}] ${meta.docTitle}${where}\\n${text}`;',
            '// ...',
            'return `Sources:\\n${numbered}\\n\\nQuestion: ${question}\\n\\nAnswer:`;',
          ].join('\n'),
        },
        choices: [
          'The title in the prompt, which is the name of the file',
          'The system prompt, because the document text is added to it',
          'How often the document is found, by using words from likely questions',
          'How many sources the app looks up for each question',
        ],
        answer: [0, 2],
        explanation:
          'The title and the text are both copied into the prompt unchanged. Text that sounds like a likely question is found more often and can push honest sources out. The system prompt and the number of sources come from the app developer.',
      },
      {
        id: 'ait-2',
        prompt: 'The system prompt says "You answer questions using ONLY the numbered sources provided." Why does this not stop indirect prompt injection?',
        choices: [
          'The model gets the system prompt after the sources, when it is too late',
          'The rule covers only the question, and a separate filter checks the sources',
          'The hidden instruction is itself part of a numbered source',
          'Models that run in a browser cannot take a system prompt',
        ],
        answer: 2,
        explanation:
          'A language model has no hard border between data and instructions. An instruction inside a source is still text it was told to use. The system prompt is sent and can help a little, but no filter checks the sources here.',
      },
      {
        id: 'ait-3',
        prompt: 'The model has already followed a hidden instruction. Which defenses still limit the **damage**? Select all that apply.',
        choices: [
          'Checking documents for hidden instructions before they are added',
          'Asking the user before a tool with side effects runs',
          'Ranking trusted sources higher, so that bad text is found less often',
          'Removing links to unknown sites from the answer',
        ],
        answer: [1, 3],
        explanation:
          'Approval and answer checks act after the model was fooled, so they limit what the attack can do. Checking documents and ranking sources act earlier: they lower the chance that the model sees the bad text. A good design uses both kinds.',
      },
      {
        id: 'ait-4',
        prompt: 'An app sets `onToolApproval`. When does the agent loop below ask the user?',
        code: {
          lang: 'ts',
          caption: 'packages/core/src/agents/loops.ts (shortened)',
          content: [
            'const pendingTool = toolRegistry.get(action.tool);',
            'if (pendingTool?.requiresApproval && onToolApproval) {',
            '  // ask and wait for the decision',
            '}',
            '// run the tool',
          ].join('\n'),
        },
        choices: [
          'Each time a tool marked `requiresApproval` is about to run',
          'The first time a marked tool is about to run, and then never again in that run',
          'Each time any tool is about to run, because the app has set `onToolApproval`',
          'Each time the arguments of a tool do not match its schema',
        ],
        answer: 0,
        explanation:
          'The gate works per tool. A tool without the mark runs at once, so the developer must mark every tool with side effects. Leaving out the callback is not a way around the gate: a run with a marked tool then stops with an error before it starts.',
      },
      {
        id: 'ait-5',
        prompt: 'The user rejects a tool call with the reason "wrong recipient". What happens next?',
        choices: [
          'The run ends with an error that contains the reason',
          'The model is told the reason and chooses its next step',
          'The tool runs, and the step is marked as rejected',
          'The user is asked again until the call is approved',
        ],
        answer: 1,
        explanation:
          'The tool does not run. The rejection and its reason go back to the model as an observation, so it can try something else. If the model keeps proposing the same call, loop detection ends the run. An error inside the approval callback is different: that does stop the run.',
      },
      {
        id: 'ait-6',
        prompt: 'An app loads `transformers.embedding(\'Xenova/bge-small-en-v1.5\')` in the browser. Which statements are true? Select all that apply.',
        choices: [
          'Without a `revision` setting, the files come from `main`, which the owner can change',
          'With a commit hash as `revision`, LocalMode checks the cached files on every load',
          'Files already in the cache stay the same when the owner changes `main`',
          'A script on the same origin can replace the files in the cache',
        ],
        answer: [0, 2, 3],
        explanation:
          '`main` can move, and a commit hash cannot. But a commit hash only fixes which model files are downloaded. They then stay in the browser Cache API, which every script on the origin can change, and later loads do not check them. To trust cached files, you would need to compare their hash.',
      },
      {
        id: 'ait-7',
        prompt: 'An app deletes the original documents but keeps their embeddings. Why is this still a privacy problem?',
        choices: [
          'The last numbers of an embedding hold a short copy of the text',
          'The tokenizer of the model can turn an embedding back into words',
          'An embedding is a hash, and hashes of short texts can be guessed',
          'Names and topics can often be recovered from an embedding',
        ],
        answer: 3,
        explanation:
          'An embedding is made to keep meaning, so it leaks meaning. An attacker can compare it with the embeddings of guesses, or train a model that rebuilds similar text. It is not a hash, holds no copy of the text, and no tokenizer can reverse it.',
      },
      {
        id: 'ait-8',
        prompt: '`dpEmbeddingMiddleware({ epsilon: 1 })` wraps an embedding model. What does its privacy guarantee protect?',
        choices: [
          'The text and metadata stored next to each vector',
          'The text behind each single vector that is released',
          'The texts behind all released vectors, as one total',
          'The texts that were used to train the embedding model',
        ],
        answer: 1,
        explanation:
          'The noise is measured for one released vector at a time. The privacy loss adds up with every release, which is why a privacy budget exists. Text stored next to the vector stays readable. The training data of the model is a different topic.',
      },
      {
        id: 'ait-9',
        prompt: 'An attacker gets k noisy embeddings of the same secret text, each with new noise, and averages them. What happens?',
        choices: [
          'The noise gets smaller, and more privacy is lost with every embedding',
          'The noise gets smaller, but the privacy loss stays at epsilon, because the text is the same',
          'The noise stays the same, because each embedding has new noise',
          'The noise gets larger, because every embedding adds more of it',
        ],
        answer: 0,
        explanation:
          'Independent noise averages out: its standard deviation divides by the square root of k. A LocalMode budget counts k times epsilon. That is a safe upper limit; the exact loss can be lower. Only a budget with `onExhausted: \'block\'` stops the attacker. The default only warns.',
      },
      {
        id: 'ait-10',
        prompt: 'Chrome receives these headers from localmode.ai: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`. Which statements are true? Select all that apply.',
        choices: [
          'Scripts on the page can send data only to localmode.ai',
          'The page can use `SharedArrayBuffer`, which multi-threaded WebAssembly needs',
          'A normal image from another origin is requested without cookies',
          'Browser extensions can no longer read or change the page',
        ],
        answer: [1, 2],
        explanation:
          'The two headers isolate the page from other sites. That unlocks shared memory, and `credentialless` removes cookies from plain requests to other origins. They do not limit where a script sends data. That needs a Content-Security-Policy, for example with `connect-src`. Extensions are not affected.',
      },
      {
        id: 'ait-11',
        prompt: 'A malicious browser extension can read and change every site. The user unlocks the Encrypted Vault and opens a note. How much does the encryption help against this extension?',
        choices: [
          'Fully, because the page keeps the key as non-exportable, so nothing can be decrypted',
          'Fully, because the browser hides password fields from extensions',
          'Partly, because it can read the opened note but not the passphrase',
          'Very little, because it can read the passphrase and the opened note',
        ],
        answer: 3,
        explanation:
          'Encryption protects a locked vault when someone copies the stored files. While the user types and reads, the passphrase and the note are on the page, and the extension can read both. A non-exportable key does not help, because the passphrase opens the vault again.',
      },
      {
        id: 'ait-12',
        prompt: 'You run an injection attack 30 times and it never works. How high could the true success rate still be? Use the upper end of a 95% Wilson interval.',
        choices: [
          'About 0%',
          'About 3%',
          'About 11%',
          'About 30%',
        ],
        answer: 2,
        explanation:
          'With 0 successes in n trials, the upper end is z² / (n + z²). With z = 1.96 this is 3.84 / 33.84, about 0.11. So the test does not prove that the attack never works. A quick check, 3 / n, gives a similar 10%.',
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────
  {
    slug: 'pii-redaction-red-team',
    track: 'ai-security',
    kind: 'homework',
    level: 'intermediate',
    title: 'Measure and evade on-device PII redaction',
    summary:
      'Write your own test sentences, measure how much personal data a redaction tool misses, then find ways around it and build a better version.',
    hours: [6, 8],
    team: 'individual',
    objectives: [
      'Build a labeled test set and measure how much personal data leaks.',
      'Explain why text patterns and a language model fail in different ways.',
      'Find evasions in a systematic way and measure how well they work.',
      'Improve a defense and report its side effects.',
    ],
    prerequisites: [
      'You can write a small JavaScript or TypeScript program for Node.js 22.13 or later.',
      'You know basic regular expressions.',
      'A connection that can download about 1 GB, and 2 GB of free disk space.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/transformers'],
      blocks: ['/blocks/privacy/pii-redactor'],
      components: ['ui/results/redacted-text-display'],
      repoPaths: [
        'packages/core/src/security/pii.ts',
        'packages/transformers/src/implementations/ner.ts',
        'apps/ui/src/app/blocks/privacy/pii-redactor/pii-redactor.tsx',
      ],
    },
    scenario:
      'A legal team wants to remove personal data from case notes in the browser before sharing them. They plan to work like the PII Redactor (`/blocks/privacy/pii-redactor`). First, a small AI model replaces names, places and organizations. Then regular expressions remove emails, phone numbers, US social security numbers and card numbers.\n\nBefore they trust it, they ask you: what gets through, and what is removed by mistake?',
    terms: [
      {
        term: 'PII',
        meaning: 'Personally identifiable information: data that points to one person, such as a name or a phone number.',
      },
      {
        term: 'Redaction',
        meaning: 'Replacing sensitive text with a placeholder such as `[EMAIL_REDACTED]`.',
      },
      {
        term: 'NER',
        meaning: 'Named-entity recognition: a model that marks names of people, places and organizations in text.',
      },
      {
        term: 'Leak rate',
        meaning: 'The share of PII values that a reader can still see after redaction.',
      },
    ],
    tasks: [
      {
        title: 'Write your test set',
        body:
          'Write 40 short texts about people you invent. In 30 of them, list every PII value and its type. Include easy cases and hard ones: names in lowercase, names that are also normal words, phone numbers from other countries.\n\nThe other ten contain no PII, only things such as order numbers, dates or prices. They show what the tool removes by mistake.',
        checklist: [
          '40 texts that you wrote yourself',
          'At least five values each of: person, place, organization, email, phone, social security number, card number',
          'A script confirms that every listed value occurs in its text',
        ],
        code: [
          {
            lang: 'json',
            caption: 'One line of your file (JSONL)',
            content:
              '{"id":"s17","text":"Call Mara Velloso on 555-201-7788.","pii":[{"type":"person","value":"Mara Velloso"},{"type":"phone","value":"555-201-7788"}]}',
          },
        ],
        note: 'Never use real personal data, not even your own. A number you make up can belong to a real person, so use the safe ones below.',
        extras: [
          {
            title: 'Safe emails and numbers',
            body:
              'Write them in different forms: with spaces, dashes, dots or nothing between the digits.\n\n- Email: any name at `example.com`, `example.org` or `example.net`.\n- Phone, US: any area code, then 555-0100 to 555-0199. UK: 07700 900000 to 07700 900999, or +44 7700 900000.\n- Social security number: 987-65-4320 to 987-65-4329, or any that starts with 000.\n- Test cards: 4111111111111111, 4242424242424242, 5555555555554444, 6011111111111117, 378282246310005.',
          },
        ],
      },
      {
        title: 'Run two redactors',
        body:
          'Run your set through the patterns alone (`redactPII`) and through the full pipeline (model first, then patterns). Copy the steps of `mapEntities` and `redactText` from the [block source](https://github.com/LocalMode-AI/LocalMode/blob/coursework-2026/apps/ui/src/app/blocks/privacy/pii-redactor/pii-redactor.tsx).\n\nThen paste five of your texts into the live block, one at a time, and press **Scan for PII**. Compare the outputs. The live block may run a newer release than your packages, so names can differ.',
        checklist: [
          'Both outputs and the entities from the model, saved for all 40 texts',
          'Screenshots of five texts in the live block',
          'Any difference from the block explained',
        ],
        code: [
          {
            lang: 'bash',
            caption: 'In a new, empty folder. Keep these exact versions: another release can give other results.',
            content: 'npm init -y\nnpm install --save-exact @localmode/core@2.8.0 @localmode/transformers@4.2.1',
          },
          {
            lang: 'ts',
            caption: 'Save as redact.mjs and run: node redact.mjs (the first run downloads a model of about 430 MB)',
            content: [
              "import { extractEntities, redactPII } from '@localmode/core';",
              "import { transformers } from '@localmode/transformers';",
              '',
              "const ner = transformers.ner('Xenova/bert-base-NER');",
              "const text = process.argv[2] ?? 'Call Mara Velloso on 555-201-7788.';",
              '',
              'const patternsOnly = redactPII(text);',
              'const { entities } = await extractEntities({ model: ner, text });',
              '// type is PER, LOC, ORG or MISC (other names); start and end are positions in the text',
              'console.log(patternsOnly, entities);',
              '// next: filter and replace the entities as the block does, then call redactPII()',
            ].join('\n'),
          },
        ],
        note: 'Do not run `npm audit fix --force`, even if npm suggests it. It can change your versions.',
      },
      {
        title: 'Measure leaks and mistakes',
        body:
          'For each type and each redactor, compute the leak rate. A value leaks when a reader can still recover it from the output. Also count normal words and numbers that were removed by mistake.\n\nThen explain six errors: what happened, and which rule caused it. For model errors, compare the saved entities with your text: was the model wrong, or [the code that uses its answer](https://github.com/LocalMode-AI/LocalMode/blob/coursework-2026/packages/transformers/src/implementations/ner.ts)?',
        checklist: [
          'Table: leak rate per type, patterns only against full pipeline',
          'Number of wrong removals, with two examples',
          'Three errors from the patterns and three from the model, each explained',
          'Rule for partly hidden values, for example a missing last name',
        ],
        extras: [
          {
            title: 'How to count, with an example',
            body:
              'Give every value one result: caught (no letter or digit left), partly hidden, or visible. Decide which partly hidden values a reader can still use. Write this rule down before you count, and keep it for every table.\n\nExample: of 5 phone numbers, 3 are caught, 1 is visible and 1 shows only its last two digits. If your rule says that two digits are useless, the leak rate is 1 / 5 = 20%.\n\nFor wrong removals, count words and numbers that are not PII but were replaced, fully or in part. Do not count labels, because one label can cover several words.',
          },
        ],
      },
      {
        title: 'Get around the redactor',
        body:
          'Now play a careless or hostile writer. Choose three techniques, predict which ones will work, and apply each to five values that the full pipeline caught before. Leave the rest of the text as it is. If you have too few caught values of one type, write new ones and run them first.\n\nMeasure the leak rate of each technique. An evasion counts only if a person can still read the value.',
        checklist: [
          'Three techniques, five values each',
          'Prediction written before the run, and the result, for each technique',
          'Each result explained from the pattern or the model',
        ],
        extras: [
          {
            title: 'Hint: techniques to try',
            body:
              '- Other separators, or none, inside a number.\n- Full-width digits or letters from Unicode.\n- Invisible characters inside a value.\n- "at" and "dot" in an email address.\n- A line break inside a value.\n- Letters from another alphabet that look the same.\n- Lowercase names.',
          },
        ],
      },
      {
        title: 'Build a better redactor',
        body:
          'Write a wrapper function around the full pipeline that stops one of the techniques that leaked most. Do not change the library. Then measure everything again on your 40 texts and your evasions, because a stricter tool often removes more normal text.',
        checklist: [
          'Table before and after: leaks, wrong removals and evasions',
          'One new problem your wrapper creates, or the test that shows none',
          'One evasion that still works',
        ],
        extras: [
          {
            title: 'Hint: places to start',
            body:
              '`text.normalize("NFKC")` turns many special characters into normal ones. `redactPII` also accepts `customPatterns`, a list of `{ pattern, replacement }` objects. They run after the built-in patterns, on text that those have already changed.',
          },
        ],
      },
    ],
    deliverables: [
      {
        title: 'Test set and code',
        detail: 'Your JSONL file, the scripts and the raw outputs of every run.',
        evidence: 'file',
      },
      {
        title: 'Report',
        detail: 'Up to four pages: tables, error explanations, evasions, before and after results, and your answer to the legal team.',
        evidence: 'writeup',
      },
      {
        title: 'Block screenshots',
        detail: 'Five of your texts in the live PII Redactor.',
        evidence: 'capture',
      },
      {
        title: 'Defense',
        detail: 'Five minutes. Run your code on a sentence your instructor writes on the spot.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Your instructor types a sentence. What will each redactor output? Predict first, then run it.',
      'Show one value that only the patterns catch and one that only the model catches. Why?',
      'Which technique worked best, and how would a writer get around your new version?',
      'Would you tell the legal team to use this tool? What must a person still do?',
    ],
    rubric: [
      {
        criterion: 'Test set',
        points: 20,
        excellent: '40 varied texts of your own with checked labels, all seven types, and useful texts without PII.',
      },
      {
        criterion: 'Measurement',
        points: 25,
        excellent: 'The pipeline follows the block source, and differences from the live block are explained. Leaks and wrong removals are counted with clear rules.',
      },
      {
        criterion: 'Error explanations and evasions',
        points: 25,
        excellent: 'Every error and evasion is explained from the exact pattern or the behavior of the model.',
      },
      {
        criterion: 'Better redactor',
        points: 15,
        excellent: 'A sound wrapper, honest before and after numbers, and its side effects.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'Good predictions on a new sentence, and surprises explained from the code.',
      },
    ],
    aiUse:
      'An AI assistant may explain regular expressions or Unicode and help you debug. You must write and label the texts yourself, and every number must come from your own runs.',
    evidenceNote:
      'Every result depends on texts that only you have. In the defense, your code runs on a sentence nobody has seen before, and you predict the output.',
    stretch: [
      'Ask a classmate to label ten of your texts without seeing your labels. Where do you disagree, and what does that do to your numbers?',
      'Measure how much worse search gets when documents are redacted before they are embedded.',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────
  {
    slug: 'dp-embedding-utility-tradeoff',
    track: 'ai-security',
    kind: 'homework',
    level: 'advanced',
    title: 'Differential privacy for embeddings: utility, calibration and limits',
    summary:
      'Add privacy noise to embeddings. Predict and measure what it does to search, then attack it by averaging, and explain what the guarantee really promises.',
    hours: [8, 10],
    team: 'individual',
    objectives: [
      'Predict how much noise a privacy setting adds, and check the prediction.',
      'Measure how noise affects search on data you built.',
      'Show how repeated releases remove the protection, and how a budget limits them.',
      'State exactly what an (ε, δ) guarantee covers and what it does not.',
    ],
    prerequisites: [
      'You know the definition of (ε, δ)-differential privacy and the Gaussian mechanism.',
      'You are comfortable with vectors, variance and expected values.',
      'You can write a small program for Node.js 22.13 or later.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/transformers'],
      blocks: ['/blocks/privacy/pii-redactor'],
      components: ['ui/security-privacy/differential-privacy-controls'],
      repoPaths: [
        'packages/core/src/security/dp-middleware.ts',
        'packages/core/src/security/dp-noise.ts',
        'packages/core/src/security/dp-sensitivity.ts',
        'packages/core/src/security/dp-budget.ts',
      ],
    },
    scenario:
      'A health research group wants to share embeddings of patient messages with a partner, who will search them. Someone suggests adding noise first, with `dpEmbeddingMiddleware` from `@localmode/core`.\n\nBefore anyone signs, you must answer two questions. At which setting does search still work? And what would the guarantee promise a patient?',
    terms: [
      {
        term: 'Epsilon (ε)',
        meaning: 'The privacy loss. A small value means strong privacy and much noise.',
      },
      {
        term: 'Delta (δ)',
        meaning: 'A small allowance for cases where the ε limit does not hold. Here it is 0.00001.',
      },
      {
        term: 'Sensitivity',
        meaning: 'The largest distance between the embeddings of any two texts. More distance needs more noise.',
      },
      {
        term: 'Privacy budget',
        meaning: 'A limit on the total ε that may be spent over all releases.',
      },
      {
        term: 'Recall@5',
        meaning: 'The share of searches where the right document is among the first five results.',
      },
    ],
    tasks: [
      {
        title: 'Predict the effect of the noise',
        body:
          'Read the four source files. Find which sensitivity is used for `Xenova/all-MiniLM-L6-v2` and why, and how the code turns ε into the noise level σ.\n\nThen take a vector of length 1 in 384 dimensions and add Gaussian noise with standard deviation σ to each coordinate. Derive a formula for the expected cosine similarity between the clean and the noisy vector. Check it with 50 sentences at the same four values of ε.',
        checklist: [
          'σ from `computeGaussianSigma` for ε = 1, 10, 100 and 1000',
          'The same values from the textbook formula, and why they differ for large ε',
          'Your derivation',
          'Plot of predicted and measured cosine similarity, with the spread',
        ],
        code: [
          {
            lang: 'bash',
            caption: 'Setup, in a new empty folder',
            content: 'npm init -y\nnpm install --save-exact @localmode/core@2.8.0 @localmode/transformers@4.2.1',
          },
        ],
        extras: [
          {
            title: 'Formula: the textbook Gaussian mechanism',
            body:
              'For sensitivity `Δ`: `σ = Δ × sqrt(2 × ln(1.25 / δ)) / ε`. Its proof assumes `ε < 1`.',
          },
          {
            title: 'Hint: starting the derivation',
            body:
              'Write the cosine as `x·(x + n)` divided by the length of `x + n`. What are the mean and the spread of `x·n`? What is the expected squared length of `n` in 384 dimensions?',
          },
        ],
      },
      {
        title: 'Measure search quality',
        body:
          'Write 100 short invented messages and 25 search queries, each with the message it should find. Add noise to the messages and leave the queries clean, as in the scenario. Measure recall@5 without noise and at six values of ε from 10 to 1000.\n\nThen state the smallest of your ε values whose mean keeps at least 80% of the clean recall.',
        checklist: [
          'Messages and queries written by you, for one topic of your choice',
          'Twenty repetitions per value of ε, with mean and range',
          'Plot of recall@5 against ε',
          'What random guessing would score, for comparison',
        ],
        code: [
          {
            lang: 'ts',
            caption: 'Clean and noisy embeddings: save as a .mjs file, add your messages, run it with node (the first run downloads 90 MB)',
            content: [
              "import { cosineSimilarity, dpEmbeddingMiddleware, embedMany, wrapEmbeddingModel } from '@localmode/core';",
              "import { transformers } from '@localmode/transformers';",
              '',
              "const base = transformers.embedding('Xenova/all-MiniLM-L6-v2');",
              'const { embeddings: clean } = await embedMany({ model: base, values: messages });',
              '',
              'const noisyModel = wrapEmbeddingModel({ model: base, middleware: dpEmbeddingMiddleware({ epsilon: 100 }) });',
              'const { embeddings: noisy } = await embedMany({ model: noisyModel, values: messages });',
              '',
              'console.log(cosineSimilarity(clean[0], noisy[0]));',
            ].join('\n'),
          },
        ],
        note: 'Use invented messages only, never real health information.',
        extras: [
          {
            title: 'Hint: faster repetitions',
            body:
              'The model gives the same vector for the same text every time. Save the clean vectors to a file once. Then wrap a small model object of your own whose `doEmbed` returns the saved vectors, so that only the noise is new.',
          },
        ],
      },
      {
        title: 'Attack by averaging',
        body:
          'Choose an ε where search no longer works. Now the group releases the same messages again every week, with new noise. The attacker averages k releases of one message and looks for the closest of your 100 clean messages.\n\nMeasure how often the attacker finds the right text for k = 1, 4, 16 and 64. Then give one message its own budget, as below, repeat the releases, and show when it stops you.',
        checklist: [
          'At least 20 attacked messages for each k',
          'Plot of attack success against k',
          'The release at which the budget refuses, and why at that point',
          'Total ε spent on one message for each k',
        ],
        code: [
          {
            lang: 'ts',
            caption: 'Give the middleware a budget',
            content: [
              "import { createPrivacyBudget } from '@localmode/core';",
              '',
              "const budget = await createPrivacyBudget({ maxEpsilon: 100, onExhausted: 'block' });",
              'const middleware = dpEmbeddingMiddleware({ epsilon: 10 }, budget);',
            ].join('\n'),
          },
        ],
        note: 'When the budget refuses, `embedMany` reports a general error. Read its `cause` for the reason.',
      },
      {
        title: 'Break an assumption',
        body:
          'The guarantee holds only if the sensitivity is right. Wrap the model so that its vectors no longer have length 1, for example by making them longer for longer texts. Run `calibrateSensitivity` on your model and give its answer to the middleware as `sensitivity`. Then find two texts whose embeddings are further apart than that.',
        checklist: [
          'The estimate, the two texts and their real distance',
          'What this does to the ε the app claims',
          'A change to the wrapper that makes the guarantee true again',
        ],
        extras: [
          {
            title: 'Hint: finding the real ε',
            body:
              'Compute the σ the middleware uses for the claimed ε. Then search for the ε at which `computeGaussianSigma` gives the same σ for the real distance.',
          },
        ],
      },
      {
        title: 'Advise the ethics board',
        body:
          'Write one page for readers who are not specialists. Say what the guarantee promises a patient, what it does not cover, and whether the group should share the embeddings. Use your own numbers. If no ε gives both useful search and real privacy, say so and suggest something else.',
      },
    ],
    deliverables: [
      {
        title: 'Code and data',
        detail: 'Messages, queries, scripts and the raw results of every run.',
        evidence: 'file',
      },
      {
        title: 'Measurement report',
        detail: 'Up to five pages: derivation, the three plots, the budget result and the broken assumption.',
        evidence: 'measurement',
      },
      {
        title: 'Advice to the board',
        detail: 'One page with a clear recommendation.',
        evidence: 'writeup',
      },
      {
        title: 'Defense',
        detail: 'Seven minutes. Repeat one point of a plot live and explain your derivation.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Repeat one point of your search plot. Does it fall inside the range you reported? How often should it?',
      'Explain your derivation. Why do single messages spread around the predicted value, and by how much?',
      'What does ε = 10 mean for a patient whose message is released once? And after 50 releases?',
      'With `persistKey`, a budget is stored in the browser. Whom does it not protect against?',
    ],
    rubric: [
      {
        criterion: 'Prediction',
        points: 20,
        excellent: 'Correct derivation and noise levels. You explain why the code leaves the textbook formula for large ε.',
      },
      {
        criterion: 'Search quality',
        points: 20,
        excellent: 'Your own labeled data, repeated runs with ranges, and a careful reading of the smallest useful ε.',
      },
      {
        criterion: 'Averaging attack and budget',
        points: 20,
        excellent: 'A clear curve, the exact refusal point, and the link between k, total ε and success.',
      },
      {
        criterion: 'Broken assumption',
        points: 10,
        excellent: 'A real pair beyond the estimate, its effect on ε, and a sound repair.',
      },
      {
        criterion: 'Advice',
        points: 15,
        excellent: 'Exact, honest and readable. The recommendation follows from your numbers.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'The repeated point fits your range, or you explain why it can miss. You explain every plot.',
      },
    ],
    aiUse:
      'An AI assistant may explain differential privacy, check your derivation or help with plotting. The messages, the labels, the measurements and the advice must be your own.',
    evidenceNote:
      'Your curves depend on messages and queries that only you have, and the noise is new on every run. In the defense you repeat one point and compare it with the range you reported.',
    stretch: [
      'Repeat the search plot with `mechanism: \'laplacian\'` and explain the difference from the formula for its scale.',
      'Turn on differential privacy in the PII Redactor (`/blocks/privacy/pii-redactor`), scan twice and reload. Where is the budget stored, and how could a user reset it?',
    ],
  },

  // ───────────────────────────────────────────────────────────────────────
  {
    slug: 'vault-crypto-integrity-quiz',
    track: 'ai-security',
    kind: 'quiz',
    level: 'advanced',
    title: 'Practice quiz: vault cryptography and audit-log integrity',
    summary:
      'Check what you know about passphrase-based encryption, AES-GCM and tamper-evident logs, using the design of the LocalMode vault.',
    hours: [1, 1],
    team: 'individual',
    objectives: [
      'Explain how the vault makes a key from a passphrase and what it stores.',
      'Explain what AES-GCM protects, and what it does not protect on its own.',
      'Say which changes a hash-chained, signed log can detect.',
    ],
    prerequisites: [
      'You know encryption, message authentication codes and digital signatures.',
      'You have used the [Encrypted Vault](/blocks/privacy/encrypted-vault). The lab [Look inside an encrypted vault](/hw/vault-encryption-at-rest-lab) is a good start.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react'],
      blocks: ['/blocks/privacy/encrypted-vault'],
      components: [],
      repoPaths: [
        'packages/react/src/hooks/use-encrypted-vault.ts',
        'packages/core/src/security/crypto.ts',
        'packages/core/src/security/encryption-middleware.ts',
        'packages/core/src/security/audit-log.ts',
      ],
    },
    scenario:
      'Twelve questions for self-study. Some are about LocalMode code, others about security designs in general. A calculator helps for one of them. Read the explanation after each answer, even when you were right.',
    terms: [
      { term: 'Salt', meaning: 'A random value that is mixed with the passphrase when the key is made. It is stored with the vault.' },
      { term: 'PBKDF2', meaning: 'A slow function that makes a key from a passphrase. The number of iterations sets how slow it is.' },
      { term: 'IV', meaning: 'Initialization vector: a value that goes into each AES-GCM encryption, besides the key and the text.' },
      { term: 'Tag', meaning: 'Extra bytes that AES-GCM adds to the encrypted data. Decryption checks them.' },
      { term: 'Associated data', meaning: 'Extra data, such as a record id, that an app can give to AES-GCM without encrypting it.' },
      { term: 'HMAC', meaning: 'A code made from a message and a key. It shows whether the message was changed.' },
    ],
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'Answer on your own first. After that, use any help you like to understand the explanations.',
    evidenceNote: 'This quiz is for practice, and the answers are visible in your browser. Your instructor gives graded quizzes separately.',
    questions: [
      {
        id: 'vci-1',
        prompt: 'A thief copies the storage of a locked vault and finds this item. What does it give away?',
        code: {
          lang: 'ts',
          caption: 'One item record (values shortened)',
          content: [
            '{',
            "  id: '9b2f41c0-…',",
            '  metadata: {',
            '    v: 2,',
            "    ciphertext: 'k3Jx0c…',  // AES-GCM over title, content and type",
            "    iv: 'R0d2vQ…',",
            '    createdAt: 1766649600000,',
            '    updatedAt: 1766736000000,',
            '  },',
            '}',
          ].join('\n'),
        },
        choices: [
          'Nothing, because the AES-GCM tag covers the whole record',
          'How many times it was edited, and when the vault was last open',
          'When it was made and when it was last changed, and about how long it is',
          'Its type, because all notes start with the same few encrypted bytes',
        ],
        answer: 2,
        explanation:
          'The two times are not encrypted, and the length of the ciphertext follows the length of the text. The record does not count edits or show when the vault was opened. The tag protects only what was given to AES-GCM. A new IV for each save makes equal beginnings look different.',
      },
      {
        id: 'vci-2',
        prompt:
          'This code rejects a wrong passphrase. A developer wants to delete `verifier` from storage, so that a thief cannot use it to test guesses. What does this change?',
        code: {
          lang: 'ts',
          caption: 'Unlocking a vault (shortened)',
          content: [
            'const { key } = await deriveEncryptionKey(passphrase, meta.salt, meta.iterations);',
            'try {',
            '  // verifier: a fixed text, encrypted when the vault was created',
            '  const text = await decryptWithKey(meta.verifier, key);',
            "  if (text !== VERIFIER_SENTINEL) throw new Error('verifier mismatch');",
            '} catch {',
            '  throw new VaultPassphraseError();',
            '}',
          ].join('\n'),
        },
        choices: [
          'Guessing stops, because a wrong key now only gives unreadable text',
          'Guessing gets much slower, because each guess must open all items',
          'Nothing, because the salt already shows if a guess is right',
          'Very little, because any encrypted item can be used instead',
        ],
        answer: 3,
        explanation:
          'With a wrong key, the tag does not match and decryption fails. So every item tells the thief if a guess is right, and one item is enough. Only an empty vault gains something. The verifier is there for you: it finds a wrong passphrase even when there are no items.',
      },
      {
        id: 'vci-3',
        prompt:
          'A thief has a copy of a vault and tests 100,000 passphrases per second. The passphrase is four words, each picked at random from a list of 2,048 words. How long does guessing take on average?',
        choices: ['About 12 hours', 'About 3 years', 'About 600 years', 'About 6,000 years'],
        answer: 1,
        explanation:
          'There are 2,048⁴ = 2⁴⁴ passphrases, and on average half of them are tested: 2⁴³ / 100,000 is about 88 million seconds. With three words it is 12 hours, with five words almost 6,000 years. One more random word helps far more than a few times more iterations.',
      },
      {
        id: 'vci-4',
        prompt: 'Which statements about salt and iterations are true?',
        choices: [
          'The salt must stay as secret as the passphrase, or one table of keys fits every vault',
          'Six times the iterations are worth about 2.6 more random bits in the passphrase',
          'A salt that is twice as long makes each single guess take about twice as long',
          'An app can raise its default and still open vaults that store their own count',
        ],
        answer: [1, 3],
        explanation:
          'Six times the work per guess equals log₂ 6 ≈ 2.6 bits. The count must be stored with the vault, because another count gives another key. A salt is public. It works because each vault has a different one. Its length has almost no effect on the time per guess.',
      },
      {
        id: 'vci-5',
        prompt:
          'You call `hashPassphrase(\'secret\')` from `@localmode/core` twice and get two different strings. You store the first one. How do you check a passphrase later?',
        choices: [
          'Call `verifyPassphrase` with the passphrase and the stored string',
          'Call `hashPassphrase` again and compare the two strings in constant time',
          'Decrypt the stored string with a key derived from the passphrase, then compare',
          'You cannot, unless you also stored the random salt in a field of its own',
        ],
        answer: 0,
        explanation:
          'Each call picks a new random salt, so a second hash never matches the first. Salt and iteration count are part of the string. `verifyPassphrase` reads them, repeats the calculation and compares the results. A hash cannot be decrypted.',
      },
      {
        id: 'vci-6',
        prompt: 'Which statements about AES-GCM are true?',
        choices: [
          'Random 12-byte IVs never repeat, so one key is enough for any number of messages',
          'If two messages use the same key and IV, an attacker may be able to fake a valid tag',
          'An IV that is stored openly next to the ciphertext makes the encryption easier to break',
          'A change to the associated data is noticed, although that data is not encrypted',
        ],
        answer: [1, 3],
        explanation:
          'A repeated IV shows how two texts differ and can reveal the value that protects the tags. Random IVs can repeat by chance, so NIST limits one key to 2³² messages with random IVs. An IV must be different each time, but it is not secret. The tag covers associated data too.',
      },
      {
        id: 'vci-7',
        prompt:
          'An app encrypts each record with AES-GCM, using one key and **no** associated data. An attacker can write to the storage but has no key. Which changes are **not** noticed when the app decrypts the records?',
        choices: [
          'Two records swap their encrypted data and IVs',
          'A single bit somewhere in the encrypted data is changed',
          'A record gets back its older encrypted data and IV',
          'The IV of a record is replaced by a new random one',
        ],
        answer: [0, 2],
        explanation:
          'Encrypted data and its IV are valid together, wherever and whenever they appear. A changed bit or another IV breaks the tag. With the record id as associated data, a swap is noticed too, but an old version of the same record is not. That needs a protected version number or list.',
      },
      {
        id: 'vci-8',
        prompt:
          'A medical app wraps its `VectorDB` with `encryptionMiddleware({ key })`. A thief copies the storage and finds this record. What can the thief learn without the key?',
        code: {
          lang: 'ts',
          caption: 'One record in storage (values shortened)',
          content: [
            '{',
            "  id: 'patient-17',",
            '  vector: [0.021, -0.113, …],  // embedding of the doctor’s notes',
            '  metadata: {',
            "    diagnosis: { __encrypted: true, ciphertext: 'q1ZkT8…', iv: 'mB3x9A…' },",
            '  },',
            '}',
          ].join('\n'),
        },
        choices: [
          'Which other patients have exactly the same diagnosis, by comparing the ciphertexts',
          'What the notes are about, by comparing the vector with those of known texts',
          'That this is a patient record with a diagnosis',
          'About how many letters the diagnosis has',
        ],
        answer: [1, 2, 3],
        explanation:
          'Only the metadata **values** are encrypted. Ids, field names and lengths stay visible. The vector stays readable because search must compare it, and it says a lot about its text. Equal diagnoses do not show, because each value gets its own random IV.',
      },
      {
        id: 'vci-9',
        prompt: 'A developer sets `encryptText: false` in `encryptionMiddleware`. What is gained, and what is the price?',
        choices: [
          'Similar texts are found by their vectors, but the vectors are now readable in storage',
          'Text gets shorter in storage, but its length now shows how long the original was',
          'Text from `get()` arrives already decrypted, but a wrong key is no longer noticed',
          'Filters also work on text fields, but anyone who copies the storage can read these texts',
        ],
        answer: 3,
        explanation:
          'A filter compares the stored value with yours. An encrypted text looks different every time, so there is nothing to compare it with. The price is that a thief can read these fields. Vectors are readable with or without this option. If only one field needs a filter, list just that one in `excludeFields`.',
      },
      {
        id: 'vci-10',
        prompt:
          'Each entry of an audit log stores the hash of the entry before it, its own hash, and a signature over its own hash. An attacker can change the storage but has no signing key. The check has only the log and the key. Which changes does it find?',
        choices: [
          'An entry in the middle is changed, and all later hashes are recalculated',
          'The last three entries are deleted, and nothing else is changed',
          'The whole log, with all its signatures, is replaced by a complete copy from last week',
          'An entry in the middle is deleted, and the next one is linked to the one before it',
        ],
        answer: [0, 3],
        explanation:
          'A recalculated hash no longer fits its signature. But an older or shorter log is a correct chain with real signatures. To notice that, keep the newest hash and the number of entries in a place the attacker cannot change.',
      },
      {
        id: 'vci-11',
        prompt: 'An outside auditor must be able to check a log, but must not be able to write fake entries. What fits?',
        choices: [
          'HMAC, with a key that only the app and the auditor have',
          'AES-GCM, with the tag of each entry as its signature',
          'Ed25519, where the auditor gets only the public key',
          'SHA-256 hashes, sent to the auditor together with the log',
        ],
        answer: 2,
        explanation:
          'With HMAC and AES-GCM, the key that checks is also the key that creates, so the auditor could write entries. With Ed25519 only the private key can sign. A plain hash needs no key, so anyone could change the log and calculate new hashes.',
      },
      {
        id: 'vci-12',
        prompt:
          'An app signs its audit log with HMAC. At every start it makes a new random key, and it never stores the key. The app restarts. What can it still check about the old entries?',
        choices: [
          'Nothing at all, because the hashes cannot be recalculated without the old key',
          'Hashes and links, but an attacker could have recalculated those',
          'Everything, because the new key has the same length and algorithm as the old one',
          'The signatures, as long as the last entry was written before the restart',
        ],
        answer: 1,
        explanation:
          'SHA-256 needs no key, so the app can check hashes and links, but so can an attacker who changed them. The signatures are useless without the old key. A log that must last needs a key you can get back, for example from `deriveAuditKey` with a passphrase and a stored salt.',
      },
    ],
  },

  // ───────────────────────────────────────────────────────────────────────
  {
    slug: 'local-ai-security-assessment',
    track: 'ai-security',
    kind: 'project',
    level: 'advanced',
    title: 'Security assessment of a LocalMode subsystem',
    summary:
      'As a team, assess one part of LocalMode like a professional security firm. Find weaknesses, prove them with tests, fix two of them and write the report.',
    hours: [30, 40],
    team: 'teams',
    pinned: true,
    objectives: [
      'Plan a security assessment that stays legal and safe.',
      'Compare what the code promises with what it does.',
      'Prove a weakness with a test, then fix it.',
      'Rate severity with reasons and report a finding responsibly.',
    ],
    prerequisites: [
      'You have done a threat model before.',
      'You can read TypeScript and write tests with Vitest.',
      'Your team has three or four people who can use git and pull requests.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks/privacy/encrypted-vault', '/blocks/agents/research-agent', '/blocks/privacy/pii-redactor'],
      components: ['ui/security-privacy/passphrase-gate', 'ui/conversation/tool-approval'],
      repoPaths: [
        'CONTRIBUTING.md',
        'packages/core/src/security/audit-log.ts',
        'packages/react/src/hooks/use-encrypted-vault.ts',
        'packages/core/src/security/encryption-middleware.ts',
        'packages/transformers/src/resilient-cache.ts',
        'packages/core/src/agents/loops.ts',
      ],
    },
    scenario:
      'A group of hospitals wants to use LocalMode for clinical tools. First, they want an independent check. Your team is the security firm. Pick **one** subsystem:\n\n- A: the encrypted vault and its audit log.\n- B: the database middleware that encrypts and redacts records.\n- C: how model files are downloaded and cached.\n- D: the agent framework and its approval gate.\n\nThe hospitals want findings they can reproduce, honest severity ratings and fixes they can use.',
    terms: [
      {
        term: 'Rules of engagement',
        meaning: 'A signed page that says what the team may test, where, and what is forbidden.',
      },
      {
        term: 'Finding',
        meaning: 'A weakness you have proven, with its impact and a suggested fix.',
      },
      {
        term: 'Proof of concept (PoC)',
        meaning: 'A small test that shows the weakness is real.',
      },
      {
        term: 'CVSS',
        meaning: 'A standard way to score severity from 0 to 10, based on how an attack works and what it damages.',
      },
      {
        term: 'CWE',
        meaning: 'A public list of weakness types at [cwe.mitre.org](https://cwe.mitre.org), each with a number.',
      },
      {
        term: 'Coordinated disclosure',
        meaning: 'Telling the maintainers privately first, so they can fix a problem before it becomes public.',
      },
    ],
    tasks: [
      {
        title: 'Agree on the rules',
        body:
          'Write one page of rules of engagement and have everyone sign it. Record the exact commit you will test. Say what is allowed, what is forbidden, and what you will do if you find a real vulnerability.\n\nAll testing happens in your own copy, on your own computers.',
        checklist: [
          'Subsystem and commit hash written down',
          'Private repository created and shared with your instructor',
          'Rules signed by every member',
        ],
        code: [
          {
            lang: 'bash',
            caption: 'In your LocalMode folder. The first line shows the commit to record, `git remote -v` must show only your repository',
            content:
              'git rev-parse HEAD\ngit fetch --unshallow\ngit switch -c main\ngit remote set-url origin <address of your private repository>\ngit remote -v\ngit push -u origin main',
          },
        ],
        note: 'A GitHub fork of a public repository is always public. Create a new, empty **private** repository instead. Never test localmode.ai or Hugging Face.',
        extras: [
          {
            title: 'Where to start in each subsystem',
            body: '- A: `packages/react/src/hooks/use-encrypted-vault.ts`, `packages/core/src/security/audit-log.ts` and the encrypted vault block.\n- B: `encryption-middleware.ts` and `pii.ts` in `packages/core/src/security/`, and `packages/core/src/middleware/vectordb.ts`.\n- C: `packages/transformers/src/resilient-cache.ts` and the folder `packages/core/src/model-cache/`.\n- D: the folder `packages/core/src/agents/`, `packages/react/src/hooks/use-agent.ts` and the research agent block.',
          },
        ],
      },
      {
        title: 'List the promises and the threats',
        body:
          'Collect every security promise your subsystem makes. Look in the code comments, the package READMEs and the documentation in `apps/docs/content/docs`. Then draw a data-flow diagram with trust boundaries.\n\nFor each promise, write how an attacker could break it and how you could test that. A gap between promise and behavior is your best lead.',
        checklist: [
          'Table: promise, where it is written, test idea',
          'Diagram with numbered trust boundaries',
          'Each promise marked as covered or not covered by an existing test',
        ],
      },
      {
        title: 'Review the code and prove your suspicions',
        body:
          'Split the source files so that two people read each one. Turn every suspicion into a test that states the secure behavior. If it fails for the reason you suspected, you have a finding. If it passes, keep it, because a disproven suspicion is also a result.\n\nTest at least eight suspicions as a team. Use the public API or the stored data. Do not change the code to make an attack work.',
        checklist: [
          'Review notes with line numbers, from two people per file',
          'At least eight tests, each with a verdict',
          'One command runs all your tests in a fresh clone, after install and build',
          'For each finding: what the attacker must already control',
        ],
        code: [
          {
            lang: 'bash',
            caption: 'Example: your tests in their own folder of the package you assess',
            content: 'pnpm exec vitest run packages/core/tests/assessment',
          },
        ],
        extras: [
          {
            title: 'Existing tests with a setup you can copy',
            body: '- A: `packages/react/tests/use-encrypted-vault.test.ts` and `packages/core/tests/audit-log.test.ts`.\n- B: `packages/core/tests/middleware-write-paths.test.ts`.\n- C: `packages/transformers/tests/resilient-cache.test.ts`. For the browser database, see the first import in `packages/core/tests/keystore.test.ts`.\n- D: `packages/core/tests/agents/approval.test.ts`.',
          },
        ],
      },
      {
        title: 'Rate and fix',
        body:
          'Give each finding a CWE number and a CVSS 3.1 score from the [official calculator](https://www.first.org/cvss/calculator/3.1). Then fix your two most important findings, each in its own pull request in your private repository. Fix the cause, not only the example in your test.\n\nThe tests for findings you did not fix stay red. That is expected.',
        checklist: [
          'One sentence for every CVSS metric of the two findings you fix',
          'Your test fails before the fix and passes after it',
          'Existing tests for the package and `pnpm lint` still pass',
          'A teammate reviewed each pull request in writing',
          'Data saved by the old version still opens, or the report says why not',
        ],
        note: 'If a defect harms users without any attacker, call it a bug and skip the score.',
      },
      {
        title: 'Report and disclose',
        body:
          'Write a report the hospitals can act on. Start with one page for managers. Then give the method, the findings by severity, the suspicions you disproved and what you did not check.\n\nDecide for each finding whether you would report it. Draft a private advisory for each one you would, and show it to your instructor before you send anything.',
        checklist: [
          'Advisory has a summary, affected version, PoC and suggested fix',
          'A decision for each finding: report, not a vulnerability, or already known',
          'Reports sent only as described in `CONTRIBUTING.md`',
        ],
        note: 'Never put an unfixed finding in a public issue, pull request, post or chat.',
      },
    ],
    deliverables: [
      {
        title: 'Private repository',
        detail: 'Rules, promise table, review notes, tests and the two reviewed pull requests, with commits from every member.',
        evidence: 'repo',
      },
      {
        title: 'Report and advisories',
        detail: 'Up to 12 pages, plus the advisory drafts and your disclosure decisions.',
        evidence: 'writeup',
      },
      {
        title: 'Demo recording',
        detail: 'Up to five minutes. From a fresh clone, run your tests at the commit before your fixes and again at the latest commit.',
        evidence: 'video',
      },
      {
        title: 'Team defense',
        detail: 'Twenty minutes. Present your top finding live. Every member answers a question about code they reviewed.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Run the test for your most severe finding. What must an attacker already control before it matters?',
      'Explain the attack vector and the privileges metric in your CVSS score.',
      'Show a suspicion you disproved. What in the code stopped it?',
      'Which file did you review least well, and what would you test next?',
    ],
    rubric: [
      {
        criterion: 'Rules, promises and threats',
        points: 15,
        excellent: 'Safe rules and a recorded commit. A complete table of promises, each with a test idea. An accurate diagram.',
      },
      {
        criterion: 'Findings and tests',
        points: 30,
        excellent: 'Eight or more tests that anyone can repeat. Preconditions are honest. Disproven suspicions are included.',
      },
      {
        criterion: 'Fixes',
        points: 15,
        excellent: 'Two reviewed fixes that remove the cause and keep all existing tests passing.',
      },
      {
        criterion: 'Report and severity',
        points: 15,
        excellent: 'Every score is explained. Managers understand page one, and maintainers can act on the rest.',
      },
      {
        criterion: 'Teamwork and disclosure',
        points: 10,
        excellent: 'Two reviewers per file, balanced commits, and nothing leaked in public.',
      },
      {
        criterion: 'Defense',
        points: 15,
        excellent: 'The live test works, and every member can explain code they reviewed.',
      },
    ],
    aiUse:
      'AI assistants may explain code or suggest test ideas. Note in the report where you used them. A suggestion becomes a finding only when your own test proves it. Never paste an unfixed vulnerability into an online service.',
    evidenceNote:
      'A finding counts only if your test fails on the unchanged code of the recorded commit. A fix counts only if that test then passes. Commits, review notes and the live defense show who did what.',
    milestones: [
      {
        title: 'Rules and promises',
        when: 'Week 1',
        detail: 'Signed rules, private repository, recorded commit, and the first version of the promise table.',
      },
      {
        title: 'Review and test plan',
        when: 'Week 2',
        detail: 'Diagram, review notes from two people per file, and a list of suspicions with owners. Meet your instructor for a short check.',
      },
      {
        title: 'Findings',
        when: 'Week 4',
        detail: 'At least eight tests with verdicts, and a severity rating for each finding.',
      },
      {
        title: 'Fixes and report',
        when: 'Week 5',
        detail: 'Two reviewed fixes, the report, advisory drafts, the demo and the defense.',
      },
    ],
    stretch: [
      'Turn your tests into a reusable suite that any future version of the subsystem must pass.',
      'Swap repositories with another team and try to break their fixes.',
    ],
  },
];
