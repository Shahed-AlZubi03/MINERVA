'use strict';

const { buildCapabilityAgent }   = require('../../orchestrator/agentTemplate');
const { getLatestFrictionReport } = require('../s2-service-friction/index');
const { getReadinessReport }      = require('../s3-readiness/index');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const runPipeline = buildCapabilityAgent({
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
    'Return JSON: {problemStatement, intervention, affectedEntities: string[], dependencies: string[], resourceEstimate: string, complexity: low|medium|high}',

  processingSystemPrompt:
    'You are a policy simulation engine — this is the Shadow Minister Mode. ' +
    'You receive a structured policy option with institutional context. ' +
    'Simulate outcomes across 3 time horizons: SHORT (0-3 months), MEDIUM (3-12 months), LONG (12-36 months). ' +
    'For each: ' +
    '1) Projected citizen impact (what changes for citizens). ' +
    '2) Institutional burden (which entities carry the heaviest load and are they ready based on Reform Genome scores). ' +
    '3) Risk factors (what could go wrong). ' +
    '4) Confidence in projection (based on data quality). ' +
    'Also generate an alternative policy option that achieves the same goal with lower implementation risk. ' +
    'Return JSON: {shortTerm, mediumTerm, longTerm, alternativeOption, overallRisk: low|medium|high, recommendedOption: \'original\'|\'alternative\'|\'neither\', reasoning: string}',

  synthesisSystemPrompt:
    'You are a senior policy advisor writing a decision brief for a Minister. ' +
    'Write a Policy Options Brief: ' +
    'Section 1 (2 sentences): The problem and what\'s at stake. ' +
    'Section 2: Original option — projected outcomes in plain language, key risks, readiness of implementing entities. ' +
    'Section 3: Alternative option — why it may be safer, what it trades off. ' +
    'Section 4: Your recommendation in one bold sentence. ' +
    'Keep total length under 300 words. ' +
    'Return JSON: {brief: string, recommendedOption: string, riskLevel: string, simulationData: object}',

  outputSchema: {
    brief:             'string',
    recommendedOption: 'string',
    riskLevel:         'string',
    tradeoffs:         'array',
  },

  sensitivityKeywords: ['privatize', 'foreign investment', 'IMF', 'austerity', 'subsidy cut'],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Serialises upstream context from S2 and S3 into a compact string block
 * for injection into the S4 intake stage alongside the policy text.
 *
 * @param {Object|null} frictionData   - Delivery result from S2
 * @param {Object|null} readinessData  - Delivery result from S3
 * @returns {string}
 */
function formatContext(frictionData, readinessData) {
  const parts = [];

  if (frictionData) {
    const o = frictionData.outputs;
    if (o && !o._raw) {
      parts.push(
        '=== SERVICE FRICTION CONTEXT (S2) ===\n' +
        `Worst Area: ${o.worstArea ?? 'unknown'}\n` +
        `Pain Map: ${JSON.stringify(o.painMap ?? [], null, 2)}\n` +
        `Quick Wins: ${JSON.stringify(o.quickWins ?? [], null, 2)}`,
      );
    } else {
      parts.push('=== SERVICE FRICTION CONTEXT (S2) ===\n' + (frictionData.en || ''));
    }
  }

  if (readinessData) {
    const o = readinessData.outputs;
    if (o && !o._raw) {
      parts.push(
        '=== INSTITUTIONAL READINESS CONTEXT (S3) ===\n' +
        `Sequencing Recommendation: ${o.sequencingRec ?? 'none'}\n` +
        `Top Entities: ${JSON.stringify(o.topEntities ?? [], null, 2)}\n` +
        `Blockers: ${JSON.stringify(o.blockers ?? [], null, 2)}\n` +
        `Heatmap: ${JSON.stringify(o.heatmap ?? [], null, 2)}`,
      );
    } else {
      parts.push('=== INSTITUTIONAL READINESS CONTEXT (S3) ===\n' + (readinessData.en || ''));
    }
  }

  return parts.length > 0 ? parts.join('\n\n') : 'No upstream context available.';
}

/**
 * Builds the full intake payload combining the policy text with context.
 *
 * @param {string}      policyText
 * @param {Object|null} frictionData
 * @param {Object|null} readinessData
 * @returns {string}
 */
function buildPolicyPayload(policyText, frictionData, readinessData) {
  return (
    '=== PROPOSED POLICY ===\n' +
    policyText.trim() +
    '\n\n' +
    formatContext(frictionData, readinessData)
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Evaluates a policy option through the full 4-stage pipeline.
 * If frictionData or readinessData are not supplied, they are auto-fetched
 * from S2 and S3 respectively.
 *
 * @param {string} policyText                     - Free-text policy description
 * @param {Object} [options={}]
 * @param {Object} [options.frictionData]          - Pre-fetched S2 delivery result
 * @param {Object} [options.readinessData]         - Pre-fetched S3 delivery result
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function evaluatePolicy(policyText, options = {}) {
  let { frictionData = null, readinessData = null } = options;

  // Auto-fetch upstream context when not supplied
  const [resolvedFriction, resolvedReadiness] = await Promise.all([
    frictionData   !== null ? Promise.resolve(frictionData)   : getLatestFrictionReport().catch((err) => {
      console.warn('[policy-impact] Could not fetch S2 friction data:', err.message);
      return null;
    }),
    readinessData  !== null ? Promise.resolve(readinessData)  : getReadinessReport().catch((err) => {
      console.warn('[policy-impact] Could not fetch S3 readiness data:', err.message);
      return null;
    }),
  ]);

  const payload = buildPolicyPayload(policyText, resolvedFriction, resolvedReadiness);
  return runPipeline(payload);
}

/**
 * Shadow Minister Mode — pure simulation.
 * "If the Minister decided X, what happens?"
 * Returns the raw processing-stage simulation JSON embedded in the full delivery result.
 *
 * @param {string} decision - Decision statement (e.g. "digitize civil registry in 90 days")
 * @param {string} [context=''] - Optional supporting context string
 * @returns {Promise<Object|null>} Pipeline delivery result with simulationData in outputs, or null
 */
async function shadowMinister(decision, context = '') {
  const policyText = context
    ? `DECISION: ${decision}\n\nCONTEXT:\n${context}`
    : `DECISION: ${decision}`;

  // Shadow mode bypasses live S2/S3 fetches to keep it a pure in-context simulation
  const payload = buildPolicyPayload(policyText, null, null);
  return runPipeline(payload);
}

module.exports = { evaluatePolicy, shadowMinister };

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------

if (require.main === module) {
  const testPolicy =
    'Digitize all civil registry services — including national ID renewal, birth registration, ' +
    'marriage certificates, and death notifications — within 90 days. ' +
    'All services currently requiring an in-person visit to Ministry of Interior branches ' +
    'shall be accessible via a unified online portal and mobile application. ' +
    'Target: zero mandatory in-person visits for standard civil registry transactions by Day 90.';

  // Provide mock upstream context so the self-test runs without a live database
  const mockFrictionData = {
    en:
      'Civil registry is the worst-performing service area (pain score: 94). ' +
      'Key friction: SYSTEM root cause — the appointment booking platform has experienced 23 outages in Q1 2026. ' +
      'Quick win identified: restore online appointment capacity within 48 hours.',
    ar: 'الأحوال المدنية هي الخدمة الأكثر إثارة للشكاوى.',
    confidence: 0.81,
    flagged: false,
    outputs: {
      worstArea:  'civil-registry',
      painMap: [
        { serviceArea: 'civil-registry', score: 94, primaryRootCause: 'SYSTEM' },
        { serviceArea: 'transport',      score: 67, primaryRootCause: 'PROCESS' },
        { serviceArea: 'taxation',       score: 71, primaryRootCause: 'SYSTEM' },
      ],
      quickWins: [
        {
          issue:     'Appointment system outages blocking ID renewal',
          action:    'Restore online appointment capacity and publish system status dashboard',
          owner:     'Ministry of Interior / ICT Directorate',
          timeframe: '48 hours',
        },
      ],
      report: 'Civil registry services are failing 200,000+ citizens due to recurring IT outages.',
    },
  };

  const mockReadinessData = {
    en:
      'Ministry of Digital Economy (JO-MDEE-008) is the top reform-ready entity with strong leadership speed. ' +
      'Ministry of Interior (JO-MI-004) is a readiness blocker: execution discipline score 38/100, ' +
      'chronic IT delivery failures. ' +
      'Recommendation: pair MoI with MoDE as technical lead to de-risk digitization mandate.',
    ar: 'وزارة الاقتصاد الرقمي جاهزة للإصلاح. وزارة الداخلية تحتاج دعماً.',
    confidence: 0.79,
    flagged: false,
    outputs: {
      sequencingRec:
        'Launch digital civil registry under MoDE technical ownership with MoI as service sponsor — ' +
        'this compensates for MoI\'s low execution discipline and leverages MoDE\'s delivery track record.',
      topEntities: [
        { entity: 'JO-MDEE-008', strongestAxis: 'leadershipSpeed', overallReadiness: 78 },
        { entity: 'JO-MF-001',   strongestAxis: 'governance',      overallReadiness: 72 },
        { entity: 'JO-MH-003',   strongestAxis: 'executionDiscipline', overallReadiness: 65 },
      ],
      blockers: [
        { entity: 'JO-MI-004',    weakAxis: 'executionDiscipline', impact: 'Delays civil registry digitization' },
        { entity: 'JO-MPWH-011',  weakAxis: 'governance',         impact: 'Procurement irregularities slow infrastructure reform' },
      ],
      heatmap: [
        { entityId: 'JO-MDEE-008', scores: { governance: 80, talent: 72, leadershipSpeed: 88, executionDiscipline: 82 } },
        { entityId: 'JO-MI-004',   scores: { governance: 61, talent: 55, leadershipSpeed: 47, executionDiscipline: 38 } },
      ],
      report: 'Institutional readiness varies sharply across service-delivery entities.',
    },
  };

  console.log('[policy-impact] Running self-test: evaluating 90-day civil registry digitization policy...\n');

  evaluatePolicy(testPolicy, {
    frictionData:  mockFrictionData,
    readinessData: mockReadinessData,
  })
    .then((result) => {
      if (!result) {
        console.warn('[policy-impact] Pipeline returned null — output suppressed or confidence too low.');
        return;
      }

      console.log('\n=== POLICY OPTIONS BRIEF ===\n');
      console.log('Confidence        :', result.confidence.toFixed(3));
      console.log('Flagged           :', result.flagged);

      if (result.outputs) {
        const o = result.outputs;
        console.log('Recommended Option:', o.recommendedOption);
        console.log('Risk Level        :', o.riskLevel);

        if (o.simulationData) {
          const sim = o.simulationData;
          console.log('\n--- Simulation Summary ---');
          if (sim.shortTerm)  console.log('SHORT  (0-3 mo):', JSON.stringify(sim.shortTerm,  null, 2));
          if (sim.mediumTerm) console.log('MEDIUM (3-12 mo):', JSON.stringify(sim.mediumTerm, null, 2));
          if (sim.longTerm)   console.log('LONG   (12-36 mo):', JSON.stringify(sim.longTerm,  null, 2));
          if (sim.reasoning)  console.log('\nReasoning:', sim.reasoning);
        }

        console.log('\n--- Brief (EN) ---\n');
        console.log(result.en);
      }

      console.log('\n[policy-impact] Running Shadow Minister mode — same decision, no upstream context...\n');
      return shadowMinister(
        'Digitize civil registry services in 90 days',
        'Ministry of Interior is the implementing entity. Current IT systems are fragile.',
      );
    })
    .then((shadowResult) => {
      if (!shadowResult) {
        console.warn('[policy-impact] Shadow Minister returned null.');
        return;
      }
      console.log('\n=== SHADOW MINISTER SIMULATION ===\n');
      console.log('Confidence  :', shadowResult.confidence.toFixed(3));
      console.log('Flagged     :', shadowResult.flagged);
      if (shadowResult.outputs) {
        console.log('Risk Level  :', shadowResult.outputs.riskLevel);
        console.log('Recommended :', shadowResult.outputs.recommendedOption);
        console.log('\n--- Brief (EN) ---\n');
        console.log(shadowResult.en);
      }
    })
    .catch((err) => {
      console.error('[policy-impact] Self-test failed:', err);
      process.exit(1);
    });
}
