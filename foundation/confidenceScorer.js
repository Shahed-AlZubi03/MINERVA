'use strict';

/**
 * confidenceScorer.js
 * Scores the reliability of processed intelligence output on a 0–1 scale
 * using lightweight heuristics (no external dependencies required).
 */

// Patterns that suggest specific, verifiable information — boost score.
const SPECIFIC_ENTITY_PATTERNS = [
  /ministry of/i,
  /وزارة/u,
  /prime minister/i,
  /رئيس الوزراء/u,
  /parliament/i,
  /البرلمان/u,
  /\b(JO-\w{2,}-\d{3})\b/,    // internal entity IDs
  /\b\d{4}\b/,                  // year references imply specificity
  /\b(billion|million|percent|%)\b/i,
];

// Patterns that indicate hedging or vague language — lower score.
const VAGUE_LANGUAGE_PATTERNS = [
  /\b(allegedly|reportedly|rumoured|unconfirmed)\b/i,
  /\b(some sources|insiders say|it is said)\b/i,
  /\b(might|may|could|possibly|perhaps)\b/i,
  /\b(unclear|unknown|uncertain)\b/i,
  /يُقال إن/u,
  /غير مؤكد/u,
  /ربما/u,
];

const BASE_SCORE = 0.5;
const ENTITY_BOOST = 0.05;      // per matching entity pattern
const VAGUE_PENALTY = 0.07;     // per vague language hit
const SOURCE_BOOST = 0.04;      // per named source beyond the first
const MAX_BOOST = 0.45;
const MAX_PENALTY = 0.45;

/**
 * Scores the reliability of an intelligence output object.
 *
 * @param {Object} output
 * @param {string}   output.text        - The sanitised text to evaluate
 * @param {string[]} [output.entities]  - Extracted named entities
 * @param {string[]} [output.sources]   - Cited sources
 * @returns {number} Confidence score in [0, 1]
 */
function scoreConfidence(output) {
  const text = [
    output.text || '',
    ...(output.entities || []),
  ].join(' ');

  let boost = 0;
  let penalty = 0;

  // Entity-specificity boost.
  for (const pattern of SPECIFIC_ENTITY_PATTERNS) {
    if (pattern.test(text)) {
      boost += ENTITY_BOOST;
    }
  }

  // Vague-language penalty.
  for (const pattern of VAGUE_LANGUAGE_PATTERNS) {
    if (pattern.test(text)) {
      penalty += VAGUE_PENALTY;
    }
  }

  // Multi-source boost: each additional named source adds confidence.
  const sourcesCount = Array.isArray(output.sources) ? output.sources.length : 0;
  if (sourcesCount > 1) {
    boost += (sourcesCount - 1) * SOURCE_BOOST;
  }

  // Named-entity list length boost (more structured extraction = more trustworthy).
  const entityCount = Array.isArray(output.entities) ? output.entities.length : 0;
  if (entityCount > 2) {
    boost += Math.min((entityCount - 2) * 0.02, 0.1);
  }

  const raw = BASE_SCORE + Math.min(boost, MAX_BOOST) - Math.min(penalty, MAX_PENALTY);

  // Clamp to [0, 1].
  return Math.max(0, Math.min(1, parseFloat(raw.toFixed(3))));
}

module.exports = { scoreConfidence };
