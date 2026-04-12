'use strict';

/**
 * paperclip-integration/server.js
 *
 * Express HTTP server that exposes each MINERVA capability as a
 * Paperclip-compatible agent endpoint.
 *
 * Paperclip agent contract
 * ────────────────────────
 * Request  POST /agents/<name>
 *   { task: string, goal: string, context: object, heartbeat: bool }
 *
 * Response (heartbeat)
 *   { status: 'active', lastRun: string|null, queueDepth: number }
 *
 * Response (normal task)
 *   { result: object, confidence: number, flagged: bool, en: string, ar: string }
 *
 * Error (any)
 *   { error: string, retryable: bool }
 *
 * Start with:  node paperclip-integration/server.js
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const express = require('express');

// ── Capability imports ───────────────────────────────────────────────────────
const { processSignalBatch, getLatestBrief }         = require('../capabilities/s1-citizen-voice/index');
const { analyzeFriction, getLatestFrictionReport }   = require('../capabilities/s2-service-friction/index');
const { scoreEntity, getReadinessReport }            = require('../capabilities/s3-readiness/index');
const { evaluatePolicy, shadowMinister }             = require('../capabilities/s4-policy/index');
const { getCoordinationStatus,
        getLatestCoordinationReport }                = require('../capabilities/s5-coordination/index');
const { generateMorningBrief }                       = require('../capabilities/s6-radar/index');
const { getDailyPackage, createTask, getOpenTasks }  = require('../capabilities/s7-cos/index');
const reviewQueue                                    = require('../orchestrator/humanReviewQueue');
const memory                                         = require('../orchestrator/memoryManager');
const { startScheduler }                             = require('./scheduler');

// ── Constants ────────────────────────────────────────────────────────────────
const PORT       = 3200;
const BOOT_TIME  = Date.now();

// Per-agent last-run timestamp registry (in-memory)
const lastRun = {
  cos:          null,
  radar:        null,
  citizen:      null,
  friction:     null,
  readiness:    null,
  policy:       null,
  coordination: null,
};

// ── App setup ────────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: '1mb' }));

// Disable x-powered-by header (minor hardening)
app.disable('x-powered-by');

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Records a successful run timestamp for an agent. */
function markRun(agentKey) {
  lastRun[agentKey] = new Date().toISOString();
}

/**
 * Formats a completed pipeline result into the Paperclip response shape.
 * @param {object|null} result  — capability pipeline output
 * @returns {object}
 */
function formatResult(result) {
  if (!result) {
    return { result: null, confidence: 0, flagged: false, en: '', ar: '' };
  }
  return {
    result:     result.outputs ?? result,
    confidence: result.confidence ?? 0,
    flagged:    result.flagged    ?? false,
    en:         result.en         ?? '',
    ar:         result.ar         ?? '',
    ...(result.reviewQueueId ? { reviewQueueId: result.reviewQueueId } : {}),
  };
}

/**
 * Wraps an async agent handler; catches any error and returns the error shape.
 * Marks the agent's last-run time on success.
 *
 * @param {string}   agentKey  - key in `lastRun` map
 * @param {Function} fn        - async () => result
 * @param {object}   res       - Express response object
 */
async function runAgent(agentKey, fn, res) {
  try {
    const result = await fn();
    markRun(agentKey);
    res.json(formatResult(result));
  } catch (err) {
    console.error(`[MINERVA:${agentKey}]`, err.message);
    // Classify retryable errors (transient API failures vs logic errors)
    const retryable = /timeout|ECONNRESET|network|rate.?limit|503|529/i.test(err.message);
    res.status(500).json({ error: err.message, retryable });
  }
}

/**
 * Returns the heartbeat response for an agent.
 * @param {string} agentKey
 * @returns {object}
 */
function heartbeatResponse(agentKey) {
  return {
    status:     'active',
    lastRun:    lastRun[agentKey] ?? memory.recall(`agent:lastRun:${agentKey}`) ?? null,
    queueDepth: reviewQueue.size(),
  };
}

/**
 * Validates the incoming Paperclip payload and responds 400 if malformed.
 * Returns `true` if valid, `false` if a 400 has already been sent.
 *
 * @param {object} body  - req.body
 * @param {object} res   - Express response
 * @returns {boolean}
 */
function validatePayload(body, res) {
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Request body must be a JSON object.', retryable: false });
    return false;
  }
  return true;
}

// ── Routes ───────────────────────────────────────────────────────────────────

// GET /health
app.get('/health', (_req, res) => {
  res.json({
    status:  'ok',
    agents:  7,
    uptime:  Math.floor((Date.now() - BOOT_TIME) / 1000),
  });
});

// ── POST /agents/cos ─────────────────────────────────────────────────────────
// Handles: getDailyPackage() or createTask(taskData)
// task routing: if context.taskData present → createTask; else → getDailyPackage
app.post('/agents/cos', async (req, res) => {
  if (!validatePayload(req.body, res)) return;
  const { heartbeat, task, context = {} } = req.body;

  if (heartbeat) {
    return res.json({
      ...heartbeatResponse('cos'),
      openTasks: getOpenTasks().open.length,
    });
  }

  if (context.taskData) {
    // createTask — synchronous, no API
    try {
      const created = createTask({
        title:            context.taskData.title || task || 'Untitled task',
        type:             context.taskData.type,
        priority:         context.taskData.priority,
        ownerEntity:      context.taskData.ownerEntity,
        dueDate:          context.taskData.dueDate,
        sourceCapability: 'paperclip',
        context:          context.taskData.context || context.goal || '',
      });
      markRun('cos');
      return res.json(formatResult({ outputs: created, confidence: 1, flagged: false, en: `Task created: ${created.title}`, ar: '' }));
    } catch (err) {
      return res.status(400).json({ error: err.message, retryable: false });
    }
  }

  await runAgent('cos', () => getDailyPackage(), res);
});

// ── POST /agents/radar ───────────────────────────────────────────────────────
app.post('/agents/radar', async (req, res) => {
  if (!validatePayload(req.body, res)) return;
  const { heartbeat } = req.body;

  if (heartbeat) return res.json(heartbeatResponse('radar'));

  await runAgent('radar', () => generateMorningBrief(), res);
});

// ── POST /agents/citizen ─────────────────────────────────────────────────────
// Accepts: context.signals (array) or wraps task string as a single signal
app.post('/agents/citizen', async (req, res) => {
  if (!validatePayload(req.body, res)) return;
  const { heartbeat, task, context = {} } = req.body;

  if (heartbeat) {
    return res.json({
      ...heartbeatResponse('citizen'),
      recentBrief: memory.recall('s1:lastBrief') ?? null,
    });
  }

  let signals = context.signals;
  if (!Array.isArray(signals) || signals.length === 0) {
    // Wrap the plain task string as a single signal
    if (!task) {
      return res.status(400).json({ error: 'Provide context.signals array or a task string.', retryable: false });
    }
    // Detect language: Arabic Unicode block
    const lang = /[\u0600-\u06FF]/.test(task) ? 'ar' : 'en';
    signals = [{ text: task, language: lang, source: 'paperclip' }];
  }

  await runAgent('citizen', () => processSignalBatch(signals), res);
});

// ── POST /agents/friction ────────────────────────────────────────────────────
// Accepts: context.s1Result for fresh analysis, else returns cached report
app.post('/agents/friction', async (req, res) => {
  if (!validatePayload(req.body, res)) return;
  const { heartbeat, context = {} } = req.body;

  if (heartbeat) return res.json(heartbeatResponse('friction'));

  if (context.s1Result) {
    await runAgent('friction', () => analyzeFriction(context.s1Result), res);
  } else {
    await runAgent('friction', () => getLatestFrictionReport(), res);
  }
});

// ── POST /agents/readiness ───────────────────────────────────────────────────
// Accepts: context.entityId + context.entityContext for single-entity scoring,
//          else returns the full readiness report
app.post('/agents/readiness', async (req, res) => {
  if (!validatePayload(req.body, res)) return;
  const { heartbeat, context = {} } = req.body;

  if (heartbeat) return res.json(heartbeatResponse('readiness'));

  if (context.entityId) {
    await runAgent('readiness', () => scoreEntity(context.entityId, context.entityContext || ''), res);
  } else {
    await runAgent('readiness', () => getReadinessReport(), res);
  }
});

// ── POST /agents/policy ──────────────────────────────────────────────────────
// Accepts: context.mode = 'shadow' → shadowMinister(); else → evaluatePolicy()
app.post('/agents/policy', async (req, res) => {
  if (!validatePayload(req.body, res)) return;
  const { heartbeat, task, goal, context = {} } = req.body;

  if (heartbeat) return res.json(heartbeatResponse('policy'));

  const policyInput = task || goal || '';
  if (!policyInput) {
    return res.status(400).json({ error: 'Provide task or goal with policy text.', retryable: false });
  }

  if (context.mode === 'shadow') {
    await runAgent('policy', () => shadowMinister(policyInput, context.policyContext ?? null), res);
  } else {
    await runAgent('policy', () => evaluatePolicy(policyInput, {
      frictionData:  context.frictionData  ?? null,
      readinessData: context.readinessData ?? null,
    }), res);
  }
});

// ── POST /agents/coordination ────────────────────────────────────────────────
// Accepts: context.initiatives array for fresh analysis, else returns cached report
app.post('/agents/coordination', async (req, res) => {
  if (!validatePayload(req.body, res)) return;
  const { heartbeat, context = {} } = req.body;

  if (heartbeat) return res.json(heartbeatResponse('coordination'));

  if (Array.isArray(context.initiatives) && context.initiatives.length > 0) {
    await runAgent('coordination', () => getCoordinationStatus(context.initiatives), res);
  } else {
    await runAgent('coordination', () => getLatestCoordinationReport(), res);
  }
});

// ── 404 fallback ─────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Unknown endpoint. See GET /health for available agents.', retryable: false });
});

// ── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`[MINERVA] Paperclip agent server running on http://localhost:${PORT}`);
  console.log(`[MINERVA] Endpoints:`);
  const agents = ['cos', 'radar', 'citizen', 'friction', 'readiness', 'policy', 'coordination'];
  agents.forEach((a) => console.log(`  POST http://localhost:${PORT}/agents/${a}`));
  console.log(`   GET http://localhost:${PORT}/health`);
  startScheduler();
});
