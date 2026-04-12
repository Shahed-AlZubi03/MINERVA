'use strict';

const { buildCapabilityAgent }        = require('../../orchestrator/agentTemplate');
const { getLatestBrief }              = require('../s1-citizen-voice/index');
const { getLatestFrictionReport }     = require('../s2-service-friction/index');
const { getReadinessReport }          = require('../s3-readiness/index');
const { evaluatePolicy }              = require('../s4-policy/index');
const { getLatestCoordinationReport } = require('../s5-coordination/index');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const runPipeline = buildCapabilityAgent({
  name: 'executive-radar',
  minConfidence: 0.75,

  intakeSystemPrompt:
    'You are an executive intelligence aggregator. ' +
    'You receive outputs from 5 intelligence systems: citizen voice, service friction, institutional readiness, policy tracking, coordination status. ' +
    'Your job: deduplicate overlapping signals, weight them by urgency and ministerial actionability, ' +
    'and produce a ranked list of the top 7 issues across all systems. ' +
    'Each issue: title, source system, urgency (1-5), recommended owner, ' +
    'recommended action type (decide/escalate/monitor/delegate). ' +
    'Return JSON array.',

  processingSystemPrompt:
    'You are a chief of staff intelligence analyst. ' +
    'From the ranked issue list, select: ' +
    'TOP 5 issues for today\'s brief (highest urgency × actionability). ' +
    'TOP 3 decisions needed from the Minister this week. ' +
    'TOP 2 coordination risks needing escalation. ' +
    'Also generate an Early Warning: any signal in any system that is trending worse over the last 48 hours. ' +
    'Return JSON: {top5Issues, decisions, escalations, earlyWarnings}',

  synthesisSystemPrompt:
    'Write the MINERVA Morning Brief — exactly this format:\n' +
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
    'Return JSON: {briefEn: string, briefAr: string, issues: array, decisions: array, escalations: array}',

  outputSchema: {
    briefEn:    'string',
    briefAr:    'string',
    issues:     'array',
    decisions:  'array',
    escalations: 'array',
  },

  sensitivityKeywords: ['crisis', 'collapse', 'scandal', 'security'],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Extracts a compact text summary from any capability delivery result.
 * Uses structured outputs when available, falls back to translated EN prose.
 *
 * @param {string}      label  - Source system label for the block header
 * @param {Object|null} result - Delivery result from any S1-S5 pipeline
 * @returns {string}
 */
function extractSummary(label, result) {
  if (!result) return `=== ${label} ===\nNo data available.\n`;

  const o = result.outputs;
  if (!o || o._raw) {
    return `=== ${label} ===\n${result.en || result.ar || 'No text output.'}\n`;
  }

  // Build a structured summary by harvesting known high-signal fields
  const lines = [`=== ${label} ===`];

  // S1 citizen-voice
  if (o.trustPulse   !== undefined) lines.push(`Trust Pulse: ${o.trustPulse}`);
  if (o.topTheme     !== undefined) lines.push(`Top Theme: ${o.topTheme}`);
  if (o.brief        !== undefined) lines.push(`Brief: ${o.brief}`);
  if (o.recommendedAction !== undefined) lines.push(`Action: ${o.recommendedAction}`);

  // S2 service-friction
  if (o.worstArea    !== undefined) lines.push(`Worst Area: ${o.worstArea}`);
  if (Array.isArray(o.painMap) && o.painMap.length) {
    lines.push(`Pain Map: ${JSON.stringify(o.painMap.slice(0, 3))}`);
  }
  if (Array.isArray(o.quickWins) && o.quickWins.length) {
    lines.push(`Quick Wins: ${JSON.stringify(o.quickWins.slice(0, 2))}`);
  }

  // S3 institutional-readiness
  if (o.sequencingRec !== undefined) lines.push(`Sequencing: ${o.sequencingRec}`);
  if (Array.isArray(o.blockers) && o.blockers.length) {
    lines.push(`Readiness Blockers: ${JSON.stringify(o.blockers.slice(0, 2))}`);
  }
  if (Array.isArray(o.topEntities) && o.topEntities.length) {
    lines.push(`Top Entities: ${JSON.stringify(o.topEntities.slice(0, 3))}`);
  }

  // S4 policy-impact
  if (o.recommendedOption !== undefined) lines.push(`Policy Recommendation: ${o.recommendedOption}`);
  if (o.riskLevel         !== undefined) lines.push(`Risk Level: ${o.riskLevel}`);

  // S5 coordination
  if (o.brief            !== undefined && label.includes('Coordination')) lines.push(`Coordination Health: ${o.brief}`);
  if (Array.isArray(o.interventions) && o.interventions.length) {
    lines.push(`Interventions: ${JSON.stringify(o.interventions.slice(0, 2))}`);
  }
  if (Array.isArray(o.ownershipMatrix) && o.ownershipMatrix.length) {
    lines.push(`Ownership Matrix: ${JSON.stringify(o.ownershipMatrix.slice(0, 3))}`);
  }

  // Always append confidence
  lines.push(`Confidence: ${result.confidence?.toFixed(3) ?? 'N/A'}`);
  if (result.flagged) lines.push('⚠ FLAGGED FOR REVIEW');

  return lines.join('\n');
}

/**
 * Assembles the aggregated payload for the S6 intake stage from all five
 * upstream capability results.
 *
 * @param {Object} sources
 * @param {Object|null} sources.s1
 * @param {Object|null} sources.s2
 * @param {Object|null} sources.s3
 * @param {Object|null} sources.s4
 * @param {Object|null} sources.s5
 * @returns {string}
 */
function buildRadarPayload(sources) {
  const today = new Date().toISOString().slice(0, 10);
  const header = `MINERVA INTELLIGENCE AGGREGATION — ${today}\n`;

  return [
    header,
    extractSummary('S1 — CITIZEN VOICE',           sources.s1),
    extractSummary('S2 — SERVICE FRICTION',         sources.s2),
    extractSummary('S3 — INSTITUTIONAL READINESS',  sources.s3),
    extractSummary('S4 — POLICY IMPACT',            sources.s4),
    extractSummary('S5 — COORDINATION STATUS',      sources.s5),
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Pulls live data from all five upstream capabilities concurrently and
 * generates the MINERVA Morning Brief.
 *
 * Any individual upstream failure is caught and logged; the radar runs on
 * whatever data is available rather than aborting entirely.
 *
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function generateMorningBrief() {
  console.log('[executive-radar] Fetching from all 5 intelligence systems...');

  const [s1, s2, s3, s5] = await Promise.all([
    getLatestBrief().catch((err) => {
      console.warn('[executive-radar] S1 fetch failed:', err.message);
      return null;
    }),
    getLatestFrictionReport().catch((err) => {
      console.warn('[executive-radar] S2 fetch failed:', err.message);
      return null;
    }),
    getReadinessReport().catch((err) => {
      console.warn('[executive-radar] S3 fetch failed:', err.message);
      return null;
    }),
    getLatestCoordinationReport().catch((err) => {
      console.warn('[executive-radar] S5 fetch failed:', err.message);
      return null;
    }),
  ]);

  // S4 is called with pre-fetched S2/S3 data to avoid redundant LLM calls.
  // We synthesize a standing policy question from live context.
  const s4 = await evaluatePolicy(
    'What is the current state of public sector reform? ' +
    'What policy actions should the Minister prioritise this week?',
    { frictionData: s2, readinessData: s3 },
  ).catch((err) => {
    console.warn('[executive-radar] S4 fetch failed:', err.message);
    return null;
  });

  const available = [s1, s2, s3, s4, s5].filter(Boolean).length;
  console.log(`[executive-radar] Upstream coverage: ${available}/5 systems responded.`);

  if (available === 0) {
    console.warn('[executive-radar] No upstream data available — aborting brief generation.');
    return null;
  }

  const payload = buildRadarPayload({ s1, s2, s3, s4, s5 });
  return runPipeline(payload);
}

module.exports = { generateMorningBrief };

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------

if (require.main === module) {
  // Use pre-built mock results for all 5 upstream systems so the self-test
  // runs without a live database or API budget for all upstream pipelines.
  const mockSources = {
    s1: {
      en:
        'Citizens are highly dissatisfied with civil registry and public transport services. ' +
        'Trust pulse is critically low at 31/100. Top theme: civil-registry-delays.',
      ar: 'ثقة المواطنين منخفضة جداً. أبرز موضوع: تأخر الأحوال المدنية.',
      confidence: 0.82,
      flagged: false,
      outputs: {
        trustPulse: 31,
        topTheme:   'civil-registry-delays',
        brief:      'Citizens report severe backlogs at civil registry and unreliable bus services.',
        issues: [
          { serviceArea: 'civil-registry', theme: 'ID renewal system outages', urgency: 'high',   count: 47 },
          { serviceArea: 'transport',      theme: 'Bus schedule unreliability', urgency: 'medium', count: 31 },
          { serviceArea: 'taxation',       theme: 'Tax portal timeouts',        urgency: 'high',   count: 24 },
        ],
        recommendedAction:
          'Direct the Department of Civil Status to restore online appointment capacity within 48 hours.',
      },
    },

    s2: {
      en:
        'Civil registry is the worst-performing service area (pain score: 94/100). ' +
        'Three quick wins are actionable within two weeks.',
      ar: 'الأحوال المدنية الأسوأ أداءً.',
      confidence: 0.79,
      flagged: false,
      outputs: {
        worstArea: 'civil-registry',
        painMap: [
          { serviceArea: 'civil-registry', score: 94, primaryRootCause: 'SYSTEM' },
          { serviceArea: 'taxation',       score: 71, primaryRootCause: 'SYSTEM' },
          { serviceArea: 'transport',      score: 67, primaryRootCause: 'PROCESS' },
        ],
        quickWins: [
          { issue: 'ID renewal online system outage', action: 'Emergency IT patch + status dashboard', owner: 'MoI/ICT', timeframe: '48 hours' },
          { issue: 'Tax portal session timeouts',     action: 'Scale server capacity for filing season', owner: 'MoF/MoDE', timeframe: '1 week' },
        ],
        report: 'Civil registry and tax portal are failing citizens due to IT fragility.',
      },
    },

    s3: {
      en:
        'MoDE (JO-MDEE-008) leads reform readiness. MoI (JO-MI-004) is a blocker with weak execution discipline (38/100). ' +
        'Recommend pairing MoI digitization mandates with MoDE as technical co-owner.',
      ar: 'وزارة الاقتصاد الرقمي جاهزة للإصلاح. وزارة الداخلية تحتاج دعماً.',
      confidence: 0.77,
      flagged: false,
      outputs: {
        sequencingRec: 'Target civil registry digitization under MoDE lead with MoI as service sponsor.',
        topEntities: [
          { entity: 'JO-MDEE-008', strongestAxis: 'leadershipSpeed',      overallReadiness: 78 },
          { entity: 'JO-MF-001',   strongestAxis: 'governance',           overallReadiness: 72 },
          { entity: 'JO-MH-003',   strongestAxis: 'executionDiscipline',  overallReadiness: 65 },
        ],
        blockers: [
          { entity: 'JO-MI-004',   weakAxis: 'executionDiscipline', impact: 'Delays civil registry reform' },
          { entity: 'JO-MPWH-011', weakAxis: 'governance',          impact: 'Procurement irregularities stall infra reform' },
        ],
        heatmap: [
          { entityId: 'JO-MDEE-008', scores: { governance: 80, talent: 72, leadershipSpeed: 88, executionDiscipline: 82 } },
          { entityId: 'JO-MI-004',   scores: { governance: 61, talent: 55, leadershipSpeed: 47, executionDiscipline: 38 } },
        ],
        report: 'Readiness varies sharply; digital-ready entities should lead reform mandates.',
      },
    },

    s4: {
      en:
        'Civil registry digitization in 90 days is high-risk under MoI alone. ' +
        'Alternative: phase the rollout with MoDE as technical lead (120 days). Recommended: alternative option.',
      ar: 'رقمنة الأحوال المدنية خلال 90 يوماً مخاطرة عالية. البديل: نهج تدريجي مع وزارة الاقتصاد الرقمي.',
      confidence: 0.80,
      flagged: false,
      outputs: {
        recommendedOption: 'alternative',
        riskLevel:         'medium',
        simulationData: {
          shortTerm:   { citizenImpact: 'No change visible; backend work underway', risk: 'Procurement delays likely' },
          mediumTerm:  { citizenImpact: 'Online ID renewal available for 40% of transactions', risk: 'Staff training gap' },
          longTerm:    { citizenImpact: 'Full digital civil registry — zero mandatory in-person visits', risk: 'Low if phased correctly' },
          reasoning:   'MoI\'s execution discipline score (38/100) makes a 90-day hard deadline risky; phased delivery reduces failure probability.',
        },
        tradeoffs: [
          'Original: faster but higher failure risk under MoI ownership',
          'Alternative: +30 days timeline but significantly de-risked via MoDE co-ownership',
        ],
        brief: 'Civil registry services are failing 200,000+ citizens. The 90-day digitization mandate is achievable but only with MoDE as technical co-owner.',
      },
    },

    s5: {
      en:
        'Coordination health is poor. Three reform initiatives are stalled for 30+ days. ' +
        'Public transport initiative has no designated owner for 61 days.',
      ar: 'الصحة التنسيقية ضعيفة. ثلاث مبادرات متوقفة.',
      confidence: 0.76,
      flagged: false,
      outputs: {
        brief: 'Cross-ministry coordination is critically weak; three stalled initiatives risk derailing reform momentum.',
        blockers: [
          { entityA: 'JO-MI-004', entityB: 'JO-MDEE-008', reform: 'Digital Civil Registry Portal', stalledDays: 38 },
          { entityA: 'UNASSIGNED', entityB: 'JO-MPWH-011', reform: 'Public Transport Route Optimisation', stalledDays: 61 },
          { entityA: 'JO-MDEE-008', entityB: 'JO-MF-001', reform: 'Tax Portal Modernisation', stalledDays: 22 },
        ],
        interventions: [
          { action: 'Direct call from Minister to MoDE DG: deliver tax portal requirements within 5 days', expectedOutcome: 'Unblocks MoF on Tax Portal Modernisation' },
          { action: 'Issue Cabinet directive designating MoPWH as lead for Public Transport Reform by April 15', expectedOutcome: 'Ends 61-day ownership vacuum and restarts delivery clock' },
        ],
        ownershipMatrix: [
          { initiative: 'Digital Civil Registry Portal',      owner: 'JO-MI-004',  status: 'stalled'  },
          { initiative: 'Public Transport Route Optimisation', owner: 'UNASSIGNED', status: 'stalled'  },
          { initiative: 'Tax Portal Modernisation',           owner: 'JO-MF-001',  status: 'blocked'  },
          { initiative: 'National e-Health Platform Phase 2', owner: 'JO-MH-003',  status: 'on-track' },
        ],
      },
    },
  };

  console.log('[executive-radar] Running self-test: generating Morning Brief from mock upstream data...\n');

  // Override generateMorningBrief by calling the pipeline directly with mock payload
  const payload = buildRadarPayload(mockSources);

  runPipeline(payload)
    .then((result) => {
      if (!result) {
        console.warn('[executive-radar] Pipeline returned null — output suppressed or confidence too low.');
        return;
      }

      console.log('\n=== MINERVA MORNING BRIEF ===\n');
      console.log('Confidence :', result.confidence.toFixed(3));
      console.log('Flagged    :', result.flagged);

      if (result.outputs) {
        const o = result.outputs;

        if (Array.isArray(o.issues) && o.issues.length) {
          console.log('\nTop Issues:');
          o.issues.forEach((issue, i) => console.log(`  ${i + 1}. ${JSON.stringify(issue)}`));
        }

        if (Array.isArray(o.decisions) && o.decisions.length) {
          console.log('\nDecisions Needed:');
          o.decisions.forEach((d, i) => console.log(`  ${i + 1}. ${JSON.stringify(d)}`));
        }

        if (Array.isArray(o.escalations) && o.escalations.length) {
          console.log('\nEscalations:');
          o.escalations.forEach((e, i) => console.log(`  ${i + 1}. ${JSON.stringify(e)}`));
        }

        console.log('\n--- Morning Brief (EN) ---\n');
        console.log(result.en);

        if (o.briefAr) {
          console.log('\n--- Morning Brief (AR) ---\n');
          console.log(o.briefAr);
        }
      }
    })
    .catch((err) => {
      console.error('[executive-radar] Self-test failed:', err);
      process.exit(1);
    });
}
