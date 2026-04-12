'use strict';

require('dotenv').config();

/**
 * orchestrator/index.js
 * Paperclip orchestrator — wires together the foundation layer,
 * the message bus, persistent memory, and all registered agents.
 *
 * Lifecycle:
 *   1. init()      — boots the orchestrator (call once at startup)
 *   2. dispatch()  — routes an incoming signal through the pipeline
 *   3. shutdown()  — graceful teardown
 */

const router        = require('./taskRouter');
const memory        = require('./memoryManager');
const signalStore   = require('../foundation/signalStore');
const pipeline      = require('../foundation/bilingualPipeline');
const { scoreConfidence } = require('../foundation/confidenceScorer');
const { applyGuardrails } = require('../foundation/guardrails');

// ---------------------------------------------------------------------------
// Built-in system agent: "logger"
// Captures every bus message for audit purposes.
// ---------------------------------------------------------------------------
router.subscribe('logger', (msg) => {
  console.log(`[BUS] [${msg.timestamp}] ${msg.from} → ${msg.to} | ${msg.type}`);
});

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Boots the orchestrator.
 * Capabilities registered in minerva/capabilities/ should be loaded here
 * in later sprints, e.g.:
 *   const policyAgent = require('../capabilities/policyAgent');
 *   policyAgent.register(router, memory);
 */
function init() {
  console.log('[MINERVA] Orchestrator initialised.');
  memory.remember('system:boot', new Date().toISOString());
  router.broadcast({ type: 'SYSTEM_BOOT', from: 'orchestrator' });
}

/**
 * Processes a raw signal through the full foundation pipeline and persists it.
 *
 * @param {{
 *   source: string,
 *   raw_text: string,
 *   language?: 'ar'|'en',
 *   capability_tag?: string,
 *   credibility_score?: number
 * }} signal
 * @returns {Promise<{
 *   signal_id: string,
 *   nlp: object,
 *   confidence: number,
 *   guardrail: object
 * }>}
 */
async function dispatch(signal) {
  // 1. Detect language and run bilingual NLP
  const targetLang = signal.language === 'ar' ? 'en' : 'ar';
  const nlp = await pipeline.processText(signal.raw_text, targetLang);

  const detectedLanguage = nlp.detectedLang || signal.language || 'en';

  // 2. Score confidence
  const confidence = scoreConfidence({
    entities: nlp.entities,
    themes: nlp.themes,
    sources: signal.source ? [signal.source] : [],
    raw_text: signal.raw_text,
    translation: nlp.translation,
  });

  // 3. Apply guardrails
  const guardrail = applyGuardrails({
    text: nlp.translation || signal.raw_text,
    confidence,
  });

  // 4. Persist to signal store
  const signal_id = signalStore.insertSignal({
    source:           signal.source,
    raw_text:         signal.raw_text,
    language:         detectedLanguage,
    credibility_score: signal.credibility_score ?? confidence,
    capability_tag:   signal.capability_tag || 'general',
  });

  // 5. Route to capability agents via message bus
  router.publish(signal.capability_tag || 'general', {
    type: 'SIGNAL_PROCESSED',
    from: 'orchestrator',
    payload: { signal_id, nlp, confidence, guardrail },
  });

  return { signal_id, nlp, confidence, guardrail };
}

/**
 * Graceful shutdown — closes database connections.
 */
function shutdown() {
  console.log('[MINERVA] Shutting down orchestrator...');
  signalStore.close();
  memory.close();
  console.log('[MINERVA] Shutdown complete.');
}

module.exports = { init, dispatch, shutdown };
