/**
 * @file security-foundations.ts
 * @description Security Foundations track: the CIA triad, threat models,
 * passwords, encryption at rest, hashing, privacy and permissions, taught
 * through hands-on work with privacy-first AI blocks.
 */
import { FORK_DELIVERABLE } from '../fork';
import type { CourseworkItem } from '../types';

/** Console snippet: look for a word in every IndexedDB database and in Local storage of the current site. */
const SEARCH_SITE_STORAGE = `const word = 'Zorvath';
for (const { name } of await indexedDB.databases()) {
  const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  for (const store of db.objectStoreNames) {
    const rows = await new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const hits = rows.filter((row) => (JSON.stringify(row) ?? '').includes(word));
    console.log(name + ' > ' + store + ': ' + rows.length + ' records, ' + hits.length + ' with the word', ...hits);
  }
  db.close();
}
const kept = Object.entries(localStorage).filter(([key, value]) => (key + value).includes(word));
console.log('Local storage: ' + kept.length + ' with the word', ...kept);`;

export const SECURITY_FOUNDATIONS_ITEMS: CourseworkItem[] = [
  // ---------------------------------------------------------------------------
  // Homework 1: CIA triad and a first threat model
  // ---------------------------------------------------------------------------
  {
    slug: 'cia-threat-model-cloud-vs-local',
    track: 'security-foundations',
    kind: 'homework',
    level: 'intro',
    title: 'Cloud AI or on-device AI: your first threat model',
    summary:
      'Two AI tools can clean up a private letter: one in the cloud, one in your browser. Watch where your text goes in each, then say which is safer and why.',
    hours: [3, 5],
    team: 'individual',
    objectives: [
      'Explain confidentiality, integrity and availability with examples from tools you used.',
      'Draw where user text travels and where it is stored.',
      'Test a privacy claim with the tools built into your browser.',
      'Rank the risks of two tools and recommend one.',
    ],
    prerequisites: [
      'Chrome or Edge on a computer. Press F12 (Mac: Cmd+Option+I) to open DevTools, the browser\'s inspection tools.',
      'A cloud AI chat or writing tool. Pick one that is free; some need no account.',
      'A connection that can download about 540 MB of AI models, and 2 GB of free disk space.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react'],
      blocks: ['/blocks/privacy/pii-redactor', '/blocks/chat'],
      components: [],
      repoPaths: ['apps/ui/src/app/blocks/privacy/pii-redactor/pii-redactor.tsx', 'packages/react/src/core/chat-persistence.ts'],
    },
    scenario:
      'A small clinic wants AI to remove patient names from letters. One option is a cloud tool, which sends the text to a company. The other is the [PII Redactor](/blocks/privacy/pii-redactor), which runs the AI model inside your browser. PII means personal data that points to a person.\n\nThe clinic manager asks: which one is safer, and why? You will watch what each tool does with your text, and then answer.',
    terms: [
      { term: 'Confidentiality', meaning: 'Only the right people can read the data.' },
      { term: 'Integrity', meaning: 'Nobody can change the data without being noticed.' },
      { term: 'Availability', meaning: 'The system works when you need it.' },
      { term: 'Trust boundary', meaning: 'A line where data passes from something you control to something you do not, such as your browser to a server.' },
      { term: 'Canary', meaning: 'A made-up word that appears nowhere else, so you can search for it later.' },
      { term: 'HAR file', meaning: 'A recording of the network traffic of one browser tab, saved as text.' },
    ],
    tasks: [
      {
        title: 'Draw where the text goes',
        body:
          'Draw one diagram for your cloud tool and one for the PII Redactor. Boxes are places: the page, the browser\'s storage, a company\'s server. Arrows are data that moves.\n\nDraw what you expect, before you test anything. You will correct it later. A photo of a hand drawing is fine.',
        checklist: [
          'Every arrow says what travels on it',
          'Trust boundaries are dashed lines',
          'The download of the AI model has its own arrow',
        ],
      },
      {
        title: 'Watch the network',
        body:
          'Does your text leave the browser? Put a canary in the text, then look for it in the network traffic. Start with the PII Redactor. Then do the same in the cloud tool with a different canary.',
        checklist: [
          'Open a new browser profile, then DevTools > **Network**, and tick **Preserve log**',
          'Press **Scan for PII** once with harmless text, so the model (up to 430 MB) downloads',
          'Clear the list, reload the page, then scan a sentence with your canary. Take a screenshot.',
          'Export the HAR file and search it for the canary in a text editor',
          'In the cloud tool, find the request that carried your text and note its host',
        ],
        note: 'Use only made-up text in every task. Never paste real names, health details or passwords. Log out of the cloud tool after you export: its HAR file can hold parts of your session.',
        extras: [
          {
            title: 'Hint: where the buttons are',
            body: 'All of them are in the toolbar of the Network panel. **Clear** is the crossed-out circle. **Export HAR (sanitized)** is the arrow that points down. The names can differ a little between browser versions.\n\nThe list can hold hundreds of rows. Right-click the column titles to add **Domain** and **Method**, then sort by them.\n\nTo add a browser profile, click your picture at the top right of the browser. A new profile has no extensions, so they cannot add traffic.',
          },
          {
            title: 'Hint: the search finds nothing',
            body: 'First check that your search works: the name of the site must appear in the file.\n\nIn the cloud file, search for one unusual word, not the whole sentence. If it is still missing, click the requests that appeared when you pressed Send and open their **Payload** or **Messages** tab. Some tools encode the text before they send it. If so, write that down.',
          },
        ],
      },
      {
        title: 'Go offline',
        body:
          'In the [Chat](/blocks/chat) block, press **WASM** above the model list and choose SmolLM2 135M (105 MB). Press **Load model** and send a message.\n\nThen go offline and try all three tools again. In the Network panel, open the menu that says **No throttling** and choose **Offline**.\n\nWhat does each tool need before it can work at all?',
        checklist: [
          'PII Redactor: one new scan while offline',
          'Cloud tool: one request while offline',
          'Chat: one message while offline',
          'A screenshot of each result',
        ],
        note: 'Load each page and model first. **Offline** works only for the tab where you set it, and only while DevTools is open there. Do not reload while offline.',
      },
      {
        title: 'Find your stored chat',
        body:
          'Set the menu back to **No throttling**. Send the Chat block a message with a new canary, and reload the page. Does the conversation come back?\n\nThen find where it is stored. Change `Zorvath` in the snippet to your canary and paste it into DevTools > **Console**. It prints every database of the site and the records that contain the word. Click the small triangles to open a record.',
        code: [{ lang: 'js', caption: 'Console, on the Chat page: search all stored data of this site', content: SEARCH_SITE_STORAGE }],
        checklist: [
          'The database and store that hold your message, with a screenshot of the opened record',
          'Is the stored message readable or encrypted?',
          'Who else could open it, and how',
          'Where the cloud tool keeps your history (look in its settings or privacy page)',
        ],
        note: 'The first time you paste into the Console, the browser may ask you to type `allow pasting`.',
      },
      {
        title: 'Answer the manager',
        body:
          'Write at most two pages. Make one table for the cloud tool and one for the on-device tools. Each holds the three biggest risks: what could go wrong, who could cause it, how they get in, and whether confidentiality, integrity or availability suffers. Rank them and give one realistic fix for each.\n\nEnd with your recommendation for the clinic.',
        checklist: [
          'Your diagrams, corrected after the tests',
          'Two claims you proved, each with the file or screenshot that proves it',
          'What that evidence cannot prove',
          'One claim you could not check, and what you would need to check it',
        ],
      },
    ],
    deliverables: [
      {
        title: 'Threat model',
        detail: 'At most two pages, plus both diagrams: the first version and the corrected one.',
        evidence: 'writeup',
      },
      {
        title: 'Evidence',
        detail: 'Two HAR files. Screenshots of each canary typed into its tool, the three offline tests, and the stored chat.',
        evidence: 'file',
      },
      {
        title: 'Defense',
        detail: 'Five minutes, live or recorded. Open a HAR file, search for your canary, and answer two questions.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Open the HAR file of your PII Redactor scan. Which requests happened, and what were they for?',
      'Show where your chat message is stored. Who could read it there?',
      'Which tool is more available? Use what you saw offline.',
      'Which of your two proven claims is weaker? What could make it false next year?',
    ],
    rubric: [
      {
        criterion: 'Diagrams',
        points: 15,
        excellent: 'Clear arrows and trust boundaries. The corrected version matches what the tests showed.',
      },
      {
        criterion: 'Tests and evidence',
        points: 30,
        excellent: 'All three tests done with your own canaries. Files and screenshots agree with what you wrote.',
      },
      {
        criterion: 'Risks and recommendation',
        points: 25,
        excellent: 'Risks are specific to each tool, ranked, and tied to the right property. The recommendation follows from them.',
      },
      {
        criterion: 'Claims and their limits',
        points: 15,
        excellent: 'Two claims, each tied to one piece of evidence, with an honest limit.',
      },
      { criterion: 'Defense', points: 15, excellent: 'You find things in your own files and explain them in your own words.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain a term or a DevTools panel. The diagrams, tests, rankings and recommendation must be yours.',
    evidenceNote:
      'You invent the canaries, so your HAR files and screenshots belong to you alone. A chatbot can write a general threat model, but it cannot show your canary in your own traffic.',
    stretch: [
      'Click the first request of the page in the Network panel and read its response headers. Which security header is missing that would limit where the page can send data?',
      'Repeat the network test with Wireshark. What does it show that the HAR file does not, and the other way round?',
      'Does the PII Redactor remove every name? Scan five made-up letters and count what is left.',
    ],
  },

  // ---------------------------------------------------------------------------
  // Lab 1: encryption at rest
  // ---------------------------------------------------------------------------
  {
    slug: 'vault-encryption-at-rest-lab',
    track: 'security-foundations',
    kind: 'lab',
    level: 'intro',
    title: 'Look inside an encrypted vault',
    summary:
      'Lock a few notes in an encrypted vault, then open the browser storage and see what is really there: what is hidden, what is not, and why.',
    hours: [3, 5],
    team: 'individual',
    objectives: [
      'Tell readable data and encrypted data apart in the browser\'s storage.',
      'Explain what an IV, a salt and a key made from a passphrase are for.',
      'Show with your own notes what encryption hides and what it does not.',
      'Search all the storage of a site for data that should be secret.',
    ],
    prerequisites: [
      'Chrome or Edge on a computer. Press F12 (Mac: Cmd+Option+I) to open DevTools, the browser\'s inspection tools.',
      'No programming. You paste the snippets below into the DevTools Console.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react'],
      blocks: ['/blocks/privacy/encrypted-vault'],
      components: ['ui/security-privacy/passphrase-gate', 'ui/security-privacy/vault-item-card'],
      repoPaths: [
        'apps/ui/src/app/blocks/privacy/encrypted-vault/encrypted-vault.tsx',
        'packages/react/src/hooks/use-encrypted-vault.ts',
      ],
    },
    pinned: true,
    fork: true,
    scenario:
      'A friend keeps private notes in a browser app and asks: "If someone copies the files on my laptop, can they read my notes?" You will look instead of guessing.\n\nThe app is the Encrypted Vault. It turns your passphrase into a key, encrypts each note with it, and saves the result in IndexedDB, a small database inside the browser.',
    terms: [
      { term: 'Ciphertext', meaning: 'Encrypted data. It looks random without the key.' },
      { term: 'AES-GCM', meaning: 'A standard way to encrypt with a secret key. It also notices if the ciphertext was changed.' },
      { term: 'IV', meaning: 'A random value used once for each encryption. It is not secret.' },
      { term: 'Salt', meaning: 'A random value mixed with a passphrase, so equal passphrases give different keys. It is not secret.' },
      { term: 'PBKDF2', meaning: 'A deliberately slow way to turn a passphrase into a key. It repeats the same step many times.' },
      { term: 'Base64', meaning: 'A way to write bytes as ordinary text. Anyone can reverse it.' },
    ],
    tasks: [
      {
        title: 'See what an empty vault stores',
        body:
          'Click your profile picture in Chrome, then **Add Chrome Profile**. In the new profile, open `http://localhost:3000/blocks/privacy/encrypted-vault` and create a vault with a throwaway passphrase.\n\nIn DevTools, open **Application** > **IndexedDB** > `vectordb_vault_privacy-vault` > `documents`. There are no notes yet, but there is one record, `__vault_meta__`. Click the small triangles to open it. The app uses it to check your passphrase. Your passphrase itself is not in it.',
        checklist: [
          'A screenshot of the `__vault_meta__` record',
          'One sentence each: what `salt`, `iterations` and `verifier` are for',
          'How the app can tell a wrong passphrase from the right one in an empty vault',
        ],
        note: 'Use a passphrase you have never used anywhere else, and only made-up notes. If the browser offers to save the passphrase, press **Never**. If `documents` looks empty, press the refresh button above the table.',
        extras: [
          {
            title: 'Hint: where to look in the source',
            body: 'Open `packages/react/src/hooks/use-encrypted-vault.ts` and search for `VERIFIER_SENTINEL`. It appears where the vault is created and again where it is unlocked.',
          },
        ],
      },
      {
        title: 'Encrypt the same note twice',
        body:
          'Add a note with the title `Locker` and the content `Gym locker 4417`. Add exactly the same note again. Then add a third note with your own text, on one line and without quotation marks.\n\nRun the snippet. It prints a table with one row per note, oldest first: its IV, the start of its ciphertext, and the length of the ciphertext. Compare the two equal notes.',
        code: [
          {
            lang: 'js',
            caption: 'Console, on the vault page: list what is stored for each note',
            content: `const db = await new Promise((ok, no) => { const r = indexedDB.open('vectordb_vault_privacy-vault'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const rows = await new Promise((ok) => { const r = db.transaction('documents').objectStore('documents').getAll(); r.onsuccess = () => ok(r.result); });
db.close();
console.table(rows.filter((row) => row.id !== '__vault_meta__').sort((a, b) => a.createdAt - b.createdAt).map((row) => ({
  iv: row.metadata.iv,
  ciphertextStart: row.metadata.ciphertext.slice(0, 20),
  ciphertextLength: row.metadata.ciphertext.length,
})));`,
          },
        ],
        checklist: [
          'A screenshot of the table',
          'Why the two equal notes have different ciphertexts',
          'What a thief could learn if the ciphertexts were equal',
        ],
        note: 'The first time you paste into the Console, the browser may ask you to type `allow pasting`.',
      },
      {
        title: 'Predict the length of the ciphertext',
        body:
          'Encryption hides what you wrote. Does it also hide how much you wrote? The vault encrypts each note as one line of JSON text. The snippet counts the bytes of that line and predicts the length of the stored ciphertext.\n\nRun it as it is for the two equal notes. For the third note, put its title and content in the first line and run it again. Compare with the table from the last task.',
        code: [
          {
            lang: 'js',
            caption: 'Console: for the Locker note it prints 60 bytes and 104 characters',
            content: `const note = { title: 'Locker', content: 'Gym locker 4417', kind: 'note' };
const bytes = new TextEncoder().encode(JSON.stringify(note)).length;
console.log('plaintext: ' + bytes + ' bytes, expected ciphertext: ' + 4 * Math.ceil((bytes + 16) / 3) + ' characters');`,
          },
        ],
        checklist: [
          'Predicted and real length for all three notes',
          'What the 16 extra bytes are',
          'One real situation where the length alone gives something away',
        ],
        extras: [{ title: 'Hint: the 16 extra bytes', body: 'Look at the second sentence about AES-GCM in "Words to know". Then search the web for "AES-GCM tag".' }],
      },
      {
        title: 'Lock, reload, wrong passphrase',
        body:
          'Do four things in order: press **Lock**, reload the page, enter a wrong passphrase, enter the right one. The wrong passphrase needs at least 8 characters too.\n\nAfter each step, write down what the page shows and whether the notes are still in IndexedDB. The snippet from task 2 tells you.',
        checklist: [
          'A table with the four steps',
          'The exact message for the wrong passphrase',
          'Where the key is while the vault is unlocked, and where it is after **Lock**',
        ],
        extras: [{ title: 'Hint: where the key is', body: 'Open `packages/react/src/hooks/use-encrypted-vault.ts` and search for `keyRef`. Read every line that sets it.' }],
      },
      {
        title: 'Search everywhere for your note',
        body:
          'The site may store things in other places too. The snippet searches every database and the local storage for the word in its first line. Run it once with a word from a note\'s title and once with a word that is only in its content.\n\nThen write half a page for your friend: what does a thief with a copy of the browser files get, and what is still missing?',
        code: [
          {
            lang: 'js',
            caption: 'Console, on the vault page: search the databases and the local storage of this site',
            content: SEARCH_SITE_STORAGE.replace('Zorvath', 'Locker'),
          },
        ],
        checklist: [
          'A screenshot of the output for both words',
          'Every place where a word was found, or that there was none',
          'For each place: the line in `encrypted-vault.tsx` that causes it, and a fix',
        ],
        note: 'Upper and lower case count. Click the triangle of a printed record to see where the word is. Ignore `__next_debug_channel`: it belongs to your local development server, not to the app.',
      },
    ],
    deliverables: [
      FORK_DELIVERABLE,
      {
        title: 'Lab notes',
        detail: 'Your answers to the five tasks, with the two tables and the half page for your friend. At most three pages.',
        evidence: 'writeup',
      },
      {
        title: 'Screenshots',
        detail: 'The vault record, the table of notes, and both searches. Your own values must be readable.',
        evidence: 'capture',
      },
      {
        title: 'Defense',
        detail: 'Five minutes, live or recorded, with your own vault open in DevTools.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Show the IVs of your two equal notes. What would go wrong if they were the same?',
      'Your instructor gives you a short note. How long will its ciphertext be, and why?',
      'Someone copies your browser profile. What can they read, and what do they still need?',
      'What happens, step by step, when you type a wrong passphrase?',
    ],
    rubric: [
      { criterion: 'The vault record', points: 20, excellent: 'Salt, iterations and verifier explained correctly from your own record.' },
      {
        criterion: 'Equal notes and lengths',
        points: 25,
        excellent: 'The difference is explained by the IV. All three length predictions match, or the gap is explained.',
      },
      { criterion: 'Lock and wrong passphrase', points: 15, excellent: 'All four steps recorded, and you know where the key is at each one.' },
      {
        criterion: 'Search and conclusion',
        points: 25,
        excellent: 'Every database searched. Each result is explained from the source, with a sensible fix and a clear answer to your friend.',
      },
      { criterion: 'Defense', points: 15, excellent: 'You find your own records quickly and explain them in your own words.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain encryption terms or a line of a snippet. The screenshots, numbers and explanations of your own results must be yours.',
    evidenceNote:
      'Salts, IVs and ciphertexts are random, so nobody else has your values. In the defense you open your own vault and explain what is in it.',
    stretch: [
      'Quit the browser and search the files of your profile folder (see `chrome://version`) for both words. Some files put a zero byte after each letter: search for that too.',
      'Take a heap snapshot (DevTools > Memory) while the vault is unlocked and another after Lock. Search both for your note. What can Lock not promise?',
      'Write a small script that decrypts one of your stored notes from its record, the salt, the iterations and your passphrase.',
    ],
  },

  // ---------------------------------------------------------------------------
  // Homework 2: passwords and passphrases
  // ---------------------------------------------------------------------------
  {
    slug: 'passphrase-entropy-and-cracking',
    track: 'security-foundations',
    kind: 'homework',
    level: 'intro',
    title: 'How strong is a passphrase? Check the meter',
    summary:
      'A vault shows a colored strength bar while you type. Make ten passphrases, work out how long each would take to crack, and see how often the bar is right.',
    hours: [3, 4],
    team: 'individual',
    objectives: [
      'Calculate the entropy of a random passphrase.',
      'Measure how long one guess takes on your own computer.',
      'Estimate how long it takes to crack a passphrase.',
      'Judge a strength meter with your own numbers.',
    ],
    prerequisites: [
      'Chrome or Edge on a computer. Press F12 (Mac: Cmd+Option+I) to open DevTools, the browser\'s inspection tools.',
      'A spreadsheet, and a rough idea of powers of two.',
    ],
    uses: {
      packages: ['@localmode/react'],
      blocks: ['/blocks/privacy/encrypted-vault'],
      components: ['ui/security-privacy/password-strength-bar'],
      repoPaths: [
        'apps/ui/src/app/blocks/privacy/encrypted-vault/encrypted-vault.tsx',
        'packages/react/src/hooks/use-encrypted-vault.ts',
      ],
    },
    pinned: true,
    fork: true,
    scenario:
      'The Encrypted Vault turns your passphrase into the key for your notes. If someone copies the vault data, only the passphrase protects them.\n\nWhile you type a new passphrase, a bar says Weak, Good or Strong. Can you trust it? You will find out with some arithmetic and one measurement.',
    terms: [
      { term: 'Entropy', meaning: 'How hard a random secret is to guess, in bits. One more bit means twice as many guesses.' },
      { term: 'PBKDF2', meaning: 'A deliberately slow way to turn a passphrase into a key. It repeats the same step many times.' },
      { term: 'Iterations', meaning: 'How many times PBKDF2 repeats its step.' },
      { term: 'Online guessing', meaning: 'Typing guesses into the real page.' },
      { term: 'Offline guessing', meaning: 'Copying the data and testing guesses on your own computers.' },
    ],
    tasks: [
      {
        title: 'Find the rule behind the bar',
        body:
          'Open `apps/ui/src/app/blocks/privacy/encrypted-vault/encrypted-vault.tsx` and find the function `estimateStrength`. Write its rule in one or two plain sentences.\n\nThen test it. Click your profile picture in Chrome, then **Add Chrome Profile**. In the new profile, open `http://localhost:3000/blocks/privacy/encrypted-vault` and type into the **Passphrase** field without submitting. Right-click the bar and choose **Inspect**. The score is in `aria-valuenow`, on the selected line or the line above it.',
        checklist: [
          'The rule in your own words, with the limits for Weak, Good and Strong',
          'Two test passphrases where you predicted the score correctly, with screenshots',
        ],
        note: 'Never type a password you really use. Make up new ones and throw them away afterwards.',
      },
      {
        title: 'Make ten passphrases',
        body:
          'Make three phrases of 3, 4 and 5 random words, with a space between the words. Make three random strings. Then invent four passwords the way people really do, such as a word with a year and a symbol.\n\nThe snippet makes the random part for you: paste it into the Console of the vault tab. For the words, look up each five-digit number in the [EFF word list](https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt).',
        note: 'The first time you paste into the Console, the browser may ask you to type `allow pasting`. After each result the Console also prints `undefined`. You can ignore that.',
        code: [
          {
            lang: 'js',
            caption: 'Console: prints 12 dice numbers for the words, then three random strings',
            content: `const random = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const dice = () => Array.from({ length: 5 }, () => random(6) + 1).join('');
console.log('words:', Array.from({ length: 12 }, dice).join(' '));
const lower = 'abcdefghijklmnopqrstuvwxyz';
const mixed = lower + lower.toUpperCase() + '0123456789';
const pick = (set, n) => Array.from({ length: n }, () => set[random(set.length)]).join('');
console.log('12 lowercase letters:', pick(lower, 12));
console.log('8 letters and digits:', pick(mixed, 8));
console.log('12 letters and digits:', pick(mixed, 12));`,
          },
        ],
        checklist: [
          'Ten passphrases, one row each in your spreadsheet',
          'The entropy of the six random ones, with the calculation',
          'For the four human ones: how many guesses would an attacker need who knows the pattern?',
          'The score and label of the bar for all ten',
        ],
        extras: [
          {
            title: 'Worked example: a random phrase',
            body: 'Entropy = length × log2(number of choices).\n\nThe word list has 7,776 words, so one random word gives log2(7776) = 12.9 bits. A phrase of 2 random words has 2 × 12.9 = 25.8 bits.\n\nFor random strings, the choices are the characters: 26 for lowercase letters, 62 for letters and digits.',
          },
          {
            title: 'Worked example: a password a person made up',
            body: 'The formula above does not work here, because people do not choose at random. Count the pattern instead.\n\n`Monkey1987!` is a common word, a year and a symbol. An attacker tries about 1,000 common words × 2 ways to write the capital × 100 years × 30 symbols = 6,000,000 guesses. log2(6,000,000) is about 22.5 bits.',
          },
        ],
      },
      {
        title: 'Time one guess',
        body:
          'The vault runs PBKDF2 with 100,000 iterations to turn a passphrase into a key. An attacker has to do the same work for every guess. The snippet measures how long one guess takes on your computer.\n\nRun it three times and keep the middle result.',
        code: [
          {
            lang: 'js',
            caption: 'Console: prints the milliseconds for one guess, the average of 10',
            content: `const material = await crypto.subtle.importKey('raw', new TextEncoder().encode('a guess'), 'PBKDF2', false, ['deriveBits']);
const salt = crypto.getRandomValues(new Uint8Array(16));
const start = performance.now();
for (let i = 0; i < 10; i++) {
  await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, material, 256);
}
console.log(((performance.now() - start) / 10).toFixed(1) + ' ms per guess');`,
          },
        ],
        checklist: [
          'A screenshot of three runs, and the middle value',
          'Your computer model and browser version',
          'Guesses per second: 1000 divided by your milliseconds',
        ],
      },
      {
        title: 'Calculate the time to crack',
        body:
          'On average an attacker finds the passphrase after half of all guesses. So the time in seconds is `2^(bits - 1) / guesses per second`.\n\nCalculate it for all ten passphrases and three attackers: your own browser, one fast graphics card (assume 100,000 guesses per second), and a large cluster (assume 10,000,000).',
        checklist: [
          'Formulas visible in the spreadsheet, not only results',
          'Times written in seconds, days or years',
          'The ones that survive the cluster for 100 years are marked',
        ],
      },
      {
        title: 'Judge the meter',
        body:
          'Compare the label of the bar with your crack times. Find at least three passphrases where they disagree, and use the rule from task 1 to explain why.\n\nThen write one page to the developers of the vault. What should the bar do instead, and what advice should it give?',
        checklist: [
          'Three disagreements, each explained from the rule',
          'Why the page cannot slow down offline guessing',
          'Which fields of the `__vault_meta__` record an attacker needs to test a guess',
          'At least two of your own numbers used in the advice',
        ],
        extras: [
          {
            title: 'Hint: how to see the record',
            body: 'Score all ten passphrases first: once a vault exists, the bar no longer shows. Then create a vault with a throwaway passphrase. In DevTools, open **Application** > **IndexedDB** > `vectordb_vault_privacy-vault` > `documents` and click the small triangles to open `__vault_meta__`. Then search `packages/react/src/hooks/use-encrypted-vault.ts` for `verifier` to see how the page checks a passphrase.',
          },
        ],
      },
    ],
    deliverables: [
      FORK_DELIVERABLE,
      {
        title: 'Spreadsheet',
        detail: 'One row per passphrase: how you made it, entropy, score, label, and the three crack times. Formulas visible.',
        evidence: 'file',
      },
      {
        title: 'Screenshots',
        detail: 'Two scores in the Elements panel and your three timing runs.',
        evidence: 'capture',
      },
      { title: 'Letter to the developers', detail: 'One page: the disagreements, offline guessing, and your advice.', evidence: 'writeup' },
      {
        title: 'Defense',
        detail: 'Five minutes, live or recorded. You recalculate one row of your spreadsheet.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Take one of your word phrases. Calculate its entropy and its crack time for the cluster.',
      'Show a passphrase where you and the meter disagree. Which part of the rule causes it?',
      'The vault doubles its iterations. What changes for the attacker, and what for you?',
      'Which helps more: one symbol at the end, or one more random word? Why?',
    ],
    rubric: [
      { criterion: 'The rule and the scores', points: 20, excellent: 'The rule is right and predicts every score in your table.' },
      {
        criterion: 'Entropy',
        points: 20,
        excellent: 'Correct for the random ones. For the human ones, you counted what an attacker would try, not characters.',
      },
      {
        criterion: 'Timing and crack times',
        points: 25,
        excellent: 'Middle of three runs on a named computer. The formulas are right for all ten and all three attackers.',
      },
      {
        criterion: 'Judging the meter',
        points: 20,
        excellent: 'Three disagreements explained from the rule, offline guessing explained from the record, advice backed by numbers.',
      },
      { criterion: 'Defense', points: 15, excellent: 'You recalculate a row without help and explain each step.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain logarithms or help with a spreadsheet formula. The passphrases, measurements and conclusions must be yours.',
    evidenceNote:
      'Your random passphrases and your timing come from your own computer. Your instructor recalculates a few rows, and you recalculate one in the defense.',
    stretch: [
      'Write a better `estimateStrength` that notices common words, years and repeated characters. Compare both versions on your ten passphrases.',
      'Change 100,000 to 600,000 in the timing snippet. How much longer would you wait at unlock, and is it worth it?',
    ],
  },

  // ---------------------------------------------------------------------------
  // Lab 2: hashing and integrity
  // ---------------------------------------------------------------------------
  {
    slug: 'audit-log-hash-chain-lab',
    track: 'security-foundations',
    kind: 'lab',
    level: 'intro',
    title: 'Try to cheat a tamper-evident log',
    summary:
      'A vault writes every failed unlock into a log that should reveal any change. Play the intruder in your own browser: edit it, delete from it, and see what gets caught.',
    hours: [3, 5],
    team: 'individual',
    objectives: [
      'Explain what a hash is and show how a tiny change affects it.',
      'Recalculate two entries of a real hash chain by hand.',
      'Predict which kinds of tampering a log can detect, then test it.',
      'Explain what a secret key adds to a hash.',
    ],
    prerequisites: [
      'Chrome or Edge on a computer. Press F12 (Mac: Cmd+Option+I) to open DevTools, the browser\'s inspection tools.',
      'A plain text editor. No programming: you paste the snippets below into the Console.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react'],
      blocks: ['/blocks/privacy/encrypted-vault'],
      components: [],
      repoPaths: [
        'packages/core/src/security/audit-log.ts',
        'apps/ui/src/app/blocks/privacy/encrypted-vault/encrypted-vault.tsx',
      ],
    },
    pinned: true,
    fork: true,
    scenario:
      'Someone has been guessing passphrases on a shared computer. The Encrypted Vault wrote every failed attempt into its **Audit log**. Can the intruder remove the evidence without anyone noticing?\n\nYou play the intruder, in your own browser, with a throwaway passphrase and made-up notes.',
    terms: [
      { term: 'Hash', meaning: 'A short fingerprint of some data. The same data always gives the same fingerprint, and you cannot go back.' },
      { term: 'SHA-256', meaning: 'A common hash function. Its result is always 256 bits long.' },
      { term: 'Hash chain', meaning: 'A list where each entry also contains the hash of the entry before it.' },
      { term: 'HMAC', meaning: 'A fingerprint made with a secret key. Without the key you can neither make it nor check it.' },
      { term: 'Tamper-evident', meaning: 'Changes are not prevented, but they can be detected.' },
      { term: 'JSONL', meaning: 'A text file with one JSON record per line.' },
    ],
    tasks: [
      {
        title: 'See how a hash reacts',
        body:
          'Open the **Console** in DevTools on this page and run the snippet. It hashes two sentences that differ in one character. Then it counts how many of the 64 characters of the result are different.\n\nThen replace the sentences with your own. Try the same sentence twice, two sentences that differ in one letter, and one with an extra space at the end.',
        code: [
          {
            lang: 'js',
            caption: 'Console: prints two hashes and the number of different characters (usually about 60)',
            content: `const one = 'I owe you 10 dollars';
const two = 'I owe you 90 dollars';
const sha = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');
const [a, b] = [await sha(one), await sha(two)];
console.log(a);
console.log(b);
console.log([...a].filter((c, i) => c !== b[i]).length + ' of 64 characters differ');`,
          },
        ],
        checklist: [
          'A screenshot of your three pairs',
          'Two sentences: why is a hash useful for noticing changes?',
        ],
        note: 'The first time you paste into the Console, the browser may ask you to type `allow pasting`. After each result the Console also prints `undefined`. You can ignore that.',
      },
      {
        title: 'Make a log',
        body:
          'Click your profile picture in Chrome, then **Add Chrome Profile**. In the new profile, open `http://localhost:3000/blocks/privacy/encrypted-vault`. Do the steps below **without reloading the page**. The **Audit log** under the vault should then show 8 entries.\n\nPress **Verify chain** and take a screenshot. Press **Export JSONL** and keep the file. Leave the tab open for tasks 3 and 4.',
        checklist: [
          'Create a vault and add two notes. Use only letters and spaces in the titles',
          'Press **Reveal** on one note, then **Lock**',
          'Enter a wrong passphrase (at least 8 characters), then the right one',
          'Screenshot of "Chain valid" and the exported file',
        ],
        note: 'Did the page reload by accident? Clear everything with **Application** > **Storage** > **Clear site data**, reload, and start this task again.',
      },
      {
        title: 'Recalculate two hashes',
        body:
          'Open your file in the text editor. Every line has a `hash`. It is the SHA-256 of one line of text: the hash of the entry before (nothing for the first entry), followed directly by the entry itself. The keys are in alphabetical order, with no spaces, and without `hash` and `signature`.\n\nRun the snippet as it is. Then replace the text between the single quotes: once for your first entry, once for your second.',
        code: [
          {
            lang: 'js',
            caption: 'Console: this example prints T1tL/lyWZixnUD1yvgyAFHPtaN6KwbAYjjUvZKqmpmM=',
            content: `const text = '{"id":"73836ae0-1739-46d3-92aa-a2f7886aa740","kind":"vault.created","payload":{"name":"privacy-vault"},"prevHash":null,"timestamp":1798127730161}';
const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
console.log(btoa(String.fromCharCode(...new Uint8Array(digest))));`,
          },
          {
            lang: 'text',
            caption: 'The shape of the text for your second entry (replace the capital letters)',
            content: `HASH-OF-FIRST-ENTRY{"id":"ID","kind":"vault.unlocked","payload":{"name":"privacy-vault"},"prevHash":"HASH-OF-FIRST-ENTRY","timestamp":TIMESTAMP}`,
          },
        ],
        checklist: [
          'Your result for the first entry equals its `hash` in the file',
          'Your result for the second entry equals its `hash` in the file',
          'What happens to the second hash if someone changes the first entry',
        ],
        extras: [
          {
            title: 'Hint: my result is different',
            body: 'Look for a space that should not be there, a missing quote, a curly quote from your text editor, or keys in the wrong order. The order in the file is not alphabetical, so you must rearrange it. One wrong character changes the whole hash.',
          },
          {
            title: 'Why this hash looks different from the ones in task 1',
            body: 'A SHA-256 hash is 32 bytes. Task 1 writes each byte as two characters, 64 in total. The log writes the same 32 bytes in base64, a shorter notation with 44 characters.',
          },
        ],
      },
      {
        title: 'Attack the log',
        body:
          'Try four attacks on the log in your browser. Before each one, write down whether you think **Verify chain** will notice. Then press it and take a screenshot.\n\nDo attacks 1 to 3 one after the other on the same entry. Then clear everything with **Application** > **Storage** > **Clear site data**, reload, and make a short new log for attack 4: create a vault and add one note.',
        code: [
          {
            lang: 'js',
            caption: 'Attack 1: turn the failed unlock into a successful one (prints "vault.unlock_failed is now vault.unlocked")',
            content: `const SEQ = 6; // the failed unlock is entry 6 if you followed the steps (counting starts at 0)
const db = await new Promise((ok, no) => { const r = indexedDB.open('vectordb_audit_log_privacy-vault'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const id = 'audit_log:privacy-vault:' + String(SEQ).padStart(12, '0');
const row = await new Promise((ok) => { const r = db.transaction('documents').objectStore('documents').get(id); r.onsuccess = () => ok(r.result); });
const before = row.metadata.kind;
row.metadata.kind = 'vault.unlocked';
await new Promise((ok, no) => { const r = db.transaction('documents', 'readwrite').objectStore('documents').put(row); r.onsuccess = ok; r.onerror = () => no(r.error); });
db.close();
console.log(before + ' is now ' + row.metadata.kind);`,
          },
          {
            lang: 'js',
            caption: 'Attack 2: also replace the hash of that entry, so that it fits the changed text',
            content: `const SEQ = 6;
const db = await new Promise((ok, no) => { const r = indexedDB.open('vectordb_audit_log_privacy-vault'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const id = 'audit_log:privacy-vault:' + String(SEQ).padStart(12, '0');
const row = await new Promise((ok) => { const r = db.transaction('documents').objectStore('documents').get(id); r.onsuccess = () => ok(r.result); });
const { id: entryId, kind, payload, prevHash, timestamp } = row.metadata;
const text = prevHash + JSON.stringify({ id: entryId, kind, payload, prevHash, timestamp });
const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
row.metadata.hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
await new Promise((ok, no) => { const r = db.transaction('documents', 'readwrite').objectStore('documents').put(row); r.onsuccess = ok; r.onerror = () => no(r.error); });
db.close();
console.log('new hash: ' + row.metadata.hash);`,
          },
        ],
        checklist: [
          'Attack 1: run the first snippet, then verify',
          'Attack 2: run the second snippet, then verify',
          'Attack 3: delete that entry in **Application** > **IndexedDB**, then verify',
          'Attack 4: on the new log, delete the **last** entry. Verify, press **Lock**, verify again',
          'Explain each message from the function `verifyChain` in `audit-log.ts`',
        ],
        note: 'The list in the panel does not change when you edit the database. **Verify chain** reads the database again, so look at its message.',
        extras: [
          {
            title: 'Hint: deleting an entry',
            body: 'In DevTools, open **Application** > **IndexedDB** > `vectordb_audit_log_privacy-vault` > `documents` and press the refresh button. Click the row whose key ends in the entry number, then press the Delete key. The keys start at `000000000000`.',
          },
          {
            title: 'Hint: reading the message',
            body: 'The message names the first entry that does not fit, counting from 0, and a reason. When an entry is gone, the ones after it move up one number.\n\n`hash_mismatch`: the text does not fit its hash. `prev_hash_mismatch`: the link to the entry before is broken. `signature_mismatch`: the HMAC does not fit the hash.',
          },
        ],
      },
      {
        title: 'Reload the page',
        body:
          'Now something harmless. Clear the site data once more, reload, and make a fresh log: create a vault, add one note, and check that **Verify chain** says it is valid.\n\nReload the page. Unlock the vault, lock it again, and look at the Audit log panel. Then look at the same log in IndexedDB. Explain the difference from the source code.',
        checklist: [
          'Screenshots of the panel and of the database after the reload',
          'The lines in both source files that cause this',
          'Which suffers: confidentiality, integrity or availability? Say why',
          'A fix in two or three sentences',
          'Can your fix log a wrong passphrase that is entered before the right one?',
        ],
        extras: [
          {
            title: 'Hint: where to look in the source',
            body: 'In `audit-log.ts`, read `createAuditLog`. What does it do when it gets no `signatureKey`? What does it check when there are already entries? Then search `encrypted-vault.tsx` for `createAuditLog` and see what follows it. The function `deriveAuditKey` may help with your fix.',
          },
          {
            title: 'Reminder: confidentiality, integrity, availability',
            body: 'Confidentiality: only the right people can read the data. Integrity: nobody can change it unnoticed. Availability: it is there and works when you need it.',
          },
        ],
      },
    ],
    deliverables: [
      FORK_DELIVERABLE,
      {
        title: 'Lab notes',
        detail: 'Your three hash pairs, the two recalculated hashes, the reload explanation and your fix. At most three pages.',
        evidence: 'writeup',
      },
      { title: 'Exported log', detail: 'The JSONL file from task 2, unchanged.', evidence: 'file' },
      {
        title: 'Attack table',
        detail: 'For each attack: your prediction, a screenshot of the message, and why it happened.',
        evidence: 'measurement',
      },
      {
        title: 'Defense',
        detail: 'Five minutes, live or recorded. You recalculate one hash from your file.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Pick a line of your file. Build the text that was hashed and calculate the hash.',
      'Attacks 1 and 2 changed the same entry but gave different messages. Why?',
      'What happened when you deleted the last entry? How could a log notice that sooner?',
      'An intruder can recalculate every hash in the log. What do they still not have?',
    ],
    rubric: [
      { criterion: 'Hash experiments', points: 10, excellent: 'Three own pairs, and a clear explanation of why a hash shows changes.' },
      { criterion: 'Recalculated hashes', points: 25, excellent: 'Both results match your file, and you can say why the entries are linked.' },
      {
        criterion: 'Attacks',
        points: 30,
        excellent: 'A prediction before each attack, all messages captured, and each one explained from `verifyChain`.',
      },
      { criterion: 'Reload', points: 20, excellent: 'The cause is found in both source files, the affected property is right, and you know what your fix can and cannot log.' },
      { criterion: 'Defense', points: 15, excellent: 'You recalculate a hash and explain it with your own log.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain hashes, HMAC or a line of a snippet. The predictions, screenshots and explanations must be yours.',
    evidenceNote:
      'Every id, time and hash in your log is unique. Your instructor recalculates one hash from your file, and you do the same in the defense.',
    stretch: [
      'Write a small script that checks every hash and every link in an exported file. Export again after each attack. Which attack can it not detect, and why?',
      'Count different bits instead of characters for one of your pairs. How close is it to half of 256?',
    ],
  },

  // ---------------------------------------------------------------------------
  // Homework 3: privacy and permissions
  // ---------------------------------------------------------------------------
  {
    slug: 'permissions-and-pii-redaction',
    track: 'security-foundations',
    kind: 'homework',
    level: 'intro',
    title: 'Camera, microphone, and what redaction misses',
    summary:
      'Find out exactly when a page can see and hear you, then test how much personal data an on-device redaction tool really removes.',
    hours: [4, 6],
    team: 'individual',
    objectives: [
      'Follow a camera and a microphone permission from the first question until you take it back.',
      'Recognize least privilege and data minimization in real software.',
      'Build a small test set and measure what a redaction tool catches and misses.',
      'Explain a miss by reading the rule that caused it.',
    ],
    prerequisites: [
      'Chrome or Edge on a computer. Press F12 (Mac: Cmd+Option+I) to open DevTools, the browser\'s inspection tools.',
      'A webcam and a microphone. If you have none, ask your instructor for another way.',
      'A connection that can download about 600 MB of AI models, and 2 GB of free disk space.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react'],
      blocks: ['/blocks/vision/live-tracker', '/blocks/audio/voice-notes', '/blocks/privacy/pii-redactor'],
      components: ['ui/media-vision/use-webcam'],
      repoPaths: [
        'apps/ui/registry/localmode/media-vision/use-webcam/use-webcam.ts',
        'packages/react/src/utilities/use-voice-recorder.ts',
        'packages/core/src/security/pii.ts',
        'apps/ui/src/app/blocks/privacy/pii-redactor/pii-redactor.tsx',
      ],
    },
    scenario:
      'A school wants to use three browser tools: the [Live Tracker](/blocks/vision/live-tracker) with the webcam, [Voice Notes](/blocks/audio/voice-notes) with the microphone, and the [PII Redactor](/blocks/privacy/pii-redactor), which removes personal data (PII) from text.\n\nParents ask two questions. When can the page see and hear my child? And does the redactor really remove everything? You will answer with evidence.',
    terms: [
      { term: 'Permission state', meaning: 'What the browser remembers for a site: `prompt` (it will ask), `granted` or `denied`.' },
      { term: 'Least privilege', meaning: 'Give a program only the access it needs, and only while it needs it.' },
      { term: 'Data minimization', meaning: 'Collect and keep only the data you need.' },
      { term: 'Recall', meaning: 'Of all the personal data in the text, the share the tool replaced.' },
      { term: 'Precision', meaning: 'Of everything the tool replaced, the share that really was personal data.' },
      { term: 'Regular expression', meaning: 'A pattern that describes what a piece of text must look like, for example three digits and a dash.' },
    ],
    liveSource: true,
    tasks: [
      {
        title: 'Follow the camera permission',
        body:
          'Open the Live Tracker in a new browser profile. At each moment in the list, run the snippet in DevTools > **Console** and note two things: the permission state, and every sign that the camera is on (tab icon, camera light, icon in your system bar).',
        code: [
          {
            lang: 'js',
            caption: 'Console: prints the time and the state of both permissions',
            content: `for (const name of ['camera', 'microphone']) {
  const { state } = await navigator.permissions.query({ name });
  console.log(new Date().toLocaleTimeString(), name, state);
}`,
          },
        ],
        checklist: [
          'The page has just opened',
          'You pressed **Start camera** and chose **Never allow** or **Block** (note the message)',
          'You allowed it in the site settings and pressed **Start camera** again',
          'You pressed **Stop camera**',
          'You removed the permission in the site settings and reloaded',
        ],
        note: 'The first time you paste into the Console, the browser may ask you to type `allow pasting`. Point the camera only at yourself or an object, never at other people without their consent.',
        extras: [
          {
            title: 'Hint: the profile and the site settings',
            body: 'To add a browser profile, click your picture at the top right of the browser. A new profile has no saved permissions.\n\nFor the site settings, click the icon at the left end of the address bar. You can change Camera and Microphone there, or open **Site settings** for the full list.',
          },
          {
            title: 'Hint: the state is granted, but the camera does not start',
            body: 'Your computer may block the browser itself. On a Mac, look in System Settings > Privacy & Security > Camera. On Windows, look in Settings > Privacy & security > Camera. The microphone has its own page there.',
          },
        ],
      },
      {
        title: 'Do the same for the microphone',
        body:
          'Open Voice Notes and note the state. Press **Allow microphone** and allow it. Start the snippet. While it runs, hold the round button, say a made-up sentence, and let go. Match the printed times with the signs you saw.\n\nA speech model (about 150 MB) then downloads once and writes your note. At the end, remove the permission, reload the page and look for the note.',
        code: [
          {
            lang: 'js',
            caption: 'Console: prints the microphone permission every 2 seconds, 15 times',
            content: `for (let i = 0; i < 15; i++) {
  const { state } = await navigator.permissions.query({ name: 'microphone' });
  console.log(new Date().toLocaleTimeString(), state);
  await new Promise((done) => setTimeout(done, 2000));
}`,
          },
        ],
        checklist: [
          'State and signs when the page opened, during the recording, after it, and after the reload',
          'The line in `use-voice-recorder.ts` that switches the microphone off',
          'Is the note still there after the reload? Is that a weakness or a benefit?',
          'One example of least privilege and one of data minimization that you saw',
        ],
      },
      {
        title: 'Write a test set',
        body:
          'Write 12 sentences with made-up personal data, and 2 that only look like they contain some, such as a long product number. Use each kind in at least two forms, because people write the same thing in different ways.\n\nMark every piece of personal data by hand **before** you test anything.',
        checklist: [
          'Names, including one lowercase and one from another language',
          'Phone numbers from two countries, and email addresses',
          'ID, card or bank numbers',
          'Dates of birth, street addresses or IP addresses',
          'A list of everything you marked, emailed to yourself before the test',
        ],
        note: 'Invent everything. Do not use the number, address or name of a real person, including your own.',
      },
      {
        title: 'Test the redactor',
        body:
          'Paste one sentence at a time into the PII Redactor and press **Scan for PII** (the first scan downloads about 431 MB). Mark each item as caught, partly caught or missed. List false alarms too: replaced text that is not personal data.\n\nThen explain at least four misses or false alarms. An AI model finds names and places, but it has no rules you can read. So explain mostly the rest, which regular expressions find.',
        code: [
          {
            lang: 'js',
            caption: 'Console: try a pattern on your own text (this one is for US ID numbers); null means no match',
            content: String.raw`'My ID is 123-45-6789'.match(/\b\d{3}-\d{2}-\d{4}\b/g)`,
          },
        ],
        checklist: [
          'A result for every marked item',
          'Recall and precision for names, phone numbers and one more kind',
          'Four explanations, at least three of them quoting the pattern or the line of code',
          'Two screenshots of surprising results',
        ],
        extras: [
          {
            title: 'How to count, with an example',
            body: 'Caught means that no letter or digit of the item is left. For recall, count partly caught as missed.\n\nFor precision, count the labels in the output, such as `[PER]` for a person. Labels side by side for one item count once. A label is right if the text under it was personal data.\n\nExample: you marked 5 phone numbers, and 3 were caught. The output has 4 phone labels, and 3 of them are right. Recall = 3 / 5 = 60%. Precision = 3 / 4 = 75%.',
          },
          {
            title: 'Hint: where to look in the source',
            body: 'The function `redactText` in `pii-redactor.tsx` runs both steps and shows which kinds of data it asks for. The regular expressions are in `PII_PATTERNS` in `packages/core/src/security/pii.ts`. All files are linked at the side of this page.',
          },
        ],
      },
      {
        title: 'Write a notice for the parents',
        body:
          'Choose one of the three tools and write a privacy notice of at most 150 words that a parent can understand. What does the tool use, when, where does the data go, how long is it kept, and how can they stop it?\n\nThen suggest two improvements to the redactor, each based on something it missed.',
        checklist: ['Every sentence has a footnote to something you saw or read in the code', 'Two improvements, each tied to a miss'],
      },
    ],
    deliverables: [
      {
        title: 'Permission log',
        detail: 'A table for camera and microphone with time, state and visible signs, plus screenshots of the question and the site settings.',
        evidence: 'capture',
      },
      {
        title: 'Test set and results',
        detail: 'Your sentences, what you marked, the result of each item, and recall and precision.',
        evidence: 'measurement',
      },
      {
        title: 'Report',
        detail: 'At most two pages: the four explanations, the two principles, the privacy notice and the two improvements.',
        evidence: 'writeup',
      },
      {
        title: 'Defense',
        detail: 'Five minutes, live or recorded. Your instructor writes a sentence, you predict the result, then run it.',
        evidence: 'oral',
      },
    ],
    defense: [
      'When did the page first ask for the camera? Show the line of code that asks.',
      'How do you know the microphone was really off after your recording?',
      'Pick a phone number the tool missed. Why does the pattern not match it?',
      'Pick a sentence of your privacy notice. Which observation supports it?',
    ],
    rubric: [
      { criterion: 'Permission log', points: 25, excellent: 'Every moment recorded for both devices with state and signs, and linked to the code.' },
      { criterion: 'Test set', points: 20, excellent: 'Many kinds and forms, two fair traps, everything marked before the test.' },
      {
        criterion: 'Results and explanations',
        points: 25,
        excellent: 'Recall and precision are right. Four results are explained, at least three from the actual pattern or code.',
      },
      { criterion: 'Notice and improvements', points: 15, excellent: 'Short, true, and easy to understand. Each improvement would fix a miss you found.' },
      { criterion: 'Defense', points: 15, excellent: 'You predict what the redactor does with a new sentence and say why.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain permissions or regular expressions. Do not let it write your test set: choosing the cases is part of the work.',
    evidenceNote:
      'The log comes from your own device, and the results depend on sentences only you wrote. Your instructor runs a few of them again.',
    stretch: [
      'Write a pattern for one thing the redactor misses. Try it in the Console on all your sentences. Does it cause new false alarms?',
      'Repeat the camera task in Firefox or Safari. What does the other browser ask, and what does it remember?',
    ],
  },

  // ---------------------------------------------------------------------------
  // Quiz 1: security principles
  // ---------------------------------------------------------------------------
  {
    slug: 'security-principles-practice-quiz',
    track: 'security-foundations',
    kind: 'quiz',
    level: 'intro',
    title: 'Practice quiz: security principles',
    summary:
      'Twelve questions on the basic ideas of security, with examples from the vault, the chat and the camera block. You see the answer and the reason right away.',
    hours: [0.5, 1],
    team: 'individual',
    objectives: [
      'Match a protection to confidentiality, integrity or availability.',
      'Tell authentication from authorization.',
      'Recognize least privilege, defense in depth and data minimization.',
      'Compare risks by likelihood and impact.',
    ],
    prerequisites: ['The homework [Cloud AI or on-device AI](/hw/cia-threat-model-cloud-vs-local), or a first look at the blocks it uses.'],
    uses: {
      packages: [],
      blocks: ['/blocks/privacy/encrypted-vault', '/blocks/privacy/pii-redactor', '/blocks/vision/live-tracker', '/blocks/chat', '/blocks/audio/voice-notes'],
      components: [],
      repoPaths: [],
    },
    scenario:
      'Check whether the basic words of security make sense to you. Take your time, read the reason after each question, and try again as often as you like.',
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'Answer on your own first. After that, use anything you like to understand the ones you missed.',
    evidenceNote: 'This quiz is only for practice. Nothing is sent to anyone, and a graded quiz will have other questions.',
    questions: [
      {
        id: 'sp-01',
        prompt: 'The Encrypted Vault encrypts your notes before it stores them. What does this mainly protect?',
        choices: ['Availability', 'Confidentiality', 'Integrity', 'Authorization'],
        answer: 1,
        explanation:
          'Encryption stops people without the key from **reading** the notes. That is confidentiality. Integrity means that nobody changes them unnoticed. Availability does not get better: if you forget the passphrase, your notes are lost.',
      },
      {
        id: 'sp-02',
        prompt: 'The vault also keeps a log of what happened in it. Each new entry contains a fingerprint (a hash) of the entry before it. What is that mainly for?',
        choices: [
          'Hiding from other people what happened in the vault',
          'Keeping the vault available when the network is down',
          'Making later changes to the log detectable',
          'Proving which person opened the vault',
        ],
        answer: 2,
        explanation:
          'If someone changes an old entry, the fingerprints no longer fit together. That protects **integrity**. The links between entries hide nothing, and they cannot tell who was at the keyboard.',
      },
      {
        id: 'sp-03',
        prompt: 'Once its model is loaded, the PII Redactor still works without a network. A cloud tool stops. Which property is this about?',
        choices: ['Availability', 'Integrity', 'Confidentiality'],
        answer: 0,
        explanation:
          'Availability means you can use the system when you need it. The local tool does not depend on a server, but it does need one large download first.',
      },
      {
        id: 'sp-04',
        prompt: 'Your vault is unlocked in one browser tab. Who could read your notes now?',
        choices: [
          'Someone who watches the network traffic of your laptop',
          'A browser extension that may read every page you open',
          'Another website that you have open in a second tab',
          'Someone who can change the code of the vault page',
        ],
        answer: [1, 3],
        explanation:
          'Both can read what the page shows, and changed code could also copy your passphrase. The vault sends neither the notes nor the passphrase over the network. The browser keeps each website out of the pages and the storage of the others.',
      },
      {
        id: 'sp-05',
        prompt: 'The browser asks whether a site may use your camera, and you press Allow. What is this?',
        choices: ['Authentication', 'Encryption', 'Authorization', 'Auditing'],
        answer: 2,
        explanation:
          'Authorization decides **what** someone may do. Authentication proves **who** someone is, for example with a password. Here you give a site a permission, so it is authorization.',
      },
      {
        id: 'sp-06',
        prompt: '**Multi-factor authentication** asks for at least two different kinds of proof that you are you. Which login does that?',
        choices: [
          'A password, then the name of your first school',
          'A password, then a code from your phone',
          'A fingerprint, then a scan of your face',
          'A password, then a PIN that you chose yourself',
        ],
        answer: 1,
        explanation:
          'The three kinds are something you **know**, something you **have** and something you **are**. A password and a phone are two kinds. The other logins ask for the same kind twice, so one trick can beat both steps.',
      },
      {
        id: 'sp-07',
        prompt: 'Which camera page follows **least privilege** best?',
        choices: [
          'It asks for camera and microphone when it opens, so it never has to ask again',
          'It keeps the camera on in the background, so tracking starts faster',
          'It tells users to choose "always allow", so the question goes away',
          'It asks for the camera on Start and switches it off on Stop',
        ],
        answer: 3,
        explanation:
          'Least privilege means only the access you need, and only while you need it. The other pages ask for more than the task needs, or keep it for longer.',
      },
      {
        id: 'sp-08',
        prompt: '**Defense in depth** means several protections, so that one failure is not the end. A thief copies the stored data of your locked vault to another computer. Which protections still work there?',
        choices: [
          'The encryption of the notes',
          'The login screen of your laptop',
          'The slow calculation behind every passphrase guess',
          'The unlock form on the vault page',
        ],
        answer: [0, 2],
        explanation:
          'The copied notes are still encrypted, and each guess still costs 100,000 rounds of calculation. The login screen and the form stay behind: a thief can guess with their own program. That is why a weak passphrase is still a danger.',
      },
      {
        id: 'sp-09',
        prompt:
          'Risk = likelihood × impact, both from 1 to 5. Which of these risks comes first?\n\n- Risk A: likelihood 5, impact 1\n- Risk B: likelihood 2, impact 5\n- Risk C: likelihood 3, impact 4',
        choices: ['Risk A, the most likely one', 'Risk B, the most harmful one', 'Risk C, the middle one'],
        answer: 2,
        explanation:
          'A scores 5, B scores 10 and C scores 12. Looking only at likelihood or only at impact gives a different order. The number is a starting point, not a law: some teams always handle the worst impact first.',
      },
      {
        id: 'sp-10',
        prompt: 'The Chat block keeps your conversation in the browser. Compared with a cloud chat, which threat matters **more** here?',
        choices: [
          'Someone who sits down at your unlocked computer',
          'Employees of an AI company who can see your messages',
          'A break-in at the data center of an AI company',
        ],
        answer: 0,
        explanation:
          'Your messages are stored on your device, so access to the device is the main danger. The other two concern data that was sent to a company. Running AI locally moves the risk; it does not remove it.',
      },
      {
        id: 'sp-11',
        prompt: 'Anyone can read the source code of the Encrypted Vault. Does that make it unsafe?',
        choices: [
          'Yes, because attackers can see how the notes are encrypted',
          'Yes, unless the code is made hard to read first',
          'No, because many people have checked the code',
          'No, because only the key has to stay secret',
        ],
        answer: 3,
        explanation:
          'A good design stays safe even when everyone knows how it works. Only the key is secret. This is called Kerckhoffs\'s principle. Other people may find mistakes in public code, but nobody promises that they looked.',
      },
      {
        id: 'sp-12',
        prompt: 'Voice Notes keeps your recordings only until you reload the page. Which privacy principle does this follow?',
        choices: ['Least privilege', 'Data minimization', 'Defense in depth', 'Authentication'],
        answer: 1,
        explanation:
          'Data minimization means you collect and keep only what you need. What is not stored cannot be found later. European law has its own name for the time limit: storage limitation. The price is that your notes are gone after a reload.',
      },
    ],
  },

  // ---------------------------------------------------------------------------
  // Quiz 2: cryptography and integrity basics
  // ---------------------------------------------------------------------------
  {
    slug: 'crypto-integrity-practice-quiz',
    track: 'security-foundations',
    kind: 'quiz',
    level: 'intro',
    title: 'Practice quiz: encryption and hashing',
    summary:
      'Twelve questions on keys, hashes, salts, IVs and tamper-evident logs, based on what you saw in the two labs. You see the answer and the reason right away.',
    hours: [0.5, 1],
    team: 'individual',
    objectives: [
      'Tell encryption, hashing and encoding apart.',
      'Say what an IV, a salt and an iteration count are for.',
      'Predict what a hash chain notices and what it misses.',
    ],
    prerequisites: [
      'The labs [Look inside an encrypted vault](/hw/vault-encryption-at-rest-lab) and [Try to cheat a tamper-evident log](/hw/audit-log-hash-chain-lab).',
    ],
    uses: {
      packages: [],
      blocks: ['/blocks/privacy/encrypted-vault'],
      components: [],
      repoPaths: ['packages/react/src/hooks/use-encrypted-vault.ts', 'packages/core/src/security/audit-log.ts'],
    },
    scenario:
      'These questions follow the two labs. If one surprises you, go back to your own vault or log and look again. The technical words are explained under "Words to know" in both labs. You can repeat the quiz as often as you like.',
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'Answer on your own first. After that, use anything you like to understand the ones you missed.',
    evidenceNote: 'This quiz is only for practice. Nothing is sent to anyone, and a graded quiz will have other questions.',
    questions: [
      {
        id: 'ci-01',
        prompt: 'The vault uses the same key to encrypt and to decrypt a note. What is this called?',
        choices: ['Public-key encryption', 'Symmetric encryption', 'Keyed hashing (HMAC)', 'Key derivation (PBKDF2)'],
        answer: 1,
        explanation:
          'One key for both directions is **symmetric** encryption. Public-key encryption uses two keys, one public and one private. HMAC also uses a key, but nobody can turn its result back into the text. PBKDF2 only makes the key from your passphrase.',
      },
      {
        id: 'ci-02',
        prompt: 'What is true for SHA-256?',
        choices: [
          'You need a secret key to calculate it',
          'The same input always gives the same result',
          'A longer input gives a longer result',
          'You cannot calculate the input from the result',
        ],
        answer: [1, 3],
        explanation:
          'A hash is repeatable, one-way and always 256 bits long, for a word or for a book. It has **no key**, so anyone can calculate it. One-way has a limit: if the input is short or common, someone can try many inputs and compare.',
      },
      {
        id: 'ci-03',
        prompt: 'Two notes in your vault had exactly the same text, but different ciphertexts. Why?',
        choices: [
          'Each note was encrypted with a new random IV',
          'Each note was encrypted with its own salt and key',
          'The time of saving was encrypted together with the text',
        ],
        answer: 0,
        explanation:
          'The vault has one salt and makes one key from it when you unlock. For every note it picks a new IV, and that alone changes the whole ciphertext. The time is saved too, but next to the ciphertext, not inside it.',
      },
      {
        id: 'ci-04',
        prompt: 'What could happen if an app used the same IV twice with the same AES-GCM key?',
        choices: [
          'Nothing, as long as the key stays secret',
          'The passphrase could be calculated from the two ciphertexts',
          'Only the note that was saved last could still be opened',
          'An attacker could learn about the texts and fake others',
        ],
        answer: 3,
        explanation:
          'The IV may be public, but it must not repeat. If it does, equal texts look equal, and an attacker who knows one text can read the other. The protection against changes breaks too. The passphrase stays unknown, and both notes still open.',
      },
      {
        id: 'ci-05',
        prompt: 'What does the salt do when a passphrase is turned into a key?',
        choices: [
          'It makes every guess slower',
          'It lets the app notice a wrong passphrase',
          'It gives the same passphrase a different key in every vault',
          'It keeps the passphrase secret when the whole database is stolen',
        ],
        answer: 2,
        explanation:
          'Because of the salt, an attacker cannot prepare one table of keys and use it on every vault. The salt is not secret: a thief gets it with the database. Slow guesses come from the iterations. A wrong passphrase is noticed with another stored value, the `verifier`.',
      },
      {
        id: 'ci-06',
        prompt:
          'With 1,000 PBKDF2 iterations, an attacker can test 1,000,000 passphrases per second. About how many per second with 100,000 iterations?',
        choices: ['100,000', '10,000', '1,000', '10'],
        answer: 1,
        explanation:
          'There are 100 times as many iterations, so each guess costs about 100 times more work: 1,000,000 / 100 = 10,000. The passphrase itself did not get better. Each guess only got slower.',
      },
      {
        id: 'ci-07',
        prompt: 'The vault encrypted 65 bytes and got 81 bytes of ciphertext. What are the 16 extra bytes?',
        choices: [
          'The IV, because decryption needs it',
          'Empty bytes that fill up the last block',
          'The salt, because it is 16 bytes long',
          'A tag that reveals any change',
        ],
        answer: 3,
        explanation:
          'AES-GCM adds a 16-byte authentication tag. If one bit changes, decryption fails. The IV and the salt are stored in fields of their own. AES-GCM fills nothing up, and full blocks of 16 bytes would give 80, not 81.',
      },
      {
        id: 'ci-08',
        prompt: 'The log signs every hash with a secret key (HMAC). Why are the hashes alone not enough?',
        choices: [
          'After a change, an intruder could recalculate all the hashes',
          'Someone could turn the hashes back into the text of the entries',
          'The hashes would not show that an entry in the middle was deleted',
          'A change of only one letter would often leave the hash as it was',
        ],
        answer: 0,
        explanation:
          'Anyone can calculate a hash, so an intruder can make the whole chain fit again. Without the key they cannot make the signatures fit. A simple edit or a deleted entry in the middle **is** noticed by the hashes, as long as nobody recalculates them.',
      },
      {
        id: 'ci-09',
        prompt: 'Someone gets into the browser storage. What does **Verify chain** notice right away, before a new entry is added?',
        choices: [
          'They delete the last entry',
          'They delete an entry in the middle',
          'They copy the whole log and read it',
          'They change an entry and recalculate its hash',
        ],
        answer: [1, 3],
        explanation:
          'A gap in the middle breaks a link, and a recalculated hash no longer fits its signature. Without its last entry the log is only shorter, and everything left still fits. To notice that, keep the number of entries somewhere else. Reading changes nothing, so the check cannot see it.',
      },
      {
        id: 'ci-10',
        prompt: 'You change one letter in a text. About how many of the 256 bits of its SHA-256 hash change?',
        choices: ['1', '8', '128', '256'],
        answer: 2,
        explanation:
          'Every bit of the result changes with a chance of one half, so about 128 change. That is why two almost equal texts have hashes that look completely different.',
      },
      {
        id: 'ci-11',
        prompt: 'Both commands seem to hash the same word, but the results differ. Why?',
        code: { lang: 'bash', content: `printf '%s' 'hello' | shasum -a 256\necho 'hello' | shasum -a 256` },
        choices: [
          '`shasum` adds a new random salt each time',
          '`printf` also sends the quotation marks',
          '`printf` also sends the characters `%s`',
          '`echo` adds a line break at the end',
        ],
        answer: 3,
        explanation:
          '`echo` sends six characters: the word and a line break. One extra character gives a completely different hash. `printf` replaces `%s` with the word and sends nothing else. There is no salt: run the same line twice and the hash stays the same.',
      },
      {
        id: 'ci-12',
        prompt: 'The vault stores its ciphertext as base64 text. What does base64 add to the security?',
        choices: [
          'Nothing, because anyone can reverse it',
          'A second layer of encryption over AES-GCM',
          'It hides how long the ciphertext is',
          'It reveals changes to the ciphertext',
        ],
        answer: 0,
        explanation:
          'Base64 only writes bytes as ordinary characters, so they fit into a text field. It has no key and hides nothing, not even the length. All the protection comes from AES-GCM.',
      },
    ],
  },

  // ---------------------------------------------------------------------------
  // Project: security review of a local-first AI app
  // ---------------------------------------------------------------------------
  {
    slug: 'local-first-ai-security-review',
    track: 'security-foundations',
    kind: 'project',
    level: 'intermediate',
    title: 'Security review of an on-device AI app',
    summary:
      'A library wants AI tools on its public computers. In a team of three or four, test two of them like a security team, and tell the library what to do.',
    hours: [20, 30],
    team: 'teams',
    objectives: [
      'Set clear and safe limits for a security test.',
      'Find and rank the threats to an app from its source and its behavior.',
      'Write tests with a clear expected result, run them, and keep the evidence.',
      'Report problems with a severity and a fix that others can check.',
    ],
    prerequisites: [
      'At least two other items of this track, so you know DevTools, IndexedDB and permissions.',
      'A GitHub account for every member. The team works in one shared fork.',
    ],
    uses: {
      packages: ['@localmode/core', '@localmode/react'],
      blocks: [
        '/blocks/privacy/encrypted-vault',
        '/blocks/privacy/pii-redactor',
        '/blocks/chat',
        '/blocks/audio/voice-notes',
        '/blocks/vision/live-tracker',
      ],
      components: [],
      repoPaths: ['apps/ui/src/app/blocks', 'packages/core/src/security', 'packages/react/src', 'apps/ui/next.config.mjs'],
    },
    pinned: true,
    fork: true,
    scenario:
      'A city library wants to offer AI tools on its public computers: a vault for notes, a redactor, a chat, voice notes. They all run in the browser. The board asks your team for an independent review.\n\nPick **two** tools from **Live blocks** on this page. All visitors use the same browser profile on a computer, one after another, and nobody clears it. Your question is always what the next person can find or do.',
    terms: [
      { term: 'Asset', meaning: 'Something worth protecting, for example a stored conversation.' },
      { term: 'Trust boundary', meaning: 'A line in your diagram where data reaches someone you trust less, for example the next visitor.' },
      { term: 'Rules of engagement', meaning: 'The written limits of a security test: what you may test, where, and how.' },
      {
        term: 'STRIDE',
        meaning: 'Six kinds of threat: fake identity, changed data, denied actions, leaked information, blocked service, and gained rights.',
      },
      { term: 'Finding', meaning: 'A test result that matters, with evidence and steps so that others can repeat it.' },
      { term: 'Severity', meaning: 'How bad a finding is: likelihood (1 to 5) × impact (1 to 5).' },
    ],
    milestones: [
      { title: 'Proposal accepted', when: 'Week 1', detail: 'Tools chosen, rules signed by everyone, repository ready.' },
      { title: 'Test plan reviewed', when: 'Week 3', detail: 'Data map, ranked threats and test plan done. Another team or your instructor has commented on it.' },
      { title: 'Tests finished', when: 'Week 5', detail: 'Every test run, evidence saved, findings repeated by a second person.' },
      { title: 'Report and presentation', when: 'Week 6', detail: 'Report and privacy notice finished. Team presentation and individual questions.' },
    ],
    tasks: [
      {
        title: 'Choose two tools and set the rules',
        body:
          'Write a one-page proposal: which two tools, what the library would use them for, what you will test, what you will not test, and who does what.\n\nPut it in your repository. Agree that every change is read by a second team member before it counts.',
        checklist: [
          'Your rules of engagement, signed by every member',
          'A README that says who does what and how you review each other',
        ],
        note: 'Test only your local copy, on your own computers, with made-up data. No load tests, no scans, nothing against servers you do not own.',
        extras: [
          {
            title: 'How much each tool downloads',
            body:
              '- **Encrypted Vault**: nothing.\n- **Live Tracker**: about 30 MB for all four modes.\n- **Chat**: depends on the model. The smallest is SmolLM2 135M with the label wllama, 105 MB.\n- **Voice Notes**: about 150 MB.\n- **PII Redactor**: about 430 MB.\n\nA new browser profile downloads the model again.',
          },
        ],
      },
      {
        title: 'Map the data and rank the threats',
        body:
          'For each tool, find out what it stores, where, in what form and for how long. Use the source of the block and DevTools > **Application**. Then draw where the data goes.\n\nGo through the six STRIDE questions for each tool. For every threat, say who would do it, how they get in, and how severe it is.',
        checklist: [
          'A table of all stored data: place, readable or encrypted, how long it stays',
          'One diagram per tool, with trust boundaries',
          'A ranked threat list for each tool, which also says what 1, 3 and 5 mean',
          'The next user of the computer appears as an attacker',
        ],
        note: 'Ignore the database `__next_debug_channel`: it belongs to your local development server. The files of some chat models are not listed in the Application panel. You can only see them in the used storage.',
        extras: [
          {
            title: 'Where to look in the source',
            body:
              'Each tool has its own folder in `apps/ui/src/app/blocks`. Long files are normal. Do not read them from top to bottom.\n\nSearch the file for `storage`, `persist`, `createAuditLog` and `download`. Functions with names like `useChat` are in `packages/react/src/hooks`. Follow the ones that save something.\n\nThen use the tool in the browser and check that the Application panel agrees with what you read.',
          },
          {
            title: 'The six STRIDE questions',
            body:
              '- **Spoofing**: can someone pretend to be another person or site?\n- **Tampering**: can someone change data without being noticed?\n- **Repudiation**: can someone do something and deny it later?\n- **Information disclosure**: can someone read what they should not?\n- **Denial of service**: can someone stop the tool from working?\n- **Elevation of privilege**: can someone get more rights than they should have?',
          },
        ],
      },
      {
        title: 'Write a test plan and have it reviewed',
        body:
          'Turn your most important threats into at least 8 tests. Each test has steps, the result you expect **if the tool is safe**, and the evidence you will save. Commit the plan before you run the first test.\n\nAnother team or your instructor reviews it. Answer each comment in the repository.',
        checklist: [
          'At least 3 tests about what the last user leaves behind',
          'At least 2 tests that check a promise from the page of the tool',
          'Review comments and your answers',
        ],
        extras: [
          {
            title: 'Example of one test',
            body:
              '- **Threat**: the next user reads the redacted letter (information disclosure).\n- **Steps**: scan a letter with a made-up name, close the tab, open the tool again, search all storage for the name with the snippet of task 4.\n- **Expected if safe**: the name is nowhere.\n- **Evidence**: screenshots of the empty page and of the search.',
          },
        ],
      },
      {
        title: 'Run the tests',
        body:
          'Run each test in a new browser profile and write down what really happened. Tests that need a big model may share a profile if each one uses a new made-up word.\n\nIf a result differs from what you expected, a second team member repeats it on another computer. Only then is it a finding.',
        checklist: [
          'One folder per test with its evidence',
          'Date, browser version and computer for each run',
          'Proof that your search works: it finds a word that you know is stored',
          'The name of the person who repeated each finding',
        ],
        code: [
          {
            lang: 'js',
            caption: 'Console, on the page of the tool: search IndexedDB and Local storage for your word',
            content: SEARCH_SITE_STORAGE,
          },
        ],
        note: 'The browser may ask you to type `allow pasting` first. Upper and lower case count. Use an invented word: a number or a real place can also appear by chance.',
        extras: [
          {
            title: 'If you want to test changed data',
            body:
              'In the Application panel you can delete a stored record and edit Local storage, but you cannot edit an IndexedDB record.\n\nTo change one, write a short script for the Console: open the database, read the record, change one value, and store it with `put`. Then reload the page and use the tool as normal.\n\nSave the script with the evidence. You may get help with it, but you must be able to explain every line.',
          },
        ],
      },
      {
        title: 'Report and present',
        body:
          'Write the report for the library board. Each finding says what happens, how to repeat it, how severe it is and why, and how to fix it, with the place in the code. Say what the library can do itself. List what you found to be fine too.\n\nAdd a privacy notice of at most 200 words to hang near the computers. Present your recommendation in 10 minutes: yes, yes with changes, or no.',
        checklist: [
          'Every statement in the notice names the test that supports it',
          'What your tests cannot show',
          'Every member presents a part',
        ],
      },
    ],
    deliverables: [
      {
        title: 'Team repository',
        detail: 'The link to your fork with the proposal, data map, threats, test plan with review comments, and one evidence folder per test.',
        evidence: 'repo',
      },
      { title: 'Report and privacy notice', detail: 'At most eight pages for the board, plus the notice.', evidence: 'writeup' },
      { title: 'Presentation', detail: '10 minutes and questions, live or recorded.', evidence: 'video' },
      {
        title: 'Individual defense',
        detail: 'Five minutes per member. You explain a finding that a teammate wrote and show its evidence.',
        evidence: 'oral',
      },
    ],
    defense: [
      'Show one of your three most severe findings again, now, in a new browser profile.',
      'Which threat did you rank high but could not test? Why?',
      'Pick a sentence of your privacy notice. Which test supports it?',
      'The code of the tool changes next month. Which of your results could become wrong?',
    ],
    rubric: [
      {
        criterion: 'Data map and threats',
        points: 20,
        excellent: 'The table of stored data is complete and right. Threats are specific to the tools and to a shared computer, and ranked with reasons.',
      },
      {
        criterion: 'Test plan',
        points: 20,
        excellent: 'Every test belongs to a threat, has an exact expected result, and names its evidence. Review comments were used.',
      },
      {
        criterion: 'Tests and evidence',
        points: 25,
        excellent: 'Tests ran in clean profiles and each search was checked. Others can follow the evidence. Each finding was repeated by a second person.',
      },
      {
        criterion: 'Report and privacy notice',
        points: 20,
        excellent: 'Findings can be repeated from the text, severity is justified, fixes point to code, and the notice is true.',
      },
      {
        criterion: 'Teamwork, presentation and defense',
        points: 15,
        excellent: 'Work and reviews from everyone over all weeks. Every member can explain any finding.',
      },
    ],
    aiUse:
      'You may use an AI assistant to explain concepts, to help you read source code, to write small Console scripts and to improve your wording. The tests, the severity ratings and the recommendation must be your team\'s own.',
    evidenceNote:
      'You are graded on evidence from your own computers, on findings that a second person repeated, and on a history of several weeks. Each member is questioned alone about it.',
    stretch: [
      'Fix one finding in your local copy of the code. Hand in the change and the test before and after it.',
      'Review a cloud version of one of your tools with the same six questions. Where does each one carry more risk?',
    ],
  },
];
