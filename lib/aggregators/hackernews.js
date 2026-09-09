const HN_SEARCH = 'https://hn.algolia.com/api/v1/search';

async function fetchHackerNews(queries, sinceMs) {
  const results = [];
  const seen = new Set();

  for (const query of queries.slice(0, 4)) {
    try {
      const params = new URLSearchParams({
        query,
        tags: 'story',
        numericFilters: `created_at_i>${Math.floor(sinceMs / 1000)}`,
        hitsPerPage: '20',
      });
      const res = await fetch(`${HN_SEARCH}?${params}`);
      if (!res.ok) continue;
      const data = await res.json();

      for (const hit of data.hits || []) {
        const url = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
        if (seen.has(url)) continue;
        seen.add(url);

        results.push({
          title: hit.title,
          url,
          source: 'Hacker News',
          publishedAt: new Date(hit.created_at),
          score: hit.points || 0,
          comments: hit.num_comments || 0,
          summary: hit.title,
          topicMatch: query,
        });
      }
    } catch {
      /* skip failed query */
    }
  }

  return results;
}

module.exports = { fetchHackerNews };
