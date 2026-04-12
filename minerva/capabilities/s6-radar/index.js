'use strict';

require('dotenv').config();

const { buildCapabilityAgent }        = require('../../orchestrator/agentTemplate');
const { getLatestBrief }              = require('../s1-citizen-voice/index');
const { getLatestFrictionReport }     = require('../s2-service-friction/index');
const { getReadinessReport }          = require('../s3-readiness/index');
const { evaluatePolicy }              = require('../s4-policy/index');
const { getLatestCoordinationReport } = require('../s5-coordination/index');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const agent = buildCapabilityAgent({
  name: 'executive-radar',

  minConfidence: 0.75,

  intakeSystemPrompt:
    'You are an executive intelligence aggregator. ' +
    'You receive outputs from 5 intelligence systems: citizen voice, service friction, ' +
    'institutional readiness, policy tracking, coordination status. ' +
    'Your job: deduplicate overlapping signals, weight them by urgency and ministerial ' +
    'actionability, and produce a ranked list of the top 7 issues across all systems. ' +
    'Each issue: title, source system, urgency (1-5), recommended owner, ' +
    'recommended action type (decide/escalate/monitor/delegate). ' +
    'Return JSON array.',

  processingSystemPrompt:
    'You are a chief of staff intelligence analyst. ' +
    'From the ranked issue list, select: ' +
    'TOP 5 issues for today\'s brief (highest urgency x actionability). ' +
    'TOP 3 decisions needed from the Minister this week. ' +
    'TOP 2 coordination risks needing escalation. ' +
    'Also generate an Early Warning: any signal in any system that is trending worse ' +
    'over the last 48 hours. ' +
    'Return JSON: {top5Issues, decisions, escalations, earlyWarnings}',

  synthesisSystemPrompt:
    'Write the MINERVA Morning Brief -- exactly this format:\n' +
    '[DATE] MINISTERIAL BRIEF\n\n' +
    'TOP 5 ISSUES\n' +
    '[numbered list, one line each with urgency indicator]\n\n' +
    'DECISIONS NEEDED\n' +
    '[3 items with deadline]\n\n' +
    'ESCALATIONS\n' +
    '[2 items with recommended action]\n\n' +
    'EARLY WARNING\n' +
    '[1-2 sentences on any emerging risk]\n\n' +
    'Brief must be readable in under 3 minutes. No jargon. ' +
    'Return JSON: {briefEn: string, briefAr: string, issues: array, ' +
    'decisions: array, escalations: array}',

  outputSchema: {
    briefEn:    'string',
    briefAr:    'string',
    issues:     'array',
    decisions:  'array',
    escalations:'array',
  },

  sensitivityKeywords: [
    'crisis',
    'collapse',
    'scandal',
    'security',
  ],
});

// ---------------------------------------------------------------------------
// Context aggregation helpers
// ---------------------------------------------------------------------------

/** Summarises a pipeline result into a compact context blob for the radar agent. */
function _summariseResult(result, systemName) {
  if (!result || result.flagged) {
    return { system: systemName, available: false, flagged: !!(result?.flagged) };
  }
  return {
    system:    systemName,
    available: true,
    en:        (result.en || '').substring(0, 800),
    confidence: result.confidence ?? null,
    outputs:   result.outputs ?? {},
  };
}

/**
 * Collects context from all five upstream capabilities in parallel.
 * Individual failures are tolerated — the radar runs on whatever is available.
 *
 * @returns {Promise<object>}
 */
async function _gatherContext() {
  const [s1R, s2R, s3R, s5R] = await Promise.allSettled([
    getLatestBrief(),
    getLatestFrictionReport(),
    getReadinessReport(),
    getLatestCoordinationReport(),
  ]);

  const resolve = (settled, name) =>
    settled.status === 'fulfilled'
      ? _summariseResult(settled.value, name)
      : { system: name, available: false, error: settled.reason?.message };

  const s1Context = resolve(s1R, 'citizen-voice');
  const s2Context = resolve(s2R, 'service-friction');
  const s3Context = resolve(s3R, 'institutional-readiness');
  const s5Context = resolve(s5R, 'cross-entity-coordination');

  // S4 policy summary — synthesise a signal from the current policy backlog
  // rather than triggering a full Shadow Minister run (resource-intensive).
  // A real policy signal should be injected by the operator.
  const s4Context = {
    system:    'policy-tracking',
    available: false,
    note:      'No active policy evaluation in queue — inject via processIncoming("policy-query")',
  };

  return { s1Context, s2Context, s3Context, s4Context, s5Context };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generates the full executive morning brief by pulling from all 5 upstream
 * intelligence capabilities and synthesising through the 4-stage pipeline.
 *
 * @returns {Promise<object|null>}
 */
async function generateMorningBrief() {
  console.log('[S6 Radar] Gathering context from all 5 intelligence systems...');

  const ctx = await _gatherContext();

  const available = Object.values(ctx).filter((c) => c.available).length;
  const total     = Object.keys(ctx).length;
  console.log(`[S6 Radar] Context ready: ${available}/${total} systems available`);

  const today = new Date().toLocaleDateString('en-GB', {
    day: '2-digit', month: 'long', year: 'numeric',
    timeZone: 'Asia/Amman',
  });

  const inputData = {
    date:    today,
    systems: ctx,
    meta: {
      generatedAt:      new Date().toISOString(),
      availableSystems: available,
      totalSystems:     total,
    },
  };

  const result = await agent(inputData);

  // Normalise output: radar synthesis uses briefEn/briefAr in outputs
  // while the pipeline wraps them in en/ar via the bilingual pipeline.
  if (result && !result.flagged) {
    result.en = result.en || result.outputs?.briefEn || result.en || '';
    result.ar = result.ar || result.outputs?.briefAr || result.ar || '';
  }

  return result;
}

module.exports = { generateMorningBrief };

// ---------------------------------------------------------------------------
// Self-test (node capabilities/s6-radar/index.js)
// ---------------------------------------------------------------------------

if (require.main === module) {
  console.log('[S6 Radar] Running self-test — generating morning brief...\n');

  generateMorningBrief()
    .then((result) => {
      if (!result) {
        console.log('[S6 Radar] Pipeline returned null (confidence too low or blocked).');
        return;
      }

      console.log('[S6 Radar] Pipeline result:');
      console.log(JSON.stringify(result, null, 2));

      if (result.flagged) {
        console.log('\nOutput flagged — routed to human review queue.');
        return;
      }

      if (result.en) {
        console.log('\n--- MINISTERIAL BRIEF (EN) ---');
        console.log(result.en);
      }
      if (result.ar) {
        console.log('\n--- MINISTERIAL BRIEF (AR) ---');
        console.log(result.ar);
      }

      const issues = result.outputs?.issues;
      if (Array.isArray(issues) && issues.length) {
        console.log('\n--- TOP ISSUES ---');
        issues.forEach((iss, i) =>
          console.log(`  ${i + 1}. [U:${iss.urgency ?? '?'}] ${iss.title || JSON.stringify(iss)}`)
        );
      }

      const decisions = result.outputs?.decisions;
      if (Array.isArray(decisions) && decisions.length) {
        console.log('\n--- DECISIONS NEEDED ---');
        decisions.forEach((d, i) => console.log(`  ${i + 1}. ${JSON.stringify(d)}`));
      }
    })
    .catch((err) => {
      console.error('[S6 Radar] Self-test error:', err.message);
      process.exitCode = 1;
    });
}
