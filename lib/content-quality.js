const JUNK_PATTERNS = [
  /verif(y|ying) your browser/i,
  /complete the check below/i,
  /please complete the verification/i,
  /checking your browser/i,
  /just a moment/i,
  /enable javascript/i,
  /access denied/i,
  /captcha/i,
  /cloudflare/i,
  /sign in to skip/i,
  /robot or human/i,
  /automated access/i,
  /ddos protection/i,
  /please turn javascript on/i,
  /bot detection/i,
  /security check/i,
];

function isJunkContent(text) {
  if (!text || text.trim().length < 30) return true;
  const lower = text.toLowerCase();
  const hits = JUNK_PATTERNS.filter((p) => p.test(lower)).length;
  if (hits >= 2) return true;
  if (hits >= 1 && text.length < 400) return true;
  // Very short with verification keywords
  if (/verif/i.test(text) && text.length < 200) return true;
  return false;
}

function cleanText(text) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\[\+\d+\s*chars\]/g, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

module.exports = { isJunkContent, cleanText, JUNK_PATTERNS };
