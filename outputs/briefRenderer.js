'use strict';

/**
 * briefRenderer.js
 * Composes the daily morning intelligence brief in both Arabic and English,
 * drawing on signals, entity scores, and overnight NLP analysis.
 */

const { renderScorecard } = require('./formatters');

const SEP  = '═'.repeat(60);
const DASH = '─'.repeat(60);

/**
 * Renders the bilingual morning intelligence brief.
 *
 * @param {Object}   opts
 * @param {string}   opts.date           - Brief date (ISO string)
 * @param {string}   opts.classificationEn - e.g. 'OFFICIAL USE ONLY'
 * @param {string}   opts.classificationAr - e.g. 'للاستخدام الرسمي فقط'
 * @param {Array<{
 *   headlineEn: string,
 *   headlineAr: string,
 *   summaryEn:  string,
 *   summaryAr:  string,
 *   confidenceScore: number,
 *   capabilityTag:   string
 * }>} opts.signals  - Overnight processed signals
 * @param {Array<{
 *   entityNameEn: string,
 *   entityNameAr: string,
 *   reformGenome: Object,
 *   notes?: string
 * }>} [opts.entityUpdates]  - Entities with updated reform genome scores
 * @param {string[]} [opts.actionsEn]  - Recommended actions (English)
 * @param {string[]} [opts.actionsAr]  - Recommended actions (Arabic)
 * @returns {string} Formatted bilingual brief
 */
function renderMorningBrief(opts) {
  const date   = opts.date ? new Date(opts.date).toDateString() : new Date().toDateString();
  const signal = opts.signals || [];

  const sections = [
    SEP,
    `MINERVA MORNING BRIEF — ${date}`,
    `${opts.classificationEn || 'OFFICIAL USE ONLY'}`,
    '',
    `ملخص مينيرفا الصباحي — ${date}`,
    `${opts.classificationAr || 'للاستخدام الرسمي فقط'}`,
    SEP,
  ];

  // ── Signals section ──────────────────────────────────────────
  sections.push('\nKEY DEVELOPMENTS  |  المستجدات الرئيسية\n' + DASH);

  if (signal.length === 0) {
    sections.push('No new signals overnight.  |  لا إشارات جديدة خلال الليل.');
  } else {
    signal.forEach((s, i) => {
      const pct = (s.confidenceScore * 100).toFixed(1);
      sections.push(
        `\n[${i + 1}] ${s.headlineEn}  [${s.capabilityTag.toUpperCase()}]`,
        `    ${s.summaryEn}`,
        `    Confidence: ${pct}%`,
        ``,
        `[${i + 1}] ${s.headlineAr}  [${s.capabilityTag.toUpperCase()}]`,
        `    ${s.summaryAr}`,
        `    نسبة الثقة: ${pct}٪`,
      );
    });
  }

  // ── Entity scorecard section ──────────────────────────────────
  if (opts.entityUpdates?.length) {
    sections.push('\n' + DASH + '\nENTITY REFORM SCORES  |  درجات إصلاح الجهات\n' + DASH);
    for (const entity of opts.entityUpdates) {
      sections.push(renderScorecard(entity));
    }
  }

  // ── Recommended actions ───────────────────────────────────────
  if (opts.actionsEn?.length) {
    sections.push('\n' + DASH + '\nRECOMMENDED ACTIONS  |  الإجراءات الموصى بها\n' + DASH);
    opts.actionsEn.forEach((a, i) => sections.push(`  ${i + 1}. ${a}`));
    sections.push('');
    (opts.actionsAr || []).forEach((a, i) => sections.push(`  ${i + 1}. ${a}`));
  }

  sections.push('\n' + SEP + '\nEND OF BRIEF  |  نهاية الملخص\n' + SEP);

  return sections.join('\n');
}

module.exports = { renderMorningBrief };
