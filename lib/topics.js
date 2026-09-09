const PRESET_TOPICS = [
  { id: 'agentic-ai', label: 'Agentic AI', queries: ['agentic AI', 'AI agents', 'autonomous agents LLM'] },
  { id: 'ai-models', label: 'AI Models', queries: ['large language models', 'GPT Claude Gemini', 'foundation models'] },
  { id: 'ai-eng', label: 'AI Engineering', queries: ['LLM evaluation harness', 'RAG retrieval pipeline', 'prompt engineering production'] },
  { id: 'ai-safety', label: 'AI Safety & Alignment', queries: ['AI alignment research', 'model interpretability', 'AI safety evaluation'] },
  { id: 'machine-learning', label: 'Machine Learning', queries: ['machine learning research', 'deep learning', 'neural networks'] },
  { id: 'research-papers', label: 'Research Papers', queries: ['arxiv machine learning paper', 'new research paper AI', 'preprint deep learning'] },
  { id: 'software-eng', label: 'Software Engineering', queries: ['software engineering best practices', 'clean code architecture', 'developer productivity'] },
  { id: 'systems', label: 'Systems & Performance', queries: ['systems programming performance', 'low latency optimization', 'compiler runtime internals'] },
  { id: 'languages', label: 'Languages & Tooling', queries: ['Rust Go TypeScript release', 'programming language design', 'developer tooling release'] },
  { id: 'devops', label: 'DevOps & Cloud', queries: ['DevOps CI/CD', 'kubernetes cloud native', 'infrastructure as code'] },
  { id: 'data', label: 'Data Engineering', queries: ['data engineering pipeline', 'postgres database internals', 'analytics warehouse'] },
  { id: 'security', label: 'Security', queries: ['cybersecurity vulnerability', 'application security', 'zero trust'] },
  { id: 'web', label: 'Web & Frontend', queries: ['frontend framework release', 'browser web platform', 'react performance'] },
  { id: 'hardware', label: 'Chips & Hardware', queries: ['GPU accelerator chip', 'semiconductor manufacturing', 'AI hardware inference'] },
  { id: 'robotics', label: 'Robotics', queries: ['robotics embodied AI', 'humanoid robot', 'robot learning'] },
  { id: 'startups', label: 'Startups & Tech', queries: ['startup funding tech', 'SaaS product launch', 'venture capital'] },
  { id: 'open-source', label: 'Open Source', queries: ['open source release', 'github trending', 'FOSS project'] },
  { id: 'product', label: 'Product & Design', queries: ['product design engineering', 'developer experience design', 'UX research product'] },
  { id: 'policy', label: 'Tech Policy', queries: ['AI regulation policy', 'tech antitrust ruling', 'data privacy law'] },
  { id: 'career', label: 'Careers & Craft', queries: ['engineering career growth', 'tech hiring market', 'staff engineer role'] },
];

function getTopicsByIds(ids) {
  if (!ids || ids.length === 0) return PRESET_TOPICS;
  const set = new Set(ids);
  return PRESET_TOPICS.filter((t) => set.has(t.id));
}

function buildSearchQueries(topicIds) {
  const topics = getTopicsByIds(topicIds);
  const queries = new Set();
  for (const topic of topics) {
    for (const q of topic.queries) queries.add(q);
  }
  return [...queries];
}

function getTopicLabels(topicIds) {
  return getTopicsByIds(topicIds).map((t) => t.label);
}

module.exports = { PRESET_TOPICS, getTopicsByIds, buildSearchQueries, getTopicLabels };
