const { fetchHackerNews } = require('./aggregators/hackernews');
const { fetchReddit } = require('./aggregators/reddit');
const { fetchDevTo } = require('./aggregators/devto');
const { fetchGoogleNews } = require('./aggregators/googlenews');
const { fetchLobsters } = require('./aggregators/lobsters');
const { fetchAIDiscovery } = require('./aggregators/ai-discovery');
const { enrichArticles } = require('./summarizer');
const { needsTranslation, ensureEnglish } = require('./translate');
const gemini = require('./gemini');

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

function rankArticles(articles) {
  const now = Date.now();
  return articles
    .map((a) => {
      const ageHours = (now - a.publishedAt.getTime()) / (1000 * 60 * 60);
      const recencyBoost = Math.max(0, 72 - ageHours) / 72;
      const engagement = Math.log10(1 + (a.score || 0) + (a.comments || 0) * 2);
      const editorPick = a.viaAI ? 2.5 : 0;
      return { ...a, rank: engagement * 2 + recencyBoost * 3 + editorPick };
    })
    .sort((a, b) => b.rank - a.rank);
}

function normalizeTitle(title) {
  return (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

function dedupeArticles(articles) {
  const seen = new Map();
  for (const article of articles) {
    const urlKey = article.url.replace(/[?#].*$/, '').toLowerCase();
    const titleKey = normalizeTitle(article.title);
    const key = urlKey.length > 20 ? urlKey : titleKey;
    const existing = seen.get(key);
    if (!existing || article.rank > existing.rank) {
      seen.set(key, article);
    }
  }
  return [...seen.values()];
}

async function roundup(queries, days = 3, topicLabels = []) {
  const sinceMs = Date.now() - days * 24 * 60 * 60 * 1000;

  const [hn, reddit, devto, gnews, lobsters, aiPicks] = await Promise.all([
    fetchHackerNews(queries, sinceMs),
    fetchReddit(queries, sinceMs),
    fetchDevTo(queries, sinceMs),
    fetchGoogleNews(queries, sinceMs),
    fetchLobsters(queries, sinceMs),
    fetchAIDiscovery(topicLabels, sinceMs, days),
  ]);

  const combined = rankArticles([...aiPicks, ...hn, ...reddit, ...devto, ...gnews, ...lobsters]);
  const deduped = dedupeArticles(combined).slice(0, 30);
  const enriched = await enrichArticles(deduped, 10);

  const englishArticles = [];
  for (const article of enriched) {
    if (needsTranslation(article.title)) {
      article.title = await ensureEnglish(article.title);
    }
    if (article.summary && needsTranslation(article.summary)) {
      article.summary = await ensureEnglish(article.summary);
    }
    if (!needsTranslation(article.title)) {
      englishArticles.push(article);
    }
  }

  let briefing = '';
  if (gemini.isEnabled() && englishArticles.length > 0) {
    try {
      briefing = await gemini.writeEditorsBriefing(englishArticles);
    } catch (err) {
      console.warn('Briefing failed:', err.message);
    }
  }

  return {
    fetchedAt: new Date().toISOString(),
    days,
    total: englishArticles.length,
    engine: gemini.isEnabled() ? gemini.GEMINI_MODEL : 'extractive',
    briefing,
    sources: {
      geminiPicks: aiPicks.length,
      hackernews: hn.length,
      reddit: reddit.length,
      devto: devto.length,
      googleNews: gnews.length,
      lobsters: lobsters.length,
    },
    articles: englishArticles.map((a) => ({
      ...a,
      publishedAt: a.publishedAt.toISOString(),
    })),
  };
}

module.exports = { roundup, THREE_DAYS_MS };
