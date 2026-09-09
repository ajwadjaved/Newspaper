const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.join(__dirname, '..', '.cache');
const CACHE_FILE = path.join(CACHE_DIR, 'summaries.json');
const MAX_ENTRIES = 500;

let cache = null;

function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    cache = {};
  }
  return cache;
}

function persist() {
  try {
    if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
    const entries = Object.entries(cache);
    if (entries.length > MAX_ENTRIES) {
      entries.sort((a, b) => (b[1].savedAt || 0) - (a[1].savedAt || 0));
      cache = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
    }
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache), 'utf8');
  } catch {
    /* cache is best-effort */
  }
}

function key(url) {
  return url.replace(/[?#].*$/, '').toLowerCase();
}

function get(url) {
  const store = load();
  return store[key(url)] || null;
}

function set(url, value) {
  const store = load();
  store[key(url)] = { ...value, savedAt: Date.now() };
  persist();
}

function stats() {
  return { entries: Object.keys(load()).length };
}

module.exports = { get, set, stats };
