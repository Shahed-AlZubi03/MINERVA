'use strict';

require('dotenv').config();

const { buildCapabilityAgent }  = require('../../orchestrator/agentTemplate');
const {
  getAll,
  getById,
  updateReformGenome,
}                               = require('../../foundation/entityRegistry');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const agent = buildCapabilityAgent({
  name: 'institutional-readiness',

  minConfidence: 0.68,

  intakeSystemPrompt:
    'You are an institutional assessment analyst. ' +
    'You receive data about a Jordanian government entity: name, sector, recent news, ' +
    'performance reports, citizen complaints tagged to this entity. ' +
    'Score the entity on 4 Reform Genome axes, each 0-100: ' +
    '1) GOVERNANCE: clarity of mandate, accountability structures, budget transparency. ' +
    '2) TALENT: leadership quality, staff capacity, skills gaps. ' +
    '3) LEADERSHIP_SPEED: how fast the entity responds to directives and adapts to change. ' +
    '4) EXECUTION_DISCIPLINE: track record of completing reforms, meeting deadlines, following through. ' +
    'Provide one-sentence evidence for each score. ' +
    'Return JSON: {entityId, scores: {governance, talent, leadershipSpeed, executionDiscipline}, ' +
    'evidence: {governance, talent, leadershipSpeed, executionDiscipline}, ' +
    'overallReadiness: number (average)}',

  processingSystemPrompt:
    'You are a reform sequencing strategist. ' +
    'You receive Reform Genome scores for multiple government entities. ' +
    'Your job: ' +
    '1) Rank entities by overall readiness (high readiness = reform ready now, ' +
    'low = needs capacity building first). ' +
    '2) Identify the top 3 entities best positioned to lead reform. ' +
    '3) Identify the 2 entities that are blockers — low readiness in areas that ' +
    'affect other entities. ' +
    '4) Detect any readiness clusters (groups of entities with similar profiles). ' +
    'Return JSON: {rankedEntities: array, reformReady: string[], ' +
    'blockers: [{entity, weakAxis, impact}], clusters: array}',

  synthesisSystemPrompt:
    'You are a ministerial briefing writer. ' +
    'Write an Institutional Readiness Report: ' +
    'Section 1: Top 3 entities ready for reform mandates — one line each with their strongest axis. ' +
    'Section 2: 2 entities that need support before reform — what axis is weak and ' +
    'what intervention is needed. ' +
    'Section 3: One reform sequencing recommendation — which entity should the Minister ' +
    'target first and why. ' +
    'Return JSON: {report: string, heatmap: array, topEntities: array, blockers: array, ' +
    'sequencingRec: string}',

  outputSchema: {
    report:        'string',
    heatmap:       'array',
    topEntities:   'array',
    blockers:      'array',
    sequencingRec: 'string',
  },

  sensitivityKeywords: [
    'nepotism',
    'incompetence',
    'fired',
    'replaced',
  ],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Converts raw agent intake/processing JSON for a single entity into a
 * genome patch and writes it back to the in-memory registry.
 *
 * @param {string} entityId
 * @param {{ governance: number, talent: number, leadershipSpeed: number, executionDiscipline: number }} scores
 */
function _persistScores(entityId, scores) {
  try {
    updateReformGenome(entityId, scores);
  } catch (err) {
    // Entity not found — log and continue; don't crash the pipeline
    console.warn(`[institutional-readiness] ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Scores a single entity and updates its reformGenome in the registry.
 *
 * @param {string} entityId    - Must match an id in entityRegistry (e.g. 'JO-MOF')
 * @param {string|object} contextData - Recent news, reports, or complaint summaries
 *                                      for this entity (string or structured object)
 * @returns {Promise<object|null>}  Pipeline result with `.outputs.scores` populated
 */
async function scoreEntity(entityId, contextData) {
  const entity = getById(entityId);
  if (!entity) {
    throw new Error(`scoreEntity: unknown entity id "${entityId}"`);
  }

  const inputData = {
    entityId,
    entityNameEn:  entity.nameEn,
    entityNameAr:  entity.nameAr,
    sector:        entity.sector,
    currentGenome: entity.reformGenome,
    context:       typeof contextData === 'string'
      ? contextData
      : JSON.stringify(contextData, null, 2),
  };

  const result = await agent(inputData);

  // If the pipeline succeeded and produced scores, write them back to the registry
  if (result && !result.flagged && result.outputs) {
    const scores = result.outputs.scores;
    if (scores && typeof scores === 'object') {
      _persistScores(entityId, scores);
    }
  }

  return result;
}

/**
 * Scores all entities in the registry using the provided context map.
 * Entities without an entry in contextMap are scored with an empty context
 * string (the agent will rely on its training knowledge).
 *
 * @param {Object.<string, string|object>} contextMap
 *   Keys are entity ids; values are context strings or objects.
 * @returns {Promise<object|null>}  Full pipeline result containing the heatmap
 */
async function scoreAllEntities(contextMap = {}) {
  const entities = getAll();

  // Build a combined input that captures all entities + their contexts + current genomes
  const entitySnapshots = entities.map((e) => ({
    entityId:      e.id,
    entityNameEn:  e.nameEn,
    entityNameAr:  e.nameAr,
    sector:        e.sector,
    currentGenome: e.reformGenome,
    context:       contextMap[e.id]
      ? (typeof contextMap[e.id] === 'string'
        ? contextMap[e.id]
        : JSON.stringify(contextMap[e.id]))
      : 'No specific recent context provided. Score based on sector norms for Jordan.',
  }));

  const result = await agent({ entities: entitySnapshots });

  // Persist individual scores back to the registry if the pipeline returned a heatmap
  if (result && !result.flagged && Array.isArray(result.outputs?.heatmap)) {
    for (const row of result.outputs.heatmap) {
      if (row.entityId && row.scores) {
        _persistScores(row.entityId, row.scores);
      }
    }
  }

  return result;
}

/**
 * Returns the current Reform Genome scores for a single entity from the registry.
 *
 * @param {string} entityId
 * @returns {{
 *   entityId: string,
 *   nameEn: string,
 *   nameAr: string,
 *   sector: string,
 *   reformGenome: { governance: number, talent: number, leadershipSpeed: number, executionDiscipline: number },
 *   overallReadiness: number
 * }}
 */
function getReformGenome(entityId) {
  const entity = getById(entityId);
  if (!entity) {
    throw new Error(`getReformGenome: unknown entity id "${entityId}"`);
  }
  const g = entity.reformGenome;
  const overallReadiness =
    (g.governance + g.talent + g.leadershipSpeed + g.executionDiscipline) / 4;

  return {
    entityId:        entity.id,
    nameEn:          entity.nameEn,
    nameAr:          entity.nameAr,
    sector:          entity.sector,
    reformGenome:    { ...g },
    overallReadiness: Math.round(overallReadiness * 100) / 100,
  };
}

/**
 * Runs the full readiness analysis pipeline over all registered entities.
 * Uses only current reformGenome values — call scoreAllEntities first to refresh
 * scores if you have new context data.
 *
 * @returns {Promise<object|null>}
 */
async function getReadinessReport() {
  const entities = getAll();

  const entitySnapshots = entities.map((e) => {
    const g = e.reformGenome;
    return {
      entityId:         e.id,
      entityNameEn:     e.nameEn,
      entityNameAr:     e.nameAr,
      sector:           e.sector,
      reformGenome:     { ...g },
      overallReadiness: Math.round(
        (g.governance + g.talent + g.leadershipSpeed + g.executionDiscipline) / 4 * 100
      ) / 100,
    };
  });

  return agent({ entities: entitySnapshots, mode: 'readiness-report' });
}

module.exports = { scoreEntity, scoreAllEntities, getReformGenome, getReadinessReport };

// ---------------------------------------------------------------------------
// Self-test (node capabilities/s3-readiness/index.js)
// ---------------------------------------------------------------------------

if (require.main === module) {
  // Realistic mock context strings for 5 entities
  const CONTEXT_MAP = {
    'JO-MOF': [
    'Ministry of Finance completed Jordan\'s 2025 IMF program targets two months early.',
      'Budget transparency portal launched in Q1 2026 with real-time expenditure tracking.',
      'Staff attrition in the fiscal policy unit reached 22% in 2025 due to private sector poaching.',
      'Citizen complaints: tax portal crashes during peak submission periods (74 reports in March 2026).',
    ].join(' '),

    'JO-MOPIC': [
      'Ministry of Planning published the National Modernisation Roadmap 2026-2030 on schedule.',
      'Cross-ministry coordination meetings held monthly with consistent attendance from 12 ministries.',
      'Donor coordination unit understaffed — two of five senior economist positions vacant since Oct 2025.',
      'Slow uptake of digital project management tools; 40% of staff still using paper-based tracking.',
    ].join(' '),

    'JO-MOE': [
      'Ministry of Education missed three consecutive curriculum reform deadlines in 2024-2025.',
      'Teacher absenteeism in public schools averaged 18% in Q4 2025.',
      'New school construction programme 60% behind schedule in Zarqa and Mafraq governorates.',
      'Citizen complaints: overcrowded classrooms and lack of qualified science teachers (142 reports).',
    ].join(' '),

    'JO-MOICT': [
      'Ministry of Digital Economy launched National Digital ID system -- 1.2M citizens enrolled in 60 days.',
      'Jordan ranked 4th in MENA for e-government service adoption (UN E-Gov Survey 2025).',
      'Strong leadership: Minister personally chairs weekly delivery sprints.',
      'Some legacy integration issues with older ministry systems remain unresolved.',
    ].join(' '),

    'JO-MOIA': [
      'Ministry of Interior civil registry unit faces 8-12 week appointment backlogs nationwide.',
      'Online civil registry portal experiences frequent downtime — reported by 200+ citizens in Q1 2026.',
      'Budget allocated for digital upgrade but procurement process stalled for 9 months.',
      'Senior management reshuffle in Jan 2026 created temporary leadership vacuum in key directorates.',
    ].join(' '),
  };

  const ENTITY_IDS = Object.keys(CONTEXT_MAP);

  console.log(`[institutional-readiness] Running self-test — scoring ${ENTITY_IDS.length} entities...\n`);
  ENTITY_IDS.forEach((id) => console.log(`  • ${id}`));
  console.log('');

  // Score all 5 entities via the batch pipeline
  scoreAllEntities(CONTEXT_MAP)
    .then((result) => {
      if (!result) {
        console.log('[institutional-readiness] Pipeline returned null (confidence too low or blocked).');
        return;
      }

      console.log('[institutional-readiness] Pipeline result:');
      console.log(JSON.stringify(result, null, 2));

      if (result.flagged) {
        console.log('\n[institutional-readiness] Output flagged — routed to human review queue.');
        return;
      }

      console.log('\n--- READINESS REPORT (EN) ---');
      console.log(result.en || result.outputs?.report || '(no English output)');

      if (result.outputs?.sequencingRec) {
        console.log('\n--- SEQUENCING RECOMMENDATION ---');
        console.log(result.outputs.sequencingRec);
      }

      console.log('\n--- CURRENT REFORM GENOMES (post-update) ---');
      for (const id of ENTITY_IDS) {
        try {
          const genome = getReformGenome(id);
          console.log(
            `  ${id.padEnd(12)} ` +
            `Gov:${String(genome.reformGenome.governance).padStart(5)}  ` +
            `Tal:${String(genome.reformGenome.talent).padStart(5)}  ` +
            `Spd:${String(genome.reformGenome.leadershipSpeed).padStart(5)}  ` +
            `Exe:${String(genome.reformGenome.executionDiscipline).padStart(5)}  ` +
            `Overall:${String(genome.overallReadiness).padStart(6)}`
          );
        } catch (err) {
          console.log(`  ${id}: ${err.message}`);
        }
      }
    })
    .catch((err) => {
      console.error('[institutional-readiness] Self-test error:', err.message);
      process.exitCode = 1;
    });
}
