/**
 * @file networking.ts
 * @description Networks & Traffic Analysis track: packet captures, HTTP traces
 * and browser tooling applied to a live AI web app.
 */
import type { CodeSnippet, CourseworkItem } from '../types';

/** How to start a separate Chrome that writes its TLS keys to `~/net-lab/keys.log`, per system. */
function chromeWithKeyLog(flags = ''): CodeSnippet[] {
  const extra = flags ? ` ${flags}` : '';
  return [
    {
      lang: 'bash',
      caption: 'macOS (Terminal)',
      content: `mkdir -p "$HOME/net-lab"
export SSLKEYLOGFILE="$HOME/net-lab/keys.log"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --user-data-dir="$HOME/net-lab/profile" --no-first-run${extra} about:blank`,
    },
    {
      lang: 'bash',
      caption: 'Linux',
      content: `mkdir -p "$HOME/net-lab"
export SSLKEYLOGFILE="$HOME/net-lab/keys.log"
google-chrome --user-data-dir="$HOME/net-lab/profile" --no-first-run${extra} about:blank`,
    },
    {
      lang: 'powershell',
      caption: 'Windows (PowerShell)',
      content: `mkdir "$HOME\\net-lab" -Force
$env:SSLKEYLOGFILE = "$HOME\\net-lab\\keys.log"
& "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="$HOME\\net-lab\\profile" --no-first-run${extra} about:blank`,
    },
  ];
}

export const NETWORKING_ITEMS: CourseworkItem[] = [
  {
    slug: 'zero-egress-audit',
    track: 'networking',
    kind: 'lab',
    level: 'intermediate',
    title: 'Audit the "data never leaves the device" claim',
    summary:
      'Record the traffic of a redaction tool that runs in the browser, decrypt it, and decide from evidence whether your text left the computer.',
    hours: [4, 6],
    team: 'individual',
    objectives: [
      'Capture and decrypt your own browser traffic with Wireshark.',
      'Explain which program contacted each host, when, and why.',
      'Test a search method with a control before you trust an empty result.',
      'State what a network audit can and cannot prove.',
    ],
    prerequisites: [
      'Wireshark and Chrome installed. Wireshark must be allowed to capture on your computer.',
      'An unmetered network without a VPN, and 2 GB of free disk space. You will download up to 500 MB.',
      'You know what DNS, TLS and an HTTP request are.',
    ],
    uses: {
      packages: ['@localmode/transformers'],
      blocks: ['/blocks/privacy/pii-redactor'],
      components: [],
      repoPaths: ['apps/ui/src/app/blocks/privacy/pii-redactor/pii-redactor.tsx'],
    },
    scenario:
      'Your company wants a browser tool that removes personal data from documents. The vendor says the text "never leaves the device". The security team wants proof.\n\nYou will audit the [PII Redactor](/blocks/privacy/pii-redactor). It downloads an AI model once and then runs it in your browser. You will record all the traffic, look inside it, and give a verdict.',
    terms: [
      { term: 'PII', meaning: 'Personally identifiable information, such as a name, an email address or a phone number.' },
      { term: 'Packet capture', meaning: 'A recording of everything your network card sent and received. Wireshark saves it as a `.pcapng` file.' },
      { term: 'HAR file', meaning: 'A list of every HTTP request one browser tab made. Chrome DevTools can export it.' },
      { term: 'Key log', meaning: 'A file where the browser writes its TLS keys, so that Wireshark can decrypt the capture.' },
      { term: 'SNI', meaning: 'The host name that the browser sends, readable by anyone, when it opens a TLS connection.' },
      { term: 'Canary', meaning: 'An invented piece of text that exists nowhere else, so finding it proves where your text went.' },
    ],
    tasks: [
      {
        title: 'Start a clean browser that logs its keys',
        body:
          'Wireshark records the whole computer. Quit mail, chat and sync apps, and close every tab except this page.\n\nThen start a second Chrome with an empty profile. It writes its TLS keys to `keys.log`, so Wireshark can decrypt this Chrome only. In it, open `chrome://settings/security` and turn off **Use secure DNS**, so that you can see the DNS lookups. Then tell Wireshark where the key log is.',
        code: chromeWithKeyLog('--disable-quic'),
        checklist: [
          'Open any website and check that `keys.log` grows.',
          'Wireshark: open Preferences, then Protocols, then TLS.',
          'Set "(Pre)-Master-Secret log filename" to your `keys.log`.',
        ],
        note: 'Anyone with `keys.log` can read this recording. Never use your everyday profile, never hand the file in, and delete it when your grade is final.',
        extras: [
          {
            title: 'Where the menus are, and what the flags do',
            body:
              'Preferences is in the **Wireshark** menu on macOS and in the **Edit** menu on Windows and Linux.\n\n`--user-data-dir` gives Chrome its own empty profile. `--disable-quic` makes it use TCP only, which is easier to read in Wireshark.\n\nIf Wireshark lists no network interfaces, it lacks permission. On macOS, install ChmodBPF from the Wireshark disk image. On Windows, install Npcap. On Linux, run `sudo usermod -aG wireshark $USER` and log in again.',
          },
        ],
      },
      {
        title: 'Record the tool at work',
        body:
          'In Wireshark, double-click the interface whose small graph moves when you load a page. It is usually called Wi-Fi or Ethernet. In the new Chrome, open DevTools (F12, or Cmd+Option+I), choose **Network** and tick **Preserve log**.\n\nWrite down the time when each phase starts. You will need it to sort the traffic.',
        checklist: [
          'Page load: open `https://localmode.ai/blocks/privacy/pii-redactor` in the new Chrome and wait 30 seconds.',
          'Model download: click **Load sample**, then **Scan for PII**. Wait for the result.',
          'Use: scan three texts of your own, each with a new fake name, email and number.',
          'Control: paste the two lines below into the DevTools **Console**.',
          'Stop Wireshark, save the capture, and export the HAR with the **Export HAR** icon in Network.',
        ],
        note: 'Do not close or reload the page yet. You need it in the next task.',
        code: [
          {
            lang: 'js',
            caption: 'Control: you send this word on purpose, so your search must find it. The second line gets a 405 error, but the word is sent.',
            content:
              "await fetch('https://example.com/?q=control-7391', { mode: 'no-cors' });\nawait fetch('https://example.com/', { method: 'POST', mode: 'no-cors', body: 'control-7391' });",
          },
        ],
        extras: [
          {
            title: 'If the console refuses to paste',
            body: 'Chrome asks you to type `allow pasting` first. Type it, press Enter, and paste again.',
          },
          {
            title: 'If your capture is too big to upload',
            body:
              'The model download is almost all of the file. Click one of its packets, open "Transmission Control Protocol" in the lower panel, and read the **Stream index**.\n\nFilter `!(tcp.stream == N)` with that number. Then choose **File, Export Specified Packets** and save the displayed packets. Write in your evidence sheet what you left out.',
          },
        ],
      },
      {
        title: 'Go offline with the page still open',
        body:
          'Turn off Wi-Fi and unplug any cable. Scan one more text of your own. Do it now, before the analysis: the page does not load again without a network.',
        checklist: ['Screenshot taken that shows your text, the scan status and the **Offline** badge.'],
      },
      {
        title: 'List every host',
        body:
          'Make a table with one row per host name that your new Chrome contacted: the phase, the purpose, the size, and where you saw it. Put other programs together in one last row.\n\nLook in three places: DNS lookups, SNI names and the HAR. The three lists will not match. Explain each difference.',
        code: [
          {
            lang: 'text',
            caption: 'Wireshark filters, one at a time: DNS questions, TLS connections with SNI, decrypted requests, decrypted requests that send data, requests without TLS',
            content:
              'dns.flags.response == 0\ntls.handshake.extensions_server_name\nhttp2.headers.method\nhttp2.headers.method == "POST"\nhttp.request',
          },
        ],
        checklist: [
          'Every host has a phase and a purpose.',
          'Every difference between the three lists is explained.',
          'Every request made while you scanned your own texts is explained.',
        ],
        extras: [
          {
            title: 'Hint: make the names easy to read',
            body:
              'Click a packet, find the field "Server Name" in the lower panel, right-click it and choose **Apply as Column**. Now every host name is in the packet list.\n\nIn DevTools, right-click a column header and add **Domain**. For the size per server, use **Statistics, Conversations, TCP** in Wireshark. It lists IP addresses, so match them with your Server Name column.\n\nA small gear in DevTools marks a request made by the site\'s service worker, a script that can fetch files for the page. The same file can then appear twice.\n\nIf `http2` shows nothing at all, check the key log path in task 1. If only some connections stay encrypted, another program made them.',
          },
        ],
      },
      {
        title: 'Search for your canaries',
        body:
          'First find the control word. If your search cannot find a word that you know was sent, an empty result means nothing. When it works, use the same search for your canaries.\n\nThen repeat one search without the keys: empty the key log field in Wireshark and look for the control word again. Explain what you see.',
        checklist: [
          'Control word found in the HAR and in the decrypted capture.',
          'Every canary searched in both, with the result written down.',
          'Every POST request after your first own scan read in full and explained.',
          'Same search tried without the keys.',
        ],
        extras: [
          {
            title: 'How to search in Wireshark',
            body:
              'Choose **Edit, Find Packet**. Change **Display filter** to **String**, then **Packet list** to **Packet details**. This searches the decrypted text. "Packet bytes" searches the encrypted bytes.\n\nOnly packets on the screen are searched, so clear the filter bar first. If the search is slow, hide only the model download, as in task 2. Search for one word at a time: a space can be sent as `%20`.\n\nWireshark cuts long lines in this view, so the search can miss a word in a long text. To read a whole request, right-click it and choose **Follow, HTTP2 Stream**. POST bodies are there too.\n\nSearch the HAR in a text editor. The DevTools search skips request bodies.',
          },
        ],
      },
      {
        title: 'Write the verdict',
        body:
          'Write one page for the security team. Does your evidence support "never leaves the device"? Say what the offline test shows about where the work happens. Say what the other traffic was, and name two things your audit cannot show.',
      },
    ],
    deliverables: [
      {
        title: 'Recordings',
        detail: 'The `.pcapng` (about 500 MB, or the smaller copy from task 2) and the HAR. Not `keys.log` itself, only its SHA-256 (`shasum -a 256`, or `Get-FileHash` on Windows).',
        evidence: 'capture',
      },
      {
        title: 'Evidence sheet',
        detail: 'Your phase times, the host table, and the search log: each word, where you searched, and the result. Add the offline screenshot.',
        evidence: 'measurement',
      },
      {
        title: 'Verdict',
        detail: 'One page for the security team.',
        evidence: 'writeup',
      },
      {
        title: 'Defense recording',
        detail: 'Five minutes in your own capture. Apply two filters and answer two of the questions below.',
        evidence: 'video',
      },
    ],
    defense: [
      'Find the control word in your capture, with and without the keys. What changed?',
      'Pick one request that you did not cause. Who sent it, and how do you know that it does not carry your text?',
      'Show a host that is in your DNS list but not in your HAR. Why is it missing there?',
      'Name a way a dishonest page could leak text that your audit would miss.',
    ],
    rubric: [
      { criterion: 'Recording', points: 20, excellent: 'Separate profile, all phases with times, the control sent, and the capture decrypts.' },
      { criterion: 'Host table', points: 25, excellent: 'Every host has a phase and a purpose. The differences between DNS, SNI and HAR are explained.' },
      { criterion: 'Canary search', points: 25, excellent: 'The control was found first. All canaries were searched in both files. Every POST after the first own scan was read in full.' },
      { criterion: 'Verdict', points: 15, excellent: 'Follows from the evidence, includes the offline test, separates other traffic, and names two real limits.' },
      { criterion: 'Defense', points: 15, excellent: 'Finds things quickly in their own capture and answers from it.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain Wireshark filters, TLS or HTTP headers. The recording, the table and the verdict must come from your own session.',
    evidenceNote:
      'Hosts, times and sizes differ for every computer, network and day. Your instructor compares your table with your capture and HAR, and asks you to find things in them.',
    stretch: [
      'Write a script with `tshark` that builds the host table from your capture.',
      'Read `apps/ui/public/network-monitor.js`. What can the site\'s own network indicator see, and what does it miss?',
    ],
  },
  {
    slug: 'model-download-har',
    track: 'networking',
    kind: 'homework',
    level: 'intro',
    title: 'What happens when a browser downloads an AI model',
    summary:
      'Record one model download in Chrome, follow the redirects, read the headers and calculate how fast your download really was.',
    hours: [3, 4],
    team: 'individual',
    objectives: [
      'Record a HAR file and find any request in it.',
      'Follow a redirect and explain why it is there.',
      'Explain common response headers using real values.',
      'Calculate throughput and compare it with a speed test.',
    ],
    prerequisites: [
      'Chrome.',
      'An unmetered network: up to 500 MB for the model, and up to 1 GB for each speed test.',
    ],
    uses: {
      packages: ['@localmode/transformers'],
      blocks: ['/blocks/text-insights/sentiment-analyzer'],
      components: [],
      repoPaths: [
        'apps/ui/src/app/blocks/text-insights/sentiment-analyzer/sentiment-analyzer.tsx',
        'packages/transformers/src/provider.ts',
        'packages/transformers/src/implementations/classifier.ts',
      ],
    },
    scenario:
      'A product manager asks: "When a user clicks Analyze for the first time, what travels over the network, and how long does it take?" Nobody knows, so you will measure it.\n\nThe [Sentiment Analyzer](/blocks/text-insights/sentiment-analyzer) runs an AI model in your browser. The model is not part of the page. The first click on **Analyze** downloads it from Hugging Face, a site that hosts AI models.',
    terms: [
      { term: 'HAR file', meaning: 'A list of every request the browser made, with headers and times. Chrome DevTools can export it.' },
      { term: 'Redirect', meaning: 'An answer that says "the file is somewhere else". The new address is in the `Location` header.' },
      { term: 'CDN', meaning: 'A content delivery network: many servers around the world that hold copies of files close to users.' },
      { term: 'Throughput', meaning: 'How much data arrives per second, usually in megabits per second (Mbit/s). One byte is 8 bits.' },
    ],
    tasks: [
      {
        title: 'Record the download',
        body:
          'Use a new Chrome profile, so that nothing is stored yet. Click your profile picture, add a profile and do not sign in. Stay in one tab: DevTools records only that tab.\n\nOpen DevTools (F12, or Cmd+Option+I on macOS) and choose **Network**. Tick **Preserve log** and leave **Disable cache** off. Then open **Application**, choose **Service workers** and tick **Bypass for network**. Otherwise most requests appear twice.',
        checklist: [
          'Type `localmode.ai/blocks/text-insights/sentiment-analyzer` in the address bar. Write down the model size it shows.',
          'Click **Load samples**, then **Analyze**. Write down the seconds shown when all 6 texts are done.',
          'Right-click a column header, add **Protocol**, and take a screenshot with the totals at the bottom.',
          'Export the HAR with the download icon in the Network toolbar.',
          'Right away, run three [speed tests](https://speed.cloudflare.com) in another tab. Write down speeds and server location.',
        ],
        note: 'Download the model once or twice, not more. Leave the filter box empty when you export: the HAR contains only the listed requests. To continue later, drag your HAR into an empty Network panel.',
      },
      {
        title: 'Follow the redirects',
        body:
          'Type `Xenova` in the Network filter box to see the requests for the model files. For most files, the first answer is not the file. It is a redirect, and the browser goes to the new address by itself.\n\nClick each request and look at **Headers**. Then explain what 302 and 307 mean, and why a site would send large files from another host.',
        checklist: [
          'Table with one row per file: first status, `Location` host, final status, protocol.',
          'Rows marked "same host" or "other host". A `Location` starting with `/` means the same host.',
        ],
        extras: [
          {
            title: 'Hint: one file appears several times',
            body:
              'For some files the code first asks for a single byte, to learn the size. These requests have `Range: bytes=0-0` under **Request headers** and end with status 206. Leave them and their redirects out of your table. The real download ends with status 200.',
          },
          {
            title: 'Hint: the final request is hard to find',
            body:
              'The address after a redirect may not contain the word `Xenova`. Clear the filter, click **Size** twice and scroll to the top. Or type the host from the `Location` value into the filter box.\n\nLook at the long text after the `?` in that address. Words such as `Expires` and `Signature` tell you what kind of link it is.',
          },
        ],
      },
      {
        title: 'Read the headers of the largest file',
        body:
          'The largest file has two answers: the redirect and the file itself. Put their headers side by side. Some headers appear in only one of them, and that is worth explaining.\n\nFor each header, write one sentence about what this value tells you. A general definition is not enough.',
        checklist: [
          '`Content-Length`, `Content-Type` and `Location`',
          '`ETag` and `Cache-Control`',
          '`Accept-Ranges` and `Access-Control-Allow-Origin`',
          '`X-Linked-Size` on the redirect, compared with `Content-Length` on the file',
        ],
      },
      {
        title: 'Calculate your throughput',
        body:
          'Open **Timing** for the largest file. "Content Download" is the time the data itself took. Calculate two numbers: the throughput of this file, and the throughput of the whole model.\n\nThe whole model takes from the start of the first model request to the last byte of the largest file. **Timing** shows "Started at" for each request.\n\nCompare both numbers with your speed tests and explain why they differ.',
        checklist: [
          'Both calculations shown step by step.',
          'Both numbers next to the three speed tests.',
          'Two reasons for the difference, each with a number from your HAR.',
        ],
        extras: [
          {
            title: 'Formula and example',
            body:
              'Throughput in Mbit/s = bytes × 8 ÷ seconds ÷ 1,000,000.\n\nExample: 150,000,000 bytes in 12 seconds is 150,000,000 × 8 ÷ 12 ÷ 1,000,000 = 100 Mbit/s.',
          },
          {
            title: 'Hint: reasons to consider',
            body:
              '- A speed test uses several connections at once.\n- A new connection starts slowly and speeds up.\n- The speed-test server may be nearer than the CDN server.\n- Redirects and new connections cost time before any data arrives.',
          },
        ],
      },
      {
        title: 'Check the size and the second visit',
        body:
          'Add up the **Size** of all model files. Compare the total with the size that the page shows. Which file did the browser really ask for, and why that one? The model has [several versions](https://huggingface.co/Xenova/distilbert-base-uncased-finetuned-sst-2-english/tree/main/onnx) to choose from.\n\nThe answer is in the code. Look for `quantized` in `packages/transformers/src/provider.ts` and for `dtype` in `packages/transformers/src/implementations/classifier.ts`.',
        checklist: [
          'Total bytes, the size on the page, and the file and code lines behind the difference.',
          'Clear the log, open the page again and click **Analyze**. Which model files are requested now?',
        ],
        extras: [
          {
            title: 'What "quantized" means',
            body:
              'A model is a long list of numbers. `fp32` stores each number in 32 bits. `q8` rounds it to 8 bits, which makes the file about four times smaller and slightly less exact. This is called quantization. A model on Hugging Face often has a file for each version.',
          },
        ],
      },
    ],
    deliverables: [
      { title: 'HAR file and screenshot', detail: 'From your own download in the new profile.', evidence: 'file' },
      {
        title: 'Report',
        detail: 'Two pages: the redirect table, the header table, both calculations, the speed tests, and what you found about the size and the second visit.',
        evidence: 'writeup',
      },
      {
        title: 'Defense recording',
        detail: 'Five minutes. Drag your HAR into the Network panel, show one redirect, and answer two of the questions below.',
        evidence: 'video',
      },
    ],
    defense: [
      'Show the redirect of the largest file in your HAR. Which header told the browser where to go?',
      'Your throughput and your speed test differ. Show the numbers in your HAR that explain it.',
      'Which model file did the browser ask for, and which line of code decided that?',
      'If you open the page again tomorrow and click Analyze, which requests happen again?',
    ],
    rubric: [
      { criterion: 'Recording', points: 15, excellent: 'New profile. The HAR contains every redirect and matches the screenshot.' },
      { criterion: 'Redirects', points: 25, excellent: 'Every model file is in the table. 302, 307 and the move to another host are explained correctly.' },
      { criterion: 'Headers', points: 20, excellent: 'Both answers compared, missing headers explained, and each sentence is about the real value.' },
      { criterion: 'Throughput and size', points: 25, excellent: 'Calculations are correct, use HAR numbers and are compared with the speed tests. The size difference is traced to the file name and the code.' },
      { criterion: 'Defense', points: 15, excellent: 'Finds things quickly in their own HAR and answers from it.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain status codes and headers, and to check your arithmetic. The HAR, the speed tests and the explanations of your numbers must be yours.',
    evidenceNote:
      'Redirect addresses, times and speeds depend on your network, place and time. Your instructor compares your tables with your HAR and asks you to find values in it.',
    stretch: [
      'Set DevTools throttling to Slow 4G, start the download and look at the panel after 60 seconds. A HAR leaves out unfinished downloads. What did the throttling change?',
      'Write a script that reads any HAR and prints its redirects and the bytes per host.',
    ],
  },
  {
    slug: 'dns-tls-transport',
    track: 'networking',
    kind: 'homework',
    level: 'intro',
    title: 'DNS, TCP and TLS behind one click',
    summary:
      'Capture one click and find every step before the first useful byte: the name lookup, the connection, the encryption, and the time each one costs.',
    hours: [4, 6],
    team: 'individual',
    objectives: [
      'Look up DNS records and explain TTL and CNAME.',
      'Find the TCP and TLS handshakes in your own capture.',
      'Count round trips and measure what they cost.',
      'Explain why this site asks the browser for cross-origin isolation.',
    ],
    prerequisites: [
      'Wireshark and Chrome installed. Wireshark must be allowed to capture on your computer.',
      'A terminal with `curl` and `openssl`. On Windows, use Git Bash.',
      '`dig` on macOS and Linux, or PowerShell on Windows.',
    ],
    uses: {
      packages: ['@localmode/wllama'],
      blocks: ['/blocks/device/gguf-explorer'],
      components: [],
      repoPaths: ['apps/ui/next.config.mjs', 'packages/wllama/src/utils.ts'],
    },
    scenario:
      'You click a button and data appears. In between, the browser finds the server, connects to it and sets up encryption. Each step needs a trip to the server and back, and on a slow network you can feel it.\n\nYou will take one click apart. In the [GGUF Explorer](/blocks/device/gguf-explorer), clicking a model card reads the start of a model file from Hugging Face.',
    terms: [
      { term: 'TTL', meaning: 'Time to live: how many seconds a DNS answer may be reused.' },
      { term: 'CNAME', meaning: 'A DNS record that says "this name is really that other name".' },
      { term: 'Round trip (RTT)', meaning: 'The time for a message to reach the server and for the answer to come back.' },
      { term: 'SNI', meaning: 'The host name that the browser sends when it opens a TLS connection.' },
      { term: 'ALPN', meaning: 'The part of the TLS handshake where both sides agree on HTTP/1.1 or HTTP/2.' },
      { term: 'QUIC', meaning: 'A newer transport on top of UDP, used by HTTP/3. It connects and encrypts in one step.' },
    ],
    tasks: [
      {
        title: 'Ask DNS',
        body:
          'Run the commands below. In each answer, find the TTL, the record type and the value.\n\nThen explain three things: what happened to the TTL when you asked again, how the answers of the two public resolvers (`1.1.1.1` and `8.8.8.8`, servers that answer DNS questions) compare, and which name is only an alias for another one.',
        code: [
          {
            lang: 'bash',
            caption: 'macOS and Linux',
            content:
              'dig +noall +answer localmode.ai\ndig +noall +answer huggingface.co\nsleep 20; dig +noall +answer huggingface.co\ndig +noall +answer cdn.jsdelivr.net\ndig @1.1.1.1 +noall +answer cdn.jsdelivr.net\ndig @8.8.8.8 +noall +answer cdn.jsdelivr.net',
          },
          {
            lang: 'powershell',
            caption: 'Windows (PowerShell)',
            content:
              'Resolve-DnsName localmode.ai -Type A\nResolve-DnsName huggingface.co -Type A -DnsOnly\nStart-Sleep 20; Resolve-DnsName huggingface.co -Type A -DnsOnly\nResolve-DnsName cdn.jsdelivr.net -Type A\nResolve-DnsName cdn.jsdelivr.net -Type A -Server 1.1.1.1\nResolve-DnsName cdn.jsdelivr.net -Type A -Server 8.8.8.8',
          },
        ],
        checklist: ['All output saved in `dns.txt`.', 'TTL, resolver comparison and alias explained, one or two sentences each.'],
        extras: [
          {
            title: 'If the TTL went up, or the resolvers agree',
            body:
              'Both can happen. When a TTL runs out, the resolver fetches a new copy. A public resolver also has many servers, and each one keeps its own copies. Ask a few more times and explain what you see.\n\nTwo resolvers can also give different answers and both be right. A site can choose its answer by the place the question comes from, or share its visitors between companies.',
          },
        ],
      },
      {
        title: 'Capture one click',
        body:
          'Start a second Chrome that writes its TLS keys to a file. Wireshark needs these keys to show the encrypted part.\n\nIn that Chrome, open `chrome://settings/security` and turn off **Use secure DNS**. Otherwise your DNS lookups are hidden inside HTTPS.',
        code: chromeWithKeyLog(),
        checklist: [
          'Quit other programs and any VPN. Wireshark records everything your computer sends.',
          'Wireshark: Preferences, Protocols, TLS. Set "(Pre)-Master-Secret log filename" to `keys.log`.',
          'Start the capture on the interface you use for the internet, for example Wi-Fi.',
          'In the new Chrome, type `localmode.ai/blocks/device/gguf-explorer`. Click the card **Mistral 7B v0.3** once.',
          'When the model details appear, stop and save the `.pcapng` file.',
        ],
        note: 'Do not click **Download to cache**. It downloads the whole model, more than 4 GB. Keep `keys.log` private. You need it for the defense, so delete it after that.',
        extras: [
          {
            title: 'Where to find Preferences',
            body:
              'Preferences is in the **Wireshark** menu on macOS and in the **Edit** menu on Windows and Linux.\n\nThe Wireshark start page shows a small graph for each interface. Choose the one that moves when you load a page.',
          },
          {
            title: 'If you need a second try',
            body:
              'Quit the new Chrome, delete the folder `net-lab/profile` and repeat every step of this task. A browser remembers servers it has used, so a second click can skip steps you need to see.',
          },
        ],
      },
      {
        title: 'Find the handshakes',
        body:
          'The click uses two servers: `huggingface.co`, and the host it redirects to. The first filter finds the first one. The second filter finds the redirect: its `location` header names the second host. Put that name into the first filter.\n\nRight-click a Client Hello, choose **Follow, TCP Stream** and close the window that opens. Now you see only this connection, from its first packet.\n\nThe certificate is encrypted. Wireshark can show it only with your keys.',
        code: [
          {
            lang: 'text',
            caption: 'Wireshark filters, one at a time: Client Hello, redirect, chosen HTTP version, certificate',
            content:
              'tls.handshake.extensions_server_name contains "huggingface.co"\nhttp2.headers.status == 302 || http3.headers.status == 302\ntls.handshake.type == 8\ntls.handshake.type == 11',
          },
          {
            lang: 'bash',
            caption: 'The certificate from the terminal. Run it again with the second host.',
            content: 'name=huggingface.co\nopenssl s_client -connect "$name:443" -servername "$name" -alpn h2 </dev/null',
          },
        ],
        checklist: [
          'Table for both hosts: SNI, TLS version, cipher, ALPN offered, ALPN chosen.',
          'Both certificates, in Wireshark and in `openssl`: who it is for, who issued it.',
          'For both hosts, the time from SYN to SYN-ACK. This is about one round trip.',
        ],
        extras: [
          {
            title: 'Where to read each value',
            body:
              '- TLS version: in the Server Hello, open the extension `supported_versions`. The **Version** line above it always says TLS 1.2, so that old network devices accept the packet.\n- Cipher: **Cipher Suite** in the Server Hello. `openssl` may get a different one, because it offers a different list.\n- ALPN: the extension `application_layer_protocol_negotiation`. The offer is in the Client Hello, the choice in the Encrypted Extensions.\n- Certificate: open the first `signedCertificate`, then `subject` and `issuer`.',
          },
          {
            title: 'If a connection has no TCP handshake',
            body:
              'Then it probably uses QUIC. Type `quic` in the filter bar. QUIC has no SYN packets, and its TLS messages are inside the QUIC packets.\n\nA browser usually starts with TCP. If a server sends the header `alt-svc: h3=":443"`, the browser may use QUIC for the next connection. If you see QUIC, note it in your table. It is a correct result. Use the time from the first Initial packet to the first answer as the round trip.',
          },
        ],
      },
      {
        title: 'Draw the timeline and count round trips',
        body:
          'Draw everything from the first DNS question to the first bytes of the model file. Put the browser on the left and the servers on the right. Draw one arrow per step and write the real time from your capture next to it.\n\nThen count the round trips. How much of the total time was setup? Setup means DNS, TCP and TLS for both servers.',
        code: [
          {
            lang: 'text',
            caption: 'Wireshark filters: DNS questions and answers, first bytes of the model file',
            content: 'dns\nhttp2.headers.status == 206 || http3.headers.status == 206',
          },
          {
            lang: 'bash',
            caption: 'Measure one connection from the terminal. Run it five times.',
            content:
              "curl -s -o /dev/null -w 'dns %{time_namelookup}  tcp %{time_connect}  tls %{time_appconnect}  first-byte %{time_starttransfer}\\n' 'https://huggingface.co/api/models?limit=1'",
          },
        ],
        checklist: [
          'Timeline shows DNS, TCP, TLS, request and redirect, then the second connection.',
          'Setup time given in milliseconds and in percent of the total.',
          'TCP step and TLS step of each of the five `curl` runs, compared with your capture.',
          'Answered: how many round trips would QUIC save here?',
        ],
        extras: [
          {
            title: 'If you see no DNS question for a host',
            body:
              'Your computer still had the answer from before, or Chrome asked over HTTPS. Check that **Use secure DNS** is off, wait two minutes and make a new capture.',
          },
          {
            title: 'How to read the curl numbers',
            body:
              'Each number is counted from the start, in seconds. The TLS step alone is `tls` minus `tcp`, and the TCP step is `tcp` minus `dns`.\n\nA new TCP connection needs one round trip and TLS 1.3 needs one more. QUIC does both in one.',
          },
        ],
      },
      {
        title: 'Explain two headers of this site',
        body:
          'The site sends two headers that isolate its pages from other sites. Find them, and read the comment about them in `apps/ui/next.config.mjs`.\n\nThen run the console line on a localmode.ai page and on `https://example.com`. If Chrome blocks pasting, type `allow pasting` first. Read `defaultThreadCount()` in `packages/wllama/src/utils.ts`. How many threads would a model use on your computer with isolation, and how many without?',
        code: [
          { lang: 'bash', caption: 'The headers', content: 'curl -sI https://localmode.ai/ | grep -i "^cross-origin"' },
          {
            lang: 'js',
            caption: 'In the DevTools console, on both sites',
            content: '[self.crossOriginIsolated, typeof SharedArrayBuffer, navigator.hardwareConcurrency]',
          },
        ],
        checklist: [
          'Both headers named, with what each one does.',
          'Console results from both sites.',
          'Both thread counts, and what a user would notice.',
        ],
      },
    ],
    deliverables: [
      { title: 'Capture', detail: 'The `.pcapng` of your click, and `dns.txt`. Do not hand in `keys.log`.', evidence: 'capture' },
      {
        title: 'Worksheet',
        detail: 'The DNS explanations, the handshake table, the timeline with real times, and your answer about the two headers. Add screenshots of the decrypted certificate and redirect, because your instructor does not have your keys.',
        evidence: 'writeup',
      },
      { title: 'Defense', detail: 'Five minutes, live or recorded, in your own capture. Answer two of the questions below.', evidence: 'oral' },
    ],
    defense: [
      'Show the ClientHello for the second host. What can someone on your Wi-Fi read in it without your keys?',
      'What happened to the TTL when you asked the same question again, and why?',
      'Point to each round trip in your capture between the first SYN and the first model bytes.',
      'What becomes slower on this site if the two headers are removed, and why?',
    ],
    rubric: [
      { criterion: 'DNS', points: 15, excellent: 'Own output. TTL, resolver differences and the alias are explained correctly.' },
      { criterion: 'Handshakes', points: 30, excellent: 'Both hosts found in the capture. The table is correct and the certificate matches `openssl`.' },
      { criterion: 'Timeline and round trips', points: 25, excellent: 'Right order, real times, round trips counted correctly, and setup share calculated.' },
      { criterion: 'Headers and isolation', points: 15, excellent: 'Links the headers to isolation, isolation to threads, and threads to speed, with own numbers.' },
      { criterion: 'Defense', points: 15, excellent: 'Finds things quickly in their own capture and answers from it.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain DNS records, TLS messages and filters. The capture, the times, the drawing and the explanations of what you saw must be yours.',
    evidenceNote:
      'Addresses, TTLs, times and even the second host depend on where and when you run this. Your instructor compares your worksheet with your capture.',
    stretch: [
      'Run `dig +trace localmode.ai` and name each server that was asked, from the root down.',
      'Run `curl -sI` with an iPhone user agent (`-A`). Which header changes? Find the rule and the reason in `apps/ui/next.config.mjs`.',
      'Find a QUIC Initial packet and explain why Wireshark can read its SNI without your keys.',
    ],
  },
  {
    slug: 'gguf-range-requests',
    track: 'networking',
    kind: 'lab',
    level: 'intermediate',
    title: 'Read the header of a 4 GB file with range requests',
    summary:
      'Watch a browser read only the start of a huge model file, repeat it with curl, decode the bytes by hand, and test the server against the HTTP standard.',
    hours: [3, 5],
    team: 'individual',
    objectives: [
      'Explain range requests and the status codes 206 and 416.',
      'Check a claim on a page against your own measurement, and explain the result from code.',
      'Decode binary data by hand, including little-endian numbers.',
      'Compare what a real server does with what the standard says.',
    ],
    prerequisites: [
      'Chrome, Python 3, and a terminal with `curl` and `xxd`. On Windows, use Git Bash.',
      'You know what a byte, a hexadecimal number and an HTTP header are.',
    ],
    uses: {
      packages: ['@localmode/wllama'],
      blocks: ['/blocks/device/gguf-explorer'],
      components: [],
      repoPaths: [
        'apps/ui/src/app/blocks/device/gguf-explorer/gguf-explorer.tsx',
        'packages/wllama/src/compat.ts',
        'packages/wllama/src/gguf.ts',
      ],
    },
    scenario:
      'AI model files in the GGUF format are often several gigabytes. Before a user downloads one, an app wants to show what is inside. HTTP allows this with a **range request**: the client asks for some bytes of the file, not all of it.\n\nThe [GGUF Explorer](/blocks/device/gguf-explorer) does this when you click a model card, and the page says how much it reads. You will measure it, and then do the same by hand.',
    terms: [
      { term: 'GGUF', meaning: 'A file format for AI models. The file starts with a header that describes the model.' },
      { term: '206 Partial Content', meaning: 'The status code for an answer that contains only the bytes you asked for.' },
      { term: '`Content-Range`', meaning: 'The response header that says which bytes were sent and how large the whole file is.' },
      { term: 'Little-endian', meaning: 'The smallest part of a number comes first. The bytes `03 00 00 00` mean 3.' },
      { term: 'Tokenizer', meaning: 'The word list that a language model uses to split text. It is stored in the header.' },
    ],
    tasks: [
      {
        title: 'Predict, then measure',
        body:
          'Before you open the page, write down your prediction: how many requests and bytes does an app need to describe a 4 GB model? A wrong guess costs no points.\n\nSet up DevTools as listed below. Then open the [GGUF Explorer](/blocks/device/gguf-explorer) in the same tab. Click the cards **Mistral 7B v0.3**, **Llama 3.1 8B** and **SmolLM2 135M**, one after the other. Wait for the details each time.',
        checklist: [
          'Prediction written before you opened the page.',
          'In **Application**, **Service workers**: **Bypass for network** ticked, so that you see the real answers.',
          'In **Network**: **Preserve log** ticked, and `gguf` typed in the filter box.',
          'Table: model, number of 206 answers, total bytes, file size from `Content-Range`, percent read.',
          'HAR exported. It shows `Range`, `Content-Range` and `Content-Length` for each 206 answer.',
        ],
        note: 'Do not click **Download to cache**. It downloads the whole model.',
        extras: [
          {
            title: 'How to read the rows and export the HAR',
            body:
              'Each request shows two rows. The first is a 302, which sends the browser to a file server. The second is the 206 with the bytes, and its name is a long code. Count only the 206 rows.\n\nTo export, click the download icon at the top of the Network panel. The HAR also contains the bytes, so it is about 20 MB.',
          },
        ],
      },
      {
        title: 'Explain your numbers from the code',
        body:
          'Compare the table with your prediction and with the text on the page.\n\nThen follow the code. Start in the **Code** tab of the block, at `handleCuratedClick`, and go on in `packages/wllama/src`. There, `parseGGUFMetadata()` leaves the reading to the library `@huggingface/gguf`. Open [its code](https://unpkg.com/@huggingface/gguf@0.1.18/dist/index.js) and find the lines that decide how many bytes to ask for, and when to ask again.',
        checklist: [
          'The path from the click to the request, as a list of function names.',
          'The line of library code that explains the size of each request.',
          'Why each of the three models needs its number of requests.',
          'Your view, with a calculation: is this a good size for a phone with 5 Mbit/s?',
        ],
        extras: [
          { title: 'Hint: where to look in the library', body: 'Search the file for `Range:`. Then look up the constant used on the line above it. To see when the library asks for more bytes, find the places that call this function.' },
          {
            title: 'Hint: why the models differ',
            body:
              'The header contains the tokenizer. Compare the vocabulary size that the page shows for each model. Some tokenizers also store a long list of rules for joining word parts.\n\nThe headers end at byte 757,971 (Mistral), 7,840,907 (Llama) and 1,785,944 (SmolLM2). How many requests would you expect from that? If you measured more, look at when the library asks again.',
          },
        ],
      },
      {
        title: 'Repeat it with curl',
        body:
          'Now ask for the bytes yourself. The first command shows two blocks of headers, because `-L` follows the 302 to the file server. Read the file size in the last block. The second command gets the first 4,096 bytes. In the third, put a range that the browser used for Mistral in task 1.\n\nRanges include both ends, so `0-4095` is 4,096 bytes.',
        code: [
          {
            lang: 'bash',
            caption: 'Run in one terminal, so that $URL stays set',
            content:
              "URL='https://huggingface.co/bartowski/Mistral-7B-Instruct-v0.3-GGUF/resolve/main/Mistral-7B-Instruct-v0.3-Q4_K_M.gguf'\n\ncurl -sIL \"$URL\"\ncurl -sL -r 0-4095 -D headers.txt -o head.bin \"$URL\"\ncurl -sL -r PUT-YOUR-RANGE-HERE -o browser.bin -w '%{http_code}, %{size_download} bytes, %{time_total} s\\n' \"$URL\"\n\nls -l head.bin browser.bin",
          },
        ],
        checklist: [
          'Both downloads answered with 206. For `head.bin`, look in `headers.txt`.',
          'Both files have exactly the size you asked for.',
          'SHA-256 of both files, from `shasum -a 256` or `sha256sum`.',
        ],
      },
      {
        title: 'Decode the header by hand',
        body:
          'A GGUF file starts with four letters, then a version (4 bytes), the number of tensors (8 bytes) and the number of metadata entries (8 bytes). All numbers are little-endian.\n\nDecode these fields from the hex dump, then the first metadata entry. Show your steps for two numbers. Use the Python line only to check yourself.',
        code: [
          { lang: 'bash', caption: 'Hex dump', content: 'xxd -l 96 head.bin' },
          {
            lang: 'bash',
            caption: 'Check (on Windows, type python instead of python3)',
            content: 'python3 -c "import struct; b=open(\'head.bin\',\'rb\').read(); print(b[:4], struct.unpack(\'<IQQ\', b[4:24]))"',
          },
        ],
        checklist: [
          'The four fields marked in the hex dump and decoded.',
          'First entry decoded: key length, key, value type, value.',
          'Your numbers match the Python check, and the first entry matches the page.',
        ],
        extras: [
          {
            title: 'How a metadata entry is stored',
            body:
              '- Length of the key, 8 bytes.\n- The key, as text.\n- Type of the value, 4 bytes. Type 8 means text.\n- The value. Text is stored as its length in 8 bytes, then the letters.\n\nA tensor is a block of numbers. The model\'s weights are stored in tensors.',
          },
        ],
      },
      {
        title: 'Try unusual ranges',
        body:
          'The HTTP standard, [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), says what a server should do with unusual ranges. Run each command once. The last block of headers is the answer that counts. `--max-filesize` stops curl if the server tries to send the whole file, so never remove it.\n\nFor each case write what you asked, what the standard says, what the server did, and whether that is allowed.',
        code: [
          {
            lang: 'bash',
            caption: 'Last 100 bytes; two ranges; a range after the end; a condition that does not match',
            content: `curl -sL --max-filesize 100000 --max-time 20 -D - -o out.bin -r -100 "$URL"

curl -sL --max-filesize 100000 --max-time 20 -D - -o out.bin -r 0-99,200-299 "$URL"

curl -sL --max-filesize 100000 --max-time 20 -D - -o out.bin -r 9999999999-10000000099 "$URL"

curl -sL --max-filesize 100000 --max-time 20 -D - -o out.bin -r 0-99 -H 'If-Range: "wrong"' "$URL"`,
          },
        ],
        checklist: ['Four answers recorded: status, `Content-Length`, and `Content-Range` if it is there.', 'Each compared with the right section of the standard.', 'One surprise explained: what could go wrong for a client?'],
        extras: [
          {
            title: 'Which section covers which case',
            body:
              '- All cases: section 14.2. How ranges are written: 14.1.2.\n- Status 206: section 15.3.7. Status 416: section 15.5.17.\n- `If-Range`: section 13.1.5. It means: send the range only if the file is still this version.\n\nIn the standard, MUST means required. SHOULD means recommended. MAY means allowed.',
          },
        ],
      },
    ],
    deliverables: [
      { title: 'Measurements', detail: 'Your HAR, the table from task 1, and your prediction.', evidence: 'measurement' },
      { title: 'curl output', detail: 'All commands with their output, and the two SHA-256 values.', evidence: 'file' },
      {
        title: 'Report',
        detail: 'Two or three pages: your explanation from the code, the marked hex dump, and the comparison with the standard.',
        evidence: 'writeup',
      },
      { title: 'Defense', detail: 'Five minutes. Decode one number from your hex dump live and answer two of the questions below.', evidence: 'oral' },
    ],
    defense: [
      'Read one of your `Content-Range` headers aloud. What does each of the three numbers mean?',
      'Decode the number of tensors live. What would you get if you read the bytes in the other order?',
      'How many bytes did one click cost, and which lines of code explain the number?',
      'Choose the server answer that surprised you most. Does the standard allow it, and what could it mean for a client?',
    ],
    rubric: [
      { criterion: 'Measurements', points: 20, excellent: 'Prediction first, three models measured, and every number can be found in the HAR.' },
      { criterion: 'Explanation from code', points: 25, excellent: 'Finds the line that sets the size, explains all three request counts, and judges the size with a calculation.' },
      { criterion: 'curl and decoding', points: 25, excellent: 'Ranges repeated exactly. All fields decoded by hand, with steps, and they match the check.' },
      { criterion: 'Comparison with the standard', points: 15, excellent: 'Four cases judged correctly against the right section, with one real consequence.' },
      { criterion: 'Defense', points: 15, excellent: 'Decodes live from their own dump and answers from their own measurements.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain range requests, the wording of the standard or `xxd`. The measurements, the curl output and the decoding must be your own.',
    evidenceNote:
      'The server decides how it answers on the day you test, and your HAR shows when you asked. You will decode a number live, without help.',
    stretch: [
      'Write a script that starts with a small range and asks for more only when it needs it. Compare its requests and bytes with the library.',
      'Measure your round-trip time to the server. At what speed would small ranges be slower than one large range?',
    ],
  },
  {
    slug: 'model-caching-layers',
    track: 'networking',
    kind: 'homework',
    level: 'intermediate',
    title: 'Which cache makes the second visit fast?',
    summary:
      'An AI page is slow once and fast afterwards. Measure both visits, switch the caches off one at a time, and show which one does the work.',
    hours: [4, 6],
    team: 'individual',
    objectives: [
      'Tell apart the HTTP cache, the service worker and the Cache API.',
      'Predict from headers and code which one answers a request.',
      'Run a fair experiment: change one thing, repeat, use the median.',
      'Explain why AI models are not left to the HTTP cache.',
    ],
    prerequisites: [
      'Chrome, and a terminal with `curl`. On Windows, use Git Bash.',
      'Done: [the model download](/hw/model-download-har), or you can already read a HAR file.',
      'An unmetered network. You will download up to 1 GB.',
    ],
    uses: {
      packages: ['@localmode/transformers'],
      blocks: ['/blocks/text-insights/sentiment-analyzer'],
      components: [],
      repoPaths: ['apps/ui/src/app/sw.ts', 'packages/transformers/src/resilient-cache.ts'],
    },
    scenario:
      'Users say that the [Sentiment Analyzer](/blocks/text-insights/sentiment-analyzer) "takes ages the first time and then is instant". A colleague says "that is just the browser cache".\n\nBut a browser has more than one cache, and each has its own rules. You will find out which cache holds what, and which one makes the second visit fast.',
    terms: [
      { term: 'HTTP cache', meaning: 'The normal browser cache. It follows headers such as `Cache-Control`. DevTools shows it as `(disk cache)` or `(memory cache)`.' },
      { term: 'Service worker', meaning: 'A script of the site that sits between the page and the network and can answer requests itself.' },
      { term: 'Cache API', meaning: 'Storage that JavaScript code fills and reads itself. It does not follow cache headers.' },
      { term: 'Cold and warm visit', meaning: 'Cold: nothing is stored yet. Warm: you have been here before.' },
      { term: 'Median', meaning: 'The middle value after sorting. One strange run does not change it much.' },
    ],
    tasks: [
      {
        title: 'Read the rules and predict',
        body:
          'Read two files. `apps/ui/src/app/sw.ts` is the service worker: find what it does with model hosts. The comment at the top of `packages/transformers/src/resilient-cache.ts` says where model files are stored.\n\nThen look at the headers of the page and of one script. Write down your prediction before you measure.',
        code: [
          {
            lang: 'bash',
            caption: 'Headers. For the second line, copy the address of any .js file from the Network panel.',
            content:
              'curl -sI https://localmode.ai/blocks/text-insights/sentiment-analyzer | grep -iE "cache-control|etag"\ncurl -sI "PASTE-THE-JS-ADDRESS-HERE" | grep -iE "cache-control|etag"',
          },
        ],
        checklist: [
          'What each `Cache-Control` value allows, in your own words.',
          'Prediction for the page, a script and the model: which cache answers on the second visit?',
        ],
        extras: [
          {
            title: 'Words you will meet in sw.ts',
            body:
              '- `NetworkOnly`: always use the network and store nothing.\n- `CacheFirst`: use the stored copy and ask the network only if there is none.\n- `NetworkFirst`: ask the network and use the stored copy only if that fails.\n- `defaultCache`: a ready-made list of rules for scripts, images, pages and so on.',
          },
        ],
      },
      {
        title: 'Measure a cold visit',
        body:
          'Make a new Chrome profile (click your profile picture and add one, without signing in). In its first tab, open DevTools, **Network**. Tick **Preserve log** and leave **Disable cache** off. Paste the address below and wait 30 seconds.\n\nClick **Load samples** and **Analyze**. The page shows the seconds next to "6 / 6 analyzed". Then open the **Application** panel and look at **Cache storage**.',
        code: [
          {
            lang: 'text',
            caption: 'The address',
            content: 'https://localmode.ai/blocks/text-insights/sentiment-analyzer',
          },
          {
            lang: 'js',
            caption: 'In the DevTools console: every cache, its number of entries, and the storage used',
            content:
              "for (const name of await caches.keys()) console.log(name, (await (await caches.open(name)).keys()).length);\nconsole.log(((await navigator.storage.estimate()).usage / 1e6).toFixed(0), 'MB');",
          },
        ],
        checklist: [
          'Load time and transferred bytes before and after **Analyze** (bottom line of the Network panel).',
          'The seconds that **Analyze** took.',
          'Console output, and the list of files in `transformers-cache`.',
          'HAR saved as `cold.har`.',
        ],
        note: 'Open no other page of localmode.ai in the new profile first. It would fill the caches, and the visit would not be cold.',
        extras: [
          { title: 'If the console refuses to paste', body: 'Type `allow pasting`, press Enter, and paste again.' },
        ],
      },
      {
        title: 'Measure a warm visit',
        body:
          'Close the tab, open a new one with DevTools, and go to the same address. Do not press reload, because reload treats the caches differently. Measure the same things and save `warm.har`.\n\nSome rows now show a word in the **Size** column. To count rows, type a filter from the checklist into the **Filter** box and read the bottom line. Empty the box before you save a HAR: Chrome saves only the rows you see.',
        checklist: [
          'Rows that the service worker answered: filter `is:service-worker-intercepted`.',
          'Requests that the service worker made itself: filter `is:service-worker-initiated`.',
          'One script: the **Size** of its normal row and of its row with a gear.',
          'Model files (filter `huggingface`): which rows are there, and why.',
          'Your prediction compared with the result.',
        ],
        extras: [
          {
            title: 'How to read (ServiceWorker)',
            body:
              'It means that the service worker gave the answer. It does not say where the service worker got it: from its own storage, from the HTTP cache or from the network.\n\nA row with a small gear icon is a request that the service worker made itself. Compare the two rows of the same file to find out.',
          },
        ],
      },
      {
        title: 'Switch the caches off, one at a time',
        body:
          'Run the tests below. Change one thing, measure, and set it back before the next test. For each test, say which cache you took away and whether your numbers show it.\n\nBefore each run, click **Clear network log**, or the rows of all runs add up. Reload, wait 10 seconds, then analyze the samples again. Note load time, transferred bytes, the seconds, and the words in the **Size** column.',
        checklist: [
          'A: nothing changed, reload only. Three runs.',
          'B: **Disable cache** ticked in Network. Three runs.',
          'C: **Bypass for network** ticked in Application, Service workers. Three runs.',
          'D: `transformers-cache` deleted in Cache storage, then reload. One run, saved as `test-d.har`.',
          'E: Wi-Fi off (or **Offline** in the throttling menu of Network), then reload. One run.',
        ],
        note: 'Test D downloads the whole model again, so do it once. If a result surprises you, report it as it is.',
      },
      {
        title: 'Explain what you found',
        body:
          'Draw the way of a request from the page to the network, with every cache on it. Write next to each cache what it held in your tests. Where does the model storage belong in this picture?\n\nThen answer: why is the model not left to the HTTP cache? Use the headers of the model file and its redirect. And why does the service worker refuse to store it?',
        checklist: [
          'The address after the redirect, in `cold.har` and in `test-d.har`.',
          'Size of the HTTP cache: open `chrome://settings/clearBrowserData`, read **Cached images and files**, and cancel.',
        ],
        extras: [
          {
            title: 'Hint: what to look at',
            body:
              'The HTTP cache finds a file by its full address. Compare the two redirect addresses to the last character.\n\nThen look at `Cache-Control` on the redirect and on the file. Think about what the browser does with very large files when its cache is full.',
          },
        ],
      },
    ],
    deliverables: [
      { title: 'Measurements', detail: '`cold.har`, `warm.har`, `test-d.har`, and a table with one row per run and the medians.', evidence: 'measurement' },
      { title: 'Screenshots', detail: 'Cache storage after the cold visit, and before and after test D.', evidence: 'capture' },
      { title: 'Report', detail: 'Two pages: prediction and result, what each test showed, your drawing, and both answers from the last task.', evidence: 'writeup' },
      { title: 'Defense', detail: 'Five minutes in your own browser. Predict which cache answers a request, then show it.', evidence: 'oral' },
    ],
    defense: [
      'Show one row with `(ServiceWorker)` and one without. Who answered each request?',
      'What did **Disable cache** change for the model, and why?',
      'Which of your predictions was wrong? What did you learn from it?',
      'A user clears "Cached images and files" in Chrome. Must the model be downloaded again? How would you check?',
    ],
    rubric: [
      { criterion: 'Rules and prediction', points: 15, excellent: 'Both files and the headers are read correctly, and a clear prediction was written first.' },
      { criterion: 'Cold and warm visit', points: 20, excellent: 'Complete numbers that match the HARs. The missing model rows are explained.' },
      { criterion: 'Tests', points: 25, excellent: 'All five tests, one change each, with medians. Each test is linked to one cache and checked against the numbers.' },
      { criterion: 'Explanation', points: 25, excellent: 'Correct drawing. Both answers use real headers and addresses, not general statements.' },
      { criterion: 'Defense', points: 15, excellent: 'Predicts correctly in their own browser, or explains well why it went differently.' },
    ],
    aiUse:
      'You may ask an AI assistant to explain cache headers, service workers and DevTools. The measurements and the explanation of your own results must be yours.',
    evidenceNote:
      'Times, sizes and cache contents depend on your browser, computer and network. Your instructor compares your table with your HARs and lets you predict live.',
    stretch: [
      'Repeat the cold and warm visit in Firefox or Safari. Which caches differ?',
      'Store and delete the model from a small page of your own, with `preloadModel()`, `isModelCached()` and `clearModelCache()` from `@localmode/transformers`.',
    ],
  },
  {
    slug: 'http-semantics-quiz',
    track: 'networking',
    kind: 'quiz',
    level: 'intro',
    title: 'Practice quiz: HTTP status codes, headers, caching and CORS',
    summary:
      'Twelve questions on redirects, range requests, caching and cross-origin rules, with example responses and code from this site.',
    hours: [0.5, 1],
    team: 'individual',
    objectives: [
      'Read status codes and headers in real responses.',
      'Predict from headers whether a response can be reused.',
      'Explain CORS and cross-origin isolation.',
    ],
    prerequisites: ['Best after the three HTTP assignments of this track, which use the same examples.'],
    uses: {
      packages: ['@localmode/wllama'],
      blocks: ['/blocks/device/gguf-explorer', '/blocks/text-insights/sentiment-analyzer'],
      components: [],
      repoPaths: ['apps/ui/next.config.mjs', 'apps/ui/src/app/sw.ts', 'packages/wllama/src/discovery.ts', 'packages/wllama/src/utils.ts'],
    },
    scenario:
      'Check what you know about HTTP. The questions belong to [the model download](/hw/model-download-har), [range requests](/hw/gguf-range-requests) and [caching](/hw/model-caching-layers).\n\nTwo topics are new. Read about [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) and [cross-origin isolation](https://web.dev/articles/coop-coep) first if you do not know them.',
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'Try each question alone first. Then use any source, including an AI assistant, to understand the explanation.',
    evidenceNote: 'This quiz is for practice. It shows the answers and is not graded. Your instructor has other questions for a graded quiz.',
    questions: [
      {
        id: 'http-1',
        prompt: 'A server sends this answer. How many bytes are in the body?',
        code: { lang: 'http', content: 'HTTP/2 206\ncontent-range: bytes 500-1499/12000' },
        choices: ['999', '1,000', '1,499', '12,000'],
        answer: 1,
        explanation:
          'Both ends of a range are included, so 500 to 1,499 is 1,000 bytes. The number after the slash is the size of the whole file, not of this answer.',
      },
      {
        id: 'http-2',
        prompt: 'You ask for `huggingface.co/<repo>/resolve/main/<file>` and get a redirect. What is true? Select all that apply.',
        choices: [
          '`fetch()` goes to the address in `Location` by itself.',
          'Status 302 means that the file has moved to the new address for good.',
          'With 307, the client must keep the same method, for example POST.',
          'If `Location` starts with `/api/`, the next request goes to the same host.',
        ],
        answer: [0, 2, 3],
        explanation:
          '`fetch()` follows redirects by default. 302 and 307 are both temporary; 301 and 308 are permanent. 307 forbids changing the method. With 302, clients may turn POST into GET. An address without a host means "same host".',
      },
      {
        id: 'http-3',
        prompt: 'The redirect for a large model file has the header `cache-control: no-store`. What does it mean?',
        choices: [
          'No cache may store this redirect or the model file behind it.',
          'The browser may store this redirect, but must ask before using it again.',
          'The browser may store this redirect, but a CDN or a proxy may not.',
          'No HTTP cache may store this redirect. The model file has its own headers.',
        ],
        answer: 3,
        explanation:
          '`no-store` is about this one response, the redirect. It says nothing about the file that follows. "Store but ask first" is `no-cache`. "Not in shared caches" is `private`. The redirect points to a link that expires, so an old copy would soon be useless.',
      },
      {
        id: 'http-4',
        prompt: 'A page has `cache-control: public, max-age=0, must-revalidate` and an `etag`. You visit it again. What does the HTTP cache do?',
        choices: [
          'It uses the stored copy without asking, because `public` allows that.',
          'It asks the server if the ETag still matches. If so, it uses its copy.',
          'It downloads the whole page again, because `max-age=0` forbids storing it.',
          'It shows the stored copy at once and checks the ETag later in the background.',
        ],
        answer: 1,
        explanation:
          '`max-age=0` means that the copy is old at once, and `must-revalidate` forbids using an old copy without a check. The browser sends the ETag in `If-None-Match`. If nothing changed, the server answers 304 without a body. Only `no-store` forbids storing. `public` only says who may store the page.',
      },
      {
        id: 'http-5',
        prompt: 'This code reads a file in pieces. `chunk` starts at 0. Which range does the **third** request ask for?',
        code: {
          lang: 'js',
          content:
            'const SIZE = 300_000;\nconst range = [chunk * SIZE, (chunk + 1) * SIZE - 1];\nfetch(url, { headers: { Range: `bytes=${range[0]}-${range[1]}` } });\nchunk += 1;',
        },
        choices: ['bytes=300000-599999', 'bytes=600000-900000', 'bytes=600000-899999', 'bytes=900000-1199999'],
        answer: 2,
        explanation:
          'In the third request, `chunk` is 2: from 600,000 to 899,999. The first choice is the second request and the last one is the fourth. `600000-900000` is one byte too long, because both ends are included.',
      },
      {
        id: 'http-6',
        prompt: 'A file is 4.4 GB. A client asks for a range that starts at 10 GB. Which status code should the server send?',
        choices: [
          '206, because the request was correct, but with an empty body',
          '404, because the bytes with these numbers do not exist',
          '412, because the condition in the request is not true',
          '416, because the range starts after the end of the file',
        ],
        answer: 3,
        explanation:
          '416 means "Range Not Satisfiable". 206 needs at least one byte of the range. 404 is about the file, and the file exists. 412 is for conditions such as `If-Match`, and a range is not a condition.',
      },
      {
        id: 'http-7',
        prompt: 'Page code on localmode.ai requests a range from the CDN and gets these headers. What is true? Select all that apply.',
        code: {
          lang: 'http',
          content: 'HTTP/2 206\naccess-control-allow-origin: *\naccess-control-expose-headers: *\ncontent-range: bytes 0-1999999/4372812000',
        },
        choices: [
          'The page code may read the body.',
          'Without the second header, the page code could not read `Content-Range`.',
          'The page code could also send cookies and would still get the answer.',
          'Without the first header, the same request with `curl` would fail.',
        ],
        answer: [0, 1],
        explanation:
          '`Access-Control-Allow-Origin: *` lets any page read an answer to a request sent without cookies. Only a few response headers are readable by default, and `Content-Range` is not one of them. If the request includes cookies, the browser refuses an answer with `*`. CORS is a rule for browsers, so `curl` ignores it.',
      },
      {
        id: 'http-8',
        prompt: 'What does a page lose when it is **not** cross-origin isolated, according to this code?',
        code: {
          lang: 'ts',
          content:
            'export function defaultThreadCount(): number {\n  if (!isCrossOriginIsolated()) return 1;\n  const logical = typeof navigator !== \'undefined\' ? navigator.hardwareConcurrency : undefined;\n  return Math.max(1, Math.floor((logical || 1) / 2));\n}',
        },
        choices: [
          'Half of the threads: the model uses the other half',
          'All threads but one, so a model on the processor is slower',
          'The permission to download, so only stored models can run',
          'Access to the graphics card, so the model needs the processor',
        ],
        answer: 1,
        explanation:
          'WebAssembly threads share memory through `SharedArrayBuffer`, and browsers offer it only on isolated pages. Without isolation the function returns 1. Half of the threads is what an **isolated** page gets. Downloads and the graphics card work without isolation.',
      },
      {
        id: 'http-9',
        prompt: 'The site sends `Cross-Origin-Embedder-Policy: credentialless` to most browsers, not the stricter `require-corp`. What is the advantage?',
        choices: [
          'Images from other sites load together with the cookies of those sites.',
          'Page code may read answers from other sites, even if they do not allow it.',
          'Images from other sites load even without a special permission header.',
          'Scripts from other sites are checked for changes before they run.',
        ],
        answer: 2,
        explanation:
          'With `require-corp`, every file from another site needs CORS or a `Cross-Origin-Resource-Policy` header. With `credentialless`, images and scripts load without one, but the browser sends no cookies with the request. Page code still needs CORS to read an answer. Checking a script for changes is the job of the `integrity` attribute.',
      },
      {
        id: 'http-10',
        prompt: 'You open a page for the second time and look at the Network panel. What is true? Select all that apply.',
        choices: [
          '`(ServiceWorker)` under **Size**: the answer came from the storage of the service worker.',
          '`(disk cache)` under **Size**: the HTTP cache answered without using the network.',
          'Status 304: the browser had a copy, and the server said that it is still good.',
          'Status 200: the file came over the network, not from a cache.',
        ],
        answer: [1, 2],
        explanation:
          '`(ServiceWorker)` says who answered, not where the bytes came from: storage, the HTTP cache or the network. A file from a cache also shows status 200, because the browser stored the status with the file. Look at the **Size** column to see the difference.',
      },
      {
        id: 'http-11',
        prompt: 'This is part of the service worker of localmode.ai. A page asks for a model file on `huggingface.co`. What does the service worker do?',
        code: {
          lang: 'ts',
          content:
            "{\n  matcher: ({ url }) => MODEL_HOSTS.includes(url.hostname), // includes 'huggingface.co'\n  handler: new NetworkOnly(),\n},",
        },
        choices: [
          'It sends the request on to the network and stores nothing itself.',
          'It blocks the request, because the file comes from another site.',
          'It stores the file on the first visit and answers from there later.',
          'It asks the network first and uses its stored copy if that fails.',
        ],
        answer: 0,
        explanation:
          '`NetworkOnly` means that this service worker stores nothing. The library that runs the model already stores the file, and a second copy would waste a lot of space. "Store first" is `CacheFirst`. "Network first" is `NetworkFirst`.',
      },
      {
        id: 'http-12',
        prompt: 'You are not signed in and ask Hugging Face for a repository that does not exist. It answers 401. Why not 404?',
        choices: [
          'A private repository gets the same answer, so its existence stays secret.',
          'The browser changes 404 into 401 when the answer comes from another site.',
          '404 is only for missing files, and a repository is a folder with many files.',
          'The client sent too many requests and has to wait before it asks again.',
        ],
        answer: 0,
        explanation:
          'Telling a stranger "this exists but is private" would already leak information. The comment in `packages/wllama/src/discovery.ts` explains it. A missing file in a public repository gets a normal 404. Browsers never change a status code, and "too many requests" is 429.',
      },
    ],
  },
  {
    slug: 'packets-protocols-quiz',
    track: 'networking',
    kind: 'quiz',
    level: 'intro',
    title: 'Practice quiz: DNS, TCP, QUIC, TLS and reading captures',
    summary:
      'Thirteen questions on DNS answers, handshakes, Wireshark filters and speed calculations, based on output like the one you collected.',
    hours: [0.5, 1],
    team: 'individual',
    objectives: [
      'Name the protocols under HTTP/2 and HTTP/3.',
      'Read DNS answers, TLS fields and `curl` times.',
      'Choose the right Wireshark filter for a question.',
    ],
    prerequisites: ['Best after the two capture assignments of this track, which use the same tools.'],
    uses: {
      packages: [],
      blocks: ['/blocks/device/gguf-explorer', '/blocks/privacy/pii-redactor'],
      components: [],
      repoPaths: [],
    },
    scenario:
      'Check what you can read from packets and command output. The questions match the work in [DNS, TCP and TLS](/hw/dns-tls-transport) and [the privacy audit](/hw/zero-egress-audit).',
    tasks: [],
    deliverables: [],
    defense: [],
    rubric: [],
    aiUse: 'Try each question alone first. Then use any source, including an AI assistant, to understand the explanation.',
    evidenceNote: 'This quiz is for practice. It shows the answers and is not graded. Your instructor has other questions for a graded quiz.',
    questions: [
      {
        id: 'pkt-1',
        prompt: 'Which protocols carry HTTP/3, from top to bottom?',
        choices: ['HTTP/3, TLS, TCP, IP', 'HTTP/3, TLS, QUIC, TCP, IP', 'HTTP/3, QUIC, UDP, IP', 'HTTP/3, QUIC, TCP, IP'],
        answer: 2,
        explanation:
          'HTTP/3 uses QUIC, and QUIC runs on UDP with TLS 1.3 built in. HTTP/1.1 and HTTP/2 use TLS on top of TCP. QUIC never runs on TCP, because it does the work of TCP itself.',
      },
      {
        id: 'pkt-2',
        prompt: 'Which Wireshark filter shows only the **first** packet of each new TCP connection?',
        choices: [
          'tcp.flags.syn == 1',
          'tcp.flags.syn == 1 && tcp.flags.ack == 0',
          'tcp.flags.syn == 1 && tcp.flags.ack == 1',
          'tls.handshake.type == 1 && tcp.port == 443',
        ],
        answer: 1,
        explanation:
          'The first packet has SYN but not ACK. The third filter shows the server\'s answer, the SYN-ACK. `tcp.flags.syn == 1` alone shows both. The last filter shows the Client Hello, which comes after the TCP handshake.',
      },
      {
        id: 'pkt-3',
        prompt: 'You capture a TLS 1.3 connection to `huggingface.co` over TCP, but you do not have the keys. What can you read? Select all that apply.',
        choices: [
          'The host name that the client asks for (SNI)',
          'The HTTP version that the server chooses (ALPN)',
          'The certificate, with the name of the company that issued it',
          'The cipher that the server chooses',
        ],
        answer: [0, 3],
        explanation:
          'Client Hello and Server Hello are not encrypted. They show the host name, the HTTP versions that the client **offers**, and the chosen cipher. The server\'s choice of HTTP version and its certificate come later, encrypted. In TLS 1.2 both were readable, so older tutorials show them.',
      },
      {
        id: 'pkt-4',
        prompt: 'The client offers ALPN `h2, http/1.1`. The server chooses `h2`. What did they agree on?',
        choices: [
          'HTTP/2 on this connection',
          'TLS 1.2 on this connection',
          'HTTP/2 now, and HTTP/1.1 if a request fails',
          'HTTP/2 now, and QUIC for the next connection',
        ],
        answer: 0,
        explanation:
          'ALPN chooses one protocol to speak inside this TLS connection: here HTTP/2. The other offer is not a backup. The TLS version is agreed separately. A server announces HTTP/3 in another way, for example with an `alt-svc` header.',
      },
      {
        id: 'pkt-5',
        prompt: 'You run the same `dig` command twice, 20 seconds apart. The TTL goes from 42 to 22. Why?',
        choices: [
          'The name server of the domain lowers the TTL each time somebody asks.',
          '`dig` keeps the last answer and subtracts the seconds that passed.',
          'The site moves to a new address when the TTL reaches 0.',
          'Your resolver keeps a copy of the answer and counts down.',
        ],
        answer: 3,
        explanation:
          'The resolver may reuse its copy until the TTL is 0. Then it asks again and gets a new TTL, often with the same address. `dig` itself remembers nothing between two runs. The TTL can also go up, when the copy was just replaced or another server of the resolver answers.',
      },
      {
        id: 'pkt-6',
        prompt: 'What does this answer tell you?',
        code: {
          lang: 'text',
          content:
            'www.shop.example.   267  IN CNAME  shop.cdn.example.\nshop.cdn.example.    13  IN A      192.0.2.10\nshop.cdn.example.    13  IN A      192.0.2.11',
        },
        choices: [
          'The first name is an alias for the second name, which has two addresses.',
          'The first name has two addresses, and the second name is only a backup for it.',
          'The first lookup failed, so the resolver looked up a similar name instead.',
          'Each of the two names has one of the two addresses.',
        ],
        answer: 0,
        explanation:
          'A CNAME says "this name is really that other name". Both A lines start with the second name, so both addresses belong to it. This is how many sites give their traffic to a CDN.',
      },
      {
        id: 'pkt-7',
        prompt: 'The resolvers `1.1.1.1` and `8.8.8.8` give different addresses for `cdn.jsdelivr.net`. What is the most likely reason?',
        choices: [
          'One resolver still has an old answer from before the site moved.',
          'One resolver was attacked and sends visitors to a false server.',
          'Each resolver picks one server at random from a list of all websites.',
          'The site gives different answers on purpose, for example by location.',
        ],
        answer: 3,
        explanation:
          'A site can choose its answer by the place the question comes from, or share its visitors between CDN companies. Both answers are right. An old answer lasts only until its TTL ends. An attack is possible, but a different address alone is no evidence for it.',
      },
      {
        id: 'pkt-8',
        prompt: 'Which filter shows the start of each TLS connection to `huggingface.co`, even without the keys?',
        choices: [
          'dns.qry.name == "huggingface.co"',
          'tls.handshake.extensions_server_name == "huggingface.co"',
          'http2.headers.authority == "huggingface.co"',
          'dns.qry.name == "huggingface.co" && tls.handshake.type == 1',
        ],
        answer: 1,
        explanation:
          'The host name is in the SNI field of the Client Hello, also when the connection uses QUIC. The first filter shows the lookup, not the connection. The third shows HTTP/2 requests, and only with the keys. The last shows nothing, because no single packet is both a DNS question and a Client Hello.',
      },
      {
        id: 'pkt-9',
        prompt: 'You search an encrypted capture for a secret word. You do not have the keys, and you find nothing. What do you know now?',
        choices: [
          'The word did not leave your computer while you recorded.',
          'The word was sent, because unencrypted text would have been found.',
          'You still do not know if the word was sent.',
          'The word was not sent as text, but it may be inside a file.',
        ],
        answer: 2,
        explanation:
          'TLS turns the word into unreadable bytes, so this search finds nothing in both cases. Decrypt the capture with the browser\'s key log first. Then test your search with a control word that you know was sent.',
      },
      {
        id: 'pkt-10',
        prompt: 'A response has the header `alt-svc: h3=":443"; ma=86400`. What will a browser usually do?',
        choices: [
          'Keep this response in its cache and reuse it for up to 24 hours.',
          'Close this connection now and repeat the request over HTTP/3.',
          'Use this connection for 24 hours, then change to HTTP/3.',
          'Try HTTP/3 for new connections to this site, for up to 24 hours.',
        ],
        answer: 3,
        explanation:
          'The header says "I also speak HTTP/3 on UDP port 443, and you may remember this for 86,400 seconds". It is about new connections, so the first connection to a site often uses HTTP/2. It does not control caching.',
      },
      {
        id: 'pkt-11',
        prompt:
          'A browser connects to a server for the first time. How many round trips pass before it can send the first HTTP request? Do not count DNS.',
        choices: [
          'TCP with TLS 1.3: 1. QUIC: 0.',
          'TCP with TLS 1.3: 2. QUIC: 1.',
          'TCP with TLS 1.3: 3. QUIC: 2.',
          'TCP with TLS 1.3: 2. QUIC: 0, because UDP has no handshake.',
        ],
        answer: 1,
        explanation:
          'TCP needs one round trip and TLS 1.3 needs one more. QUIC does both in one. UDP has no handshake, but QUIC has its own. Zero is possible only when the browser returns to a server it already knows.',
      },
      {
        id: 'pkt-12',
        prompt:
          '`curl` printed `dns 0.007  tcp 0.059  tls 0.116  first-byte 0.226`. All times are seconds since the start. How long did the TLS handshake take?',
        choices: ['About 57 ms', 'About 116 ms', 'About 110 ms', 'About 175 ms'],
        answer: 0,
        explanation:
          'Subtract the end of the TCP step from the end of the TLS step: 0.116 − 0.059 = 0.057 s. 116 ms counts from the start. 110 ms is the time from the end of TLS to the first byte.',
      },
      {
        id: 'pkt-13',
        prompt: 'A file of 80,000,000 bytes arrives in 6.4 seconds. What was the throughput?',
        choices: ['About 12.5 Mbit/s', 'About 640 Mbit/s', 'About 100 Mbit/s', 'About 1,000 Mbit/s'],
        answer: 2,
        explanation:
          '80,000,000 × 8 ÷ 6.4 is 100,000,000 bits per second, which is 100 Mbit/s. 12.5 is the same speed in mega**bytes** per second. 640 is the size in megabits, before you divide by the time.',
      },
    ],
  },
  {
    slug: 'model-delivery-study',
    track: 'networking',
    kind: 'project',
    level: 'intermediate',
    title: 'Measure how AI models reach the browser on different networks',
    summary:
      'With a partner, plan and run a measurement study: how long does an AI model take to arrive on real networks, and why?',
    hours: [20, 30],
    team: 'pairs',
    objectives: [
      'Turn a question into something you can measure.',
      'Collect network data that another team could collect again.',
      'Separate connection setup from data transfer.',
      'Tell a real difference from normal variation, and report it honestly.',
    ],
    prerequisites: [
      'Done: [the model download](/hw/model-download-har). Helpful: [DNS, TCP and TLS](/hw/dns-tls-transport).',
      'Two networks you may use, for example home and campus. A phone hotspot also counts.',
      'About 3 GB of data for the whole project, and less on a phone.',
      'Git, and Python with a plotting library such as matplotlib. On Windows, use Git Bash for the script.',
    ],
    uses: {
      packages: ['@localmode/transformers'],
      blocks: ['/blocks/text-insights/sentiment-analyzer'],
      components: [],
      repoPaths: ['packages/wllama/src/models.ts', 'packages/transformers/src/resilient-cache.ts'],
    },
    scenario:
      'An app that runs AI in the browser first has to send the model to the user. On a fast network that is a short wait. On a slow one it can make people give up.\n\nA team that builds such an app asks you for data: how long do its users wait, what causes the wait, and what should the team do about it? You will answer with your own measurements.',
    terms: [
      { term: 'Setup time', meaning: 'The time for DNS, TCP and TLS, before any data arrives.' },
      { term: 'Throughput', meaning: 'How much data arrives per second, in Mbit/s.' },
      { term: 'CDN location', meaning: 'The place of the server that answered you. Some servers name it in a header, as an airport code or a cloud region.' },
      { term: 'Cold and warm visit', meaning: 'Cold: nothing is stored yet, so the model is downloaded. Warm: the browser already has it.' },
      { term: 'Throttling', meaning: 'Making a connection slower on purpose, to imitate another network.' },
    ],
    tasks: [
      {
        title: 'Write the plan',
        body:
          'Choose two or three questions. For each one, say what you will measure and what result would surprise you. Example: "Is the wait on the campus network caused by setup or by transfer?"\n\nThen fix the conditions: two real networks, and one throttled condition in the browser. Decide what you write down for every run, such as time, place, device and VPN.',
        checklist: [
          'Two or three questions, each with a measurement in numbers.',
          'Three conditions and the number of runs for each.',
          'Data budget per network: 105 MB per script round, plus browser visits (see your old HAR).',
          'Plan approved by your instructor before you collect data.',
        ],
      },
      {
        title: 'Build and test your tools',
        body:
          'You need two tools. The script below measures with `curl`: a tiny download shows the setup time, and a 105 MB model file shows the transfer. Change it if your questions need more.\n\nThe second is a written procedure for a pair of visits to the [Sentiment Analyzer](/blocks/text-insights/sentiment-analyzer), one cold and one warm. Another team must be able to follow it. Try both tools once.',
        code: [
          {
            lang: 'bash',
            caption: 'measure.sh: one round, added to results.csv',
            content: String.raw`#!/usr/bin/env bash
# Usage: ./measure.sh <network-name>     Example: ./measure.sh home
[ $# -eq 1 ] || { echo "usage: ./measure.sh <network-name>"; exit 1; }
URL='https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/d255afaffd3441b95abca9b5cc4c819b93f66936/SmolLM2-135M-Instruct-Q4_K_M.gguf'
FMT='%{http_code},%{remote_ip},%{time_namelookup},%{time_connect},%{time_appconnect},%{time_starttransfer},%{time_total},%{size_download}'
[ -f results.csv ] || echo 'utc,network,kind,status,ip,t_dns,t_tcp,t_tls,t_first_byte,t_total,bytes,cdn' > results.csv

run() {
  kind="$1"; shift; : > headers.txt
  numbers=$(curl -sL --max-time 900 -o /dev/null -D headers.txt "$@" -w "$FMT" "$URL")
  cdn=$(grep -iE '^(x-amz-cf-pop|x-hf-cdn-pop):' headers.txt | tr -d '\r' | awk '{print $2}' | paste -sd'|' -)
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ),$NETWORK,$kind,$numbers,$cdn" >> results.csv
}

NETWORK="$1"
run small -r 0-99
sleep 30
run full`,
          },
        ],
        checklist: [
          'Cold visit: always a new profile, DevTools set as in [the model download](/hw/model-download-har), **Load samples**, **Analyze**.',
          'Warm visit: same profile, new tab. Open DevTools there first, then repeat the steps.',
          'After each visit: write down the seconds the page shows and export the HAR.',
          'Script, procedure and one test round are in the repository, and the numbers make sense.',
        ],
        note: 'Run one round at a time and wait 30 seconds between downloads. Never run downloads in a loop or in parallel. These are free public servers.',
        extras: [
          {
            title: 'How to read results.csv',
            body:
              'The request is redirected once, so there are two connections. `curl` adds the steps of both, and each time includes the steps before it.\n\n- `t_tls`: DNS, TCP and TLS. This is the setup time.\n- `t_first_byte` minus `t_tls`: waiting for the servers to answer.\n- `t_total` minus `t_first_byte`: the transfer.\n- Throughput in Mbit/s: `bytes` × 8 ÷ transfer time ÷ 1,000,000.\n- `cdn`: two locations. The first one sent the redirect, the last one sent the file.\n\nA broken download can still show status 200. A complete one has 105454432 `bytes`, or 100 for `small`.',
          },
          {
            title: 'Why this file and not the newest one',
            body:
              'The long code in the address names one fixed version of the file. The bytes can never change between your runs. An address with `main` always gives the newest version, which may change during your study.',
          },
        ],
      },
      {
        title: 'Collect the data',
        body:
          'Measure at different times of day, not all in one hour. For the throttled condition, choose **Fast 4G** in the Network panel and run the browser procedure. A cold visit then takes about five minutes. `curl` is not affected by the setting.\n\nCommit after every session. Never change a raw number by hand. If a run went wrong, keep it and write down why.',
        checklist: [
          'Each real network: 5 rounds of `measure.sh` and 2 browser pairs.',
          'Throttled: 2 browser pairs. Set it in both tabs and write it in the file name.',
          'On a phone plan: 3 rounds and 1 pair are enough.',
          'Notes for every session: time, place, device, VPN, anything unusual.',
        ],
      },
      {
        title: 'Analyze',
        body:
          'Write a script or notebook that reads the raw files and makes every number and plot in your report. Use the median, and show how far apart the runs are.\n\nBefore you write "A is faster than B", compare the difference with the variation between runs. If it is not clearly larger, say that you cannot tell.',
        checklist: [
          'Setup and transfer separated for each network.',
          '`curl` compared with the browser in Mbit/s, because the two files have different sizes.',
          'Cold compared with warm visits.',
          'Throttled browser compared with a real network: what does throttling get wrong?',
        ],
        extras: [
          {
            title: 'How to read the HAR',
            body:
              'A HAR is a JSON file, so your script can read it. Keep the requests to `huggingface.co` and to hosts ending in `hf.co`.\n\n- `receive` is the transfer and `wait` is the time until the server answers, in milliseconds.\n- `connect` already includes `ssl`. Do not add them.\n- The model file may show no `connect` time. An earlier small request to the same host opened the connection, so look there.\n- The HAR does not say if throttling was on.',
          },
        ],
      },
      {
        title: 'Report and present',
        body:
          'Write 5 to 8 pages: questions, method, results, what could be wrong with your data, and advice for the app team. The advice must follow from your numbers.\n\nThen present for 10 minutes and answer questions for 5. Each of you must be able to explain every part.',
      },
    ],
    milestones: [
      { title: 'Plan', when: 'Week 1', detail: 'Questions, conditions and data budget. Your instructor approves the plan.' },
      { title: 'Tools and test round', when: 'Week 2', detail: 'Script, browser procedure and one test round are in the repository.' },
      { title: 'Data', when: 'Week 3', detail: 'All raw data committed, with session notes and one first plot.' },
      { title: 'Report and talk', when: 'Week 4', detail: 'Analysis code, report and presentation.' },
    ],
    deliverables: [
      { title: 'Plan', detail: 'One or two pages, with the changes you made after feedback.', evidence: 'writeup' },
      {
        title: 'Repository',
        detail: 'Tools, raw data (CSV, HAR files, notes), analysis code, and a README that says how to make every plot. Both partners commit.',
        evidence: 'repo',
      },
      { title: 'Report', detail: '5 to 8 pages. Every plot comes from your analysis code.', evidence: 'writeup' },
      { title: 'Presentation and defense', detail: 'Ten minutes, then questions to each of you.', evidence: 'oral' },
    ],
    defense: [
      'Choose a number in your report. Show the raw runs behind it and how you got from there to here.',
      'Which network varied most between runs? What do you think caused it?',
      'Which server location sent you the file on each network? Show it in your data.',
      'If you repeated the study next month, which result would change most, and which would stay the same?',
    ],
    rubric: [
      { criterion: 'Plan', points: 15, excellent: 'Clear questions that numbers can answer. Conditions, runs and data budget are fixed before collecting.' },
      { criterion: 'Work process', points: 15, excellent: 'Both partners commit over several weeks. Raw data is never edited, and milestones are met.' },
      { criterion: 'Data', points: 25, excellent: 'All conditions measured as planned, with notes. Failed runs are kept and explained.' },
      { criterion: 'Analysis', points: 25, excellent: 'Code makes every number. Setup and transfer are separated, and claims are compared with the variation.' },
      { criterion: 'Report and defense', points: 20, excellent: 'Honest about limits, advice follows from the data, and both partners can trace any number to its raw runs.' },
    ],
    aiUse:
      'AI assistants may explain tools, help with analysis code and improve your English. The questions, the decisions, the measurements and the conclusions must be yours. Say in the README what you used AI for.',
    evidenceNote:
      'Only your own runs produce your times, addresses and server locations, and the commit history shows when you made them. Your instructor picks rows from your data and asks about them.',
    stretch: [
      'Capture one full download with Wireshark and look at the speed over time (Statistics, TCP Stream Graphs, Throughput).',
      'Add a slower device on the same network. Does the device or the network limit the download?',
    ],
  },
];
