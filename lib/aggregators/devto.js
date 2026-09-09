const TAG_MAP = {
  'agentic AI': 'ai',
  'AI agents': 'ai',
  'autonomous agents LLM': 'ai',
  'large language models': 'ai',
  'GPT Claude Gemini': 'ai',
  'foundation models': 'ai',
  'software engineering best practices': 'softwareengineering',
  'clean code architecture': 'architecture',
  'developer productivity': 'productivity',
  'machine learning research': 'machinelearning',
  'deep learning': 'machinelearning',
  'neural networks': 'machinelearning',
  'DevOps CI/CD': 'devops',
  'kubernetes cloud native': 'kubernetes',
  'infrastructure as code': 'devops',
  'cybersecurity vulnerability': 'security',
  'application security': 'security',
  'zero trust': 'security',
  'startup funding tech': 'startup',
  'SaaS product launch': 'startup',
  'venture capital': 'startup',
  'open source release': 'opensource',
  'github trending': 'github',
  'FOSS project': 'opensource',
};

async function fetchDevTo(queries, sinceMs) {
  const tags = new Set(['ai', 'programming', 'devops']);
  for (const q of queries) {
    if (TAG_MAP[q]) tags.add(TAG_MAP[q]);
  }

  const results = [];
  const seen = new Set();

  await Promise.all(
    [...tags].slice(0, 6).map(async (tag) => {
      try {
        const url = `https://dev.to/api/articles?tag=${encodeURIComponent(tag)}&top=7`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'NewspaperBot/1.0' },
        });
        if (!res.ok) return;
        const articles = await res.json();

        for (const a of articles) {
          if (a.language && a.language !== 'en') continue;
          const publishedAt = new Date(a.published_at);
          if (publishedAt.getTime() < sinceMs) continue;
          const articleUrl = a.url;
          if (seen.has(articleUrl)) continue;
          seen.add(articleUrl);

          results.push({
            title: a.title,
            url: articleUrl,
            source: 'Dev.to',
            publishedAt,
            score: a.positive_reactions_count || 0,
            comments: a.comments_count || 0,
            summary: a.description || a.title,
            topicMatch: tag,
          });
        }
      } catch {
        /* skip tag */
      }
    })
  );

  return results;
}

module.exports = { fetchDevTo };
