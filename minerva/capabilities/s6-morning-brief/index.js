'use strict';

/**
 * capabilities/s6-morning-brief/index.js
 * Morning Brief compositor.
 *
 * This module composes the daily intelligence brief from the outputs of
 * S1 (citizen voice), S2 (service friction), and S3 (institutional readiness).
 * It uses the shared briefRenderer rather than calling the Anthropic API directly,
 * keeping it fast and deterministic.
 *
 * The MINERVA orchestrator collects S1-S3 context BEFORE calling generateMorningBrief,
 * so this module never imports S1-S3 (bus-isolation rule).
 */

const signalStore         = require('../../foundation/signalStore');
const { getAll }          = require('../../foundation/entityRegistry');
const { renderMorningBrief } = require('../../outputs/briefRenderer');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Builds a credible summary string from available S1/S2/S3 context objects.
 *
 * @param {{ citizenVoice, serviceFriction, readiness }} ctx
 * @returns {{ en: string, ar: string }}
 */
function _composeSummary(ctx) {
  const { citizenVoice, serviceFriction, readiness } = ctx;

  const enParts = [];
  const arParts = [];

  if (citizenVoice?.outputs?.brief) {
    enParts.push(citizenVoice.outputs.brief);
  } else if (citizenVoice?.en) {
    enParts.push(citizenVoice.en);
  } else {
    enParts.push('No citizen voice data available for this period.');
    arParts.push('لا تتوفر بيانات صوت المواطنين لهذه الفترة.');
  }

  if (citizenVoice?.ar) {
    arParts.push(citizenVoice.ar);
  }

  if (serviceFriction?.outputs?.report) {
    const snippet = serviceFriction.outputs.report.substring(0, 300);
    enParts.push(`Service Friction Insight: ${snippet}`);
  }

  if (readiness?.outputs?.sequencingRec) {
    enParts.push(`Reform Sequencing: ${readiness.outputs.sequencingRec}`);
  }

  return {
    en: enParts.join('\n\n') || 'Morning brief — no data collected.',
    ar: arParts.join('\n\n') || 'النشرة الصباحية — لا توجد بيانات.',
  };
}

/**
 * Assembles a deduplicated signals array for the brief renderer.
 *
 * @param {{ citizenVoice, serviceFriction }} ctx
 * @param {Array} recentRaw - Raw rows from signalStore
 * @returns {Array}
 */
function _buildSignalsList(ctx, recentRaw) {
  const signals = [];

  if (ctx.citizenVoice?.en) {
    signals.push({
      raw_text:          ctx.citizenVoice.en,
      source:            'S1 Citizen Voice',
      credibility_score: ctx.citizenVoice.confidence || 0.7,
      capability_tag:    'citizen-voice',
    });
  }

  if (ctx.serviceFriction?.en) {
    signals.push({
      raw_text:          ctx.serviceFriction.en,
      source:            'S2 Service Friction',
      credibility_score: ctx.serviceFriction.confidence || 0.7,
      capability_tag:    'service-friction',
    });
  }

  // Fall back to raw store signals if no pipeline data
  if (signals.length === 0 && recentRaw.length > 0) {
    for (const row of recentRaw.slice(0, 6)) {
      signals.push({
        raw_text:          row.raw_text,
        source:            row.source,
        credibility_score: row.credibility_score,
        capability_tag:    row.capability_tag,
      });
    }
  }

  return signals;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generates the bilingual morning intelligence brief.
 * Called by MINERVA.morningBrief() after it has collected S1-S3 context.
 *
 * @param {{
 *   citizenVoice?:    object|null,   // S1 pipeline result
 *   serviceFriction?: object|null,   // S2 pipeline result
 *   readiness?:       object|null,   // S3 pipeline result
 * }} context
 * @returns {{
 *   en: string,
 *   ar: string,
 *   timestamp: string,
 *   confidence: number|null,
 *   flagged: false,
 *   sources: object,
 *   outputs: object
 * }}
 */
function generateMorningBrief(context = {}) {
  const { citizenVoice, serviceFriction, readiness } = context;

  // Pull recent raw signals as a fallback data source
  let recentRaw = [];
  try {
    recentRaw = signalStore.queryRecent(24);
  } catch {
    // DB may not be initialised in test environments — skip gracefully
  }

  const summary  = _composeSummary(context);
  const signals  = _buildSignalsList(context, recentRaw);
  const entities = getAll().slice(0, 6);

  const rendered = renderMorningBrief({
    date:     new Date().toDateString(),
    summary,
    signals,
    entities,
  });

  // Best-effort composite confidence
  const confidences = [citizenVoice?.confidence, serviceFriction?.confidence]
    .filter((c) => typeof c === 'number');
  const confidence = confidences.length > 0
    ? Math.round((confidences.reduce((a, b) => a + b, 0) / confidences.length) * 10000) / 10000
    : null;

  return {
    en:        rendered.en,
    ar:        rendered.ar,
    timestamp: new Date().toISOString(),
    confidence,
    flagged:   false,
    sources: {
      citizenVoice:    !!citizenVoice,
      serviceFriction: !!serviceFriction,
      readiness:       !!readiness,
      rawSignalCount:  recentRaw.length,
    },
    outputs: {
      trustPulse:          citizenVoice?.outputs?.trustPulse    ?? null,
      topTheme:            citizenVoice?.outputs?.topTheme      ?? null,
      recommendedAction:   citizenVoice?.outputs?.recommendedAction ?? null,
      quickWins:           serviceFriction?.outputs?.quickWins  ?? [],
      worstServiceArea:    serviceFriction?.outputs?.worstArea  ?? null,
      topReadyEntities:    readiness?.outputs?.topEntities      ?? [],
      sequencingRec:       readiness?.outputs?.sequencingRec    ?? null,
    },
  };
}

module.exports = { generateMorningBrief };
