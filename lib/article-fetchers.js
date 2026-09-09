const cheerio = require('cheerio');
const { isJunkContent, cleanText } = require('./content-quality');

const FETCH_TIMEOUT = 12000;
const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        ...options.headers,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function extractMetaFromHtml(html) {
  const $ = cheerio.load(html);
  const results = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).html());
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        if (item.description) results.push(item.description);
        if (item.abstract) results.push(item.abstract);
        if (item.articleBody) results.push(item.articleBody);
      }
    } catch {
      /* skip */
    }
  });

  const ogDesc = $('meta[property="og:description"]').attr('content');
  const metaDesc = $('meta[name="description"]').attr('content');
  const twitterDesc = $('meta[name="twitter:description"]').attr('content');
  for (const c of [ogDesc, twitterDesc, metaDesc]) {
    if (c) results.push(c);
  }

  return results.map(cleanText).filter((t) => t.length > 40 && !isJunkContent(t));
}

function extractBodyFromHtml(html) {
  const $ = cheerio.load(html);
  $('script, style, nav, footer, header, aside, iframe, noscript, form, .cookie, .captcha, #cf-wrapper').remove();

  const selectors = [
    'article',
    '[role="main"]',
    'main',
    '.post-content',
    '.entry-content',
    '.article-body',
    '.article-content',
    '.content',
    '#content',
    '.markdown-body',
  ];

  let best = '';
  for (const sel of selectors) {
    const el = $(sel).first();
    if (el.length) {
      const text = cleanText(el.text());
      if (text.length > best.length) best = text;
    }
  }

  if (best.length < 200) {
    const paragraphs = [];
    $('p, li').each((_, el) => {
      const t = cleanText($(el).text());
      if (t.length > 50) paragraphs.push(t);
    });
    best = paragraphs.join(' ');
  }

  return best;
}

async function fetchDirect(url) {
  const res = await fetchWithTimeout(url);
  if (!res.ok) return null;
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return null;
  const html = await res.text();
  const meta = extractMetaFromHtml(html);
  const body = extractBodyFromHtml(html);
  return { meta, body, html };
}

async function fetchViaReader(url) {
  try {
    const readerUrl = `https://r.jina.ai/${url}`;
    const res = await fetchWithTimeout(readerUrl, {
      headers: { Accept: 'text/plain', 'X-Return-Format': 'text' },
    });
    if (!res.ok) return null;
    const text = cleanText(await res.text());
    // Jina prepends title line sometimes
    const lines = text.split('\n').filter((l) => l.trim().length > 0);
    const body = lines.length > 2 ? lines.slice(1).join(' ') : text;
    if (body.length > 100 && !isJunkContent(body)) return body;
    return null;
  } catch {
    return null;
  }
}

async function fetchArxiv(url) {
  const match = url.match(/arxiv\.org\/(?:abs|pdf)\/(\d+\.\d+(?:v\d+)?)/i);
  if (!match) return null;
  const id = match[1].replace(/\.pdf$/, '');
  try {
    const res = await fetchWithTimeout(`https://export.arxiv.org/api/query?id_list=${id}`);
    if (!res.ok) return null;
    const xml = await res.text();
    const summaryMatch = xml.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    if (!summaryMatch) return null;
    return cleanText(summaryMatch[1].replace(/\s+/g, ' '));
  } catch {
    return null;
  }
}

async function fetchArxivByTitle(title) {
  if (!title || title.length < 15) return null;
  try {
    const words = title.split(/\s+/).filter((w) => w.length > 3).slice(0, 6);
    const query = words.map((w) => `ti:"${w}"`).join(' AND ');
    const res = await fetchWithTimeout(
      `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(query)}&max_results=3`
    );
    if (!res.ok) return null;
    const xml = await res.text();
    const entries = xml.split('<entry>').slice(1);
    const titleLower = title.toLowerCase();

    for (const entry of entries) {
      const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
      const summaryMatch = entry.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
      if (!titleMatch || !summaryMatch) continue;
      const entryTitle = cleanText(titleMatch[1]).toLowerCase();
      const overlap = words.filter((w) => entryTitle.includes(w.toLowerCase())).length;
      if (overlap >= Math.min(3, words.length) || entryTitle.includes(titleLower.slice(0, 30))) {
        return cleanText(summaryMatch[1].replace(/\s+/g, ' '));
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchOpenReview(url) {
  const match = url.match(/openreview\.net\/(?:forum|pdf|note)\?id=([^&]+)/i);
  if (!match) return null;
  const id = match[1];

  try {
    const res = await fetchWithTimeout(`https://api2.openreview.net/notes?id=${id}`);
    if (!res.ok) return null;
    const data = await res.json();
    const note = data.notes?.[0];
    if (!note) return null;

    const parts = [];
    if (note.content?.abstract?.value) parts.push(note.content.abstract.value);
    if (note.content?.TLDR?.value) parts.unshift(note.content.TLDR.value);
    if (note.content?.keywords?.value) {
      parts.push(`Keywords: ${note.content.keywords.value.join(', ')}.`);
    }
    return cleanText(parts.join('\n\n'));
  } catch {
    return null;
  }
}

async function fetchDevTo(url) {
  const match = url.match(/dev\.to\/[^/]+\/([^/?#]+)/i);
  if (!match) return null;
  try {
    const res = await fetchWithTimeout(`https://dev.to/api/articles/${match[1]}`);
    if (!res.ok) return null;
    const data = await res.json();
    const parts = [data.description, data.body_markdown?.replace(/[#*`[\]]/g, ' ')]
      .filter(Boolean)
      .join('\n\n');
    return cleanText(parts);
  } catch {
    return null;
  }
}

async function fetchHNComments(url, title = '') {
  try {
    let hit = null;
    const byUrl = new URLSearchParams({ query: url, tags: 'story', hitsPerPage: '1' });
    const urlRes = await fetchWithTimeout(`https://hn.algolia.com/api/v1/search?${byUrl}`);
    if (urlRes.ok) {
      const data = await urlRes.json();
      hit = data.hits?.[0];
    }

    if (!hit && title) {
      const byTitle = new URLSearchParams({ query: title, tags: 'story', hitsPerPage: '1' });
      const titleRes = await fetchWithTimeout(`https://hn.algolia.com/api/v1/search?${byTitle}`);
      if (titleRes.ok) {
        const data = await titleRes.json();
        hit = data.hits?.[0];
      }
    }

    if (!hit) return null;

    const itemRes = await fetchWithTimeout(
      `https://hacker-news.firebaseio.com/v0/item/${hit.objectID}.json`
    );
    if (!itemRes.ok) return null;
    const item = await itemRes.json();

    const commentIds = (item.kids || []).slice(0, 12);
    const comments = await Promise.all(
      commentIds.map(async (id) => {
        try {
          const r = await fetchWithTimeout(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
          if (!r.ok) return null;
          const c = await r.json();
          if (!c.text) return null;
          const $ = cheerio.load(c.text);
          const text = cleanText($.text());
          return text.length > 80 ? { text, score: c.score || 0 } : null;
        } catch {
          return null;
        }
      })
    );

    const valid = comments.filter(Boolean).sort((a, b) => b.score - a.score);
    if (valid.length === 0 && item.text) {
      const $ = cheerio.load(item.text);
      return cleanText($.text());
    }

    return valid.slice(0, 6).map((c) => c.text).join('\n\n');
  } catch {
    return null;
  }
}

async function gatherArticleContent(url, title = '') {
  const sources = [];

  // Site-specific fetchers first
  const specialized = await Promise.all([
    fetchOpenReview(url),
    fetchArxiv(url),
    fetchArxivByTitle(title),
    fetchDevTo(url),
  ]);
  for (const text of specialized) {
    if (text && !isJunkContent(text)) sources.push({ text, source: 'specialized', quality: 5 });
  }

  // Direct fetch
  const direct = await fetchDirect(url);
  if (direct) {
    for (const m of direct.meta) {
      if (!isJunkContent(m)) sources.push({ text: m, source: 'meta', quality: 2 });
    }
    if (direct.body.length > 150 && !isJunkContent(direct.body)) {
      sources.push({ text: direct.body, source: 'direct', quality: direct.body.length > 800 ? 4 : 3 });
    }
  }

  // Reader proxy fallback for bot walls
  const reader = await fetchViaReader(url);
  if (reader) sources.push({ text: reader, source: 'reader', quality: 4 });

  // HN discussion — often summarizes blocked papers
  const hn = await fetchHNComments(url, title);
  if (hn && !isJunkContent(hn)) sources.push({ text: hn, source: 'hn', quality: 2 });

  sources.sort((a, b) => b.quality - a.quality || b.text.length - a.text.length);

  return sources;
}

module.exports = { gatherArticleContent, fetchDirect, isJunkContent };
