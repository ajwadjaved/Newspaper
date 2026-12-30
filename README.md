<div align="center">

# The Daily Roundup

**Your daily tech newsletter, edited to your taste.**

![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)

[Quick start](#quick-start) · [Sources](#sources) · [Configuration](#configuration) · [API](#api)

</div>

Choose the sections you care about and get the last three days of tech writing
as one newspaper front page, so you can read one edition instead of scrolling
ten feeds.

![A sample edition, with stories matching your interests marked](docs/edition.png)

<sub>Screenshot uses sample stories.</sub>

## Your edition

- **Your sections.** Twenty to choose from, including Agentic AI, Systems, Security and Research Papers. Your choice is remembered in the browser.
- **Your interests.** Type a few words, such as `rust, agents`, and matching stories are marked and moved to the top.
- **One front page.** Stories are deduplicated and ranked by recency and engagement.
- **Summaries on demand.** A short blurb for each story, with a fuller summary when you open it.
- **No key needed.** Without a model, summaries are extracted locally.

## Quick start

```bash
git clone https://github.com/ajwadjaved/Newspaper.git
cd Newspaper
npm install
cp .env.example .env   # optional — see configuration below
npm start
```

Open **http://localhost:3847** in your browser.

## Sources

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

## API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/topics` | GET | List available topic sections |
| `/api/roundup` | POST | Fetch articles for selected topics |
| `/api/summarize` | POST | Generate a full summary for a URL |
| `/api/summary-cached` | GET | Check for a cached summary |
| `/api/config` | GET | Current engine, model, and cache stats |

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

## Requirements

- **Node.js 18+**
- Optional: [Gemini API key](https://aistudio.google.com/apikey), [Ollama](https://ollama.com), or [Cursor CLI](https://cursor.com) for richer summaries

## License

MIT
