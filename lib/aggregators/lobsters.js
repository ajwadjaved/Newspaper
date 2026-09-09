const { XMLParser } = require('fast-xml-parser');

async function fetchLobsters(queries, sinceMs) {
  try {
    const res = await fetch('https://lobste.rs/hottest.rss', {
      headers: { 'User-Agent': 'NewspaperBot/1.0' },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const parser = new XMLParser({ ignoreAttributes: false });
    const feed = parser.parse(xml);
    const items = feed?.rss?.channel?.item;
    if (!items) return [];

    const list = Array.isArray(items) ? items : [items];
    const queryTerms = queries.flatMap((q) => q.toLowerCase().split(/\s+/));
    const results = [];

    for (const item of list) {
      const publishedAt = new Date(item.pubDate);
      if (publishedAt.getTime() < sinceMs) continue;

      const title = (item.title || '').toLowerCase();
      const desc = (item.description || '').toLowerCase();
      const haystack = `${title} ${desc}`;
      const matches = queryTerms.some((term) => term.length > 3 && haystack.includes(term));
      if (!matches && queries.length > 0) continue;

      results.push({
        title: item.title,
        url: item.link,
        source: 'Lobsters',
        publishedAt,
        score: 0,
        comments: 0,
        summary: item.description?.replace(/<[^>]+>/g, '').trim() || item.title,
        topicMatch: 'lobsters',
      });
    }

    return results;
  } catch {
    return [];
  }
}

module.exports = { fetchLobsters };
