'use strict';

/**
 * formatters.js
 * Reusable template builders for Minerva outputs.
 * All formatters accept a data object and return a plain string (UTF-8).
 */

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const HR_EN = '─'.repeat(60);
const HR_AR = '─'.repeat(60);

function _pad(label, value, width = 20) {
  return `${label.padEnd(width)}: ${value}`;
}

function _rtl(text) {
  // Wrap Arabic text in Unicode RLM markers for correct rendering in terminals
  return `\u200F${text}\u200F`;
}

// ---------------------------------------------------------------------------
// 1. Memo
// ---------------------------------------------------------------------------

/**
 * Renders a formal memo.
 * @param {{
 *   to: string,
 *   from: string,
 *   subject: string,
 *   date?: string,
 *   body: string,
 *   classification?: string
 * }} data
 * @returns {string}
 */
function memoTemplate(data) {
  const date = data.date || new Date().toDateString();
  const classification = data.classification || 'INTERNAL USE ONLY';

  return [
    HR_EN,
    `MEMORANDUM — ${classification}`,
    HR_EN,
    _pad('TO',      data.to),
    _pad('FROM',    data.from),
    _pad('DATE',    date),
    _pad('SUBJECT', data.subject),
    HR_EN,
    '',
    data.body,
    '',
    HR_EN,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// 2. Scorecard
// ---------------------------------------------------------------------------

/**
 * Renders a reform scorecard for a single entity.
 * @param {{
 *   entityNameEn: string,
 *   entityNameAr: string,
 *   scorecard: {
 *     governance: number,
 *     talent: number,
 *     leadershipSpeed: number,
 *     executionDiscipline: number
 *   },
 *   notes?: string
 * }} data
 * @returns {string}
 */
function scorecardTemplate(data) {
  const { governance, talent, leadershipSpeed, executionDiscipline } = data.scorecard;
  const average = ((governance + talent + leadershipSpeed + executionDiscipline) / 4).toFixed(1);

  const bar = (score) => {
    const filled = Math.round(score / 10);
    return `[${'█'.repeat(filled)}${'░'.repeat(10 - filled)}] ${score}/100`;
  };

  return [
    HR_EN,
    `REFORM SCORECARD`,
    `${data.entityNameEn}  |  ${_rtl(data.entityNameAr)}`,
    HR_EN,
    _pad('Governance',           bar(governance)),
    _pad('Talent',               bar(talent)),
    _pad('Leadership Speed',     bar(leadershipSpeed)),
    _pad('Execution Discipline', bar(executionDiscipline)),
    HR_EN,
    _pad('COMPOSITE AVERAGE',    `${average}/100`),
    ...(data.notes ? ['', 'Notes:', data.notes] : []),
    HR_EN,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// 3. Meeting Prep
// ---------------------------------------------------------------------------

/**
 * Renders a pre-meeting brief.
 * @param {{
 *   meetingTitle: string,
 *   date: string,
 *   attendees: string[],
 *   agenda: string[],
 *   keySignals?: string[],
 *   recommendedTalkingPoints?: string[]
 * }} data
 * @returns {string}
 */
function meetingPrepTemplate(data) {
  const attendeeList = data.attendees.map((a, i) => `  ${i + 1}. ${a}`).join('\n');
  const agendaList   = data.agenda.map((item, i) => `  ${i + 1}. ${item}`).join('\n');

  const signalSection = data.keySignals && data.keySignals.length > 0
    ? ['', 'KEY INTELLIGENCE SIGNALS:', ...data.keySignals.map((s) => `  • ${s}`)].join('\n')
    : '';

  const tpSection = data.recommendedTalkingPoints && data.recommendedTalkingPoints.length > 0
    ? ['', 'RECOMMENDED TALKING POINTS:', ...data.recommendedTalkingPoints.map((tp) => `  • ${tp}`)].join('\n')
    : '';

  return [
    HR_EN,
    `MEETING PREPARATION BRIEF`,
    HR_EN,
    _pad('MEETING', data.meetingTitle),
    _pad('DATE',    data.date),
    '',
    'ATTENDEES:',
    attendeeList,
    '',
    'AGENDA:',
    agendaList,
    signalSection,
    tpSection,
    '',
    HR_EN,
  ].join('\n');
}

module.exports = { memoTemplate, scorecardTemplate, meetingPrepTemplate };
