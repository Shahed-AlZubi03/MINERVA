'use strict';

/**
 * formatters.js
 * Template renderers for standard government intelligence artefacts:
 *   - Memo
 *   - Scorecard
 *   - Meeting Prep brief
 * All formatters return plain-text strings with bilingual (AR/EN) headers.
 */

const SEP = '─'.repeat(60);

/**
 * Renders a formal intelligence memo.
 *
 * @param {Object} opts
 * @param {string}   opts.toEn          - Addressee (English)
 * @param {string}   opts.toAr          - Addressee (Arabic)
 * @param {string}   opts.fromEn        - Author / unit (English)
 * @param {string}   opts.fromAr        - Author / unit (Arabic)
 * @param {string}   opts.subjectEn     - Subject line (English)
 * @param {string}   opts.subjectAr     - Subject line (Arabic)
 * @param {string}   opts.bodyEn        - Memo body (English)
 * @param {string}   opts.bodyAr        - Memo body (Arabic)
 * @param {number}   opts.confidenceScore
 * @param {string}   [opts.date]        - ISO date string; defaults to today
 * @returns {string}
 */
function renderMemo(opts) {
  const date = opts.date ? new Date(opts.date).toDateString() : new Date().toDateString();
  return [
    SEP,
    'INTELLIGENCE MEMO  |  مذكرة استخباراتية',
    SEP,
    `Date / التاريخ      : ${date}`,
    `To / إلى            : ${opts.toEn}  |  ${opts.toAr}`,
    `From / من           : ${opts.fromEn}  |  ${opts.fromAr}`,
    `Subject / الموضوع   : ${opts.subjectEn}`,
    `الموضوع             : ${opts.subjectAr}`,
    `Confidence / الثقة  : ${(opts.confidenceScore * 100).toFixed(1)}%`,
    SEP,
    '',
    '[ EN ]',
    opts.bodyEn,
    '',
    '[ AR ]',
    opts.bodyAr,
    '',
    SEP,
  ].join('\n');
}

/**
 * Renders a reform-genome scorecard for a single entity.
 *
 * @param {Object} opts
 * @param {string}  opts.entityNameEn
 * @param {string}  opts.entityNameAr
 * @param {Object}  opts.reformGenome   - { governance, talent, leadershipSpeed, executionDiscipline }
 * @param {string}  [opts.notes]
 * @returns {string}
 */
function renderScorecard(opts) {
  const g = opts.reformGenome;
  const bar = (score) => {
    const filled = Math.round(score / 5);
    return '[' + '█'.repeat(filled) + '░'.repeat(20 - filled) + `] ${score}/100`;
  };

  return [
    SEP,
    'REFORM SCORECARD  |  بطاقة تقييم الإصلاح',
    SEP,
    `Entity  : ${opts.entityNameEn}`,
    `الجهة   : ${opts.entityNameAr}`,
    '',
    `Governance / الحوكمة              ${bar(g.governance)}`,
    `Talent / الكفاءات                 ${bar(g.talent)}`,
    `Leadership Speed / سرعة القيادة   ${bar(g.leadershipSpeed)}`,
    `Execution Discipline / الانضباط   ${bar(g.executionDiscipline)}`,
    '',
    ...(opts.notes ? [`Notes: ${opts.notes}`, ''] : []),
    SEP,
  ].join('\n');
}

/**
 * Renders a meeting preparation brief.
 *
 * @param {Object}   opts
 * @param {string}   opts.meetingTitleEn
 * @param {string}   opts.meetingTitleAr
 * @param {string}   opts.date
 * @param {string[]} opts.attendeesEn
 * @param {string[]} opts.attendeesAr
 * @param {string[]} opts.agendaItemsEn
 * @param {string[]} opts.agendaItemsAr
 * @param {string}   opts.backgroundEn
 * @param {string}   opts.backgroundAr
 * @param {string[]} [opts.recommendedTalkingPointsEn]
 * @param {string[]} [opts.recommendedTalkingPointsAr]
 * @returns {string}
 */
function renderMeetingPrep(opts) {
  const bullet = (items) => items.map((i) => `  • ${i}`).join('\n');

  const lines = [
    SEP,
    'MEETING PREPARATION BRIEF  |  ملخص التحضير للاجتماع',
    SEP,
    `Meeting / الاجتماع : ${opts.meetingTitleEn}  |  ${opts.meetingTitleAr}`,
    `Date / التاريخ     : ${opts.date}`,
    '',
    'Attendees / المشاركون:',
    bullet(opts.attendeesEn),
    '',
    'المشاركون:',
    bullet(opts.attendeesAr),
    '',
    SEP,
    'AGENDA / جدول الأعمال',
    SEP,
    bullet(opts.agendaItemsEn),
    '',
    bullet(opts.agendaItemsAr),
    '',
    SEP,
    'BACKGROUND / الخلفية',
    SEP,
    opts.backgroundEn,
    '',
    opts.backgroundAr,
  ];

  if (opts.recommendedTalkingPointsEn?.length) {
    lines.push('', SEP, 'RECOMMENDED TALKING POINTS / نقاط النقاش المقترحة', SEP);
    lines.push(bullet(opts.recommendedTalkingPointsEn));
    lines.push('');
    lines.push(bullet(opts.recommendedTalkingPointsAr || []));
  }

  lines.push('', SEP);
  return lines.join('\n');
}

module.exports = { renderMemo, renderScorecard, renderMeetingPrep };
