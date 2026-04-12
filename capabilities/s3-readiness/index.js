'use strict';

const { buildCapabilityAgent } = require('../../orchestrator/agentTemplate');
const entityRegistry            = require('../../foundation/entityRegistry');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const runPipeline = buildCapabilityAgent({
  name: 'institutional-readiness',
  minConfidence: 0.68,

  intakeSystemPrompt:
    'You are an institutional assessment analyst. ' +
    'You receive data about a Jordanian government entity: name, sector, recent news, performance reports, citizen complaints tagged to this entity. ' +
    'Score the entity on 4 Reform Genome axes, each 0-100: ' +
    '1) GOVERNANCE: clarity of mandate, accountability structures, budget transparency. ' +
    '2) TALENT: leadership quality, staff capacity, skills gaps. ' +
    '3) LEADERSHIP_SPEED: how fast the entity responds to directives and adapts to change. ' +
    '4) EXECUTION_DISCIPLINE: track record of completing reforms, meeting deadlines, following through. ' +
    'Provide one-sentence evidence for each score. ' +
    'Return JSON: {entityId, scores: {governance, talent, leadershipSpeed, executionDiscipline}, evidence: {governance, talent, leadershipSpeed, executionDiscipline}, overallReadiness: number (average)}',

  processingSystemPrompt:
    'You are a reform sequencing strategist. ' +
    'You receive Reform Genome scores for multiple government entities. ' +
    'Your job: ' +
    '1) Rank entities by overall readiness (high readiness = reform ready now, low = needs capacity building first). ' +
    '2) Identify the top 3 entities best positioned to lead reform. ' +
    '3) Identify the 2 entities that are blockers — low readiness in areas that affect other entities. ' +
    '4) Detect any readiness clusters (groups of entities with similar profiles). ' +
    'Return JSON: {rankedEntities: array, reformReady: string[], blockers: [{entity, weakAxis, impact}], clusters: array}',

  synthesisSystemPrompt:
    'You are a ministerial briefing writer. ' +
    'Write an Institutional Readiness Report: ' +
    'Section 1: Top 3 entities ready for reform mandates — one line each with their strongest axis. ' +
    'Section 2: 2 entities that need support before reform — what axis is weak and what intervention is needed. ' +
    'Section 3: One reform sequencing recommendation — which entity should the Minister target first and why. ' +
    'Return JSON: {report: string, heatmap: array, topEntities: array, blockers: array, sequencingRec: string}',

  outputSchema: {
    report:        'string',
    heatmap:       'array',
    topEntities:   'array',
    blockers:      'array',
    sequencingRec: 'string',
  },

  sensitivityKeywords: ['nepotism', 'incompetence', 'fired', 'replaced'],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Builds a plain-text entity payload for the pipeline intake stage.
 *
 * @param {string} entityId
 * @param {string} contextData - Freeform context: news, reports, complaints, etc.
 * @returns {string}
 */
function buildEntityPayload(entityId, contextData) {
  const entity = entityRegistry.getById(entityId);
  const header = entity
    ? `Entity: ${entity.nameEn} (${entity.nameAr})\nSector: ${entity.sector}\nID: ${entityId}`
    : `Entity ID: ${entityId}`;
  return `${header}\n\nContext:\n${contextData}`;
}

/**
 * Finds a genome score entry for a specific entity within the pipeline heatmap.
 * Returns null if not found or malformed.
 *
 * @param {string}   entityId
 * @param {Object}   outputs   - result.outputs from pipeline delivery
 * @returns {{governance: number, talent: number, leadershipSpeed: number, executionDiscipline: number}|null}
 */
function extractGenomeFromOutputs(entityId, outputs) {
  if (!outputs || !Array.isArray(outputs.heatmap)) return null;

  const entry = outputs.heatmap.find(
    (h) => h && (h.entityId === entityId || h.id === entityId || h.entity === entityId),
  );

  if (!entry) return null;

  // Support both flat scores and nested scores object
  const s = entry.scores ?? entry;
  if (
    typeof s.governance             === 'number' &&
    typeof s.talent                 === 'number' &&
    typeof s.leadershipSpeed        === 'number' &&
    typeof s.executionDiscipline    === 'number'
  ) {
    return {
      governance:          s.governance,
      talent:              s.talent,
      leadershipSpeed:     s.leadershipSpeed,
      executionDiscipline: s.executionDiscipline,
    };
  }

  return null;
}

/**
 * Writes genome scores back to the live entity object in entityRegistry.
 * Since getById returns a reference into the ENTITIES array, this persists
 * for the lifetime of the process.
 *
 * @param {string} entityId
 * @param {{governance: number, talent: number, leadershipSpeed: number, executionDiscipline: number}} scores
 */
function persistGenome(entityId, scores) {
  const entity = entityRegistry.getById(entityId);
  if (!entity) {
    console.warn(`[institutional-readiness] persistGenome: entity "${entityId}" not found in registry.`);
    return;
  }
  entity.reformGenome = { ...entity.reformGenome, ...scores };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Scores one entity through the full readiness pipeline and writes the
 * resulting genome back to entityRegistry.
 *
 * @param {string} entityId    - Registry ID (e.g. 'JO-MF-001')
 * @param {string} contextData - Freeform context string (news, reports, complaints)
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function scoreEntity(entityId, contextData) {
  const payload = buildEntityPayload(entityId, contextData);
  const result  = await runPipeline(payload);

  if (!result) {
    console.warn(`[institutional-readiness] scoreEntity: pipeline returned null for "${entityId}".`);
    return null;
  }

  const genome = extractGenomeFromOutputs(entityId, result.outputs);
  if (genome) {
    persistGenome(entityId, genome);
    console.log(`[institutional-readiness] Reform genome updated for "${entityId}":`, genome);
  } else {
    console.warn(
      `[institutional-readiness] scoreEntity: could not extract genome for "${entityId}" ` +
      `from heatmap — registry not updated.`,
    );
  }

  return result;
}

/**
 * Scores all entities in contextMap, updating the registry for each,
 * and returns an aggregated heatmap array.
 *
 * @param {{ [entityId: string]: string }} contextMap - Map of entity ID → context string
 * @returns {Promise<Array<{entityId: string, result: Object|null}>>}
 */
async function scoreAllEntities(contextMap) {
  const entityIds = Object.keys(contextMap);

  const results = await Promise.all(
    entityIds.map(async (entityId) => ({
      entityId,
      result: await scoreEntity(entityId, contextMap[entityId]),
    })),
  );

  return results;
}

/**
 * Returns the current in-memory Reform Genome scores for an entity.
 *
 * @param {string} entityId
 * @returns {{governance: number, talent: number, leadershipSpeed: number, executionDiscipline: number}|null}
 */
function getReformGenome(entityId) {
  const entity = entityRegistry.getById(entityId);
  return entity ? { ...entity.reformGenome } : null;
}

/**
 * Runs the full readiness pipeline on all entities currently in the registry,
 * incorporating any previously scored genome data as context.
 *
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function getReadinessReport() {
  const all = entityRegistry.getAll();

  const batchPayload = all
    .map((entity) => {
      const genome = entity.reformGenome;
      return (
        `--- Entity: ${entity.nameEn} (ID: ${entity.id}) | Sector: ${entity.sector} ---\n` +
        `Current Reform Genome — ` +
        `Governance: ${genome.governance}, Talent: ${genome.talent}, ` +
        `LeadershipSpeed: ${genome.leadershipSpeed}, ExecutionDiscipline: ${genome.executionDiscipline}`
      );
    })
    .join('\n\n');

  return runPipeline(batchPayload);
}

module.exports = { scoreEntity, scoreAllEntities, getReformGenome, getReadinessReport };

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------

if (require.main === module) {
  // 5 entities with realistic mock context strings.
  const mockContextMap = {
    // Ministry of Digital Economy — strong digital mandate, fast leadership
    'JO-MDEE-008': [
      'The Ministry of Digital Economy and Entrepreneurship has launched the National Digital Transformation Strategy 2025-2030.',
      'It successfully deployed e-government services for 18 agencies ahead of schedule in Q1 2026.',
      'Leadership is perceived as highly responsive: average directive turnaround is 72 hours.',
      'Budget transparency reports are published quarterly on the open-data portal.',
      'Staff shortage in cybersecurity roles (estimated 40% gap) remains a known risk.',
      'Citizen complaints: occasional portal downtime during peak hours (tax portal co-hosted on ministry infrastructure).',
    ].join(' '),

    // Ministry of Finance — strong governance, slow execution
    'JO-MF-001': [
      'The Ministry of Finance oversees a JD 11.4 billion annual budget with comprehensive audit trail.',
      'Accountability structures are well-defined; the Financial Audit Bureau publishes annual reviews.',
      'However, the 2024 Public Expenditure Reform Plan is 8 months behind schedule.',
      'Procurement reform directives issued in 2023 have not been fully operationalized.',
      'Senior leadership frequently rotates, creating institutional memory gaps.',
      'Staff capacity in modern fiscal risk modeling is limited; only 12% of analysts are certified.',
    ].join(' '),

    // Ministry of Interior / Civil Status — high citizen complaints, slow IT
    'JO-MI-004': [
      'The Department of Civil Status and Passports (under MoI) handles 3.5 million transactions annually.',
      'Citizen complaints consistently rank civil registry services as the #1 pain point in public surveys.',
      'The national ID renewal system experienced 23 unplanned outages in the first quarter of 2026.',
      'A digital appointment system procured in 2022 has still not been fully integrated.',
      'Leadership has acknowledged the problem but cross-ministry coordination with MoIT is slow.',
      'Governance structure is clear but execution on reform commitments is repeatedly deferred.',
    ].join(' '),

    // Ministry of Health — medium readiness, talent risk
    'JO-MH-003': [
      'The Ministry of Health manages 32 public hospitals and over 800 primary healthcare centers.',
      'A national e-health platform rollout is 60% complete as of Q1 2026, on schedule.',
      'Leadership has demonstrated responsiveness to COVID-era emergency directives.',
      'Budget transparency is partial; capital expenditure breakdowns are not publicly available.',
      'A significant talent drain to Gulf states has depleted specialist physician capacity by an estimated 18%.',
      'Reform commitments from the 2023 National Health Sector Strategy are 55% executed on time.',
    ].join(' '),

    // Ministry of Public Works and Housing — lowest readiness, infrastructure blocker
    'JO-MPWH-011': [
      'The Ministry of Public Works and Housing oversees all major infrastructure contracts.',
      'Three consecutive national audits (2022-2024) flagged procurement irregularities in road contracts.',
      'Reform directives are routinely delayed; the 2022 Public-Private Partnership framework was never operationalized.',
      'Staff capacity is heavily skewed toward civil engineering graduates with limited policy or management skills.',
      'Leadership transitions have been frequent (4 ministers in 3 years), creating strategic inconsistency.',
      'Citizen complaints about housing permit delays have increased 34% year-over-year.',
    ].join(' '),
  };

  console.log('[institutional-readiness] Running self-test: scoring 5 entities...\n');

  scoreAllEntities(mockContextMap)
    .then((results) => {
      console.log('\n=== REFORM GENOME SCORES (post-scoring) ===\n');
      for (const { entityId, result } of results) {
        const entity = entityRegistry.getById(entityId);
        const label  = entity ? entity.nameEn : entityId;
        const genome = getReformGenome(entityId);
        if (result) {
          console.log(
            `${label} | conf=${result.confidence.toFixed(3)} flagged=${result.flagged}`,
          );
          if (genome) {
            console.log(
              `  Genome — Gov:${genome.governance} Talent:${genome.talent} ` +
              `Speed:${genome.leadershipSpeed} Execution:${genome.executionDiscipline}`,
            );
          }
        } else {
          console.log(`${label} | pipeline suppressed output`);
        }
      }

      console.log('\n[institutional-readiness] Running full readiness report...\n');
      return getReadinessReport();
    })
    .then((report) => {
      if (!report) {
        console.warn('[institutional-readiness] getReadinessReport returned null.');
        return;
      }
      console.log('\n=== INSTITUTIONAL READINESS REPORT ===\n');
      console.log('Confidence  :', report.confidence.toFixed(3));
      console.log('Flagged     :', report.flagged);
      if (report.outputs) {
        const o = report.outputs;
        console.log('Worst Area  :', o.blockers?.[0]?.entity ?? 'N/A');
        console.log('Sequencing  :', o.sequencingRec);
        console.log('\n--- Report (EN) ---\n');
        console.log(report.en);
      }
    })
    .catch((err) => {
      console.error('[institutional-readiness] Self-test failed:', err);
      process.exit(1);
    });
}
