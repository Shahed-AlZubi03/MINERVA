'use strict';

/**
 * guardrails.js
 * Sensitivity flagger and privacy filter for all Minerva outputs.
 *
 * Checks performed (in order):
 *  1. Political sensitivity keywords → flagged: true
 *  2. Personal names without honorific titles → redacted
 *  3. Confidence below 0.4 → output blocked entirely
 *
 * Returns:
 *   { safe: bool, flagged: bool, reason: string, sanitized: string }
 */

// ---------------------------------------------------------------------------
// 1. Political sensitivity keywords (English + Arabic)
// ---------------------------------------------------------------------------
const POLITICAL_KEYWORDS = [
  // English
  'coup', 'overthrow', 'regime change', 'sedition', 'insurrection',
  'assassination', 'classified', 'top secret', 'state secret',
  'protest leader', 'opposition', 'dissident', 'extremist',
  'terrorist', 'militia', 'insurgent',
  // Arabic equivalents
  'انقلاب', 'إطاحة', 'تغيير النظام', 'فتنة', 'تمرد',
  'اغتيال', 'سري للغاية', 'سر دولة',
  'قائد الاحتجاج', 'معارضة', 'معارض', 'متطرف',
  'إرهابي', 'ميليشيا', 'متمرد',
];

// ---------------------------------------------------------------------------
// 2. Personal name pattern (Latin script: Firstname Lastname without a title)
//    Titles accepted:  Dr. / Prof. / Eng. / Mr. / Mrs. / Ms. / HE / HRH
//                      + Arabic equivalents
// ---------------------------------------------------------------------------
const TITLED_PREFIX_RE =
  /(?:Dr\.|Prof\.|Eng\.|Mr\.|Mrs\.|Ms\.|HE\s|HRH\s|دكتور\s|أستاذ\s|مهندس\s|السيد\s|السيدة\s)/i;

// Matches a plain "Firstname Lastname" not preceded by a title
// (capital letter followed by lowercase, space, capital letter followed by lowercase+)
const BARE_NAME_RE = /(?<![.:\w])\b([A-Z][a-z]{1,20})\s+([A-Z][a-z]{1,20})\b/g;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Checks whether the match is preceded by a recognised title.
 * We look backward in the string up to 20 characters before the match index.
 */
function _isPrecededByTitle(text, matchIndex) {
  const lookback = text.slice(Math.max(0, matchIndex - 20), matchIndex);
  return TITLED_PREFIX_RE.test(lookback);
}

/**
 * Strips bare personal names (no title) from the text by replacing them with
 * "[REDACTED]".
 * @param {string} text
 * @returns {string}
 */
function _redactBareNames(text) {
  let result = text;
  let match;
  BARE_NAME_RE.lastIndex = 0; // reset stateful regex

  const replacements = [];
  while ((match = BARE_NAME_RE.exec(text)) !== null) {
    if (!_isPrecededByTitle(text, match.index)) {
      replacements.push({ start: match.index, end: match.index + match[0].length });
    }
  }

  // Apply replacements in reverse order so indices stay valid
  for (let i = replacements.length - 1; i >= 0; i--) {
    const { start, end } = replacements[i];
    result = result.slice(0, start) + '[REDACTED]' + result.slice(end);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Applies all guardrail checks to an intelligence output string.
 *
 * @param {{
 *   text: string,          - The output text to evaluate
 *   confidence?: number,   - Numeric confidence score (0–1); defaults to 1
 * }} output
 * @returns {{
 *   safe: boolean,
 *   flagged: boolean,
 *   reason: string,
 *   sanitized: string
 * }}
 */
function applyGuardrails(output) {
  const text = typeof output === 'string' ? output : (output.text || '');
  const confidence = typeof output === 'object' && typeof output.confidence === 'number'
    ? output.confidence
    : 1;

  // --- Check 3: Low confidence blocks output ---
  if (confidence < 0.4) {
    return {
      safe: false,
      flagged: false,
      reason: `Confidence score ${confidence.toFixed(4)} is below the 0.40 threshold. Output blocked.`,
      sanitized: '',
    };
  }

  // --- Check 1: Political sensitivity ---
  const lowerText = text.toLowerCase();
  const matchedKeyword = POLITICAL_KEYWORDS.find(
    (kw) => lowerText.includes(kw.toLowerCase())
  );
  if (matchedKeyword) {
    return {
      safe: false,
      flagged: true,
      reason: `Politically sensitive keyword detected: "${matchedKeyword}".`,
      sanitized: '',
    };
  }

  // --- Check 2: Redact bare personal names ---
  const sanitized = _redactBareNames(text);

  return {
    safe: true,
    flagged: false,
    reason: '',
    sanitized,
  };
}

module.exports = { applyGuardrails };
