# The Daily Roundup

A local newspaper-style reader that pulls together the best tech articles from across the web, ranks them by topic, and writes proper summaries so you can skim the edition instead of doomscrolling ten feeds.

![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)

## What it does

Pick the sections you care about — Agentic AI, Systems, DevOps, Research Papers, and more — and **The Daily Roundup** fetches a curated front page from the last 72 hours. Each story comes with a brief blurb and an expandable full summary, fetched and written on demand.

**Sources wired in:**

| Source | What it covers |
|--------|----------------|
| Hacker News | Front page & Show HN |
| Reddit | r/MachineLearning, r/programming, r/devops |
| Dev.to | Top posts by tag |
| Google News | Publisher wire |
| Lobsters | Hottest threads |
| arXiv | Paper abstracts |
| Gemini (optional) | Live web search for AI discovery |

Articles are deduplicated, ranked by recency and engagement, and translated to English when needed.

## Quick start

```bash
git clone https://github.com/ajwadjaved/Newspaper.git
cd Newspaper
npm install
cp .env.example .env   # optional — see configuration below
npm start
```

Open **http://localhost:3847** in your browser.

## Configuration

Copy `.env.example` to `.env` and adjust as needed. Everything works out of the box with no API keys — summaries fall back to fast local extractive summarization.

| Variable | Default | Description |
|----------|---------|-------------|
| `LLM_ENGINE` | `auto` | Summary engine: `auto`, `gemini`, `extractive`, `cursor-cli`, or `ollama` |
| `GEMINI_API_KEY` | — | Required only for `LLM_ENGINE=gemini`. [Get a key](https://aistudio.google.com/apikey) |
| `CURSOR_MODEL` | `gemini-3.1-pro` | Model when using Cursor CLI |
| `CURSOR_TIMEOUT_MS` | `240000` | Timeout for Cursor agent calls (ms) |
| `PORT` | `3847` | Server port |

### Summary engines

- **`auto`** (default) — Uses Ollama if running locally, else Gemini if a key is set, else extractive. Fast and zero-config.
- **`gemini`** — Direct Gemini API. Fast (seconds per article).
- **`extractive`** — No LLM at all. Instant local sentence extraction.
- **`cursor-cli`** — Cursor CLI agent. No API key, but 2–5 minutes per article. Summaries are cached for instant re-reads.
- **`ollama`** — Local Ollama instance for private, offline summarization.

## Project structure

```
Newspaper/
├── server.js              # Express API & static file server
├── public/                # Newspaper UI (HTML, CSS, JS)
└── lib/
    ├── aggregator.js      # Fetches, ranks, and deduplicates articles
    ├── summarizer.js      # Brief & full summary pipeline
    ├── topics.js          # Preset topic sections & search queries
    └── aggregators/       # Per-source fetchers (HN, Reddit, Dev.to, …)
```

## API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/topics` | GET | List available topic sections |
| `/api/roundup` | POST | Fetch articles for selected topics |
| `/api/summarize` | POST | Generate a full summary for a URL |
| `/api/summary-cached` | GET | Check for a cached summary |
| `/api/config` | GET | Current engine, model, and cache stats |

## Requirements

- **Node.js 18+**
- Optional: [Gemini API key](https://aistudio.google.com/apikey), [Ollama](https://ollama.com), or [Cursor CLI](https://cursor.com) for richer summaries

## License

MIT
