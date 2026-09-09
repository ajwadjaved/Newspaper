const { isJunkContent, cleanText } = require('./content-quality');
const { extractiveSummarize, toParagraphs } = require('./extractive');
const { gatherArticleContent } = require('./article-fetchers');
const { ensureEnglish } = require('./translate');
const gemini = require('./gemini');
const cursorCli = require('./cursor-cli');
const ollama = require('./ollama');
const cache = require('./summary-cache');

function selectedEngine() {
  const configured = (process.env.LLM_ENGINE || 'auto').toLowerCase();
  if (configured === 'cursor-cli' || configured === 'cursor') return 'cursor-cli';
  if (configured === 'gemini') return 'gemini';
  if (configured === 'ollama' || configured === 'local') return 'ollama';
  if (configured === 'extractive' || configured === 'off') return 'extractive';

  // "auto" deliberately excludes cursor-cli: it is accurate but takes 2-5 minutes
  // per article, which is far too slow for click-to-read. Opt in explicitly.
  if (ollama.isAvailableSync()) return 'ollama';
  if (gemini.isEnabled()) return 'gemini';
  return 'extractive';
}

function engineLabel() {
  const engine = selectedEngine();
  if (engine === 'cursor-cli') return `${cursorCli.DEFAULT_MODEL} via Cursor CLI`;
  if (engine === 'gemini') return gemini.GEMINI_MODEL;
  if (engine === 'ollama') return `${ollama.OLLAMA_MODEL} (local)`;
  return 'extractive';
}

const MAX_SUMMARY_LENGTH = 280;
const TARGET_SUMMARY_WORDS = 380;

function truncate(text, max = MAX_SUMMARY_LENGTH) {
  const cleaned = cleanText(text);
  if (cleaned.length <= max) return cleaned;
  const cut = cleaned.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut) + '…';
}

function buildBriefSummary(text, title) {
  if (!text) return '';
  const summary = extractiveSummarize(text, title, 80);
  return truncate(summary, MAX_SUMMARY_LENGTH);
}

function buildFullSummary(text, title, fallback = '') {
  if (!text || isJunkContent(text)) {
    if (fallback && !isJunkContent(fallback) && fallback.length > 60) {
      return expandFallback(fallback, title);
    }
    return null;
  }

  const wordCount = text.split(/\s+/).length;

  // Academic abstracts / meta descriptions: use fully when already concise
  if (wordCount >= 80 && wordCount <= 450 && !text.includes('\n\n\n')) {
    const paragraphs = toParagraphs(text, 3);
    return paragraphs.join('\n\n');
  }

  const summary = extractiveSummarize(text, title, TARGET_SUMMARY_WORDS);
  if (isJunkContent(summary)) return null;

  const paragraphs = toParagraphs(summary, 4);
  return paragraphs.join('\n\n');
}

function expandFallback(fallback, title) {
  const clean = cleanText(fallback);
  if (clean.length > 200) {
    return toParagraphs(extractiveSummarize(clean, title, TARGET_SUMMARY_WORDS), 3).join('\n\n');
  }
  return `${clean}\n\nThis article covers "${title}". The full source could not be fetched automatically — use the link below to read the complete piece.`;
}

async function summarizeUrl(url, fallbackText = '', title = '') {
  const englishTitle = await finalizeEnglish(title);

  if (fallbackText && fallbackText.length > 40) {
    const brief = buildBriefSummary(fallbackText, englishTitle);
    if (brief && !isJunkContent(brief)) return finalizeEnglish(brief);
  }

  const sources = await gatherArticleContent(url, englishTitle);
  for (const { text } of sources) {
    const brief = buildBriefSummary(text, englishTitle);
    if (brief && !isJunkContent(brief)) return finalizeEnglish(brief);
  }

  return truncate(
    (await finalizeEnglish(fallbackText)) || `Article from ${new URL(url).hostname}.`,
    MAX_SUMMARY_LENGTH
  );
}

async function finalizeEnglish(text) {
  return ensureEnglish(text);
}

async function summarizeUrlFull(url, fallbackText = '', title = '', options = {}) {
  const { signal, force = false, timeoutMs, engine: requestedEngine } = options;

  if (!force) {
    const cached = cache.get(url);
    if (cached?.summary) {
      return { ...cached, cached: true };
    }
  }

  const engine = requestedEngine || selectedEngine();
  let timedOut = false;
  let failureReason = '';

  if (engine === 'ollama') {
    try {
      const englishTitle = await finalizeEnglish(title);
      const sources = await gatherArticleContent(url, englishTitle);
      const best = sources.find((s) => s.text && s.text.length > 200);
      const articleText = best?.text || fallbackText;

      const { summary, durationMs, model } = await ollama.summarizeWithOllama({
        title: englishTitle,
        url,
        text: articleText,
        signal,
      });

      const result = {
        summary,
        citations: [],
        engine: `${model} (local)`,
        durationMs,
      };
      cache.set(url, result);
      return result;
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('aborted');
      failureReason = err.message;
      console.warn('Ollama summary failed, falling back:', err.message);
    }
  }

  if (engine === 'cursor-cli') {
    try {
      const summary = await cursorCli.summarizeWithCursor({
        title,
        url,
        fallbackText,
        signal,
        timeoutMs,
      });
      const result = { summary, citations: [], engine: engineLabel() };
      cache.set(url, result);
      return result;
    } catch (err) {
      if (err.message === 'aborted') throw err;
      timedOut = err.code === 'ETIMEDOUT';
      failureReason = err.message;
      console.warn('Cursor CLI summary failed, falling back:', err.message);
    }
  }

  if (engine === 'gemini' || (engine !== 'extractive' && gemini.isEnabled())) {
    try {
      const { summary, citations } = await gemini.summarizeArticleWithAI({
        title,
        url,
        fallbackText,
      });
      const result = { summary, citations, engine: gemini.GEMINI_MODEL };
      cache.set(url, result);
      return result;
    } catch (err) {
      failureReason = err.message;
      console.warn('Gemini summary failed, falling back to extractive:', err.message);
    }
  }

  const summary = await summarizeUrlExtractive(url, fallbackText, title);
  return {
    summary,
    citations: [],
    engine: 'extractive',
    timedOut,
    fellBack: Boolean(failureReason),
    reason: failureReason || undefined,
  };
}

async function summarizeUrlExtractive(url, fallbackText = '', title = '') {
  const englishTitle = await finalizeEnglish(title);
  const sources = await gatherArticleContent(url, englishTitle);

  for (const { text } of sources) {
    const full = buildFullSummary(text, englishTitle);
    if (full) return finalizeEnglish(full);
  }

  const combined = sources.map((s) => s.text).join('\n\n');
  const combinedSummary = buildFullSummary(combined, englishTitle);
  if (combinedSummary) return finalizeEnglish(combinedSummary);

  if (fallbackText && !isJunkContent(fallbackText)) {
    return finalizeEnglish(expandFallback(fallbackText, englishTitle));
  }

  return `We couldn't extract a full summary for this article — the source may require a browser login or block automated access.\n\nBased on the headline: "${englishTitle}"\n\nOpen the link below to read the original article.`;
}

function isCommentLikeSummary(text, title) {
  if (!text || text.length < 40) return false;
  const t = text.toLowerCase();
  const titleWords = (title || '').toLowerCase().split(/\s+/).filter((w) => w.length > 4);
  const overlap = titleWords.filter((w) => t.includes(w)).length;
  if (/^i think|^i'm|^we've|^good for them|^this is clearly/i.test(text.trim())) return true;
  if (overlap === 0 && text.length < 200) return true;
  return false;
}

function needsBetterTeaser(article) {
  const s = article.summary;
  if (!s || s.length < 60) return true;
  if (isJunkContent(s)) return true;
  if (isCommentLikeSummary(s, article.title)) return true;
  // Summary is just the headline repeated
  if (s.replace(/\W/g, '').toLowerCase() === article.title.replace(/\W/g, '').toLowerCase()) return true;
  return false;
}

async function enrichArticles(articles, maxEnrich = 12) {
  const toEnrich = articles.slice(0, maxEnrich);
  const rest = articles.slice(maxEnrich);

  const enriched = await Promise.all(
    toEnrich.map(async (article) => {
      const fallback = article.summary || article.title;
      if (!needsBetterTeaser(article)) return article;

      // Teasers only ever use the fast direct API. The Cursor CLI path takes
      // minutes per article, so it is reserved for on-demand full summaries.
      if (gemini.isEnabled()) {
        try {
          const teaser = await gemini.teaseArticleWithAI({
            title: article.title,
            url: article.url,
            fallbackText: fallback,
          });
          if (teaser && teaser.length > 30) {
            return { ...article, summary: teaser, aiTeaser: true };
          }
        } catch {
          /* fall through to extractive */
        }
      }

      const summary = await summarizeUrl(article.url, fallback, article.title);
      const clean = isCommentLikeSummary(summary, article.title)
        ? truncate(fallback, MAX_SUMMARY_LENGTH)
        : summary;
      return { ...article, summary: clean };
    })
  );

  return [...enriched, ...rest];
}

module.exports = {
  selectedEngine,
  engineLabel,
  summarizeUrl,
  summarizeUrlFull,
  summarizeUrlExtractive,
  enrichArticles,
  truncate,
  isJunkContent,
  TARGET_SUMMARY_WORDS,
};
