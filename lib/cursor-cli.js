const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_MODEL = process.env.CURSOR_MODEL || 'gemini-3.1-pro';
const CLI_TIMEOUT_MS = Number(process.env.CURSOR_TIMEOUT_MS || 240000);

// Read-only scratch workspace so the agent never touches the project.
const WORKSPACE = path.join(os.tmpdir(), 'newspaper-agent-workspace');

function resolveBinary() {
  if (process.env.CURSOR_AGENT_BIN) return process.env.CURSOR_AGENT_BIN;

  const candidates = [
    path.join(os.homedir(), '.local/bin/cursor-agent'),
    '/opt/homebrew/bin/cursor-agent',
    '/usr/local/bin/cursor-agent',
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'cursor-agent';
}

let cachedAvailability = null;

function isAvailable() {
  if (cachedAvailability !== null) return cachedAvailability;
  const bin = resolveBinary();
  try {
    if (bin.includes('/')) {
      cachedAvailability = fs.existsSync(bin);
    } else {
      cachedAvailability = true;
    }
  } catch {
    cachedAvailability = false;
  }
  return cachedAvailability;
}

function ensureWorkspace() {
  if (!fs.existsSync(WORKSPACE)) {
    fs.mkdirSync(WORKSPACE, { recursive: true });
  }
}

// Track spawned agents so they never outlive the server.
const activeChildren = new Set();
const PID_FILE = path.join(os.tmpdir(), 'newspaper-agent-pids.json');

function readPidFile() {
  try {
    return JSON.parse(fs.readFileSync(PID_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writePidFile(pids) {
  try {
    fs.writeFileSync(PID_FILE, JSON.stringify(pids), 'utf8');
  } catch {
    /* best effort */
  }
}

function trackPid(pid) {
  writePidFile([...new Set([...readPidFile(), pid])]);
}

function untrackPid(pid) {
  writePidFile(readPidFile().filter((p) => p !== pid));
}

function killAllChildren() {
  for (const child of activeChildren) {
    try {
      child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
  activeChildren.clear();
}

// Recover from a previous hard kill (e.g. `kill -9` on the server) that left
// agents running. Only PIDs this app spawned are considered.
function killStrayAgents() {
  const pids = readPidFile();
  let killed = 0;
  for (const pid of pids) {
    try {
      process.kill(pid, 0);
      process.kill(pid, 'SIGKILL');
      killed += 1;
    } catch {
      /* not running any more */
    }
  }
  writePidFile([]);
  return killed;
}

function registerCleanup() {
  const cleanup = () => killAllChildren();
  process.on('exit', cleanup);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      cleanup();
      process.exit(0);
    });
  }
}

function runAgent(prompt, options = {}) {
  const { model = DEFAULT_MODEL, signal } = options;
  ensureWorkspace();

  return new Promise((resolve, reject) => {
    const args = [
      '-p',
      '--trust',
      '--mode',
      'ask',
      '--model',
      model,
      '--output-format',
      'text',
      prompt,
    ];

    const child = spawn(resolveBinary(), args, {
      cwd: WORKSPACE,
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    activeChildren.add(child);
    trackPid(child.pid);

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : CLI_TIMEOUT_MS;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      const err = new Error(`cursor-agent timed out after ${Math.round(timeoutMs / 1000)}s`);
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      reject(new Error('aborted'));
    };

    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
    }

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      activeChildren.delete(child);
      untrackPid(child.pid);
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);

      const text = stdout.trim();

      if (/Workspace Trust Required/i.test(text)) {
        return reject(new Error('cursor-agent refused: workspace trust required'));
      }
      if (code !== 0 && !text) {
        return reject(new Error(`cursor-agent exited ${code}: ${stderr.trim().slice(0, 300)}`));
      }
      if (!text) {
        return reject(new Error('cursor-agent returned no output'));
      }
      resolve(text);
    });
  });
}

function cleanAgentOutput(text) {
  return text
    .split('\n')
    .filter((line) => !/^\s*(Loaded|Using model|Reading|Fetching|Searching|Thinking)\b/i.test(line))
    .join('\n')
    .replace(/^```(?:\w+)?\s*/i, '')
    .replace(/```\s*$/, '')
    .replace(/^(?:Here(?:'s| is) (?:a |the )?(?:summary|briefing)[^\n:]*:\s*)/i, '')
    .trim();
}

const SUMMARY_RULES = `Write a newspaper briefing that fully replaces reading the original article.

Rules:
- 250-400 words, 3-4 short paragraphs, plain prose. No markdown, no headings, no bullet points.
- Lead with the single most important finding or claim, not background.
- Include concrete specifics: numbers, benchmarks, versions, names, dates, what changed.
- If the piece argues a position, state the argument and its strongest evidence.
- End with why it matters or what happens next.
- English only. If the source is in another language, summarise it in English.
- Do not mention being an AI, do not describe the page layout, do not say "the article says".
- If the page is unreachable or blocked, say so in one sentence, then summarise what is
  reliably known about the topic from other sources and note that you did so.
- Output ONLY the briefing text. No preamble, no sign-off, no headings.`;

async function summarizeWithCursor({ title, url, fallbackText = '', model, signal, timeoutMs }) {
  const prompt = `Read the web page at ${url} and summarise it.

Headline: ${title}${fallbackText ? `\nPublisher blurb: ${fallbackText.slice(0, 400)}` : ''}

${SUMMARY_RULES}`;

  const raw = await runAgent(prompt, { model, signal, timeoutMs });
  const summary = cleanAgentOutput(raw);
  if (summary.length < 80) throw new Error('cursor-agent summary too short');
  return summary;
}

module.exports = {
  isAvailable,
  runAgent,
  summarizeWithCursor,
  cleanAgentOutput,
  killAllChildren,
  killStrayAgents,
  registerCleanup,
  DEFAULT_MODEL,
  WORKSPACE,
  CLI_TIMEOUT_MS,
};
