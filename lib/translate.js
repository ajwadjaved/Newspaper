const { cleanText } = require('./content-quality');

const NON_ENGLISH_MARKERS = /[àáâãäåæçèéêëìíîïñòóôõöùúûüýÿßąćęłńóśźżàèìòùáéíóúäöüåæøãõçñ]/i;
const CJK = /[\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/;
const CYRILLIC = /[\u0400-\u04ff]/;
const ARABIC = /[\u0600-\u06ff]/;

function detectLanguage(text) {
  const sample = cleanText(text).slice(0, 600);
  if (!sample) return 'en';
  if (CJK.test(sample)) return 'zh';
  if (CYRILLIC.test(sample)) return 'ru';
  if (ARABIC.test(sample)) return 'ar';
  if (NON_ENGLISH_MARKERS.test(sample)) return 'unknown';

  const words = sample.toLowerCase().split(/\s+/);
  const englishHints = ['the', 'and', 'for', 'with', 'this', 'that', 'from', 'are', 'was', 'have', 'has', 'will'];
  const foreignHints = ['der', 'die', 'das', 'und', 'les', 'des', 'une', 'pour', 'avec', 'el', 'los', 'por', 'para'];

  const enScore = words.filter((w) => englishHints.includes(w)).length;
  const frScore = words.filter((w) => foreignHints.includes(w)).length;

  if (frScore > enScore && frScore >= 2) return 'fr';
  if (enScore >= 1) return 'en';
  return 'en';
}

function needsTranslation(text) {
  const lang = detectLanguage(text);
  return lang !== 'en';
}

async function translateChunk(text, fromLang = 'auto') {
  const params = new URLSearchParams({
    q: text.slice(0, 480),
    langpair: `${fromLang}|en`,
  });
  const res = await fetch(`https://api.mymemory.translated.net/get?${params}`, {
    headers: { 'User-Agent': 'NewspaperBot/1.0' },
  });
  if (!res.ok) throw new Error('Translation failed');
  const data = await res.json();
  const translated = data.responseData?.translatedText;
  if (!translated || translated.includes('MYMEMORY WARNING')) throw new Error('Translation quota');
  return translated;
}

async function translateToEnglish(text) {
  const cleaned = cleanText(text);
  if (!cleaned || !needsTranslation(cleaned)) return cleaned;

  const lang = detectLanguage(cleaned);
  const chunks = [];
  const sentences = cleaned.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [cleaned];
  let buffer = '';

  for (const sentence of sentences) {
    if ((buffer + sentence).length > 450) {
      if (buffer) chunks.push(buffer.trim());
      buffer = sentence;
    } else {
      buffer += sentence;
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim());

  const translated = [];
  for (const chunk of chunks) {
    try {
      const result = await translateChunk(chunk, lang === 'unknown' ? 'auto' : lang);
      translated.push(result);
      await new Promise((r) => setTimeout(r, 300));
    } catch {
      translated.push(chunk);
    }
  }

  return cleanText(translated.join(' '));
}

async function ensureEnglish(text) {
  if (!text) return text;
  return translateToEnglish(text);
}

module.exports = { detectLanguage, needsTranslation, translateToEnglish, ensureEnglish };
