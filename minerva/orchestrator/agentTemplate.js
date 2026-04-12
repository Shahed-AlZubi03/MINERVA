'use strict';

require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

const { processText }     = require('../foundation/bilingualPipeline');
const { applyGuardrails } = require('../foundation/guardrails');
const { scoreConfidence } = require('../foundation/confidenceScorer');
const reviewQueue         = require('./humanReviewQueue');

/**
 * agentTemplate.js
 * Factory function that constructs a 4-agent Paperclip-style pipeline:
 *
 *   Intake → Processing → Synthesis → Delivery
 *
 * Each stage calls claude-sonnet-4-20250514 with a domain-specific system
 * prompt and passes its structured JSON output to the next stage.
 *
 * Usage:
 *   const runPipeline = buildCapabilityAgent(config);
 *   const result = await runPipeline(inputData);
 */

const MODEL    = 'claude-sonnet-4-20250514';
const API_URL  = 'https://api.anthropic.com/v1/messages';  // documented base URL

// ---------------------------------------------------------------------------
// Shared Anthropic client (lazy-initialised)
// ---------------------------------------------------------------------------

let _client = null;

function _getClient() {
  if (!_client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not set in the environment.');
    }
    // The SDK resolves to API_URL internally; we reference the constant for
    // documentation purposes and to make it easy to proxy in tests.
    _client = new Anthropic({ apiKey, baseURL: API_URL.replace('/v1/messages', '') });
  }
  return _client;
}

// ---------------------------------------------------------------------------
// Low-level agent call
// ---------------------------------------------------------------------------

/**
 * Calls the Anthropic API for a single pipeline stage.
 *
 * @param {{
 *   agentName: string,
 *   systemPrompt: string,
 *   userContent: string,
 *   maxTokens?: number
 * }} opts
 * @returns {Promise<string>}  Raw text from the model
 */
async function _callAgent({ agentName, systemPrompt, userContent, maxTokens = 2048 }) {
  const client = _getClient();

  const response = await client.messages.create({
    model:      MODEL,
    max_tokens: maxTokens,
    system:     systemPrompt,
    messages: [{ role: 'user', content: userContent }],
  });

  const raw = response.content[0].text.trim();

  // Strip optional markdown code fences
  return raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

/**
 * Parses a JSON string from a model response, raising a descriptive error on
 * failure so the stage name appears in the stack trace.
 *
 * @param {string} raw
 * @param {string} stageName
 * @returns {any}
 */
function _parseJSON(raw, stageName) {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`[${stageName}] Failed to parse model JSON.\nRaw output:\n${raw}`);
  }
}

// ---------------------------------------------------------------------------
// Stage system-prompt wrappers
// ---------------------------------------------------------------------------

/**
 * Prepends a shared structural instruction to each stage's custom prompt,
 * ensuring the model always returns valid JSON.
 */
function _wrapSystemPrompt(domainPrompt, stageHint) {
  return (
    `${domainPrompt}\n\n` +
    `--- STRUCTURAL REQUIREMENT ---\n` +
    `You are the ${stageHint} stage of a government intelligence pipeline. ` +
    `Always respond with a single, valid JSON object. ` +
    `Do not include markdown fences, prose, or extra keys outside the JSON.`
  );
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * @typedef {{
 *   name: string,
 *   intakeSystemPrompt: string,
 *   processingSystemPrompt: string,
 *   synthesisSystemPrompt: string,
 *   outputSchema: object,
 *   sensitivityKeywords: string[],
 *   minConfidence: number
 * }} AgentConfig
 */

/**
 * Builds a capability pipeline from the supplied config.
 *
 * @param {AgentConfig} config
 * @returns {(inputData: any) => Promise<{
 *   en: string,
 *   ar: string,
 *   confidence: number,
 *   flagged: boolean,
 *   outputs: object
 * } | null>}
 */
function buildCapabilityAgent(config) {
  // Validate required config keys
  const required = [
    'name', 'intakeSystemPrompt', 'processingSystemPrompt',
    'synthesisSystemPrompt', 'outputSchema', 'sensitivityKeywords', 'minConfidence',
  ];
  for (const key of required) {
    if (!(key in config)) {
      throw new Error(`buildCapabilityAgent: missing required config key "${key}"`);
    }
  }
  if (typeof config.minConfidence !== 'number' || config.minConfidence < 0 || config.minConfidence > 1) {
    throw new Error('buildCapabilityAgent: minConfidence must be a number in [0, 1]');
  }

  // Pre-compile sensitivity keyword check (lower-case for case-insensitive matching)
  const sensitivitySet = config.sensitivityKeywords.map((kw) => kw.toLowerCase());

  /**
   * Checks whether any sensitivity keyword appears in a text blob.
   * @param {string} text
   * @returns {string|null}  The matched keyword, or null if clean
   */
  function _checkSensitivity(text) {
    const lower = text.toLowerCase();
    return sensitivitySet.find((kw) => lower.includes(kw)) ?? null;
  }

  // -------------------------------------------------------------------------
  // The pipeline function returned to callers
  // -------------------------------------------------------------------------

  /**
   * Runs the 4-stage pipeline against the provided input.
   *
   * @param {any} inputData - Domain-specific input (object, string, etc.)
   * @returns {Promise<object|null>}
   */
  return async function runPipeline(inputData) {

    // ---- Stage 1: Intake --------------------------------------------------
    const intakeRaw = await _callAgent({
      agentName:    `${config.name}:Intake`,
      systemPrompt: _wrapSystemPrompt(config.intakeSystemPrompt, 'Intake'),
      userContent:  `Input data:\n${JSON.stringify(inputData, null, 2)}`,
    });
    const intakeOutput = _parseJSON(intakeRaw, `${config.name}:Intake`);

    // ---- Stage 2: Processing ----------------------------------------------
    const processingRaw = await _callAgent({
      agentName:    `${config.name}:Processing`,
      systemPrompt: _wrapSystemPrompt(config.processingSystemPrompt, 'Processing'),
      userContent:  `Intake output:\n${JSON.stringify(intakeOutput, null, 2)}`,
    });
    const processingOutput = _parseJSON(processingRaw, `${config.name}:Processing`);

    // ---- Stage 3: Synthesis -----------------------------------------------
    const synthesisSystemPrompt =
      `${config.synthesisSystemPrompt}\n\n` +
      `Output schema to conform to:\n${JSON.stringify(config.outputSchema, null, 2)}`;

    const synthesisRaw = await _callAgent({
      agentName:    `${config.name}:Synthesis`,
      systemPrompt: _wrapSystemPrompt(synthesisSystemPrompt, 'Synthesis'),
      userContent:  `Processing output:\n${JSON.stringify(processingOutput, null, 2)}`,
    });
    const synthesisOutput = _parseJSON(synthesisRaw, `${config.name}:Synthesis`);

    // ---- Stage 4: Delivery ------------------------------------------------

    // 4a. Produce bilingual versions via shared pipeline
    const synthesisText =
      typeof synthesisOutput.summary === 'string'
        ? synthesisOutput.summary
        : JSON.stringify(synthesisOutput);

    const [nlpEn, nlpAr] = await Promise.all([
      processText(synthesisText, 'en'),
      processText(synthesisText, 'ar'),
    ]);

    const enText = nlpEn.translation || synthesisText;
    const arText = nlpAr.translation || synthesisText;

    // 4b. Score confidence across both outputs
    const confidence = scoreConfidence({
      entities:   [...(nlpEn.entities || []), ...(nlpAr.entities || [])],
      themes:     [...(nlpEn.themes   || []), ...(nlpAr.themes   || [])],
      raw_text:   synthesisText,
      translation: enText,
      sources:    inputData.sources || [],
    });

    // 4c. Confidence gate
    if (confidence < config.minConfidence) {
      console.warn(
        `[${config.name}] Pipeline output blocked: confidence ${confidence.toFixed(4)} < ` +
        `minConfidence ${config.minConfidence}`
      );
      return null;
    }

    // 4d. Sensitivity keyword check (runs before guardrails for fast-path)
    const capabilityKeywordHit = _checkSensitivity(enText + ' ' + arText);

    // 4e. Guardrails (privacy + political keywords + confidence re-check)
    const guardrailResult = applyGuardrails({ text: enText, confidence });

    const isFlagged =
      !guardrailResult.safe ||
      guardrailResult.flagged ||
      capabilityKeywordHit !== null;

    const flagReason = isFlagged
      ? (guardrailResult.reason ||
          (capabilityKeywordHit ? `Capability sensitivity keyword: "${capabilityKeywordHit}"` : 'Flagged by guardrails'))
      : '';

    // 4f. Route flagged items to human review queue instead of returning
    if (isFlagged) {
      const reviewQueueId = reviewQueue.push({
        reason:          flagReason,
        capabilityName:  config.name,
        inputData,
        pipelineOutputs: {
          intake:     intakeOutput,
          processing: processingOutput,
          synthesis:  synthesisOutput,
          delivery:   { en: enText, ar: arText, confidence },
        },
      });

      return {
        en:             '',
        ar:             '',
        confidence,
        flagged:        true,
        reviewQueueId,
        outputs:        synthesisOutput,
      };
    }

    // 4g. Return clean result
    return {
      en:         guardrailResult.sanitized || enText,
      ar:         arText,
      confidence,
      flagged:    false,
      outputs:    synthesisOutput,
    };
  };
}

module.exports = { buildCapabilityAgent };
