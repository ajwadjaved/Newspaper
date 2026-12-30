const selectedTopics = new Set();
let topics = [];
let lastEdition = null;
let articlesIndex = new Map();
let appConfig = { aiEnabled: false, model: '' };

const topicTagsEl = document.getElementById('topic-tags');
const fetchBtn = document.getElementById('fetch-btn');
const statusEl = document.getElementById('status');
const contentEl = document.getElementById('content');
const editionDateEl = document.getElementById('edition-date');
const editionTopicsEl = document.getElementById('edition-topics');
const sourceStatsEl = document.getElementById('source-stats');
const articleCountEl = document.getElementById('article-count');
const leadStoryEl = document.getElementById('lead-story');
const articleGridEl = document.getElementById('article-grid');
const frontPageEl = document.getElementById('front-page');

const modalOverlay = document.getElementById('modal-overlay');
const modalKicker = document.getElementById('modal-kicker');
const modalTitle = document.getElementById('modal-title');
const modalMeta = document.getElementById('modal-meta');
const modalBody = document.getElementById('modal-body');
const modalLink = document.getElementById('modal-link');

function formatDate(date) {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function formatRelative(iso) {
  const d = new Date(iso);
  const hours = Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60));
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function teaserText(text, maxLen = 160) {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  const cut = cleaned.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.6 ? cut.slice(0, lastSpace) : cut) + '…';
}

function articleId(article) {
  return btoa(encodeURIComponent(article.url)).replace(/=/g, '');
}

function renderTags() {
  topicTagsEl.innerHTML = topics
    .map(
      (t) =>
        `<button class="tag ${selectedTopics.has(t.id) ? 'selected' : ''}" data-id="${t.id}">${escapeHtml(t.label)}</button>`
    )
    .join('');

  topicTagsEl.querySelectorAll('.tag').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      if (selectedTopics.has(id)) {
        selectedTopics.delete(id);
        btn.classList.remove('selected');
      } else {
        selectedTopics.add(id);
        btn.classList.add('selected');
      }
      fetchBtn.disabled = selectedTopics.size === 0;
      saveSections();
    });
  });
}

/* your sections are your taste: remember them for the next edition */
function saveSections() {
  try {
    localStorage.setItem('roundup-sections', JSON.stringify([...selectedTopics]));
  } catch {
    /* private browsing: the choice lasts until the page closes */
  }
}

function savedSections() {
  try {
    const ids = JSON.parse(localStorage.getItem('roundup-sections'));
    return Array.isArray(ids) ? ids : null;
  } catch {
    return null;
  }
}

/* words you care about: stories that mention them lead the edition */
function interestWords() {
  return (document.getElementById('interests')?.value || '')
    .toLowerCase()
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean);
}

function matchesFor(article) {
  const text = `${article.title} ${article.summary || ''}`.toLowerCase();
  // whole words only, so "ai" does not match "maintain"
  return interestWords().filter((word) =>
    new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text)
  );
}

function forYouBadge(article) {
  const hits = matchesFor(article);
  return hits.length ? `<span class="ai-badge">For you: ${escapeHtml(hits.join(', '))}</span>` : '';
}

/* stable sort: within equal matches the server's ranking is kept */
function byInterest(articles) {
  return [...articles].sort((a, b) => matchesFor(b).length - matchesFor(a).length);
}

function initInterests() {
  const input = document.getElementById('interests');
  try {
    input.value = localStorage.getItem('roundup-interests') || '';
  } catch {
    /* private browsing */
  }
  input.addEventListener('input', () => {
    try {
      localStorage.setItem('roundup-interests', input.value);
    } catch {
      /* private browsing */
    }
    if (lastEdition) renderEdition(lastEdition);
  });
}

function titleButton(article, headingTag) {
  const id = articleId(article);
  return `<${headingTag}><button type="button" class="story-title-btn" data-article-id="${id}">${escapeHtml(article.title)}</button></${headingTag}>`;
}

function renderStory(article, isLead = false) {
  const engagement =
    article.score || article.comments
      ? `<div class="engagement">${article.score ? `<span class="score">▲ ${article.score}</span>` : ''}${article.comments ? `<span class="comments">${article.comments} comments</span>` : ''}</div>`
      : '';

  const aiBadge = article.viaAI
    ? '<span class="ai-badge" title="Found by Gemini web search">Editor&rsquo;s Pick</span>'
    : '';

  if (isLead) {
    return `
      <div class="story-kicker"><span class="source-badge">${escapeHtml(article.source)}</span> · Lead Story ${aiBadge} ${forYouBadge(article)}</div>
      ${titleButton(article, 'h2')}
      <div class="story-meta">${formatRelative(article.publishedAt)} · via ${escapeHtml(article.source)}</div>
      <p class="story-summary teaser">${escapeHtml(teaserText(article.summary, 220))}</p>
      <button type="button" class="read-summary-btn" data-article-id="${articleId(article)}">Read full summary →</button>
      ${engagement}
    `;
  }

  return `
    <article class="story-card">
      <div class="story-kicker"><span class="source-badge">${escapeHtml(article.source)}</span> ${aiBadge} ${forYouBadge(article)}</div>
      ${titleButton(article, 'h3')}
      <div class="story-meta">${formatRelative(article.publishedAt)}</div>
      <p class="story-summary teaser">${escapeHtml(teaserText(article.summary))}</p>
      <span class="click-hint">Click headline for full summary</span>
      ${engagement}
    </article>
  `;
}

function bindStoryClicks(container) {
  container.querySelectorAll('.story-title-btn, .read-summary-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const article = articlesIndex.get(btn.dataset.articleId);
      if (article) openModal(article);
    });
  });
}

function renderEdition(data) {
  lastEdition = data;
  editionTopicsEl.textContent = data.topics.join(' · ');
  articleCountEl.textContent = `${data.total} articles found`;

  articlesIndex = new Map();
  for (const a of data.articles) {
    articlesIndex.set(articleId(a), a);
  }

  const briefingEl = document.getElementById('editors-briefing');
  if (data.briefing) {
    briefingEl.innerHTML = `
      <span class="briefing-label">The Briefing · by ${escapeHtml(data.engine)}</span>
      <p>${escapeHtml(data.briefing)}</p>`;
    briefingEl.classList.remove('hidden');
  } else {
    briefingEl.classList.add('hidden');
  }

  const stats = data.sources;
  sourceStatsEl.innerHTML = [
    stats.geminiPicks && `<span class="stat-chip ai">Gemini ${stats.geminiPicks}</span>`,
    stats.hackernews && `<span class="stat-chip">HN ${stats.hackernews}</span>`,
    stats.reddit && `<span class="stat-chip">Reddit ${stats.reddit}</span>`,
    stats.devto && `<span class="stat-chip">Dev.to ${stats.devto}</span>`,
    stats.googleNews && `<span class="stat-chip">News ${stats.googleNews}</span>`,
    stats.lobsters && `<span class="stat-chip">Lobsters ${stats.lobsters}</span>`,
  ]
    .filter(Boolean)
    .join('');

  if (data.articles.length === 0) {
    leadStoryEl.innerHTML = '';
    articleGridEl.innerHTML =
      '<p class="empty-state">No articles found for these topics in the last 3 days. Try different sections.</p>';
    contentEl.classList.remove('hidden');
    frontPageEl.classList.add('hidden');
    return;
  }

  const [lead, ...rest] = byInterest(data.articles);
  leadStoryEl.innerHTML = renderStory(lead, true);
  articleGridEl.innerHTML = rest.map((a) => renderStory(a)).join('');

  bindStoryClicks(leadStoryEl);
  bindStoryClicks(articleGridEl);

  frontPageEl.classList.add('hidden');
  contentEl.classList.remove('hidden');
  contentEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

let loadingTimer = null;

function formatDuration(secs) {
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, '0')}s`;
}

function showModalLoading(article) {
  const label = appConfig.engineLabel || '';
  const slow = appConfig.slowEngine;
  const budget = Math.round((appConfig.timeoutMs || 240000) / 1000);

  modalBody.innerHTML = `
    <div class="modal-loading">
      <span class="loading-bar"></span>
      <p>${label ? `${escapeHtml(label)} is reading the article…` : 'Reading and summarizing article…'}</p>
      <span class="loading-note">
        ${
          slow
            ? `The agent is opening the page and writing a briefing. It gives up after ${formatDuration(
                budget
              )} and falls back to a quick local summary. Results are cached, so re-reading is instant.`
            : 'Fetching the page and writing a briefing.'
        }
      </span>
      <span class="loading-elapsed" id="loading-elapsed">0s elapsed</span>
      ${
        slow
          ? '<button type="button" class="skip-wait-btn" id="skip-wait">Skip the wait — show quick summary</button>'
          : ''
      }
    </div>`;

  const started = Date.now();
  const elapsedEl = document.getElementById('loading-elapsed');
  clearInterval(loadingTimer);
  loadingTimer = setInterval(() => {
    if (!document.body.contains(elapsedEl)) return clearInterval(loadingTimer);
    const secs = Math.round((Date.now() - started) / 1000);
    const remaining = budget - secs;
    elapsedEl.textContent =
      remaining > 0
        ? `${formatDuration(secs)} elapsed · giving up in ${formatDuration(remaining)}`
        : `${formatDuration(secs)} elapsed · wrapping up`;
  }, 1000);

  const skipBtn = document.getElementById('skip-wait');
  if (skipBtn && article) {
    skipBtn.addEventListener('click', () => {
      if (activeRequest) activeRequest.abort();
      stopLoadingTimer();
      loadQuickSummary(article);
    });
  }
}

async function loadQuickSummary(article) {
  modalBody.innerHTML = `
    <div class="modal-loading">
      <span class="loading-bar"></span>
      <p>Building a quick local summary…</p>
    </div>`;

  try {
    const res = await fetch('/api/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: article.url,
        fallback: article.summary,
        title: article.title,
        engine: 'extractive',
      }),
    });
    const data = await res.json();
    modalBody.innerHTML = renderSummaryHtml(data.summary, { ...data, skipped: true });
  } catch {
    modalBody.innerHTML = renderSummaryHtml(article.summary || 'Summary unavailable.', {
      engine: 'extractive',
    });
  }
}

function stopLoadingTimer() {
  clearInterval(loadingTimer);
  loadingTimer = null;
}

async function fetchFullSummary(url, fallback, title, signal) {
  const res = await fetch('/api/summarize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, fallback, title }),
    signal,
  });
  if (!res.ok) throw new Error('Could not fetch summary');
  return res.json();
}

function renderSummaryHtml(summary, meta = {}) {
  const paragraphs = String(summary).split(/\n\n+/).filter(Boolean);
  const body = paragraphs
    .map((p, i) => {
      const cls = i === 0 ? 'modal-summary first-para' : 'modal-summary';
      return `<p class="${cls}">${escapeHtml(p)}</p>`;
    })
    .join('');

  let notice = '';
  if (meta.timedOut) {
    notice = `<div class="summary-notice">The AI agent ran past its time limit, so this is a quick local summary. Reopen the headline to try the agent again.</div>`;
  } else if (meta.skipped) {
    notice = `<div class="summary-notice">Quick local summary — you skipped the AI briefing.</div>`;
  } else if (meta.fellBack) {
    notice = `<div class="summary-notice">The AI agent couldn&rsquo;t complete this one, so this is a quick local summary.</div>`;
  }

  const engine = meta.engine
    ? `<div class="summary-engine">${
        meta.engine === 'extractive'
          ? 'Summarised locally by the built-in extractive engine'
          : `Summarised by ${escapeHtml(meta.engine)}${meta.cached ? ' · from cache' : ''}`
      }</div>`
    : '';

  const citations = (meta.citations || []).length
    ? `<div class="summary-sources">
         <span class="sources-label">Sources consulted</span>
         <ol>${meta.citations
           .slice(0, 6)
           .map(
             (c) =>
               `<li><a href="${escapeHtml(c.uri)}" target="_blank" rel="noopener">${escapeHtml(
                 c.title || new URL(c.uri).hostname
               )}</a></li>`
           )
           .join('')}</ol>
       </div>`
    : '';

  return notice + body + engine + citations;
}

let activeRequest = null;

function openModal(article) {
  modalKicker.textContent = article.source;
  modalTitle.textContent = article.title;
  modalMeta.textContent = `${formatRelative(article.publishedAt)} · via ${article.source}`;
  modalLink.href = article.url;

  modalOverlay.classList.remove('hidden');
  modalOverlay.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');

  if (article.fullSummary) {
    modalBody.innerHTML = renderSummaryHtml(article.fullSummary.summary, {
      ...article.fullSummary,
      cached: true,
    });
    return;
  }

  showModalLoading(article);

  activeRequest = new AbortController();
  fetchFullSummary(article.url, article.summary, article.title, activeRequest.signal)
    .then((data) => {
      stopLoadingTimer();
      article.fullSummary = data;
      modalBody.innerHTML = renderSummaryHtml(data.summary, data);
    })
    .catch((err) => {
      stopLoadingTimer();
      if (err.name === 'AbortError') return;
      modalBody.innerHTML = renderSummaryHtml(
        article.summary || 'Summary unavailable.',
        { engine: 'extractive' }
      );
    });
}

function closeModal() {
  stopLoadingTimer();
  if (activeRequest) {
    activeRequest.abort();
    activeRequest = null;
  }
  modalOverlay.classList.add('hidden');
  modalOverlay.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('modal-open');
}

function initModal() {
  modalOverlay.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', closeModal);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modalOverlay.classList.contains('hidden')) {
      closeModal();
    }
  });
}

async function fetchRoundup() {
  fetchBtn.disabled = true;
  fetchBtn.classList.add('loading');
  statusEl.textContent = appConfig.aiEnabled
    ? 'Gemini is searching the web and writing your edition…'
    : 'Scanning aggregators across the web…';
  statusEl.classList.remove('ready');

  try {
    const res = await fetch('/api/roundup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topics: [...selectedTopics], days: 3 }),
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Request failed');
    }

    const data = await res.json();
    renderEdition(data);
    statusEl.textContent = `Edition ready — ${data.total} English stories compiled.`;
    statusEl.classList.add('ready');
  } catch (err) {
    statusEl.textContent = err.message || 'Something went wrong.';
  } finally {
    fetchBtn.classList.remove('loading');
    fetchBtn.disabled = selectedTopics.size === 0;
  }
}

async function renderAIStatus() {
  const el = document.getElementById('ai-status');
  if (!el) return;
  if (appConfig.aiEnabled) {
    const note = appConfig.slowEngine
      ? '<span class="ai-note">Summaries are written on demand and take 1&ndash;3 minutes, then cached</span>'
      : '';
    el.innerHTML = `<span class="ai-on">AI Desk live · ${escapeHtml(appConfig.engineLabel)}</span>${note}`;
  } else {
    el.innerHTML =
      '<span class="ai-off">AI Desk offline — install the Cursor CLI or add <code>GEMINI_API_KEY</code> to <code>.env</code></span>';
  }
}

async function init() {
  editionDateEl.textContent = formatDate(new Date());
  initModal();
  initInterests();

  try {
    const cfgRes = await fetch('/api/config');
    appConfig = await cfgRes.json();
  } catch {
    /* keep defaults */
  }
  renderAIStatus();

  try {
    const res = await fetch('/api/topics');
    topics = await res.json();
    renderTags();

    (savedSections() ?? ['agentic-ai', 'ai-models', 'software-eng']).forEach((id) => {
      if (topics.some((t) => t.id === id)) {
        selectedTopics.add(id);
      }
    });
    renderTags();
    fetchBtn.disabled = selectedTopics.size === 0;
  } catch {
    statusEl.textContent = 'Could not load topics.';
  }

  fetchBtn.addEventListener('click', fetchRoundup);
}

init();
