'use strict';

require('dotenv').config();

const { buildCapabilityAgent }      = require('../../orchestrator/agentTemplate');
const { getLatestFrictionReport }   = require('../s2-service-friction/index');
const { getReadinessReport }        = require('../s3-readiness/index');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const agent = buildCapabilityAgent({
  name: 'policy-impact',

  minConfidence: 0.72,

  intakeSystemPrompt:
    'You are a policy intake analyst for the Jordan Ministry of Public Sector Development. ' +
    'You receive a policy option proposed by the Minister along with context: service friction data, ' +
    'institutional readiness scores, and current reform priorities. ' +
    'Structure the policy option into: ' +
    '1) Clear problem statement. ' +
    '2) Proposed intervention. ' +
    '3) Affected entities (list entity IDs). ' +
    '4) Implementation dependencies. ' +
    '5) Resources required estimate. ' +
    'Return JSON: {problemStatement, intervention, affectedEntities: string[], ' +
    'dependencies: string[], resourceEstimate: string, complexity: low|medium|high}',

  processingSystemPrompt:
    'You are a policy simulation engine -- this is the Shadow Minister Mode. ' +
    'You receive a structured policy option with institutional context. ' +
    'Simulate outcomes across 3 time horizons: ' +
    'SHORT (0-3 months), MEDIUM (3-12 months), LONG (12-36 months). ' +
    'For each: ' +
    '1) Projected citizen impact (what changes for citizens). ' +
    '2) Institutional burden (which entities carry the heaviest load and are they ready based on Reform Genome scores). ' +
    '3) Risk factors (what could go wrong). ' +
    '4) Confidence in projection (based on data quality). ' +
    'Also generate an alternative policy option that achieves the same goal with lower implementation risk. ' +
    'Return JSON: {shortTerm, mediumTerm, longTerm, alternativeOption, ' +
    'overallRisk: low|medium|high, recommendedOption: "original"|"alternative"|"neither", reasoning: string}',

  synthesisSystemPrompt:
    'You are a senior policy advisor writing a decision brief for a Minister. ' +
    'Write a Policy Options Brief: ' +
    'Section 1 (2 sentences): The problem and what is at stake. ' +
    'Section 2: Original option -- projected outcomes in plain language, key risks, readiness of implementing entities. ' +
    'Section 3: Alternative option -- why it may be safer, what it trades off. ' +
    'Section 4: Your recommendation in one bold sentence. ' +
    'Keep total length under 300 words. ' +
    'Return JSON: {brief: string, recommendedOption: string, riskLevel: string, simulationData: object}',

  outputSchema: {
    brief:             'string',
    recommendedOption: 'string',
    riskLevel:         'string',
    tradeoffs:         'array',
  },

  sensitivityKeywords: [
    'privatize',
    'foreign investment',
    'IMF',
    'austerity',
    'subsidy cut',
  ],
});

// ---------------------------------------------------------------------------
// Context-fetching helpers
// ---------------------------------------------------------------------------

/**
 * Fetches fresh S2 and S3 context in parallel, tolerating individual failures.
 *
 * @returns {Promise<{ frictionData: object|null, readinessData: object|null }>}
 */
async function _fetchContext() {
  const [frictionResult, readinessResult] = await Promise.allSettled([
    getLatestFrictionReport(),
    getReadinessReport(),
  ]);

  const frictionData =
    frictionResult.status === 'fulfilled' && frictionResult.value && !frictionResult.value.flagged
      ? frictionResult.value
      : null;

  const readinessData =
    readinessResult.status === 'fulfilled' && readinessResult.value && !readinessResult.value.flagged
      ? readinessResult.value
      : null;

  if (frictionResult.status === 'rejected') {
    console.warn('[S4 Policy] S2 context unavailable:', frictionResult.reason?.message);
  }
  if (readinessResult.status === 'rejected') {
    console.warn('[S4 Policy] S3 context unavailable:', readinessResult.reason?.message);
  }

  return { frictionData, readinessData };
}

/**
 * Builds the pipeline input object from policy text + context data.
 *
 * @param {string} policyText
 * @param {object|null} frictionData  - S2 output
 * @param {object|null} readinessData - S3 output
 * @returns {object}
 */
function _buildInput(policyText, frictionData, readinessData) {
  return {
    policyText,
    frictionContext: frictionData
      ? {
          worstArea:    frictionData.outputs?.worstArea   ?? null,
          quickWins:    frictionData.outputs?.quickWins   ?? [],
          painMap:      frictionData.outputs?.painMap     ?? [],
          report:       frictionData.en                   ?? null,
        }
      : null,
    readinessContext: readinessData
      ? {
          topEntities:   readinessData.outputs?.topEntities   ?? [],
          blockers:      readinessData.outputs?.blockers       ?? [],
          sequencingRec: readinessData.outputs?.sequencingRec ?? null,
          report:        readinessData.en                      ?? null,
        }
      : null,
    contextAvailable: {
      friction:  !!frictionData,
      readiness: !!readinessData,
    },
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Evaluates a policy option through the full 4-stage pipeline.
 * Auto-fetches S2 and S3 context when not supplied.
 *
 * @param {string} policyText                   - Free-text policy description
 * @param {{
 *   frictionData?:  object|null,
 *   readinessData?: object|null
 * }} [options={}]
 * @returns {Promise<object|null>}
 */
async function evaluatePolicy(policyText, options = {}) {
  if (!policyText || typeof policyText !== 'string') {
    throw new Error('evaluatePolicy: policyText must be a non-empty string');
  }

  let { frictionData = undefined, readinessData = undefined } = options;

  // Auto-fetch missing context
  if (frictionData === undefined || readinessData === undefined) {
    const fetched = await _fetchContext();
    if (frictionData  === undefined) frictionData  = fetched.frictionData;
    if (readinessData === undefined) readinessData = fetched.readinessData;
  }

  const inputData = _buildInput(policyText, frictionData, readinessData);
  return agent(inputData);
}

/**
 * Shadow Minister simulation: "If the Minister decided X, what happens?"
 * Returns the full pipeline result including simulation JSON.
 *
 * @param {string} decision                   - The decision or scenario to simulate
 * @param {{
 *   friction?:  object|null,
 *   readiness?: object|null,
 *   timestamp?: string
 * }|null} [context=null]                     - Pre-fetched context from MINERVA orchestrator;
 *                                              auto-fetches if null/missing keys
 * @returns {Promise<object|null>}
 */
async function shadowMinister(decision, context = null) {
  if (!decision || typeof decision !== 'string') {
    throw new Error('shadowMinister: decision must be a non-empty string');
  }

  const frictionData  = context?.friction  ?? undefined;
  const readinessData = context?.readiness ?? undefined;

  return evaluatePolicy(decision, { frictionData, readinessData });
}

module.exports = { evaluatePolicy, shadowMinister };

// ---------------------------------------------------------------------------
// Self-test (node capabilities/s4-policy/index.js)
// ---------------------------------------------------------------------------

if (require.main === module) {
  const POLICY = 'Digitize civil registry services end-to-end within 90 days: ' +
    'replace in-person appointments with a mobile app and online portal, ' +
    'integrate with National ID database, and deploy self-service kiosks ' +
    'in all 12 governorate capitals.';

  console.log('[S4 Policy] Running self-test...\n');
  console.log('Policy under evaluation:');
  console.log(`  "${POLICY}"\n`);

  evaluatePolicy(POLICY)
    .then((result) => {
      if (!result) {
        console.log('[S4 Policy] Pipeline returned null (confidence too low or blocked).');
        return;
      }

      console.log('[S4 Policy] Pipeline result:');
      console.log(JSON.stringify(result, null, 2));

      if (result.status === 'pending-review') {
        console.log(`\nOutput flagged — routed to human review queue (${result.queueId}).`);
        return;
      }

      if (result.flagged) {
        console.log('\nOutput was flagged and is in human review.');
        return;
      }

      console.log('\n--- POLICY OPTIONS BRIEF (EN) ---');
      console.log(result.en || result.outputs?.brief || '(no English output)');

      if (result.outputs?.recommendedOption) {
        console.log(`\nRecommended option: ${result.outputs.recommendedOption}`);
      }
      if (result.outputs?.riskLevel) {
        console.log(`Risk level:         ${result.outputs.riskLevel}`);
      }
      if (result.confidence != null) {
        console.log(`Confidence:         ${result.confidence}`);
      }
    })
    .catch((err) => {
      console.error('[S4 Policy] Self-test error:', err.message);
      process.exitCode = 1;
    });
}

