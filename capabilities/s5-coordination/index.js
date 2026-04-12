'use strict';

const { buildCapabilityAgent } = require('../../orchestrator/agentTemplate');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const runPipeline = buildCapabilityAgent({
  name: 'cross-entity-coordination',
  minConfidence: 0.70,

  intakeSystemPrompt:
    'You are a government coordination analyst. ' +
    'You receive a list of active reform initiatives, each with: title, owning entity, dependent entities, current status, blockers. ' +
    'Validate each item and flag: ' +
    '1) Missing ownership (no entity assigned). ' +
    '2) Circular dependencies (A waits for B waits for A). ' +
    '3) Stalled items (no progress in 30+ days). ' +
    'Return structured JSON array.',

  processingSystemPrompt:
    'You are a cross-ministry coordination strategist. ' +
    'Build a dependency map: ' +
    '1) List all entity-to-entity dependencies in active reforms. ' +
    '2) Identify the top 3 blockers — stalled items causing downstream delays. ' +
    '3) Identify any orphaned initiatives — work that has no clear owner or has fallen through the gaps. ' +
    '4) Recommend 2 coordination interventions the Minister can make (a call, a directive, a joint meeting). ' +
    'Return JSON: {dependencyMap: array, topBlockers: array, orphanedItems: array, interventions: array}',

  synthesisSystemPrompt:
    'Write a Coordination Status Brief: ' +
    'Section 1: One sentence on overall coordination health. ' +
    'Section 2: 3 blockers — each as [ENTITY A] is blocking [ENTITY B] on [REFORM] — stalled X days. ' +
    'Section 3: 2 recommended ministerial interventions with expected outcome. ' +
    'Return JSON: {brief: string, blockers: array, interventions: array, ownershipMatrix: array}',

  outputSchema: {
    brief:           'string',
    blockers:        'array',
    interventions:   'array',
    ownershipMatrix: 'array',
  },

  sensitivityKeywords: ['turf war', 'refused', 'ignored directive'],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Serialises an array of initiative objects (or a pre-formatted string)
 * into a prompt-ready block.
 *
 * @param {Array<Object>|string} initiatives
 * @returns {string}
 */
function formatInitiatives(initiatives) {
  if (typeof initiatives === 'string') return initiatives.trim();

  return initiatives
    .map((item, i) => {
      const lines = [
        `Initiative ${i + 1}: ${item.title ?? '(untitled)'}`,
        `  Owning Entity     : ${item.owningEntity ?? 'UNASSIGNED'}`,
        `  Dependent Entities: ${Array.isArray(item.dependentEntities) ? item.dependentEntities.join(', ') : 'none'}`,
        `  Status            : ${item.status ?? 'unknown'}`,
        `  Blockers          : ${item.blockers ?? 'none'}`,
        `  Last Updated      : ${item.lastUpdated ?? 'unknown'}`,
      ];
      return lines.join('\n');
    })
    .join('\n\n');
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Analyses coordination health across a list of active reform initiatives.
 *
 * @param {Array<Object>|string} initiatives
 *   Each object may have:
 *     title           {string}
 *     owningEntity    {string}   - Registry ID or name
 *     dependentEntities {string[]}
 *     status          {string}   - e.g. "on-track", "stalled", "blocked"
 *     blockers        {string}
 *     lastUpdated     {string}   - ISO date string
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function getCoordinationStatus(initiatives) {
  if (!initiatives || (Array.isArray(initiatives) && initiatives.length === 0)) {
    console.warn('[cross-entity-coordination] getCoordinationStatus: no initiatives provided.');
    return null;
  }

  const payload = formatInitiatives(initiatives);
  return runPipeline(payload);
}

/**
 * Generates a coordination report using a built-in snapshot of current
 * reform initiatives. In production this would pull from a live tracker;
 * here it uses a representative static list that can be replaced at call-site
 * by overriding with a different initiatives array.
 *
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function getLatestCoordinationReport() {
  // Representative standing initiatives for the Ministry of Public Sector Development.
  // Replace with a live tracker query in production.
  const standingInitiatives = [
    {
      title:             'Digital Civil Registry Portal',
      owningEntity:      'JO-MI-004',
      dependentEntities: ['JO-MDEE-008', 'JO-MF-001'],
      status:            'stalled',
      blockers:          'IT procurement approval pending at MoF since Day 47; no milestone update in 38 days.',
      lastUpdated:       '2026-03-05',
    },
    {
      title:             'National e-Health Platform Rollout (Phase 2)',
      owningEntity:      'JO-MH-003',
      dependentEntities: ['JO-MDEE-008'],
      status:            'on-track',
      blockers:          'None currently; cybersecurity sign-off from MoDE expected by end of month.',
      lastUpdated:       '2026-04-08',
    },
    {
      title:             'Public Transport Route Optimisation',
      owningEntity:      'UNASSIGNED',
      dependentEntities: ['JO-MPWH-011', 'JO-MI-004'],
      status:            'stalled',
      blockers:          'Lead ministry not designated. MoPWH and MoI are disputing ownership. No progress in 61 days.',
      lastUpdated:       '2026-02-10',
    },
    {
      title:             'Tax Portal Modernisation',
      owningEntity:      'JO-MF-001',
      dependentEntities: ['JO-MDEE-008'],
      status:            'blocked',
      blockers:          'Requirement specifications from MoDE overdue by 22 days; MoF cannot proceed without them.',
      lastUpdated:       '2026-03-21',
    },
    {
      title:             'Open Budget Transparency Dashboard',
      owningEntity:      'JO-MF-001',
      dependentEntities: [],
      status:            'on-track',
      blockers:          'None.',
      lastUpdated:       '2026-04-10',
    },
    {
      title:             'Labour Market Digital Integration',
      owningEntity:      'JO-ML-012',
      dependentEntities: ['JO-MDEE-008', 'JO-ME-002'],
      status:            'stalled',
      blockers:          'MoDE integration API specification not delivered. MoE curriculum data sharing MoU not signed. Stalled 45 days.',
      lastUpdated:       '2026-02-28',
    },
  ];

  return getCoordinationStatus(standingInitiatives);
}

module.exports = { getCoordinationStatus, getLatestCoordinationReport };

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------

if (require.main === module) {
  const testInitiatives = [
    {
      title:             'Digital Civil Registry Portal',
      owningEntity:      'JO-MI-004',
      dependentEntities: ['JO-MDEE-008', 'JO-MF-001'],
      status:            'stalled',
      blockers:          'IT procurement approval pending at MoF since Day 47; no update in 38 days.',
      lastUpdated:       '2026-03-05',
    },
    {
      title:             'Public Transport Route Optimisation',
      owningEntity:      'UNASSIGNED',
      dependentEntities: ['JO-MPWH-011', 'JO-MI-004'],
      status:            'stalled',
      blockers:          'Lead ministry not designated; MoPWH and MoI disputing ownership for 61 days.',
      lastUpdated:       '2026-02-10',
    },
    {
      title:             'Tax Portal Modernisation',
      owningEntity:      'JO-MF-001',
      dependentEntities: ['JO-MDEE-008'],
      status:            'blocked',
      blockers:          'Requirements from MoDE overdue by 22 days.',
      lastUpdated:       '2026-03-21',
    },
    {
      title:             'Labour Market Digital Integration',
      owningEntity:      'JO-ML-012',
      dependentEntities: ['JO-MDEE-008', 'JO-ME-002'],
      status:            'stalled',
      blockers:          'API spec from MoDE not delivered; MoU with MoE not signed. Stalled 45 days.',
      lastUpdated:       '2026-02-28',
    },
    {
      title:             'National e-Health Platform Phase 2',
      owningEntity:      'JO-MH-003',
      dependentEntities: ['JO-MDEE-008'],
      status:            'on-track',
      blockers:          'Cybersecurity sign-off pending — expected by end of month.',
      lastUpdated:       '2026-04-08',
    },
  ];

  console.log('[cross-entity-coordination] Running self-test with 5 reform initiatives...\n');

  getCoordinationStatus(testInitiatives)
    .then((result) => {
      if (!result) {
        console.warn('[cross-entity-coordination] Pipeline returned null — output suppressed or confidence too low.');
        return;
      }
      console.log('\n=== COORDINATION STATUS BRIEF ===\n');
      console.log('Confidence :', result.confidence.toFixed(3));
      console.log('Flagged    :', result.flagged);
      if (result.outputs) {
        const o = result.outputs;
        if (Array.isArray(o.blockers)) {
          console.log('\nTop Blockers:');
          o.blockers.forEach((b, i) => console.log(`  ${i + 1}. ${JSON.stringify(b)}`));
        }
        if (Array.isArray(o.interventions)) {
          console.log('\nRecommended Interventions:');
          o.interventions.forEach((iv, i) => console.log(`  ${i + 1}. ${JSON.stringify(iv)}`));
        }
        console.log('\n--- Brief (EN) ---\n');
        console.log(result.en);
      }
    })
    .catch((err) => {
      console.error('[cross-entity-coordination] Self-test failed:', err);
      process.exit(1);
    });
}
