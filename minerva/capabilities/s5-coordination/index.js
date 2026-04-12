'use strict';

require('dotenv').config();

const { buildCapabilityAgent } = require('../../orchestrator/agentTemplate');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const agent = buildCapabilityAgent({
  name: 'cross-entity-coordination',

  minConfidence: 0.70,

  intakeSystemPrompt:
    'You are a government coordination analyst. ' +
    'You receive a list of active reform initiatives, each with: title, owning entity, ' +
    'dependent entities, current status, blockers. ' +
    'Validate each item and flag: ' +
    '1) Missing ownership (no entity assigned). ' +
    '2) Circular dependencies (A waits for B waits for A). ' +
    '3) Stalled items (no progress in 30+ days). ' +
    'Return structured JSON array.',

  processingSystemPrompt:
    'You are a cross-ministry coordination strategist. ' +
    'Build a dependency map: ' +
    '1) List all entity-to-entity dependencies in active reforms. ' +
    '2) Identify the top 3 blockers -- stalled items causing downstream delays. ' +
    '3) Identify any orphaned initiatives -- work that has no clear owner or has ' +
    'fallen through the gaps. ' +
    '4) Recommend 2 coordination interventions the Minister can make ' +
    '(a call, a directive, a joint meeting). ' +
    'Return JSON: {dependencyMap: array, topBlockers: array, ' +
    'orphanedItems: array, interventions: array}',

  synthesisSystemPrompt:
    'Write a Coordination Status Brief: ' +
    'Section 1: One sentence on overall coordination health. ' +
    'Section 2: 3 blockers -- each as [ENTITY A] is blocking [ENTITY B] on [REFORM] -- stalled X days. ' +
    'Section 3: 2 recommended ministerial interventions with expected outcome. ' +
    'Return JSON: {brief: string, blockers: array, interventions: array, ownershipMatrix: array}',

  outputSchema: {
    brief:           'string',
    blockers:        'array',
    interventions:   'array',
    ownershipMatrix: 'array',
  },

  sensitivityKeywords: [
    'turf war',
    'refused',
    'ignored directive',
  ],
});

// ---------------------------------------------------------------------------
// Default initiatives — used by getLatestCoordinationReport when none supplied
// ---------------------------------------------------------------------------

/** @type {Array<{title:string, owningEntity:string, dependentEntities:string[], status:string, blockers:string[], lastUpdate:string}>} */
const DEFAULT_INITIATIVES = [
  {
    title:             'National Digital ID integration with Civil Registry',
    owningEntity:      'JO-MOICT',
    dependentEntities: ['JO-MOIA', 'JO-MOF'],
    status:            'in-progress',
    blockers:          ['Civil registry API not yet exposed', 'MOI procurement stalled'],
    lastUpdate:        '2026-03-10',
  },
  {
    title:             'Public Transport BRT Route Expansion — Phase 2',
    owningEntity:      'JO-MOT',
    dependentEntities: ['JO-MOMA', 'JO-MOF'],
    status:            'stalled',
    blockers:          ['Budget release delayed 43 days by MOF', 'Municipal permits pending'],
    lastUpdate:        '2026-02-28',
  },
  {
    title:             'e-Tax Portal Stability Upgrade',
    owningEntity:      'JO-MOF',
    dependentEntities: ['JO-MOICT'],
    status:            'in-progress',
    blockers:          ['Vendor contract under review'],
    lastUpdate:        '2026-03-20',
  },
  {
    title:             'Healthcare Information System Interoperability',
    owningEntity:      'JO-MOH',
    dependentEntities: ['JO-MOICT', 'JO-MOF'],
    status:            'planning',
    blockers:          ['No assigned project manager — ownership gap'],
    lastUpdate:        '2026-02-15',
  },
  {
    title:             'Vocational Training Reform 2026',
    owningEntity:      null,
    dependentEntities: ['JO-MOL', 'JO-MOE'],
    status:            'stalled',
    blockers:          ['Owning ministry not yet designated', 'Funding not allocated'],
    lastUpdate:        '2026-01-30',
  },
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Runs the coordination analysis pipeline on a list of active reform initiatives.
 *
 * @param {Array<{
 *   title:             string,
 *   owningEntity:      string|null,
 *   dependentEntities: string[],
 *   status:            string,
 *   blockers:          string[],
 *   lastUpdate:        string
 * }>} initiatives
 * @returns {Promise<object|null>}
 */
async function getCoordinationStatus(initiatives) {
  if (!Array.isArray(initiatives) || initiatives.length === 0) {
    throw new Error('getCoordinationStatus: initiatives must be a non-empty array');
  }

  const today = new Date().toISOString().slice(0, 10);
  const enriched = initiatives.map((item) => {
    const daysSinceUpdate = item.lastUpdate
      ? Math.floor((Date.now() - new Date(item.lastUpdate).getTime()) / 86_400_000)
      : null;
    return {
      ...item,
      owningEntity:    item.owningEntity ?? 'UNASSIGNED',
      daysSinceUpdate,
      stale:           daysSinceUpdate !== null && daysSinceUpdate >= 30,
    };
  });

  return agent({ initiatives: enriched, asOfDate: today });
}

/**
 * Runs the coordination analysis using the built-in default initiatives list.
 * In production, replace with a live query from the project management store.
 *
 * @returns {Promise<object|null>}
 */
async function getLatestCoordinationReport() {
  return getCoordinationStatus(DEFAULT_INITIATIVES);
}

module.exports = { getCoordinationStatus, getLatestCoordinationReport };

// ---------------------------------------------------------------------------
// Self-test (node capabilities/s5-coordination/index.js)
// ---------------------------------------------------------------------------

if (require.main === module) {
  console.log('[S5 Coordination] Running self-test with default initiatives...\n');
  DEFAULT_INITIATIVES.forEach((i, idx) =>
    console.log(`  ${idx + 1}. [${(i.owningEntity || 'UNASSIGNED').padEnd(12)}] ${i.title} — ${i.status}`)
  );
  console.log('');

  getLatestCoordinationReport()
    .then((result) => {
      if (!result) {
        console.log('[S5 Coordination] Pipeline returned null (confidence too low or blocked).');
        return;
      }

      console.log('[S5 Coordination] Pipeline result:');
      console.log(JSON.stringify(result, null, 2));

      if (result.flagged) {
        console.log('\nOutput flagged — routed to human review queue.');
        return;
      }

      console.log('\n--- COORDINATION BRIEF (EN) ---');
      console.log(result.en || result.outputs?.brief || '(no English output)');

      if (Array.isArray(result.outputs?.blockers) && result.outputs.blockers.length) {
        console.log('\n--- TOP BLOCKERS ---');
        result.outputs.blockers.forEach((b, i) => console.log(`  ${i + 1}. ${JSON.stringify(b)}`));
      }

      if (Array.isArray(result.outputs?.interventions)) {
        console.log('\n--- MINISTERIAL INTERVENTIONS ---');
        result.outputs.interventions.forEach((v, i) => console.log(`  ${i + 1}. ${JSON.stringify(v)}`));
      }
    })
    .catch((err) => {
      console.error('[S5 Coordination] Self-test error:', err.message);
      process.exitCode = 1;
    });
}
