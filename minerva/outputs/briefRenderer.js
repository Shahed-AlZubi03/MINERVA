'use strict';

/**
 * briefRenderer.js
 * Renders the daily morning intelligence brief in both Arabic and English.
 *
 * Usage:
 *   const { renderMorningBrief } = require('./briefRenderer');
 *   const brief = renderMorningBrief({ date, signals, entities, summary });
 *   console.log(brief.en);
 *   console.log(brief.ar);
 */

const HR = '─'.repeat(60);

// ---------------------------------------------------------------------------
// English renderer
// ---------------------------------------------------------------------------

/**
 * @param {BriefData} data
 * @returns {string}
 */
function _renderEnglish(data) {
  const lines = [
    HR,
    `MINERVA — MORNING INTELLIGENCE BRIEF`,
    `Date: ${data.date}`,
    HR,
    '',
    '## EXECUTIVE SUMMARY',
    data.summary.en || data.summary,
    '',
    '## KEY SIGNALS',
  ];

  for (const signal of data.signals) {
    lines.push(
      `  [${signal.capability_tag?.toUpperCase() ?? 'GENERAL'}] ${signal.raw_text}`,
      `    Source: ${signal.source}  |  Credibility: ${(signal.credibility_score * 100).toFixed(0)}%`,
      ''
    );
  }

  lines.push('## ENTITIES MENTIONED');
  for (const entity of data.entities) {
    lines.push(`  • ${entity.nameEn} (${entity.sector})`);
  }

  lines.push('', HR, 'CLASSIFICATION: INTERNAL USE ONLY', HR);

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Arabic renderer
// ---------------------------------------------------------------------------

/**
 * @param {BriefData} data
 * @returns {string}
 */
function _renderArabic(data) {
  const lines = [
    HR,
    `مينيرفا — النشرة الاستخباراتية الصباحية`,
    `التاريخ: ${data.date}`,
    HR,
    '',
    '## الملخص التنفيذي',
    data.summary.ar || data.summary,
    '',
    '## الإشارات الرئيسية',
  ];

  for (const signal of data.signals) {
    const tagAr = _tagToArabic(signal.capability_tag);
    lines.push(
      `  [${tagAr}] ${signal.raw_text}`,
      `    المصدر: ${signal.source}  |  المصداقية: ${(signal.credibility_score * 100).toFixed(0)}٪`,
      ''
    );
  }

  lines.push('## الجهات المذكورة');
  for (const entity of data.entities) {
    lines.push(`  • ${entity.nameAr} (${_sectorToArabic(entity.sector)})`);
  }

  lines.push('', HR, 'التصنيف: للاستخدام الداخلي فقط', HR);

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Tag / sector localisation helpers
// ---------------------------------------------------------------------------

const TAG_MAP_AR = {
  general:    'عام',
  policy:     'السياسات',
  finance:    'المالية',
  security:   'الأمن',
  health:     'الصحة',
  education:  'التعليم',
  digital:    'الرقمي',
};

const SECTOR_MAP_AR = {
  finance:        'المالية',
  planning:       'التخطيط',
  education:      'التعليم',
  health:         'الصحة',
  digital:        'الاقتصاد الرقمي',
  justice:        'العدل',
  municipal:      'الشؤون البلدية',
  labour:         'العمل',
  transport:      'النقل',
  environment:    'البيئة',
  tourism:        'السياحة',
  energy:         'الطاقة',
  social:         'التنمية الاجتماعية',
  interior:       'الداخلية',
  foreign_affairs:'الخارجية',
};

function _tagToArabic(tag) {
  return TAG_MAP_AR[tag] || tag || 'عام';
}

function _sectorToArabic(sector) {
  return SECTOR_MAP_AR[sector] || sector;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * @typedef {{
 *   date: string,
 *   summary: string | { en: string, ar: string },
 *   signals: Array<{
 *     raw_text: string,
 *     source: string,
 *     credibility_score: number,
 *     capability_tag?: string
 *   }>,
 *   entities: Array<{ nameEn: string, nameAr: string, sector: string }>
 * }} BriefData
 */

/**
 * Renders the morning brief in both languages.
 *
 * @param {BriefData} data
 * @returns {{ en: string, ar: string }}
 */
function renderMorningBrief(data) {
  return {
    en: _renderEnglish(data),
    ar: _renderArabic(data),
  };
}

module.exports = { renderMorningBrief };
