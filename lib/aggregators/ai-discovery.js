const gemini = require('../gemini');

async function fetchAIDiscovery(topicLabels, sinceMs, days = 3) {
  if (!gemini.isEnabled() || !topicLabels?.length) return [];

  try {
    const { articles, searchQueries } = await gemini.discoverArticlesWithAI({
      topicLabels,
      days,
      limit: 14,
    });

    return articles
      .map((a) => {
        const publishedAt = a.publishedAt ? new Date(a.publishedAt) : new Date();
        return {
          title: a.title,
          url: a.url,
          source: a.source || new URL(a.url).hostname.replace('www.', ''),
          publishedAt: Number.isNaN(publishedAt.getTime()) ? new Date() : publishedAt,
          score: 0,
          comments: 0,
          summary: [a.summary, a.whyItMatters].filter(Boolean).join(' '),
          topicMatch: searchQueries?.[0] || 'gemini',
          viaAI: true,
          aiTeaser: true,
        };
      })
      .filter((a) => a.publishedAt.getTime() >= sinceMs - 24 * 60 * 60 * 1000);
  } catch (err) {
    console.warn('Gemini discovery failed:', err.message);
    return [];
  }
}

module.exports = { fetchAIDiscovery };
