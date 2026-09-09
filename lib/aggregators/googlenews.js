const { XMLParser } = require('fast-xml-parser');

async function fetchGoogleNews(queries, sinceMs) {
  const results = [];
  const seen = new Set();

  for (const query of queries.slice(0, 5)) {
    try {
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}+when:3d+lang:en&hl=en-US&gl=US&ceid=US:en`;
      const res = await fetch(rssUrl, {
        headers: { 'User-Agent': 'NewspaperBot/1.0' },
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const parser = new XMLParser({ ignoreAttributes: false });
      const feed = parser.parse(xml);
      const items = feed?.rss?.channel?.item;
      if (!items) continue;

      const list = Array.isArray(items) ? items : [items];

      for (const item of list) {
        const link = item.link || item.guid?.['#text'] || item.guid;
        if (!link || seen.has(link)) continue;

        const publishedAt = new Date(item.pubDate);
        if (publishedAt.getTime() < sinceMs) continue;

        seen.add(link);
        const sourceName = item.source?.['@_url']
          ? new URL(item.source['@_url']).hostname.replace('www.', '')
          : (item.source?.['#text'] || 'Google News');

        results.push({
          title: item.title?.replace(/ - [^-]+$/, '') || item.title,
          url: link,
          source: sourceName,
          publishedAt,
          score: 0,
          comments: 0,
          summary: item.description?.replace(/<[^>]+>/g, '').trim() || item.title,
          topicMatch: query,
        });
      }
    } catch {
      /* skip query */
    }
  }

  return results;
}

module.exports = { fetchGoogleNews };
