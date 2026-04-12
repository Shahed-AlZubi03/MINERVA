'use strict';

/**
 * confidenceScorer.js
 * Heuristic-based reliability scorer that returns a float in [0, 1].
 *
 * Scoring logic (additive):
 *   Base score              0.50
 *   + entity presence       up to +0.20 (0.04 per recognised entity, max 5)
 *   + multi-source signal   +0.10 if sources > 1
 *   − vague language        up to −0.30 (−0.05 per vague phrase matched)
 *   − missing themes        −0.10 if themes array is empty
 *
 * The result is clamped to [0, 1].
 */

const { ENTITIES } = require('./entityRegistry');

// Pre-build a lookup set of known entity names (both languages)
const KNOWN_ENTITY_NAMES = new Set([
  ...ENTITIES.map((e) => e.nameEn.toLowerCase()),
  ...ENTITIES.map((e) => e.nameAr),
  ...ENTITIES.map((e) => e.id.toLowerCase()),
]);

const VAGUE_PATTERNS = [
  /\b(some|several|many|various|certain|a few|unclear|unspecified|allegedly|reportedly|sources say)\b/gi,
  /\bمصادر\s+قالت\b/g,          // "sources said" in Arabic
  /\bيُقال\b/g,                  // "it is said" in Arabic
  /\bغير\s+محدد\b/g,             // "unspecified" in Arabic
  /\bيُزعم\b/g,                  // "allegedly" in Arabic
];

/**
 * Scores the reliability of a pipeline output object.
 *
 * @param {{
 *   entities?: string[],
 *   themes?: string[],
 *   sentiment?: string,
 *   translation?: string,
 *   sources?: string[],     // optional: array of cited sources
 *   raw_text?: string       // optional: original text for vague-language scan
 * }} output
 * @returns {number}  Confidence score in [0, 1], rounded to 4 decimal places.
 */
function scoreConfidence(output) {
  let score = 0.5;

  // --- Entity presence bonus ---
  const entities = Array.isArray(output.entities) ? output.entities : [];
  let entityMatches = 0;
  for (const entity of entities) {
    if (KNOWN_ENTITY_NAMES.has(entity.toLowerCase())) {
      entityMatches += 1;
    }
  }
  // Cap at 5 recognised entities → max +0.20
  score += Math.min(entityMatches, 5) * 0.04;

  // --- Source count bonus ---
  const sources = Array.isArray(output.sources) ? output.sources : [];
  if (sources.length > 1) {
    score += 0.10;
  }

  // --- Vague language penalty ---
  const textToScan = [
    output.raw_text || '',
    output.translation || '',
    (output.themes || []).join(' '),
  ]
    .join(' ')
    .trim();

  if (textToScan.length > 0) {
    let vagueMatches = 0;
    for (const pattern of VAGUE_PATTERNS) {
      const matches = textToScan.match(pattern);
      if (matches) vagueMatches += matches.length;
    }
    // Cap at 6 vague phrases → max −0.30
    score -= Math.min(vagueMatches, 6) * 0.05;
  }

  // --- Missing themes penalty ---
  const themes = Array.isArray(output.themes) ? output.themes : [];
  if (themes.length === 0) {
    score -= 0.10;
  }

  // Clamp and round
  return Math.round(Math.min(Math.max(score, 0), 1) * 10000) / 10000;
}

module.exports = { scoreConfidence };
