'use strict';

require('dotenv').config();
const { v4: uuidv4 } = require('uuid');
const taskRouter     = require('./taskRouter');
const memory         = require('./memoryManager');

/**
 * orchestrator/index.js
 * Paperclip orchestrator — wires agents together via the task router and
 * coordinates multi-step intelligence workflows:
 *
 *  1. Receive an incoming signal or task request.
 *  2. Enrich it via the bilingual pipeline.
 *  3. Score and guard-rail the output.
 *  4. Route to the appropriate capability agent.
 *  5. Persist results to memory.
 *  6. Return structured response.
 */

const { processText }    = require('../foundation/bilingualPipeline');
const { scoreConfidence } = require('../foundation/confidenceScorer');
const { applyGuardrails } = require('../foundation/guardrails');
const { insertSignal }   = require('../foundation/signalStore');

/**
 * Bootstraps the orchestrator by attaching logging listeners to the router.
 */
function init() {
  taskRouter.on('task:start',    ({ taskId, capability }) =>
    console.log(`[Orchestrator] ▶ ${capability}  task=${taskId}`));

  taskRouter.on('task:complete', ({ taskId, capability }) =>
    console.log(`[Orchestrator] ✓ ${capability}  task=${taskId}`));

  taskRouter.on('task:error',    ({ taskId, capability, error }) =>
    console.error(`[Orchestrator] ✗ ${capability}  task=${taskId}  error=${error}`));

  console.log('[Orchestrator] Initialised. Registered capabilities:', taskRouter.listCapabilities());
}

/**
 * Ingests a raw signal, runs it through the foundation pipeline, and
 * dispatches to the registered capability agent.
 *
 * @param {Object} signal
 * @param {string}  signal.source          - Signal origin label
 * @param {string}  signal.raw_text        - Raw text content
 * @param {'ar'|'en'} signal.language      - Input language
 * @param {string}  signal.capability_tag  - Target capability domain
 * @param {number}  [signal.credibility_score=0.5]
 * @returns {Promise<Object>} Orchestration result
 */
async function ingest(signal) {
  const taskId = uuidv4();

  // 1. Persist raw signal.
  const signalId = insertSignal(signal);

  // 2. Bilingual enrichment.
  const targetLang = signal.language === 'ar' ? 'en' : 'ar';
  const nlpOutput  = await processText(signal.raw_text, targetLang);

  // 3. Score confidence.
  const confidenceScore = scoreConfidence({
    text: signal.raw_text,
    entities: nlpOutput.entities,
    sources: [signal.source],
  });

  // 4. Apply guardrails.
  const guardrailResult = applyGuardrails({
    text: nlpOutput.translation || signal.raw_text,
    confidenceScore,
  });

  if (!guardrailResult.safe) {
    return {
      taskId,
      signalId,
      safe: false,
      flagged: guardrailResult.flagged,
      reason: guardrailResult.reason,
      result: null,
    };
  }

  // 5. Route to capability agent.
  const routeResult = await taskRouter.route({
    taskId,
    capability: signal.capability_tag,
    payload: {
      signalId,
      nlpOutput,
      confidenceScore,
      sanitizedText: guardrailResult.sanitized,
      originalSignal: signal,
    },
  });

  // 6. Persist result to memory under the capability namespace.
  if (routeResult.result) {
    memory.remember(`task:${taskId}`, routeResult.result, signal.capability_tag);
  }

  return {
    taskId,
    signalId,
    safe: true,
    flagged: false,
    confidenceScore,
    nlpOutput,
    result: routeResult.result,
    error: routeResult.error,
  };
}

module.exports = { init, ingest };
