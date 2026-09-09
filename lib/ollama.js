const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'gemma4:26b';
const OLLAMA_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS || 120000);
const MAX_INPUT_CHARS = 24000;

let availability = { checked: 0, ok: false };
const AVAILABILITY_TTL = 30000;

async function isAvailable() {
  const now = Date.now();
  if (now - availability.checked < AVAILABILITY_TTL) return availability.ok;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('bad status');
    const data = await res.json();
    const models = (data.models || []).map((m) => m.name);
    const base = OLLAMA_MODEL.split(':')[0];
    availability = {
      checked: now,
      ok: models.some((m) => m === OLLAMA_MODEL || m.startsWith(`${base}:`)),
    };
  } catch {
    availability = { checked: now, ok: false };
  }
  return availability.ok;
}

// Synchronous best-guess used at startup for engine selection.
let cachedSync = null;
function isAvailableSync() {
  return cachedSync === true;
}
async function refreshAvailability() {
  cachedSync = await isAvailable();
  return cachedSync;
}

const SUMMARY_PROMPT = `You are the summarising desk of a serious newspaper.

Write a briefing about the article below that fully replaces reading it.

Rules:
- 250-350 words, 3-4 short paragraphs of plain prose.
- No markdown, no headings, no bullet points, no bold.
- Lead with the most important finding or claim, not background.
- Include the concrete specifics: numbers, versions, names, dates, what changed.
- If the piece argues a position, give the argument and its strongest evidence.
- End with why it matters or what happens next.
- Write in English. If the source text is another language, summarise it in English.
- Never mention being an AI, never describe the page, never write "the article says".
- Output ONLY the briefing. No preamble, no title, no sign-off.`;

function buildPrompt({ title, text, url }) {
  const clipped = text.slice(0, MAX_INPUT_CHARS);
  return `${SUMMARY_PROMPT}

---
Headline: ${title}
Source: ${url}

Article text:
${clipped}
---

Briefing:`;
}

function cleanOutput(text) {
  return text
    .replace(/^```(?:\w+)?\s*/i, '')
    .replace(/```\s*$/, '')
    .replace(/^\s*(?:briefing|summary)\s*:\s*/i, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*/g, '')
    .trim();
}

async function generate(prompt, { signal, model = OLLAMA_MODEL } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

  try {
    const res = await fetch(`${OLLAMA_HOST}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        prompt,
        stream: false,
        keep_alive: '30m',
        options: {
          temperature: 0.3,
          top_p: 0.9,
          num_predict: 700,
          num_ctx: 16384,
        },
      }),
    });

    if (!res.ok) {
      throw new Error(`Ollama ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }

    const data = await res.json();
    return {
      text: (data.response || '').trim(),
      evalCount: data.eval_count,
      durationMs: Math.round((data.total_duration || 0) / 1e6),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function summarizeWithOllama({ title, url, text, signal, model }) {
  if (!text || text.length < 200) {
    throw new Error('not enough article text for local summarisation');
  }

  const { text: output, durationMs } = await generate(buildPrompt({ title, text, url }), {
    signal,
    model,
  });

  const summary = cleanOutput(output);
  if (summary.length < 120) throw new Error('local summary too short');

  return { summary, durationMs, model: model || OLLAMA_MODEL };
}

module.exports = {
  isAvailable,
  isAvailableSync,
  refreshAvailability,
  summarizeWithOllama,
  generate,
  OLLAMA_MODEL,
  OLLAMA_HOST,
};
