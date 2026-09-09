const GEMINI_MODEL = 'gemini-3.1-pro-preview';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const REQUEST_TIMEOUT = 90000;

function apiKey() {
  return process.env.GEMINI_API_KEY || '';
}

function isEnabled() {
  return Boolean(apiKey());
}

async function callGemini({ prompt, systemInstruction, tools = [], responseSchema, thinkingLevel = 'low' }) {
  if (!isEnabled()) throw new Error('GEMINI_API_KEY is not set');

  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { thinking_level: thinkingLevel },
  };

  if (systemInstruction) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
  }
  if (tools.length > 0) {
    body.tools = tools;
  }
  if (responseSchema) {
    body.generationConfig.responseMimeType = 'application/json';
    body.generationConfig.responseSchema = responseSchema;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

  try {
    const res = await fetch(`${API_BASE}/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'x-goog-api-key': apiKey(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const detail = await res.text();
      throw new Error(`Gemini ${res.status}: ${detail.slice(0, 300)}`);
    }

    const data = await res.json();
    const candidate = data.candidates?.[0];
    const text = (candidate?.content?.parts || [])
      .map((p) => p.text)
      .filter(Boolean)
      .join('\n')
      .trim();

    const chunks = candidate?.groundingMetadata?.groundingChunks || [];
    const citations = chunks
      .map((c) => ({ title: c.web?.title, uri: c.web?.uri }))
      .filter((c) => c.uri);

    return { text, citations, searchQueries: candidate?.groundingMetadata?.webSearchQueries || [] };
  } finally {
    clearTimeout(timer);
  }
}

function parseJsonResponse(text) {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/[[{][\s\S]*[\]}]/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

const SUMMARY_SYSTEM = `You are the summarising desk of a serious newspaper.
You will be given a headline and a URL. Read the page at that URL and write a
briefing that fully replaces reading the original article.

Rules:
- Write 250-400 words in 3-4 short paragraphs, plain prose, no markdown, no headings, no bullet points.
- Lead with the single most important finding or claim, not background.
- Include the concrete specifics: numbers, benchmarks, versions, names, dates, and what changed.
- If the piece argues a position, state the argument and the strongest evidence given for it.
- End with why it matters or what happens next.
- Write in British-neutral English. If the source is in another language, summarise it in English.
- Never mention that you are an AI, never describe the page structure, never say "the article says".
- If the page is unreachable, paywalled or a bot check, say so in one short sentence and then summarise
  what is reliably known about the topic from other sources, clearly noting that is what you are doing.`;

async function summarizeArticleWithAI({ title, url, fallbackText = '' }) {
  const prompt = `Headline: ${title}
URL: ${url}
${fallbackText ? `Publisher blurb (may be truncated): ${fallbackText.slice(0, 600)}` : ''}

Read the page and write the briefing.`;

  const { text, citations } = await callGemini({
    prompt,
    systemInstruction: SUMMARY_SYSTEM,
    tools: [{ url_context: {} }, { google_search: {} }],
    thinkingLevel: 'low',
  });

  if (!text) throw new Error('Empty summary from Gemini');
  return { summary: text, citations };
}

const TEASER_SYSTEM = `You write one-sentence newspaper standfirsts. Given a headline and URL,
reply with a single sentence of at most 30 words describing what the piece actually reports.
No markdown, no quotes, no preamble. English only.`;

async function teaseArticleWithAI({ title, url, fallbackText = '' }) {
  const prompt = `Headline: ${title}\nURL: ${url}\n${fallbackText ? `Blurb: ${fallbackText.slice(0, 300)}` : ''}`;
  const { text } = await callGemini({
    prompt,
    systemInstruction: TEASER_SYSTEM,
    tools: [{ url_context: {} }],
    thinkingLevel: 'low',
  });
  return text.replace(/\s+/g, ' ').trim();
}

const DISCOVERY_SCHEMA = {
  type: 'object',
  properties: {
    articles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          url: { type: 'string' },
          source: { type: 'string' },
          publishedAt: { type: 'string' },
          summary: { type: 'string' },
          whyItMatters: { type: 'string' },
        },
        required: ['title', 'url', 'source', 'summary'],
      },
    },
  },
  required: ['articles'],
};

const DISCOVERY_SYSTEM = `You are the news editor of a technology newspaper with live web access.
Search the web and return the most significant, genuinely new articles, papers, releases and
discussions on the requested topics.

Rules:
- Only include items first published within the requested window. Reject anything older.
- Only include English-language sources, or state the English title of a translated piece.
- Prefer primary sources and substantive reporting over SEO filler, listicles and press releases.
- Spread coverage across different publishers; never return several items from one site.
- "url" must be the direct canonical article URL, never a search or aggregator redirect.
- "publishedAt" must be an ISO 8601 date.
- "summary" must be 60-90 words of concrete detail, plain prose.
- "whyItMatters" must be one short sentence.
- Return at most the requested number of items. Quality over quantity.`;

async function discoverArticlesWithAI({ topicLabels, days = 3, limit = 12 }) {
  const prompt = `Topics: ${topicLabels.join(', ')}
Window: articles published in the last ${days} days (today is ${new Date().toISOString().slice(0, 10)}).
Return up to ${limit} items.

Search the web now and compile the list.`;

  const { text, citations, searchQueries } = await callGemini({
    prompt,
    systemInstruction: DISCOVERY_SYSTEM,
    tools: [{ google_search: {} }],
    responseSchema: DISCOVERY_SCHEMA,
    thinkingLevel: 'medium',
  });

  const parsed = parseJsonResponse(text);
  const articles = parsed?.articles || [];

  return {
    articles: articles.filter((a) => a.url && a.title),
    citations,
    searchQueries,
  };
}

const BRIEFING_SYSTEM = `You are the editor writing the front-page briefing of a technology newspaper.
Given a list of today's headlines, write a single paragraph of 90-130 words that tells the reader
what the day's news adds up to: the dominant theme, the most consequential item, and any notable
disagreement between sources. Plain prose, no markdown, no lists, English only. Do not simply
list the headlines back.`;

async function writeEditorsBriefing(articles) {
  const list = articles
    .slice(0, 18)
    .map((a, i) => `${i + 1}. ${a.title} (${a.source})`)
    .join('\n');

  const { text } = await callGemini({
    prompt: `Today's headlines:\n${list}\n\nWrite the briefing.`,
    systemInstruction: BRIEFING_SYSTEM,
    thinkingLevel: 'low',
  });

  return text.replace(/\s+/g, ' ').trim();
}

module.exports = {
  GEMINI_MODEL,
  isEnabled,
  summarizeArticleWithAI,
  teaseArticleWithAI,
  discoverArticlesWithAI,
  writeEditorsBriefing,
};
