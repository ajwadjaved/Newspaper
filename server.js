const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

loadEnvFile();

const { PRESET_TOPICS, buildSearchQueries, getTopicLabels } = require('./lib/topics');
const { roundup } = require('./lib/aggregator');
const { summarizeUrlFull, selectedEngine, engineLabel } = require('./lib/summarizer');
const gemini = require('./lib/gemini');
const cursorCli = require('./lib/cursor-cli');
const ollama = require('./lib/ollama');
const cache = require('./lib/summary-cache');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key]) continue;
    process.env[key] = rawValue.replace(/^['"]|['"]$/g, '').trim();
  }
}

const app = express();
const PORT = process.env.PORT || 3847;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/config', async (_req, res) => {
  await ollama.refreshAvailability();
  const engine = selectedEngine();

  const models = {
    'cursor-cli': cursorCli.DEFAULT_MODEL,
    gemini: gemini.GEMINI_MODEL,
    ollama: ollama.OLLAMA_MODEL,
  };
  const timeouts = { 'cursor-cli': cursorCli.CLI_TIMEOUT_MS, ollama: 120000 };

  res.json({
    engine,
    engineLabel: engineLabel(),
    aiEnabled: engine !== 'extractive',
    slowEngine: engine === 'cursor-cli',
    model: models[engine] || 'extractive',
    timeoutMs: timeouts[engine] || 30000,
    cache: cache.stats(),
  });
});

app.get('/api/topics', (_req, res) => {
  res.json(PRESET_TOPICS.map(({ id, label }) => ({ id, label })));
});

app.post('/api/summarize', async (req, res) => {
  const { url, fallback = '', title = '', force = false, engine, timeoutMs } = req.body;
  if (!url) return res.status(400).json({ error: 'URL is required.' });

  // The Cursor CLI can take minutes; keep the socket alive.
  req.setTimeout(0);
  res.setTimeout(0);

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const result = await summarizeUrlFull(url, fallback, title, {
      signal: controller.signal,
      force,
      engine: engine === 'extractive' ? 'extractive' : undefined,
      timeoutMs,
    });
    res.json(result);
  } catch (err) {
    if (err.message === 'aborted') return;
    console.error('Summarize error:', err);
    res.status(500).json({ error: 'Failed to summarize article.' });
  }
});

app.get('/api/summary-cached', (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'url is required.' });
  const cached = cache.get(url);
  res.json({ cached: Boolean(cached?.summary), summary: cached?.summary || null });
});

app.post('/api/roundup', async (req, res) => {
  const { topics = [], days = 3 } = req.body;

  if (!topics.length) {
    return res.status(400).json({ error: 'Select at least one topic.' });
  }

  try {
    const queries = buildSearchQueries(topics);
    const labels = getTopicLabels(topics);
    const result = await roundup(queries, Math.min(Math.max(days, 1), 7), labels);
    res.json({ ...result, topics: labels });
  } catch (err) {
    console.error('Roundup error:', err);
    res.status(500).json({ error: 'Failed to fetch articles. Try again.' });
  }
});

const server = app.listen(PORT, async () => {
  await ollama.refreshAvailability();
  console.log(`\n  📰  The Daily Roundup — http://localhost:${PORT}`);
  console.log(`      Summary engine: ${engineLabel()}`);

  if (selectedEngine() === 'cursor-cli') {
    cursorCli.registerCleanup();
    const strays = cursorCli.killStrayAgents();
    if (strays > 0) {
      console.log(`      Cleaned up ${strays} orphaned agent process(es) from a previous run.`);
    }
    console.log('      Summaries take 2-5 min each, then are cached for instant re-reads.');
  }
  console.log('');
});

// Long-running agent calls must not be cut off by the default header timeout.
server.headersTimeout = 0;
server.requestTimeout = 0;
