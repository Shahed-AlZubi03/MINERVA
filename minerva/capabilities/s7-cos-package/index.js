'use strict';

/**
 * capabilities/s7-cos-package/index.js
 * Chief of Staff Daily Package capability — Sprint 7 placeholder.
 *
 * Exports the public API consumed by the MINERVA orchestrator.
 * Full implementation in Sprint 7.
 */

/**
 * Assembles the Chief-of-Staff daily package from the morning brief.
 * Includes key actions, priority ranking, and calendar scaffolding.
 *
 * @param {object|null} brief  - Output from S6 generateMorningBrief
 * @returns {Promise<object>}
 */
async function getDailyPackage(brief) {
  console.log('[S7 COS Package] getDailyPackage invoked');

  const quickWins = brief?.outputs?.quickWins || [];

  return {
    timestamp: new Date().toISOString(),
    date:      new Date().toDateString(),
    brief: {
      en: brief?.en || '',
      ar: brief?.ar || '',
    },
    keyActions: quickWins.slice(0, 3).map((w, i) => ({
      priority: i + 1,
      action:   w.action || w.issue || '—',
      owner:    w.owner  || 'TBD',
      deadline: w.timeframe || 'This week',
    })),
    trustPulse:     brief?.outputs?.trustPulse  ?? null,
    topTheme:       brief?.outputs?.topTheme    ?? null,
    calendarItems:  [],   // populated in Sprint 7
    _stub:          true,
    _note:          'S7 COS Package — full implementation in Sprint 7',
  };
}

/**
 * Accepts a manual task signal, queues it for human follow-up, and returns a
 * stable task identifier.
 *
 * @param {{ raw_text: string, source?: string, [key: string]: any }} signal
 * @returns {Promise<{ taskId: string, status: string, signal: object, _stub: boolean }>}
 */
async function processManualTask(signal) {
  const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  console.log(`[S7 COS Package] processManualTask — taskId: ${taskId}`);
  return {
    taskId,
    status: 'queued',
    signal,
    _stub:  true,
    _note:  'S7 COS Package — full implementation in Sprint 7',
  };
}

module.exports = { getDailyPackage, processManualTask };
