const { cleanText } = require('./content-quality');

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
  'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'must',
  'that', 'this', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'we', 'our',
  'you', 'your', 'he', 'she', 'his', 'her', 'as', 'not', 'no', 'can', 'all', 'also',
  'into', 'about', 'than', 'then', 'when', 'where', 'which', 'who', 'how', 'what',
  'more', 'most', 'other', 'some', 'such', 'only', 'own', 'same', 'so', 'than', 'too',
  'very', 'just', 'because', 'while', 'during', 'through', 'each', 'both', 'between',
]);

function splitSentences(text) {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'])|(?<=[.!?])\s+(?=\n)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 25 && s.split(/\s+/).length >= 5);
}

function keywordsFromTitle(title) {
  return (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP_WORDS.has(w));
}

function scoreSentence(sentence, index, total, keywords) {
  const words = sentence.toLowerCase().split(/\s+/);
  const len = words.length;

  if (len < 6 || len > 60) return -1;
  if (/^(click|share|subscribe|follow|read more|sign up|cookie|advertisement)/i.test(sentence)) return -1;
  if (/^\d+\.\s/.test(sentence) && len < 10) return -1;

  let score = 0;

  // Position: early sentences often contain thesis
  const positionRatio = index / Math.max(total - 1, 1);
  if (positionRatio < 0.15) score += 3;
  else if (positionRatio < 0.35) score += 2;
  else if (positionRatio < 0.6) score += 1;

  // Keyword overlap with title
  for (const kw of keywords) {
    if (sentence.toLowerCase().includes(kw)) score += 1.5;
  }

  // Ideal sentence length
  if (len >= 12 && len <= 35) score += 1;

  // Contains substantive signals
  if (/\d+%|\d+\s*(million|billion|thousand)|research|study|found|shows|report|according/i.test(sentence)) {
    score += 1;
  }

  return score;
}

function extractiveSummarize(text, title, targetWords = 350) {
  const cleaned = cleanText(text);
  const sentences = splitSentences(cleaned);
  if (sentences.length === 0) return cleaned.slice(0, 1200);

  const keywords = keywordsFromTitle(title);
  const scored = sentences
    .map((s, i) => ({ s, i, score: scoreSentence(s, i, sentences.length, keywords) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const selected = [];
  let wordCount = 0;

  for (const item of scored) {
    if (selected.some((x) => x.i === item.i)) continue;
    const wc = item.s.split(/\s+/).length;
    if (wordCount + wc > targetWords && selected.length >= 4) break;
    selected.push(item);
    wordCount += wc;
    if (selected.length >= 10) break;
  }

  // Always include first good sentence if missing
  if (!selected.some((x) => x.i === 0) && sentences[0] && scoreSentence(sentences[0], 0, sentences.length, keywords) > 0) {
    selected.unshift({ s: sentences[0], i: 0, score: 99 });
  }

  selected.sort((a, b) => a.i - b.i);

  const summary = selected.map((x) => x.s).join(' ');
  return summary || cleaned.slice(0, 1200);
}

function toParagraphs(text, maxParagraphs = 4) {
  const sentences = splitSentences(text);
  if (sentences.length <= 3) return [text];

  const perPara = Math.ceil(sentences.length / maxParagraphs);
  const paragraphs = [];
  for (let i = 0; i < sentences.length; i += perPara) {
    paragraphs.push(sentences.slice(i, i + perPara).join(' '));
  }
  return paragraphs;
}

module.exports = { extractiveSummarize, splitSentences, toParagraphs, keywordsFromTitle };
