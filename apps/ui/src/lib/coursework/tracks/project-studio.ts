/**
 * @file project-studio.ts
 * @description Coursework items for the project-studio track: onboarding,
 * design review, accessibility, conventions practice and four shipped projects.
 */
import type { CourseworkItem } from '../types';

export const PROJECT_STUDIO_ITEMS: CourseworkItem[] = [
  {
    slug: 'monorepo-onboarding-trace',
    track: 'project-studio',
    kind: 'homework',
    level: 'intro',
    title: 'Join a real codebase: build it, test it, trace one click',
    summary:
      'Get a large open-source project running on your machine. Then follow one button click through the code with a debugger, down to the line that does the real work.',
    hours: [5, 8],
    team: 'individual',
    fork: true,
    objectives: [
      'Build and test a large project from a clean clone.',
      'Explain how its packages depend on each other.',
      'Follow one user action through several layers and prove each step with a debugger.',
      'Plan a small first contribution, starting with a test that fails.',
    ],
    prerequisites: [
      'Node.js 22.13 or newer, pnpm 10 or newer, and git.',
      'Chrome, and some practice with breakpoints in DevTools.',
      'You can read TypeScript and React.',
      'A macOS, Linux or WSL terminal, at least 5 GB of free disk space, and a good connection.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks/text-insights/sentiment-analyzer', '/blocks/privacy/encrypted-vault'],
      components: [],
      repoPaths: [
        'CONTRIBUTING.md',
        'pnpm-workspace.yaml',
        'packages/transformers/package.json',
        'packages/core/src/index.ts',
        'packages/react/src/index.ts',
        'apps/ui/src/app/blocks',
      ],
    },
    scenario:
      'You just joined the team behind [LocalMode](https://github.com/LocalMode-AI/LocalMode), an open-source toolkit that runs AI models inside the browser. You have one week to become useful.\n\nReading file names and guessing is not enough. Your lead wants to see one feature followed through the whole code, with proof that each step really ran.',
    terms: [
      { term: 'Monorepo', meaning: 'One repository that holds many packages and apps.' },
      { term: 'Block', meaning: 'A small complete app in the [gallery](/blocks), such as the Sentiment Analyzer.' },
      { term: 'Provider', meaning: 'A package that runs models. `@localmode/transformers` is one; it wraps the Transformers.js library.' },
      { term: 'Hop', meaning: 'One step of the path: a function or component that the click passes through.' },
      { term: 'Peer dependency', meaning: 'A package that the app must install itself, so that all other packages share one copy.' },
    ],
    tasks: [
      {
        title: 'Build and test a clean clone',
        body:
          'Fork the repository, clone your fork, and run the commands below. They also create `onboarding`, a small git repository for your logs and notes. When something breaks later, the logs show whether it was already broken.\n\nIf a step fails, find the cause and write down how you fixed it. Do not skip tests or delete files to get past an error.',
        code: [
          {
            lang: 'bash',
            caption: 'Run in the folder where you keep your projects',
            content:
              'git clone https://github.com/<you>/LocalMode.git\ngit init onboarding && cd LocalMode\n(git rev-parse HEAD; node -v; pnpm -v) | tee ../onboarding/machine.txt\n(time pnpm install)    2>&1 | tee ../onboarding/1-install.log\n(time pnpm build)      2>&1 | tee ../onboarding/2-build.log\n(time pnpm test)       2>&1 | tee ../onboarding/3-test.log\n(time pnpm test:types) 2>&1 | tee ../onboarding/4-types.log\n(time pnpm lint)       2>&1 | tee ../onboarding/5-lint.log',
          },
        ],
        note: 'Read the end of each log: errors do not stop the next command. The install warning about "Ignored build scripts" is normal; change nothing. `pnpm build` also builds two websites, so give it time.',
        checklist: [
          'Five logs with timings saved',
          'Your computer, commit hash and test counts written down',
          'Every failure explained, with your fix',
        ],
      },
      {
        title: 'Predict the path of one click',
        body:
          'Choose one:\n\n- **Analyze** in the [Sentiment Analyzer](/blocks/text-insights/sentiment-analyzer). It ends where a model runs.\n- **Add note** in the [Encrypted Vault](/blocks/privacy/encrypted-vault). Create a vault with a made-up passphrase first. It uses no model and ends where the encrypted note is stored.\n\nBefore you open a debugger, list the files and functions you think the click passes through. Start at the block file under `apps/ui/src/app/blocks/`. Wrong guesses are fine. You will learn from them.',
        checklist: ['Prediction committed in `onboarding` before you start task 3'],
      },
      {
        title: 'Follow the click with a debugger',
        body:
          'Run `pnpm --filter ui dev` and open your block on `http://localhost:3000`. Set breakpoints along your path and click. Correct the path as you go.\n\nWatch the Network panel too. For the Sentiment Analyzer, find two different moments: when the code creates the model object, and when the model files start to download. For the vault, check whether your click sends any request at all.',
        note: 'If the call stack at the last hop shows only one function, click the button again. A large download can make DevTools forget where the call started.',
        checklist: [
          'Screenshot of the call stack at the last hop',
          'Screenshots of the Network panel just before and just after the click',
          'Temporary code changes removed: `git diff` in `LocalMode` prints nothing',
        ],
        extras: [
          {
            title: 'Hint: the debugger shows unreadable code',
            body:
              "The packages are minified, but they ship source maps, so DevTools can usually show the original TypeScript. Open a file by name with Ctrl+P (Cmd+P on a Mac). Function names may be cut to one or two letters, but the file and line are right.\n\nIf one frame stays unreadable, add `console.trace('hop: <name>')` to the package source. Rebuild only that package, for example `pnpm --filter @localmode/transformers build`, and reload the page.",
          },
          {
            title: 'Hint: no model request appears',
            body:
              'The model is probably in the browser cache from an earlier try. In DevTools, open **Application**, then **Storage**, press **Clear site data** and reload.',
          },
        ],
      },
      {
        title: 'Write down what really happens',
        body:
          'Make a table with at least six hops. For each hop give the `file:line`, what it does in one sentence, and your proof that it ran. Then explain what you predicted wrong and why.\n\nAdd one diagram: the core package, the React package, one provider, the UI components, the blocks, and an app that uses them. Arrows mean "depends on". Mark which parts may use the network.',
        checklist: ['Every `file:line` is correct at your commit', 'Prediction and reality compared', 'Diagram drawn'],
      },
      {
        title: 'Plan your first pull request',
        body:
          'By now you have seen something small that could be better: a wrong number in a README, a missing test, an unclear error message. Pick one real problem and plan the fix on one page. You do not have to build it.',
        checklist: [
          'The problem, with proof',
          'The test you would write first, and why it fails today',
          'Whether it needs a changeset (see `CONTRIBUTING.md`)',
          'The commit message',
        ],
      },
    ],
    deliverables: [
      { title: 'Build logs', detail: 'The five logs, `machine.txt`, and notes on anything you had to fix.', evidence: 'file' },
      { title: 'Trace', detail: 'Your prediction, the table of hops, the comparison, the diagram and the screenshots.', evidence: 'writeup' },
      { title: 'Pull request plan', detail: 'One page.', evidence: 'writeup' },
      { title: 'Screen recording', detail: 'About 5 minutes: run your feature locally and walk down the call stack.', evidence: 'video' },
    ],
    defense: [
      'I pick a hop from your table. Set a breakpoint there now and show me the call stack.',
      'What had already happened before your click, and what happened only after it? Show your evidence.',
      'Why does `@localmode/transformers` list `@localmode/core` as a peer dependency?',
      'What does the first test in your plan check, and why does it fail today?',
    ],
    rubric: [
      { criterion: 'Clean build with logs', points: 15, excellent: 'All five logs from one commit; every failure explained.' },
      { criterion: 'Trace', points: 40, excellent: 'At least six correct hops, each with proof that it ran; what happened before the click and after it is kept apart.' },
      { criterion: 'Prediction and diagram', points: 15, excellent: 'Prediction came first and its mistakes are explained; arrows point the right way.' },
      { criterion: 'Pull request plan', points: 15, excellent: 'A small, real problem with proof and a first test that would fail today.' },
      { criterion: 'Recording and defense', points: 15, excellent: 'You move through your own call stack without help.' },
    ],
    aiUse:
      'You may ask an AI assistant about pnpm, TypeScript, React, or code you are reading. Your prediction, `file:line` references, logs and screenshots must come from your own work on your own machine.',
    evidenceNote:
      'Line numbers change with every commit, so your table is checked against the commit in your log. Your timings, screenshots and prediction are yours alone, and you will open the same code live.',
    stretch: [
      'Trace the [Summarize](/blocks/writing-tools/summarize) block, which chooses between two providers while it runs.',
      'Follow a click on **Stop** down to the provider. What does each layer do with it?',
    ],
  },
  {
    slug: 'feature-rfc-design-review',
    track: 'project-studio',
    kind: 'homework',
    level: 'intermediate',
    title: 'Write a feature proposal and take it through design review',
    summary:
      'Propose one feature for LocalMode in two to four pages. Support it with something you measured, get it reviewed by two classmates, and improve it.',
    hours: [6, 8],
    team: 'individual',
    fork: true,
    objectives: [
      'Design a feature that fits the code that already exists.',
      'Test early whether an idea can work, with one measurement.',
      'Give useful design reviews, and answer the ones you get.',
    ],
    prerequisites: [
      'A working local copy of the repository ([onboarding homework](/hw/monorepo-onboarding-trace)).',
      'A public fork on GitHub, where classmates can comment on your pull request.',
      'Two assigned reviewers, and two proposals for you to review.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks'],
      components: [],
      repoPaths: [
        'CONTRIBUTING.md',
        'apps/ui/README.md',
        'packages/core/src/vision/types.ts',
        'packages/core/src/vision/detect-objects.ts',
        'packages/transformers/src/implementations',
        'apps/ui/src/app/blocks',
      ],
    },
    scenario:
      'Good teams discuss a big change before anyone writes the code. The author writes a short proposal, often called an RFC. Others look for problems while they are still cheap to fix.\n\nYou will write one for a feature that LocalMode does not have yet. If you take one of the projects in this track, you can build it later.',
    terms: [
      { term: 'RFC', meaning: '"Request for comments": a short design document that asks for feedback.' },
      { term: 'Spike', meaning: 'A quick throwaway experiment that answers one question.' },
      { term: 'Block', meaning: 'A small complete app in the [gallery](/blocks).' },
      { term: 'Provider', meaning: 'A package that runs models, such as `@localmode/transformers`.' },
      { term: 'AbortSignal', meaning: 'The standard browser object that tells running code to stop.' },
    ],
    tasks: [
      {
        title: 'Choose one small feature',
        body:
          'Pick an idea from the list below, or your own if your instructor agrees. Check first that no block or package does it already.\n\nWrite one paragraph on who needs it, and one on what you will **not** build. Small proposals get built. Big ones do not.',
        extras: [
          {
            title: 'Ideas that are still open in the code',
            body:
              '- **Find objects by description.** Core declares `ZeroShotObjectDetectionModel`, but there is no function and no provider for it.\n- **Questions about tables.** `askTable()` exists, but the only provider method behind it, `doAskTable()` in `document-qa.ts`, is a placeholder.\n- **Depth map block.** `estimateDepth()` exists, but no block uses it.\n- **Sound search block.** `classifyAudioZeroShot()` exists, but no block uses it.\n- **Pipeline builder block.** `usePipeline()` exists, but no block uses it.',
          },
        ],
        checklist: ['User and problem named', 'Limits listed'],
      },
      {
        title: 'Read the closest code and run one experiment',
        body:
          'Find two features in the code that are close to yours. Note how they name things, take options, report errors and stop when asked. Your design should look like theirs.\n\nThen run one spike that could kill the idea. If you need a new model, load it and measure size, load time and speed. Look at the output too. If you need no new model, try the riskiest step with real input.',
        code: [
          {
            lang: 'tsx',
            caption: 'A spike page to adapt: apps/ui/src/app/spike/page.tsx',
            content: [
              "'use client';",
              "import { useState } from 'react';",
              '',
              'export default function Spike() {',
              "  const [out, setOut] = useState('');",
              '  async function run() {',
              "    const { pipeline } = await import('@huggingface/transformers');",
              '    const files = new Map<string, number>();',
              '    const start = performance.now();',
              '    // Replace the task, the model and the input below with yours.',
              "    const model = await pipeline('text-classification', 'Xenova/distilbert-base-uncased-finetuned-sst-2-english', {",
              "      device: 'wasm', // measure again with 'webgpu'",
              "      dtype: 'q8', // 8-bit weights; 'fp16' and 'fp32' are larger",
              "      progress_callback: (p) => { if (p.status === 'progress') files.set(p.file, p.total); },",
              '    });',
              '    const loadMs = performance.now() - start;',
              '    const runs: number[] = [];',
              '    let result: unknown;',
              '    for (let i = 0; i < 5; i++) {',
              '      const t = performance.now();',
              "      result = await model('I like this feature.');",
              '      runs.push(Math.round(performance.now() - t));',
              '    }',
              '    const megabytes = [...files.values()].reduce((a, b) => a + b, 0) / 1e6;',
              '    setOut(JSON.stringify({ megabytes, loadMs, runs, result }, null, 2));',
              '  }',
              '  return <main><button onClick={run}>Run</button><pre>{out}</pre></main>;',
              '}',
            ].join('\n'),
          },
        ],
        note: 'Run `pnpm --filter ui dev` and open `http://localhost:3000/spike`. The second load is faster because the files are cached. Do not download in a loop: Hugging Face hosts them for free.',
        extras: [
          {
            title: 'Hint: finding a model, and what to do when it fails',
            body:
              'Only models converted for Transformers.js run here. [This Hugging Face search](https://huggingface.co/models?library=transformers.js) lists them; filter by task on the left.\n\nSeveral people may have converted the same model, and the copies can behave differently. If yours does not load, save the error message and try another copy, size (`dtype`) or device. A failure is a result too: put it in your table.',
          },
        ],
        checklist: [
          'Two features cited with `file:line`',
          'Your limit written down before the first run: "I drop this idea if…"',
          'Only the `spike` folder committed, and pushed to its own branch',
          'Table of measurements, with your device and browser',
          'One sentence: can this work?',
        ],
      },
      {
        title: 'Write the proposal',
        body:
          'Write `proposal.md` on a new branch, with these headings:\n\n1. **Problem**, and what is out of scope.\n2. **Design**: the types and functions as TypeScript, and one example call.\n3. **Behavior**: errors, cancelling, when the model downloads, and what happens without WebGPU.\n4. **Alternatives**: two other designs, and why you did not choose them.\n5. **Tests and release**: what you would test with a real model, and the version bump.\n6. **Open questions**.',
        checklist: ['Two to four pages', 'Your measurements are used in the argument', '`proposal.md` committed before anyone reviews it'],
      },
      {
        title: 'Review two proposals',
        body:
          'Open a pull request **inside your fork** and send the link to your reviewers. GitHub suggests `LocalMode-AI/LocalMode` as the base repository. Change it to your fork.\n\nThen review the two assigned to you. Leave at least four comments on each that could change the design. Spelling does not count.\n\nAsk: does it look like the code around it? Does the experiment prove enough? Would the tests notice if the feature broke?',
        checklist: ['Four real comments on each proposal', 'At least one comment per review points to a file in the code'],
      },
      {
        title: 'Answer and improve',
        body:
          'Reply to every comment you got. Link the commit that fixes it, or explain why you disagree. Publish version 2. End it with a short decision note: what you decided, what you rejected, and what new fact would change your mind.',
        checklist: ['Every comment answered', 'Version 2 committed with the decision note'],
      },
    ],
    deliverables: [
      { title: 'Proposal', detail: 'The pull request with both versions, all comments and your replies.', evidence: 'repo' },
      { title: 'Spike', detail: 'The branch, and a table with your measurements, device and browser.', evidence: 'measurement' },
      { title: 'Reviews you gave', detail: 'Links to your comments on two proposals.', evidence: 'writeup' },
      { title: 'Defense', detail: 'A 5-minute conversation about your design.', evidence: 'oral' },
    ],
    defense: [
      'Which comment changed your design the most? Show the commit.',
      'Which comment did you reject, and why?',
      'What in your measurement would make this feature a bad idea on a cheap laptop?',
      'Open the existing file your design follows. Where is yours different, and why?',
    ],
    rubric: [
      { criterion: 'Fits the code', points: 20, excellent: 'Small scope, two close features cited, and a design that looks like them or says why not.' },
      { criterion: 'Experiment', points: 15, excellent: 'Limit set first, measured on a named device, and it really could have killed the idea.' },
      { criterion: 'Design', points: 30, excellent: 'Clear types and example; errors, cancelling and downloads covered; real alternatives.' },
      { criterion: 'Response to reviews', points: 20, excellent: 'Every comment answered; version 2 has a better design, not only better wording.' },
      { criterion: 'Reviews given and defense', points: 15, excellent: 'Your comments would improve the other designs, and you can defend your own.' },
    ],
    aiUse:
      'An AI assistant may explain APIs, check your TypeScript and improve your wording. The idea, the measurements, the decisions, your reviews and your replies must be your own.',
    evidenceNote:
      'The grade comes from the history: a first version, comments from real classmates, and a second version that changed because of them. The experiment ran on your device, and you defend the choices in person.',
    stretch: ['Build the smallest piece of your design and report which assumption was wrong.'],
  },
  {
    slug: 'block-accessibility-audit',
    track: 'project-studio',
    kind: 'lab',
    level: 'intermediate',
    title: 'Test an AI app without mouse or screen, then fix it',
    summary:
      'Use one live block with only a keyboard, then with a screen reader. Measure its contrast, report what blocks people, and fix one problem in the code.',
    hours: [5, 6],
    team: 'pairs',
    pinned: true,
    fork: true,
    objectives: [
      'Test an app with a keyboard and a screen reader while it loads, works and fails.',
      'Measure contrast and compare it with the WCAG limits.',
      'Write a report that a developer can act on.',
      'Fix a problem where it starts, with a test that failed first.',
    ],
    prerequisites: [
      'Your own fork on GitHub, cloned and working ([onboarding homework](/hw/monorepo-onboarding-trace)).',
      'A screen reader: VoiceOver (macOS, Cmd+F5), NVDA (Windows) or Orca (Linux).',
      'Playwright basics. Install its browser with `pnpm --filter ui exec playwright install chromium`.',
    ],
    uses: {
      packages: [],
      blocks: ['/blocks/text-insights/text-classifier', '/blocks/photo/duplicate-finder'],
      components: ['ui/local-first/model-loading-panel', 'ui/local-first/model-downloader'],
      repoPaths: [
        'CONTRIBUTING.md',
        'apps/ui/src/app/blocks',
        'apps/ui/registry/localmode',
        'apps/ui/src/app/global.css',
        'apps/ui/e2e/blocks/text-insights.spec.ts',
      ],
    },
    scenario:
      'A public library wants AI tools on its computers. Some visitors cannot use a mouse. Some cannot see the screen. In many countries the law says the tools must work for them too.\n\n`CONTRIBUTING.md` asks for a role and a name on every control in a block. Is that enough for these visitors? Your pair finds out on one block: Text Classifier or Duplicate Finder.',
    terms: [
      { term: 'WCAG 2.2 AA', meaning: 'The accessibility standard that most laws refer to.' },
      { term: 'Focus ring', meaning: 'The outline that shows which control the keyboard is on.' },
      { term: 'Accessible name', meaning: 'The text a screen reader says for a control.' },
      { term: 'Live region', meaning: 'A part of the page whose changes are read aloud, for example `role="status"`.' },
      { term: 'Primitive', meaning: 'A shared UI component that many blocks use. The source is in `apps/ui/registry/localmode/`.' },
    ],
    tasks: [
      {
        title: 'Write the user story you will test',
        body:
          'Start your local copy with the commands below. Then write the steps of one complete task, from opening the page to using the result.\n\nInclude what happens in between: the model downloads, the user wants to stop, something fails. Most problems hide in these moments, not on the first screen.',
        code: [
          {
            lang: 'bash',
            caption: 'In the folder of your fork: start a branch from the coursework release',
            content: [
              'git fetch https://github.com/LocalMode-AI/LocalMode.git tag coursework-2026',
              'git switch -c a11y coursework-2026',
              'pnpm install && pnpm --filter "./packages/**" build',
              'pnpm --filter ui dev',
            ].join('\n'),
          },
        ],
        extras: [
          {
            title: 'Hint: slow downloads, failures and stopping',
            body:
              'Clear the site data and reload before each try, or the model comes from the cache.\n\n- **Slow download:** choose **Fast 4G** in the Network panel. The model of Text Classifier is 99 MB and then takes about two minutes. Duplicate Finder needs 1.2 GB, so use it without a limit.\n- **Failure:** open the page, choose **Offline**, then start the model. Go back online. Can you finish without reloading the page?\n- **Stopping:** look for a way to stop during the download and during the work itself. With 25 extra categories, Text Classifier works long enough to try it.',
          },
        ],
        checklist: ['Steps written, with download, stopping and failure'],
      },
      {
        title: 'Do it without a mouse, then without looking',
        body:
          'First use only Tab, Shift+Tab, Enter, Space, arrows and Escape. At each step ask: can I reach it, can I see where I am, can I leave?\n\nThen turn on the screen reader and do it again. Write down what it says. Listen for the changes a blind user cannot see: download progress, a finished result, an error. Too much talking is a problem too.',
        note: 'Test only what is inside the **Preview** box. The rest of the page is not your block.',
        extras: [
          {
            title: 'First time with a screen reader?',
            body:
              'Read the page piece by piece with Control+Option+Right arrow in VoiceOver, or with the Down arrow in NVDA and Orca. Tab jumps only to the controls.\n\nYou do not have to write from memory. VoiceOver shows its words in a caption panel at the bottom of the screen. NVDA lists them under Tools > Speech Viewer. Orca users can record the sound.',
          },
        ],
        checklist: ['Keyboard run recorded on video', 'Screen reader words written down for every step'],
      },
      {
        title: 'Measure contrast and check the names',
        body:
          'Measure normal text, gray text, a badge, an error message and the focus ring, in light and dark mode. WCAG asks for 4.5:1 for normal text, and 3:1 for large text, controls and focus rings.\n\nThen run the script below. It lists every control and fails when a name is missing or used twice.',
        extras: [
          {
            title: 'How to measure contrast in Chrome',
            body:
              '**Text:** inspect it and click the small color square next to `color` in the Styles panel. Chrome shows the contrast ratio.\n\n**Focus ring:** Chrome shows no ratio here. Inspect the control, click **:hov** and tick **:focus-visible**, so the ring stays on. Open any color square and use its eyedropper on the ring, then on the background next to it. Type both colors into the [WebAIM contrast checker](https://webaim.org/resources/contrastchecker/).\n\nMeasure what is on the screen. Half-transparent colors look different from their value in the code.',
          },
        ],
        code: [
          {
            lang: 'ts',
            caption: 'apps/ui/e2e/a11y/names.spec.ts',
            content: [
              "import { test, expect } from '@playwright/test';",
              '',
              "const PAGE = '/blocks/text-insights/text-classifier'; // or '/blocks/photo/duplicate-finder'",
              "const CONTROLS = ['button', 'link', 'textbox', 'combobox', 'slider', 'switch', 'checkbox', 'radio'];",
              '',
              "test('every control has its own name', async ({ page }) => {",
              "  await page.goto(PAGE, { waitUntil: 'networkidle' });",
              "  const block = page.locator('[data-block-preview]').first();",
              "  await block.getByRole('button').first().waitFor();",
              '  const tree = await block.ariaSnapshot();',
              "  const controls = [...tree.matchAll(/^\\s*- '?([a-z]+)(?: \"(.*?)\")?/gm)]",
              '    .filter((m) => CONTROLS.includes(m[1]))',
              "    .map((m) => m[1] + ': ' + (m[2] ?? 'NO NAME'));",
              "  console.log(controls.join('\\n'));",
              "  expect(controls.filter((c) => c.endsWith('NO NAME'))).toEqual([]);",
              '  expect(controls.filter((c, i) => controls.indexOf(c) !== i)).toEqual([]);',
              '});',
            ].join('\n'),
          },
          {
            lang: 'bash',
            caption: 'Run it while your dev server is running',
            content: 'E2E_REUSE_SERVER=1 pnpm --filter ui exec playwright test e2e/a11y/names.spec.ts',
          },
        ],
        note: 'Run scripts only against your own local server, never against localmode.ai.',
        checklist: [
          'Contrast table for both modes, with the focus ring and an error message',
          'Script extended to list the names again after a result appears',
        ],
      },
      {
        title: 'Report what you found',
        body:
          'Open one issue per problem in your fork. Say who is affected and how badly: can they not finish, finish with difficulty, or only get annoyed? Find the source file. Is the cause in the block, or in a primitive that other blocks use too?',
        note: 'GitHub turns issues off in a new fork. Turn them on in the settings of your fork, under General > Features.',
        checklist: [
          'Each issue has steps, expected and actual result, and proof',
          'Each issue names the source file and the WCAG rule, or says that no rule fits',
          'Two things that work well are listed',
        ],
      },
      {
        title: 'Fix one problem, test first',
        body:
          'Choose the fix that helps the most people. Write a Playwright test that shows the problem and commit it while it fails. Then fix the cause where it starts. If a primitive is wrong, fix the primitive, not one block.\n\nThis project does not use `data-testid`. Give the control a role and a name instead. If you found no real problem, improve something and treat it the same way.',
        extras: [
          {
            title: 'Hint: test without a model download',
            body:
              'The docs page of a component shows a small live demo, for example `/docs/local-first/model-downloader` on your local copy. The demo only pretends to download. It is a quick place to test a primitive.\n\nIf a change does not show up, stop the server, delete `apps/ui/.next` and start again.',
          },
        ],
        note: 'Open the pull request **inside your fork**. GitHub suggests `LocalMode-AI/LocalMode` as the base repository. Change it to your fork.',
        checklist: ['Failing test committed alone', 'Fix committed; the test passes', 'Pull request reviewed by your partner'],
      },
    ],
    deliverables: [
      { title: 'Test notes', detail: 'Your steps, the screen reader words, the contrast table and the script output.', evidence: 'writeup' },
      { title: 'Keyboard video', detail: 'The whole task without a mouse.', evidence: 'video' },
      { title: 'Issues and fix', detail: 'The issues in your fork, and the pull request with the failing test, the fix and the review.', evidence: 'repo' },
      { title: 'Defense', detail: '5 to 8 minutes. Both partners answer.', evidence: 'oral' },
    ],
    defense: [
      'Show your worst problem live, using only the keyboard.',
      'Show the test failing before the fix. What made it pass?',
      'Was the cause in a primitive or in the block? Which other blocks does your fix change?',
      'Which of your problems would an automatic checker miss, and why?',
    ],
    rubric: [
      { criterion: 'Keyboard and screen reader', points: 30, excellent: 'The whole task tested both ways, with download, stopping and failure, on video and in notes.' },
      { criterion: 'Contrast and names', points: 20, excellent: 'Measured in both modes against the right limits; script run before and after a result.' },
      { criterion: 'Issues', points: 20, excellent: 'A developer could repeat each one and knows which file to open.' },
      { criterion: 'Fix', points: 20, excellent: 'The test failed first, and the fix is where the problem starts.' },
      { criterion: 'Defense', points: 10, excellent: 'Both partners show and explain the problems.' },
    ],
    aiUse:
      'An AI assistant may explain WCAG, ARIA and Playwright, and help you debug your script. You must do the testing yourselves and show your findings live.',
    evidenceNote:
      'Your grade comes from your video, what your screen reader said, your measurements, and a commit history where the test fails first. General accessibility advice earns nothing here.',
    stretch: ['Run the [axe checker](https://www.npmjs.com/package/@axe-core/playwright) on the same block, also while the model loads. What did it find that you missed, and what did you find that it missed?'],
  },
  {
    slug: 'monorepo-conventions-quiz',
    track: 'project-studio',
    kind: 'quiz',
    level: 'intermediate',
    title: 'Practice quiz: the rules for changing this codebase',
    summary: 'Check that you know what a change to LocalMode must look like before a reviewer accepts it.',
    hours: [1, 1],
    team: 'individual',
    objectives: [
      'Decide where a change belongs and what it may depend on.',
      'Spot code that breaks a project rule.',
      'Choose the right check for a change.',
    ],
    prerequisites: ['[Onboarding homework](/hw/monorepo-onboarding-trace).', 'Read `CONTRIBUTING.md` and `apps/ui/README.md`.'],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks/text-insights/sentiment-analyzer', '/blocks/agents/research-agent'],
      components: [],
      repoPaths: ['CONTRIBUTING.md', 'apps/ui/README.md', 'vitest.config.ts', 'eslint.config.mjs', 'packages/core/tests/agents/define-tool.test-d.ts', 'packages/transformers/package.json'],
    },
    scenario:
      'These are the rules a reviewer checks first. Before you start, read `CONTRIBUTING.md` and `apps/ui/README.md`. Both are linked under Source files.\n\nTwo questions are about live blocks. Try each block before you answer. Every answer comes with a short explanation.',
    terms: [
      { term: 'Primitive', meaning: 'A small UI component that people copy into their own app. It knows nothing about LocalMode.' },
      { term: 'Block', meaning: 'A complete small app that connects primitives to a real model.' },
      { term: 'Provider', meaning: 'A package that runs models, such as `@localmode/transformers`.' },
      { term: 'Changeset', meaning: 'A small file that describes a change, so the release tool can write the changelog.' },
    ],
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'This quiz is for you. Use it to find gaps, then read the source files. Asking an AI for the answers teaches you nothing.',
    evidenceNote: 'Answers appear in your browser on purpose. Your instructor may give a separate graded version.',
    questions: [
      {
        id: 'q1-carve-out',
        prompt: 'Which UI items may depend on `@localmode/*` packages?',
        choices: [
          'Primitives in the `local-first` family',
          'Items under `ui/blocks/`, and nothing else',
          'Primitives whose docs recommend a LocalMode hook',
          'Any item, as long as it lists them as dependencies',
        ],
        answer: 1,
        explanation:
          'Blocks connect the UI to real models, so they need the packages. Primitives must work in any React app, even one without LocalMode. Their docs may recommend a hook, but the code must not import it.',
      },
      {
        id: 'q2-type-import',
        prompt: 'A reviewer rejects this new primitive. Why?',
        code: {
          lang: 'tsx',
          caption: 'registry/localmode/results/sentiment-pill/sentiment-pill.tsx',
          content:
            "import type { ClassifyResult } from '@localmode/core';\nimport { cn } from '@/lib/utils';\n\nexport interface SentimentPillProps {\n  result: ClassifyResult;\n  className?: string;\n}",
        },
        choices: [
          'It does not compile in an app without `@localmode/core`',
          'It must also list `@localmode/core` as a dependency',
          'It needs a normal import, because type imports are removed at build time',
          'It shows a model result, so it belongs in the `local-first` folder',
        ],
        answer: 0,
        explanation:
          'A type import disappears from the JavaScript, but TypeScript still has to find the package. A primitive must compile without any LocalMode package. The fix is to write the shape in the file itself: `{ label: string; score: number }`.',
      },
      {
        id: 'q3-changesets',
        prompt: 'Which changes need a changeset? Select all that apply.',
        choices: [
          'A new block in `apps/ui`',
          'A bug fix in `packages/wllama/src/`',
          'A corrected example in `apps/docs`',
          'A new function in `packages/core/src/`',
          'A new test in `packages/core/tests/`',
        ],
        answer: [1, 3],
        explanation:
          'A changeset is needed when a published package changes. The bug fix is a patch and the new function is a minor release. The apps are not published to npm, and tests and docs do not change what users install.',
      },
      {
        id: 'q4-test-types',
        prompt: 'You changed the generic types of `defineTool()` in core, and `pnpm test` is green. Which command runs the tests that check type inference?',
        choices: ['`pnpm lint`', '`pnpm typecheck`', '`pnpm test:types`', '`pnpm --filter ui test:unit`'],
        answer: 2,
        explanation:
          'Tests about types live in `*.test-d.ts` files. `pnpm test` runs only `*.test.ts` and `*.spec.ts`, so it never opens them. `pnpm typecheck` checks the source files, not these tests. `pnpm test:types` compiles them with TypeScript.',
      },
      {
        id: 'q5-gating',
        prompt: 'Why will a reviewer reject this block code?',
        code: {
          lang: 'tsx',
          content:
            "const load = useModelLoad<ClassificationModel>({\n  key: 'my-block:distilbert',\n  create: (onProgress) => transformers.classifier(MODEL_ID, { onProgress }),\n  warmup: (model) => classify({ model, text: 'ready' }),\n});\n\nuseEffect(() => {\n  void load.load(); // get the model ready early\n}, []);",
        },
        choices: [
          '`create` builds a new model every time the component renders',
          '`warmup` may not run the model before the load has finished',
          'A block may not call `useModelLoad`, only a primitive may',
          'It downloads the model as soon as the page opens, before any click',
        ],
        answer: 3,
        explanation:
          'Block pages show the live block at once, so this effect starts a large download for every visitor. A model may load only after a click. `create` runs once per key, and `warmup` is what makes the files load. The linter also warns about the empty array, but adding `load` to it would not stop the download.',
      },
      {
        id: 'q6-selectors',
        prompt: 'Which selectors may a Playwright test for a block use? Select all that apply.',
        choices: [
          "`page.getByRole('button', { name: 'Analyze' })`",
          "`page.locator('[data-testid=\"analyze\"]')`",
          "`page.locator('.bg-primary').first()`",
          "`page.getByLabel('Texts to analyze, one per line')`",
        ],
        answer: [0, 3],
        explanation:
          'Tests find controls by role, label or text, the same way a screen reader does. If the test cannot find a button, some users cannot either. Blocks contain no `data-testid`, and a CSS class can change with any redesign.',
      },
      {
        id: 'q7-single-file',
        prompt: 'A new block imports `./model-catalog` from a file next to it. Why will a reviewer object?',
        choices: [
          'The file must be listed in `registryDependencies` first',
          'Relative imports do not work in a Next.js app',
          'Model lists must live in `@localmode/core`, where every block can use them',
          'People who copy the block would not get that file',
        ],
        answer: 3,
        explanation:
          'People copy a block from the Code tab or install it with a command. A block ships as one file, so a neighboring file would be missing. Put the list inside the block. `registryDependencies` names other registry items, not loose files.',
      },
      {
        id: 'q8-flat-install',
        prompt: "A primitive uses `import { Bars } from '../bars/bars'`. It works in this repository. What happens in a user's app after installing it?",
        choices: [
          'It works, because the install command rewrites the path',
          'It breaks, because both files land in the same flat folder',
          'It works, if `bars` is listed in `registryDependencies`',
          'It breaks, because a primitive may not import another primitive',
        ],
        answer: 1,
        explanation:
          'The install command puts every component directly in `src/components/`, so `../bars/bars` does not exist there. A registry dependency installs the other file, but does not change the path. Import `@/components/bars` instead. In this repository, `tsconfig.json` maps that name to the real file.',
      },
      {
        id: 'q9-integrity',
        prompt: 'A test is red. Which ways to make it green are forbidden here? Select all that apply.',
        choices: [
          'Mark it `it.skip` and open an issue for it',
          'Fix the code and leave the test as it is',
          'Widen the accepted range until the current result fits',
          'Mock the network in a unit test of a text parser',
          'Replace the real model with a mock in the browser test of a block',
        ],
        answer: [0, 2, 4],
        explanation:
          'Skipping the test and widening the range both hide the problem. A browser test of a block exists to prove that the real model works, so a mock removes its point. Mocking something the test does not claim to check, such as the network around a parser, is fine.',
      },
      {
        id: 'q10-peer',
        prompt: 'In `@localmode/transformers`, why is `@localmode/core` a peer dependency and Transformers.js a normal one?',
        choices: [
          'Because all providers in an app must be able to share one copy of core',
          'Because core is only needed to build the package, not to run it',
          'Because core has no dependencies, so it cannot be a normal one',
          'Because a normal dependency on core would be a circular import',
        ],
        answer: 0,
        explanation:
          'With two copies of core, an error from one copy would not match the error class of the other, and a global setting made in one would be missing in the other. With a peer dependency the app installs core once. Transformers.js is installed for you, because only this provider uses it.',
      },
      {
        id: 'q11-lint-scope',
        prompt: 'Your new block in `apps/ui` calls a React hook inside an `if`. `pnpm lint` at the root is green. Why?',
        choices: [
          'That rule only gives a warning, and warnings keep the command green',
          'The root command does not check files in `apps/`',
          'The command skips files that are not committed',
          'Hook mistakes are type errors, so only `pnpm typecheck` finds them',
        ],
        answer: 1,
        explanation:
          'The root `eslint.config.mjs` ignores `apps/`. The app has its own rules, and there this mistake is an error: run `pnpm --filter ui lint`. For types, run `pnpm --filter ui types:check`.',
      },
      {
        id: 'q12-observed-gating',
        prompt:
          'You open the [Sentiment Analyzer](/blocks/text-insights/sentiment-analyzer) for the first time with the Network panel open. You press **Load samples**, wait, then press **Analyze**. When does the model start to download?',
        choices: ['When the page opens', 'When you press **Load samples**', 'When you press **Analyze**', 'When the text box is no longer empty'],
        answer: 2,
        explanation:
          'The page creates a model object when it opens, but that object is empty. The model files are fetched on first use, which is the click on **Analyze**. **Load samples** only fills in the text box.',
      },
      {
        id: 'q13-webgpu-gate',
        prompt: 'You open the [Research Agent](/blocks/agents/research-agent) in a browser without WebGPU. What does it do? (If your browser has WebGPU, find the answer in the **Code** tab.)',
        choices: [
          'It says WebGPU is required and downloads no model',
          'It runs a smaller model on the processor',
          'It downloads the model, then shows an error message',
          'It runs the same model with WebAssembly, only slower',
        ],
        answer: 0,
        explanation:
          'This block uses WebLLM, which cannot run without WebGPU. The block checks first and says so, instead of letting you download a large model that will not run.',
      },
    ],
  },
  {
    slug: 'ship-a-composed-block',
    track: 'project-studio',
    kind: 'project',
    level: 'advanced',
    title: 'Build and ship a new block',
    summary:
      'As a team, add a small AI app to the block gallery in your fork. It runs a real model in the browser, passes a real test, and installs in another app.',
    hours: [30, 40],
    team: 'teams',
    fork: true,
    objectives: [
      'Turn an approved design into working software through small, reviewed changes.',
      'Build a UI around a slow, large download that a user can start, watch and stop.',
      'Write a browser test that runs a real model.',
      'Measure how your app behaves on different devices.',
    ],
    prerequisites: [
      'An approved proposal for a block ([feature proposal homework](/hw/feature-rfc-design-review)).',
      'React, TypeScript, git with pull requests, and a [working local copy](/hw/monorepo-onboarding-trace).',
      'A team of 2 or 3, and two different devices.',
      'Recommended: [the accessibility lab](/hw/block-accessibility-audit).',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react', '@localmode/transformers'],
      blocks: ['/blocks', '/blocks/text-insights/sentiment-analyzer'],
      components: ['ui/local-first/model-loading-panel', 'ui/results/error-alert', 'ui/media-vision/media-dropzone'],
      repoPaths: [
        'apps/ui/README.md',
        'apps/ui/registry.json',
        'apps/ui/src/app/blocks/category-map.ts',
        'apps/ui/src/app/blocks/blocks-catalog.ts',
        'apps/ui/src/app/blocks/text-insights/sentiment-analyzer/sentiment-analyzer.tsx',
        'apps/ui/e2e/blocks/text-insights.spec.ts',
      ],
    },
    scenario:
      'Most people meet LocalMode through the [block gallery](/blocks). Each block is a small app that runs a real model on the visitor\'s own device.\n\nYour team adds the next one, in your own fork. It must be good enough to stand next to the others: honest about its download, easy to stop, and tested with the real model.',
    terms: [
      { term: 'Primitive', meaning: 'A ready-made UI component from this project, such as a file dropzone or a progress panel.' },
      { term: 'Registry', meaning: 'The list in `registry.json` that lets other people install your block with one command.' },
      { term: 'Cold run', meaning: 'The first use, when the model still has to download.' },
      { term: 'Warm run', meaning: 'A later use, when the model is already in the browser cache.' },
    ],
    tasks: [
      {
        title: 'Set up the team and the fork',
        body:
          'Choose one proposal and make one public fork for the team. Split the work into issues that one person can finish in a few days.\n\nProtect the `main` branch, so every change needs a pull request and a review from another member. Open pull requests **inside your fork**: GitHub suggests `LocalMode-AI/LocalMode` as the base repository, so change it each time.',
        extras: [
          {
            title: 'Hint: where the GitHub settings are',
            body:
              'All of this is in the Settings of your fork.\n\n- **Issues** are off in a new fork. Turn them on under General, Features.\n- **Teammates**: add them under Collaborators, or their approval does not count.\n- **Protection**: under Branches, add a rule for `main` that requires a pull request and one approval.',
          },
          {
            title: 'Ideas that no block shows yet',
            body:
              '- **Depth map** of a photo: `estimateDepth()` with `transformers.depthEstimator()`.\n- **Sound search**, "does this clip contain a dog?": `classifyAudioZeroShot()` with `transformers.zeroShotAudioClassifier()`. Decode the clip to 48 kHz samples (`Float32Array`) first.\n- **Image classifier**: `classifyImage()` with `transformers.imageClassifier()`.\n- **Pipeline builder**: `usePipeline()` and its ready-made steps.',
          },
        ],
        checklist: ['Issues written, each with a "done when"', '`main` protected; reviews required'],
      },
      {
        title: 'Make one path work from start to end',
        body:
          'Get one real result on the screen before you polish anything. Start from `sentiment-analyzer.tsx`, a short example of loading, progress and errors. It does not do everything your block needs, so test yours against the list below.\n\nThen let another team try your block. Answer each problem they report.',
        extras: [
          {
            title: 'The rules every block follows',
            body:
              '- Everything you write is in one file. Import UI parts as `@/components/<item>`.\n- Nothing downloads until the user clicks.\n- Every control has a role and a name. Do not add `data-testid`.\n- The comment at the top has at most three lines.\n\nThe full recipe is "How to add a block" in `apps/ui/README.md`.',
          },
          {
            title: 'Hint: loading, stopping and failing',
            body:
              '`useModelLoad` creates the model and tracks the download. It can warm up language and embedding models by itself. For any other model, pass your own `warmup` function that runs one tiny request, as `sentiment-analyzer.tsx` does.\n\nRead the comment above `load` in `packages/react/src/utilities/use-model-load.ts`. A download cannot be cancelled. Decide what Stop does then, and tell the user the truth on the screen.\n\nTo test a failed download, block `huggingface.co` in the DevTools Network panel (right-click a request to it), then unblock it and press Retry.',
          },
        ],
        checklist: [
          'Download starts only after a click, with progress',
          'Real result shown',
          'Stop works during the download',
          'After a failed download, Retry works without reloading the page',
        ],
      },
      {
        title: 'Add it to the gallery and the registry',
        body:
          'Add the page files, then add your block to `category-map.ts`, `blocks-catalog.ts` and `registry.json`. Copy an existing entry and change it. The build also updates `block-source.generated.ts`; commit it.\n\nThen be your own first user: install the block in a new, separate app, show it on the page and run the model there. The build of your fork does not notice a missing dependency. This does.',
        code: [
          {
            lang: 'bash',
            caption: 'In a new app, outside the repository, while your dev server runs. The app uses port 3001 when 3000 is busy',
            content:
              'npx create-next-app@latest try-block --ts --tailwind --app --src-dir --yes\ncd try-block\nnpx shadcn@latest init -d\nnpx shadcn@latest add http://localhost:3000/r/ui/blocks/<category>/<block>.json --overwrite\nnpm run dev',
          },
        ],
        checklist: [
          'Block appears in your local gallery and on its category page',
          '`pnpm --filter ui build` and `pnpm --filter ui test:unit` are green',
          'Real result in the separate app; `npm run build` is green there',
        ],
      },
      {
        title: 'Prove it with a real test',
        body:
          'Write a Playwright test that uses the block like a person would, with the real model. Give it input you made yourselves: your own photo, recording or text. Check that the answer is right, not only that something appeared. `text-insights.spec.ts` shows how to collect requests and console errors.\n\nThen break your block on purpose, once, and see the test fail.',
        code: [
          {
            lang: 'bash',
            caption: 'Terminal 1: install the test browser once, then start your server',
            content: 'pnpm --filter ui exec playwright install chromium\npnpm --filter ui dev',
          },
          {
            lang: 'bash',
            caption: 'Terminal 2: run your test against that server',
            content: 'E2E_REUSE_SERVER=1 pnpm --filter ui exec playwright test e2e/blocks/<name>.spec.ts',
          },
        ],
        note: "Playwright's default browser has no WebGPU. If your block needs WebGPU, test the \"WebGPU required\" message there, and record the real run in Chrome.",
        extras: [
          {
            title: 'Hint: when a console error is not your fault',
            body:
              'Transformers.js may ask Hugging Face for an optional file that your model does not have. The browser logs a 404, and loading goes on.\n\nAllow exactly that file, with a comment that says why. Every other error must still fail the test.',
          },
          {
            title: 'Hint: cutting the network in a test',
            body:
              '`page.route()` can block Hugging Face to test Retry. A production build has a service worker, and Playwright does not see its requests. Add `test.use({ serviceWorkers: \'block\' })` so that the test works on both servers.',
          },
        ],
        checklist: [
          'Zero model requests before the click',
          'A specific, correct answer after it',
          'Stop is tested',
          'Any console error fails the test, except explained ones',
          'A saved report of the test failing on a broken block',
        ],
      },
      {
        title: 'Measure it and make it usable',
        body:
          'On two different devices, measure the time from the click to the first result: three cold runs and five warm runs. Leave out the time you need to choose a file. Compare the size your block shows with the bytes that really arrive.\n\nThen use the block with only a keyboard, and with a screen reader. Fix what blocks people.',
        extras: [
          {
            title: 'Hint: the second device',
            body:
              'Do not open `http://<address of your laptop>:3000` on it. Browsers treat that page as not secure and switch off the model cache and WebGPU. Use one of these:\n\n- Clone your fork there and use `localhost`.\n- Put your fork or your separate app on a host with `https`.\n- For an Android phone, use port forwarding in `chrome://inspect`.',
          },
          {
            title: 'Hint: how to measure',
            body:
              '- **Cold**: in DevTools, Application, Storage, press "Clear site data" and reload.\n- **Warm**: only reload.\n- **Time**: log `performance.now()` at the click and when the result appears, or let Playwright do it.\n- **Bytes**: Network panel, sum of the size column for every host that is not yours. The model is not the only download.',
          },
        ],
        checklist: ['Median and range for both devices', 'Shown size compared with real size', 'Keyboard run recorded on video'],
      },
    ],
    deliverables: [
      { title: 'Fork', detail: 'The block, its test, the issues and the reviewed pull requests of every member. Also a link to the repository of the separate app.', evidence: 'repo' },
      { title: 'Measurements', detail: 'Raw times, medians, spread, device names and the size comparison.', evidence: 'measurement' },
      { title: 'Test report and keyboard video', detail: 'The folder `apps/ui/e2e-artifacts/html-report/`, zipped after a green run and after a red run, because each run replaces it. Also the video.', evidence: 'capture' },
      { title: 'Live demo', detail: '10 minutes with an empty cache, on a device you did not develop on. Then questions to everyone.', evidence: 'oral' },
    ],
    defense: [
      'Show that nothing downloads before the click. Which line of your code makes that true?',
      'What happens on the screen and on the network if the user presses Stop during the download? And during the calculation?',
      'Change an expected value in your test. Does it fail, and does the message help?',
      'Explain a pull request that another member wrote. What did the review change?',
    ],
    rubric: [
      { criterion: 'Teamwork', points: 20, excellent: 'Small pull requests from everyone, spread over the weeks, with reviews that changed the code.' },
      { criterion: 'The block', points: 30, excellent: 'Works in the gallery and in a separate app, follows the block rules, and handles download, Stop and errors well.' },
      { criterion: 'Real test', points: 20, excellent: 'Real model, your own input, a specific correct answer, and proof that the test can fail.' },
      { criterion: 'Measurements and access', points: 15, excellent: 'Two devices with honest spread; the block is usable with keyboard and screen reader.' },
      { criterion: 'Demo and defense', points: 15, excellent: 'Works live from an empty cache; every member can explain any part.' },
    ],
    aiUse:
      'AI coding assistants are allowed. Say in your fork what you used them for. Design choices, test inputs, measurements and reviews must be yours, and each member must be able to explain any line.',
    evidenceNote:
      'We look at weeks of reviewed work, a test on your own input, measurements from named devices, and a live demo with an empty cache.',
    milestones: [
      { title: 'Plan', when: 'Week 2', detail: 'Proposal approved, issues written, fork ready.' },
      { title: 'First working path', when: 'Week 4', detail: 'One real result, with progress and Stop. Another team has tried it.' },
      { title: 'Complete', when: 'Week 6', detail: 'In the gallery, installed in a separate app, with the real test green.' },
      { title: 'Demo', when: 'Week 8', detail: 'Measured on two devices, usable by keyboard, shown live.' },
    ],
    stretch: [
      'Make the install check automatic: add your block to `SPLIT_BLOCK_LANES` in `apps/ui/consumer-tests/blocks-test.mjs` and run `pnpm --filter ui test:blocks`.',
      'Show that the block still works offline: first without a reload, then after one. The second needs the production build.',
      'Offer it to the project as a pull request, following `CONTRIBUTING.md`.',
    ],
  },
  {
    slug: 'fill-a-provider-gap',
    track: 'project-studio',
    kind: 'project',
    level: 'advanced',
    title: 'Give LocalMode a capability it does not have yet',
    summary:
      'LocalMode describes some AI tasks that it cannot do yet. Pick one, make it work with a real model, and find out how good it is on data you labeled yourselves.',
    hours: [35, 40],
    team: 'pairs',
    fork: true,
    objectives: [
      'Implement an interface that somebody else designed.',
      'Wrap a machine learning library so that it loads once, reports progress and can be stopped.',
      'Test at two levels: fast tests with a fake model, and slow tests with the real one.',
      'Measure quality on your own labeled data and explain the failures.',
    ],
    prerequisites: [
      'An approved proposal for this capability ([feature proposal homework](/hw/feature-rfc-design-review)).',
      'A working local copy ([onboarding homework](/hw/monorepo-onboarding-trace)).',
      'Strong TypeScript.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/transformers'],
      blocks: ['/blocks/vision/object-detector', '/blocks/knowledge/document-qa'],
      components: ['ui/media-vision/bounding-box-overlay'],
      repoPaths: [
        'packages/core/src/vision/types.ts',
        'packages/core/src/vision/detect-objects.ts',
        'packages/core/src/document/ask-table.ts',
        'packages/transformers/src/implementations/object-detector.ts',
        'packages/transformers/src/implementations/document-qa.ts',
        'packages/transformers/vitest.integration.config.ts',
      ],
    },
    scenario:
      'The core package says what a task looks like. Provider packages do the work. Two tasks have no working provider. Choose one:\n\n- **A. Find objects by description.** Give it a photo and "red mug", and get a box around the red mug. Core has the interface and nothing else.\n- **B. Questions about a table.** "Which product sold most?" The function `askTable()` exists, but the provider method behind it, `doAskTable()`, is a placeholder, and `transformers.tableQA()` is missing.\n\nWork in your own fork, and open your pull requests inside it.',
    terms: [
      { term: 'Interface', meaning: 'A TypeScript type that lists what a model object must offer. It contains no code.' },
      { term: 'Provider', meaning: 'The package that does the work, here `@localmode/transformers`.' },
      { term: 'Mock', meaning: 'A fake model that answers at once, used in fast tests.' },
      { term: 'IoU', meaning: 'Intersection over union: how much two boxes overlap, from 0 (not at all) to 1 (the same box).' },
      { term: 'Changeset', meaning: 'A small file that describes a change for the release notes.' },
    ],
    tasks: [
      {
        title: 'Fix the behavior with fast tests',
        body:
          'Decide what the function does before any real model is involved.\n\n**A:** write `detectObjectsZeroShot()` and a mock model. Follow `detectObjects()` closely. **B:** the function and a mock exist, so decide what your provider must return: the answer, the cells it used, and the calculation (count, sum, average).\n\nWrite the tests first. Commit some while they fail for a real reason: "is not a function" shows only that the code is missing.',
        checklist: [
          'Normal result tested',
          'Bad input gives an error that says how to fix it',
          'Stopping is tested: before the start and while the model works',
          'A failing test, with its reason, comes before its code in the history',
        ],
        extras: [
          {
            title: 'What a function in core must do',
            body:
              '- Take one options object.\n- Accept an `abortSignal`, check it before the work and before each retry, and pass it to the model.\n- Return the result together with `usage` and `response`.\n- Explain itself in a comment above the function, with an example.\n\n`packages/core` may not use any other package. The other rules are under "Architecture rules" in `CONTRIBUTING.md`.',
          },
          {
            title: 'Where the parts go in core',
            body:
              '- Function: `packages/core/src/vision/` or `document/`.\n- Mock: `packages/core/src/testing/index.ts`, next to the others.\n- Exports: the `index.ts` of that folder, and `packages/core/src/index.ts`. Without the second, no other package sees your function.',
          },
        ],
      },
      {
        title: 'Make the provider do the work',
        body:
          'Before you write the provider, run the model alone in a script and in a browser page, and look at the output. A model that works in Node may fail in a browser. Save one real output for your tests.\n\n**A:** use the `zero-shot-object-detection` pipeline of Transformers.js, for example with `onnx-community/owlvit-base-patch32-ONNX` in 8-bit (160 MB). Boxes are in pixels. **B:** use a language model that LocalMode can already run, or a design of your own.',
        checklist: [
          'The library loads only on first use',
          'Two calls at once cause one download',
          'After a failed download, the next call tries again',
          'Progress is reported, and Stop is checked between steps',
          'Conversion to the core types tested with your saved output',
        ],
        extras: [
          {
            title: 'Hint: where to start',
            body:
              '`object-detector.ts` and `document-qa.ts` show the shape of a provider class. They do not do everything in your checklist, so let your tests decide what you keep.\n\nThen make your class available: add it to `implementations/index.ts`, `provider.ts` and `types.ts` in `packages/transformers/src/`.',
          },
          {
            title: 'Hint: my change has no effect',
            body:
              'Packages and apps use the **built** version of other packages. After each change in core, run `pnpm --filter @localmode/core build`. Before you try the feature in a browser, build `@localmode/transformers` too.',
          },
        ],
      },
      {
        title: 'Test with the real model',
        body:
          'Write tests that download the model and check real answers on photos you took, or tables you made. For photos, count an object as found when IoU is at least 0.5.\n\n`pnpm test` must never download a model. Give these tests their own config file and script, as `vitest.integration.config.ts` and `test:validate` do, and a file name that does not end in `.test.ts`. If the model cannot run in Node, use Playwright and say so.',
        note: 'Do not publish photos of people who did not agree. Make each photo smaller than 1 MB.',
        checklist: [
          'Your own photos or tables in the repository',
          'The tests fail when you break the conversion on purpose',
          '`pnpm test` still downloads nothing',
        ],
      },
      {
        title: 'Find out how good it is',
        body:
          'Build a test set: 25 photos with boxes, or 40 table questions with lookups, counts and sums. Finish the labels before you run the model on them. Label 10 items separately and compare. Where you disagree, fix your rules.\n\nThen make a small page in `apps/ui/src/app/` that runs your feature after a click. Measure in a real browser. Press Stop while the model calculates, and write down what happens and when.',
        checklist: [
          'Agreement between the two of you reported',
          'A: precision and recall at three thresholds. B: correct answers per question type',
          'Five failures explained: model, code or label?',
          'First load with its size; cached load and speed as a median of five runs',
          'What Stop did during a calculation, with times',
        ],
        extras: [
          {
            title: 'How to count for photos',
            body:
              'Also ask for one thing per photo that is **not** in it.\n\nGo through the boxes from the highest score down. A box is correct when it has the right description, IoU of at least 0.5, and an object that no earlier box took. Every other box is wrong, also a second box on the same object.\n\n- **Precision** = correct boxes / all boxes.\n- **Recall** = correct boxes / all labeled objects.\n\nFor agreement, count two labels as equal when the description matches and IoU is at least 0.5.',
          },
          {
            title: 'Hint: model, code or label?',
            body:
              'Run the same photo or question with the library alone, without your code. If the raw output is already wrong, your conversion is not the cause. Then look at your label again: would the other person have drawn it the same way?\n\nSave the raw output of all items once, at a very low threshold. You can then try thresholds without running the model again.',
          },
        ],
      },
      {
        title: 'Make it ready for others',
        body:
          'Describe the function on the core page in `apps/docs/content/docs/core/`, and the recommended models on the matching page in `transformers/`. Link the two instead of repeating text, and correct anything there that is not true. Add a changeset. Then write a report of three to four pages: the design, what you changed since the proposal, the results and the limits.',
        checklist: [
          'Both documentation pages updated',
          'Changeset added with `pnpm changeset` (Space selects, Enter continues)',
          '`pnpm lint`, `test`, `test:types`, `typecheck`, `build` and `check:peers` are green',
        ],
      },
    ],
    deliverables: [
      { title: 'Fork', detail: 'Code, tests, demo page, documentation, changeset, and pull requests that you reviewed for each other.', evidence: 'repo' },
      { title: 'Test set and results', detail: 'Photos or tables, both sets of labels, and the script that computes the scores.', evidence: 'measurement' },
      { title: 'Report', detail: 'Three to four pages.', evidence: 'writeup' },
      { title: 'Demo and defense', detail: '10 minutes. Both partners answer.', evidence: 'oral' },
    ],
    defense: [
      'Show a test that failed first, and the change that made it pass.',
      'Someone presses Stop while the model is calculating. What stops, and what keeps running?',
      'Show one failure from your test set. Is it the model, your code or your label? How do you know?',
      'Explain a part that your partner wrote.',
    ],
    rubric: [
      { criterion: 'Behavior and fast tests', points: 20, excellent: 'Looks like the functions around it; tests came first and cover errors and stopping.' },
      { criterion: 'Provider', points: 25, excellent: 'One shared download, a new try after a failure, progress, stopping, and exact conversion to the core types.' },
      { criterion: 'Real-model tests', points: 15, excellent: 'Real answers checked on your own data, outside `pnpm test`.' },
      { criterion: 'Quality measurement', points: 25, excellent: 'Your own labels with agreement, the scores asked for, and five failures explained with proof.' },
      { criterion: 'Documentation, report and defense', points: 15, excellent: 'Others could use it; the report is honest; both partners can explain everything.' },
    ],
    aiUse:
      'AI coding assistants are allowed. Say in the report what you used them for. The photos, tables, labels, results and decisions must be yours, and both of you must be able to explain every line.',
    evidenceNote:
      'You took the photos or made the tables, you both labeled them, and your results must follow from them. The defense asks each of you about the other\'s code.',
    milestones: [
      { title: 'Behavior fixed', when: 'Week 2', detail: 'Proposal approved; fast tests written and green.' },
      { title: 'Real result', when: 'Week 4', detail: 'The provider works, and the real-model tests pass on your own data.' },
      { title: 'Measured', when: 'Week 6', detail: 'Test set, scores and failures done.' },
      { title: 'Released', when: 'Week 8', detail: 'Documentation, changeset, report and demo.' },
    ],
    stretch: [
      'Add a React hook for it, modeled on `packages/react/src/hooks/use-detect-objects.ts`.',
      'Compare two models, or WebGPU with WASM, on your test set.',
      'Offer it to the project as a pull request, following `CONTRIBUTING.md`.',
    ],
  },
  {
    slug: 'bench-empirical-study',
    track: 'project-studio',
    kind: 'project',
    level: 'advanced',
    title: 'Answer one question about AI speed with a proper experiment',
    summary:
      'Ask one question about how fast AI runs in your browser. Plan the experiment before you see the data, collect repeated runs, and write a report that others can check.',
    hours: [25, 35],
    team: 'pairs',
    objectives: [
      'Turn a vague claim into a question that data can answer.',
      'Write down the plan before you collect the data.',
      'Collect measurements under controlled conditions.',
      'Analyze repeated runs correctly, and say what could be wrong.',
    ],
    prerequisites: [
      'Basic statistics: median, spread, confidence interval.',
      'Python, R or TypeScript for the analysis.',
      'A computer with a recent version of Chrome or Edge.',
      'Git and Node 22.13 or later, for the analysis tool.',
    ],
    uses: {
      packages: ['@localmode/bench'],
      blocks: [],
      components: [],
      repoPaths: [
        'packages/bench/README.md',
        'packages/bench/NOTES.md',
        'packages/bench/scripts/analyze.ts',
        'packages/bench/src/protocol.ts',
      ],
    },
    scenario:
      '"The graphics card makes it ten times faster." "On battery, local AI is useless." People repeat claims like these without data.\n\n[LocalMode Bench](/bench) measures several AI runtimes in your own browser and lets you export the raw data. You will use it to answer one question on your own computer, so well that someone else could check every step.',
    terms: [
      { term: 'Runtime', meaning: 'The software that runs the model, for example WebLLM or llama.cpp.' },
      { term: 'Lane', meaning: 'One runtime with one setup. `wllama` is llama.cpp on the processor, `wllama-webgpu` on the graphics card.' },
      { term: 'Token', meaning: 'A short piece of text, often a word or part of a word. A model writes one token at a time.' },
      {
        term: 'Decode rate',
        meaning: 'How fast text appears after the first piece. Columns `tokensPerSecApprox` (tokens) and `decodeCharsPerSec` (characters).',
      },
      { term: 'Time to first text', meaning: 'How long you wait before anything appears. Column `ttftMs`.' },
      { term: 'Pre-registration', meaning: 'A plan for the experiment and the analysis, fixed before you see the data.' },
    ],
    tasks: [
      {
        title: 'Learn how the tool measures',
        body:
          'On the [methodology page](/bench/methodology), read **Metric definitions**, **Run policy** and **Statistics**. Then open [the runner with publishing off](/bench/run?publish=off) and do one run with the **Quick** suite. It takes 5 to 10 minutes, and the models download only the first time.\n\nMake your own repository in a folder named `study`. Press **Export JSON**, put the file in `study/runs/trial`, and run the analysis tool on it.',
        code: [
          {
            lang: 'bash',
            caption: 'From the folder that contains `study`. No install needed; if npx asks to fetch tsx, say yes',
            content:
              'git clone --depth 1 https://github.com/LocalMode-AI/LocalMode.git\ncd LocalMode\nnpx tsx packages/bench/scripts/analyze.ts ../study/runs/trial ../study/analysis/trial --no-errata',
          },
        ],
        note: 'Before every run, check that **Publish results to the public leaderboard** is off. Without `publish=off` in the address it is on, and published runs are public.',
        checklist: ['You can explain each column you will use', '`validation.txt` read'],
        extras: [
          {
            title: 'Where are my numbers?',
            body:
              '- `iterations.csv` has one line per repeat: runtime, model, prompt (`workloadId`), speed, waiting time.\n- `runs.csv` has one line per run: browser, power, heat pressure, and the version of the site (`harnessCommit`).\n- The run file itself also holds the text that the model wrote.\n\n`packages/bench/NOTES.md` explains the columns, under **Metric definitions** and **CSV columns**. Times are in UTC, and `createdAt` is the end of the run.',
          },
        ],
      },
      {
        title: 'Ask one question',
        body:
          'Compare two conditions, and choose one number to judge them by. Some ideas:\n\n- How much faster is llama.cpp on the graphics card than on the processor?\n- Does running on battery change the decode rate?\n- Do later runs get slower because the computer gets hot?\n- Do Chrome and Edge differ on the same computer?\n\nWrite down who would decide something differently because of your answer.',
        checklist: ['Two conditions, one main number', 'Why that number compares the two conditions fairly'],
      },
      {
        title: 'Plan first, then commit the plan',
        body:
          'Do three trial runs per condition to see how much the numbers jump around. Under **Model lanes**, switch off what you do not study. Then a run may take only a minute or two.\n\nWrite `preregistration.md` and let a classmate review it. Commit and push it before the first real run. After that, you may not change your mind without saying so.',
        note: 'The tool always runs the lanes in the same order. If your two conditions are lanes, `/bench/run?control=order-reversed` runs them the other way around.',
        checklist: [
          'What you expect, and what result would prove you wrong',
          'How many runs, in what order, and why',
          'Which runs you will leave out, and when you stop',
          'The exact analysis',
        ],
        extras: [
          {
            title: 'What counts as one data point?',
            body:
              'One run repeats each measurement a few times. Those repeats share the same loaded model, the same browser tab and the same heat, so they are not independent. Ten runs with five repeats are ten data points, not fifty. Take the median of the repeats, and use one value per run.\n\nRuns in one series also share heat. If you study how speed changes during a series, the whole series is one data point.',
          },
          {
            title: 'How many runs, and which test?',
            body:
              'Look at the spread of your trial runs. You need enough runs to tell a difference that matters from that spread; ten per condition is a common start.\n\nIf both conditions are in the same run, subtract them run by run and report the median difference. Resample the differences 10,000 times (bootstrap) for a 95% confidence interval. The Wilcoxon signed-rank test fits paired runs, but with fewer than six pairs it can never give p < 0.05. The Mann-Whitney U test fits separate runs.',
          },
        ],
      },
      {
        title: 'Collect the data',
        body:
          'Keep everything the same except the thing you study: browser version, power, open apps, suite, lanes. Collect the runs within a few days, because the site can change. Keep the tab in front.\n\n**Runs** and **Cool-down between runs** let the tool repeat by itself. Keep a lab notebook with the time of each run and anything unusual.\n\nNever delete a run file, even if your plan leaves the run out.',
        note: 'Use **Clear caches after each run** only if you study the first download. It downloads every model again, from a free public service.',
        checklist: ['Every run file committed, also the bad ones', 'Notebook has a line for every run', 'Same browser version and `harnessCommit` in all runs, or explained'],
        extras: [
          {
            title: 'A file is missing after a series',
            body: 'In a series the page saves each file by itself. Chrome may ask once whether the site may download several files; allow it. Every run also stays in your browser, under **Saved exports** on the same page.',
          },
        ],
      },
      {
        title: 'Analyze and write the report',
        body:
          'Write one script that goes from your raw files to every number and figure. Show all data points, not only averages. Report how big the difference is and how sure you are.\n\nThen argue against yourself. What else could explain the result? Heat, other apps, run order, a browser update, one single device? The report has four to six pages.',
        checklist: ['One command rebuilds everything from the run files', 'Every change from the plan is listed', 'At least three weak points, with a guess of how much each matters'],
      },
    ],
    deliverables: [
      { title: 'Plan', detail: '`preregistration.md`, its review, and a pushed commit older than your first real run.', evidence: 'repo' },
      { title: 'Raw data', detail: 'All run files, also trial runs and runs you left out, and the notebook.', evidence: 'measurement' },
      { title: 'Analysis and report', detail: 'The script, the figures and the report, with a README that gives the one command.', evidence: 'writeup' },
      { title: 'Defense', detail: '10 minutes with your own data open.', evidence: 'oral' },
    ],
    defense: [
      'Show that your plan is older than your first real run.',
      'What did you do differently from the plan, and how could that change the result?',
      'Open one run file. Where does the time to first text come from?',
      'A classmate repeats your study on another computer. What do you expect, and how sure are you?',
    ],
    rubric: [
      { criterion: 'Question and plan', points: 30, excellent: 'One clear question with a fair number; the plan came first, was reviewed, and leaves nothing to decide later.' },
      { criterion: 'Data collection', points: 20, excellent: 'Conditions controlled, notebook complete, no missing runs.' },
      { criterion: 'Analysis', points: 25, excellent: 'One value per run, size of the difference with an interval, all points shown.' },
      { criterion: 'Report', points: 15, excellent: 'One command rebuilds every number; weak points are specific and honest.' },
      { criterion: 'Defense', points: 10, excellent: 'You answer from your own files, also the uncomfortable questions.' },
    ],
    aiUse:
      'An AI assistant may explain statistics, review your script and improve your writing. The question, the plan, the runs, the notebook and the conclusions must be yours.',
    evidenceNote:
      'Each run file records your computer, the time, every measured step and a checksum. We can run the same check on your files, and compare their dates with your plan and notebook.',
    milestones: [
      { title: 'Question', when: 'Week 1', detail: 'One run analyzed; question and trial runs done.' },
      { title: 'Plan', when: 'Week 2', detail: 'Plan reviewed and committed.' },
      { title: 'Data', when: 'Week 5', detail: 'All runs collected; notebook complete.' },
      { title: 'Report', when: 'Week 8', detail: 'Report, one-command analysis and defense.' },
    ],
    stretch: [
      'Repeat the study on a second kind of device.',
      'Does your answer hold for a larger model? Switch to the **Standard** suite and leave only the lanes you need on.',
    ],
  },
  {
    slug: 'quality-engineering-sprint',
    track: 'project-studio',
    kind: 'project',
    level: 'advanced',
    title: 'Are these tests any good? Find out, then improve them',
    summary:
      'Break the code of two modules on purpose and see whether the tests notice. Add the tests that are missing, and fix the real bugs you find on the way.',
    hours: [30, 40],
    team: 'teams',
    pinned: true,
    fork: true,
    objectives: [
      'Set up automatic checks that stop a broken change.',
      'Measure how much a test suite really protects.',
      'Write tests that fail when the code is wrong.',
      'Fix bugs the careful way: failing test first, then the fix, then a review.',
    ],
    prerequisites: [
      'A working local copy ([onboarding homework](/hw/monorepo-onboarding-trace)).',
      '[The practice quiz on project rules](/hw/monorepo-conventions-quiz).',
      'TypeScript, Vitest, and git with pull requests.',
      'A team of 3.',
    ],
    uses: {
      packages: ['@localmode/core'],
      blocks: [],
      components: [],
      repoPaths: [
        'CONTRIBUTING.md',
        'vitest.config.ts',
        'packages/core/src/query/filter.ts',
        'packages/core/src/rag/chunkers',
        'packages/core/src/import-export',
        'packages/core/src/evaluation',
      ],
    },
    scenario:
      'The packages in this repository have more than 200 test files. That sounds safe. But a test can run a line of code without checking what it does. Then the code can break, and everything stays green.\n\nFor eight weeks your team looks after a fork. You will find out how much the tests of two modules really protect, and make them better.',
    terms: [
      { term: 'CI', meaning: 'Continuous integration: a server that runs all checks on every pull request.' },
      { term: 'Coverage', meaning: 'The share of code lines that run during the tests.' },
      { term: 'Mutant', meaning: 'A copy of the code with one small mistake added on purpose, for example `<` changed to `<=`.' },
      { term: 'Killed / survived', meaning: 'A mutant is killed when a test fails because of it. It survives when all tests stay green.' },
      { term: 'Equivalent mutant', meaning: 'A mutant that behaves exactly like the original, so no test can kill it.' },
      { term: 'Property-based test', meaning: 'A test that tries a rule on many random inputs instead of a few examples.' },
    ],
    tasks: [
      {
        title: 'Build a gate that really closes',
        body:
          'Make one public fork for the team. Set its `main` to the coursework release with the commands below. Then add CI, for example with GitHub Actions. It installs with `pnpm install --frozen-lockfile` and runs the local checks from `CONTRIBUTING.md`. Build first, because the tests need the built packages.\n\nNow test the gate: CI must stop a pull request with a deliberate mistake. Decide which slow checks should not run every time, and write down why.',
        code: [
          {
            lang: 'bash',
            caption: 'In a clone of your fork, before you protect main. The push replaces main in your fork',
            content: [
              'git fetch https://github.com/LocalMode-AI/LocalMode.git tag coursework-2026',
              'git switch -C main coursework-2026',
              'git push --force origin main',
              'pnpm install && pnpm --filter "./packages/**" build',
            ].join('\n'),
          },
        ],
        note: 'Open every pull request **inside your fork**. GitHub suggests `LocalMode-AI/LocalMode` as the base repository. Change it to your fork.',
        extras: [
          {
            title: 'Hint: where the GitHub settings are',
            body:
              'All of this is in your fork.\n\n- **Issues** are off in a new fork. Turn them on in Settings, General, Features.\n- **Teammates**: add them under Collaborators, or their approval does not count.\n- **Protection**: under Branches, add a rule for `main`. Require a pull request, one approval and your CI check. The check is in the list after its first run.\n- **No run starts?** Open the Actions tab and allow workflows.',
          },
        ],
        checklist: [
          'Build, lint, test, type tests and typecheck run on every pull request',
          'A deliberate mistake turned CI red',
          'Green CI and a review by another member required on `main`',
        ],
      },
      {
        title: 'Break the code and count what survives',
        body:
          'Choose two modules of `packages/core/src`, for example the metadata filter, the chunkers, the import and export parsers, or the evaluation metrics. A module can be one file or a folder. Measure its coverage and choose code that has tests.\n\nThen make at least 15 mutants per module. Run the tests on each one, and write down whether it was killed or survived. A mutant survives only when all tests in `packages/core` stay green.',
        code: [
          {
            lang: 'bash',
            caption: 'Coverage, then the tests of the module, then, if the mutant survived, all core tests',
            content: [
              'pnpm add -Dw @vitest/coverage-v8@4.1.11',
              'pnpm test:coverage packages/core',
              'pnpm vitest run packages/core/tests/filter.test.ts',
              'pnpm vitest run packages/core',
            ].join('\n'),
          },
        ],
        extras: [
          {
            title: 'How to make mutants by hand',
            body:
              'Agree on a list of small mistakes first: change `<` to `<=`, swap `&&` and `||`, change a number by one, remove a `!`, delete a check, return early. List every place in the module where one of them fits. Then let a random number choose the places, with a seed you write down. Otherwise you will pick the easy ones. Undo each change before the next one.\n\nDid all of them die? Add 15 more with other mistakes, for example replace part of a condition with `true`.\n\nA small script can do all this. So can StrykerJS 10, which works with Vitest 4. With pnpm its config needs `"plugins": ["@stryker-mutator/vitest-runner"]`.',
          },
        ],
        checklist: ['Coverage of both modules', 'Mutants chosen at random, with the seed', 'Log: place, change, result'],
      },
      {
        title: 'Catch the survivors',
        body:
          'For each survivor, write a test that kills it, or explain why no test can: it is equivalent, or no exported function reaches it. Test only functions that `packages/core/src/index.ts` exports. A user cannot call the others.\n\nAdd at least one property-based test per module. Try inputs that nobody thought of: empty, huge, the exact limit, two options at once. When it fails, keep the seed and the example it prints.\n\nRun the same mutants again.',
        code: [
          {
            lang: 'bash',
            caption: 'A library for property-based tests, only for development',
            content: 'pnpm --filter @localmode/core add -D fast-check@4',
          },
        ],
        checklist: ['Every survivor killed or explained', 'Killed share before and after, for both modules'],
      },
      {
        title: 'Fix real bugs, test first',
        body:
          'Compare the code with its documentation in `apps/docs/content/docs/core/`. A difference is a bug in one of the two. A wrong result without an error is a bug too.\n\nFor each bug, open a pull request with only the failing test. Wait until CI is red, then push the fix.\n\nIf you find no bug in a module, show what you tried. That is a good result. An invented bug is cheating.',
        note: 'If it looks like a security problem, do not post it in public. Tell your instructor, then use the private route in `CONTRIBUTING.md`.',
        checklist: [
          'Issue with the shortest way to show the bug',
          'Red run, then green run, in the CI history',
          'Reviewed by another member',
          'Changeset added (`pnpm changeset`) when a package changed',
        ],
      },
    ],
    deliverables: [
      { title: 'Fork with CI history', detail: 'The workflow, the deliberate red run, and the reviewed pull requests of every member.', evidence: 'repo' },
      { title: 'Mutant log and results', detail: 'Every mutant with its result, the seed, and coverage and killed share before and after.', evidence: 'measurement' },
      { title: 'Bug reports', detail: 'For each bug: issue, red run, green run. Or what you tried without finding one.', evidence: 'writeup' },
      { title: 'Demo and defense', detail: '10 minutes: one bug from red to green, then questions to everyone.', evidence: 'oral' },
    ],
    defense: [
      'Show a line that had coverage but was not really tested. How do you know?',
      'Choose a mutant you called equivalent. Convince me that no input can show a difference.',
      'Show one red run. What is the smallest change that made it green?',
      'Explain a fix that another member made.',
    ],
    rubric: [
      { criterion: 'CI', points: 15, excellent: 'All checks run on every pull request, a mistake was stopped, and the skipped checks are justified.' },
      { criterion: 'Measurement', points: 20, excellent: 'Fair choice of mutants and a complete log that someone else could repeat.' },
      { criterion: 'Better tests', points: 25, excellent: 'Every survivor killed through exported functions or explained; property-based tests that could fail.' },
      { criterion: 'Bugs', points: 25, excellent: 'Each bug shown red, fixed, and reviewed; or honest proof of a careful search.' },
      { criterion: 'Demo and defense', points: 15, excellent: 'Every member did real work and can explain any fix.' },
    ],
    aiUse:
      'An AI assistant may help with the CI file, explain ideas and suggest test inputs. Say what you used it for. The mutant results, explanations, bugs and reviews must be your own.',
    evidenceNote:
      'The CI history shows when each test failed and when it passed. The mutant results come from your own runs, and each member must explain the work of another.',
    milestones: [
      { title: 'Gate', when: 'Week 2', detail: 'CI is green on `main` and has stopped one bad change.' },
      { title: 'Measured', when: 'Week 4', detail: 'Coverage and mutant log for both modules.' },
      { title: 'Better tests', when: 'Week 6', detail: 'Survivors handled; possible bugs written as issues.' },
      { title: 'Fixed', when: 'Week 8', detail: 'Fixes merged, results before and after, demo.' },
    ],
    stretch: [
      'Do the same for one provider package and compare.',
      'Offer one fix to the project, following `CONTRIBUTING.md`.',
    ],
  },
];
