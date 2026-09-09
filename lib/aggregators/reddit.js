const SUBREDDITS_BY_QUERY = {
  'agentic AI': ['MachineLearning', 'artificial', 'LocalLLaMA'],
  'AI agents': ['MachineLearning', 'artificial', 'LocalLLaMA'],
  'autonomous agents LLM': ['MachineLearning', 'LocalLLaMA'],
  'large language models': ['MachineLearning', 'LocalLLaMA', 'artificial'],
  'GPT Claude Gemini': ['MachineLearning', 'ChatGPT', 'LocalLLaMA'],
  'foundation models': ['MachineLearning', 'artificial'],
  'software engineering best practices': ['programming', 'ExperiencedDevs', 'softwareengineering'],
  'clean code architecture': ['programming', 'ExperiencedDevs'],
  'developer productivity': ['programming', 'ExperiencedDevs'],
  'machine learning research': ['MachineLearning', 'deeplearning'],
  'deep learning': ['MachineLearning', 'deeplearning'],
  'neural networks': ['MachineLearning', 'deeplearning'],
  'DevOps CI/CD': ['devops', 'kubernetes', 'programming'],
  'kubernetes cloud native': ['kubernetes', 'devops', 'cloud'],
  'infrastructure as code': ['devops', 'terraform', 'programming'],
  'cybersecurity vulnerability': ['netsec', 'cybersecurity', 'programming'],
  'application security': ['netsec', 'cybersecurity'],
  'zero trust': ['netsec', 'cybersecurity', 'devops'],
  'startup funding tech': ['startups', 'technology', 'SaaS'],
  'SaaS product launch': ['SaaS', 'startups', 'Entrepreneur'],
  'venture capital': ['startups', 'Entrepreneur'],
  'open source release': ['opensource', 'programming', 'linux'],
  'github trending': ['programming', 'opensource'],
  'FOSS project': ['opensource', 'linux', 'programming'],
};

const DEFAULT_SUBS = ['programming', 'technology', 'MachineLearning'];

async function fetchSubreddit(sub, sinceMs) {
  const url = `https://www.reddit.com/r/${sub}/top.json?t=week&limit=25`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'NewspaperBot/1.0 (local roundup)' },
  });
  if (!res.ok) return [];
  const data = await res.json();
  const posts = data?.data?.children || [];

  return posts
    .map(({ data: p }) => ({
      title: p.title,
      url: p.url?.startsWith('http') ? p.url : `https://reddit.com${p.permalink}`,
      source: `Reddit /r/${sub}`,
      publishedAt: new Date(p.created_utc * 1000),
      score: p.score || 0,
      comments: p.num_comments || 0,
      summary: p.selftext?.slice(0, 300) || p.title,
      topicMatch: sub,
    }))
    .filter((a) => a.publishedAt.getTime() >= sinceMs && !/^https?:\/\/(www\.)?reddit\.com/.test(a.url));
}

async function fetchReddit(queries, sinceMs) {
  const subs = new Set(DEFAULT_SUBS);
  for (const q of queries) {
    for (const sub of SUBREDDITS_BY_QUERY[q] || []) subs.add(sub);
  }

  const results = [];
  const seen = new Set();

  await Promise.all(
    [...subs].slice(0, 8).map(async (sub) => {
      try {
        const items = await fetchSubreddit(sub, sinceMs);
        for (const item of items) {
          if (seen.has(item.url)) continue;
          seen.add(item.url);
          results.push(item);
        }
      } catch {
        /* skip subreddit */
      }
    })
  );

  return results;
}

module.exports = { fetchReddit };
