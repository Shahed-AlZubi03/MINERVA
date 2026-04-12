'use strict';

/**
 * guardrails.js
 * Sensitivity flagger and privacy filter for intelligence output.
 * Ensures no politically sensitive, personally identifying, or low-confidence
 * content escapes into downstream artefacts unsanitised.
 */

// Keywords that flag politically sensitive content (bilingual).
const POLITICAL_SENSITIVITY_KEYWORDS = [
  // English
  /\b(coup|assassination|regime change|insurgency|sedition|treason|classified|top secret)\b/i,
  /\b(protest|riot|uprising|civil unrest|martial law)\b/i,
  /\b(extremis[mt]|radicali[sz]ation|terrorist cell)\b/i,
  // Arabic
  /انقلاب/u,
  /اغتيال/u,
  /تمرد/u,
  /خيانة/u,
  /سري للغاية/u,
  /احتجاجات/u,
  /مشاغبون/u,
  /تطرف/u,
];

// Matches personal names (Title + Capitalised words) without a recognised title prefix.
// We strip bare capitalised name-like tokens that lack titles.
const TITLED_NAME_PATTERN = /\b(?:Dr|Mr|Mrs|Ms|Prof|Eng|Gen|Brig|Col|Maj|HE|HRH|PM|Min)\.\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*/g;
const BARE_NAME_PATTERN   = /\b([A-Z][a-z]{2,})(?:\s+[A-Z][a-z]{2,}){1,3}\b/g;

const LOW_CONFIDENCE_THRESHOLD = 0.4;

/**
 * Removes bare personal names (those without a recognised title prefix)
 * from a string, replacing them with "[REDACTED]".
 *
 * @param {string} text
 * @returns {string}
 */
function stripBareName(text) {
  // Collect titled name spans so we can leave them intact.
  const titledSpans = [];
  let m;
  const titledRe = new RegExp(TITLED_NAME_PATTERN.source, 'g');
  while ((m = titledRe.exec(text)) !== null) {
    titledSpans.push([m.index, m.index + m[0].length]);
  }

  // Replace bare names that don't overlap with a titled span.
  return text.replace(BARE_NAME_PATTERN, (match, _p1, offset) => {
    const overlaps = titledSpans.some(([start, end]) => offset >= start && offset < end);
    return overlaps ? match : '[REDACTED]';
  });
}

/**
 * Applies sensitivity and privacy guardrails to a piece of output text.
 *
 * @param {Object} output
 * @param {string}  output.text              - Primary text content to check
 * @param {number}  [output.confidenceScore] - Score from confidenceScorer (0–1)
 * @returns {{
 *   safe:      boolean,
 *   flagged:   boolean,
 *   reason:    string,
 *   sanitized: string
 * }}
 */
function applyGuardrails(output) {
  const text = output.text || '';
  const confidence = output.confidenceScore ?? 1;

  // 1. Block low-confidence output entirely.
  if (confidence < LOW_CONFIDENCE_THRESHOLD) {
    return {
      safe: false,
      flagged: false,
      reason: `Confidence score ${confidence.toFixed(3)} is below the minimum threshold of ${LOW_CONFIDENCE_THRESHOLD}.`,
      sanitized: '',
    };
  }

  // 2. Check for political sensitivity.
  const triggeredKeyword = POLITICAL_SENSITIVITY_KEYWORDS.find((re) => re.test(text));
  if (triggeredKeyword) {
    return {
      safe: false,
      flagged: true,
      reason: `Politically sensitive content detected (pattern: ${triggeredKeyword.source}).`,
      sanitized: '',
    };
  }

  // 3. Strip personal names that lack titles.
  const sanitized = stripBareName(text);

  return {
    safe: true,
    flagged: false,
    reason: '',
    sanitized,
  };
}

module.exports = { applyGuardrails };
