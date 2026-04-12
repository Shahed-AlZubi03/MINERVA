'use strict';

/**
 * paperclip-integration/scheduler.js
 *
 * Time-based automation that syncs MINERVA capability outputs with
 * Paperclip's task and issue APIs.
 *
 * Schedules:
 *   1 — Morning brief      07:00 Amman (04:00 UTC)  daily
 *   2 — Citizen sweep      every 6 hours
 *   3 — Genome refresh     every 24 hours
 *   4 — Blocker sweep      every 12 hours
 *
 * Exports: startScheduler(), stopScheduler()
 */

const cron  = require('node-cron');
const https = require('https');
const http  = require('http');

const { generateMorningBrief }         = require('../capabilities/s6-radar/index');
const { getLatestBrief }               = require('../capabilities/s1-citizen-voice/index');
const { scoreAllEntities, getAll: _getAllEntities } = (() => {
  // scoreAllEntities is in s3; mirror getAll from entityRegistry for readiness check
  const s3  = require('../capabilities/s3-readiness/index');
  const reg = require('../foundation/entityRegistry');
  return { scoreAllEntities: s3.scoreAllEntities, getAll: reg.getAll };
})();
const { getLatestCoordinationReport }  = require('../capabilities/s5-coordination/index');

// ── Configuration ─────────────────────────────────────────────────────────────

const PAPERCLIP_URL = (process.env.PAPERCLIP_URL || 'http://localhost:3100').replace(/\/$/, '');
const PAPERCLIP_KEY = process.env.PAPERCLIP_API_KEY || '';

// Minimum trust-pulse drop (percentage points) that triggers a Paperclip issue
const TRUST_DROP_THRESHOLD = 10;

// Readiness score below this → flag the entity
const READINESS_FLOOR = 40;

// Blocker age (days) at or above which an issue is raised
const BLOCKER_STALE_DAYS = 5;

// ── Audit log ─────────────────────────────────────────────────────────────────

/**
 * Writes a one-line timestamped entry to stdout for the audit trail.
 * @param {string} schedule - human label for the schedule
 * @param {string} msg
 */
function audit(schedule, msg) {
  console.log(`[SCHEDULER:${schedule}] ${new Date().toISOString()} — ${msg}`);
}

// ── Paperclip API client ───────────────────────────────────────────────────────

/**
 * Posts a JSON payload to a Paperclip REST endpoint.
 * Returns the parsed response body or null on error.
 *
 * @param {string} path      - e.g. '/api/tasks'
 * @param {object} payload
 * @returns {Promise<object|null>}
 */
function paperclipPost(path, payload) {
  return new Promise((resolve) => {
    const body    = JSON.stringify(payload);
    const urlBase = PAPERCLIP_URL;
    const isHttps = urlBase.startsWith('https://');
    const lib     = isHttps ? https : http;

    // Parse host / port from the configured URL
    const url   = new URL(urlBase + path);
    const opts  = {
      method:   'POST',
      hostname: url.hostname,
      port:     url.port || (isHttps ? 443 : 80),
      path:     url.pathname + url.search,
      headers: {
        'Content-Type':   'application/json',
        'Content-Length': Buffer.byteLength(body),
        ...(PAPERCLIP_KEY ? { Authorization: `Bearer ${PAPERCLIP_KEY}` } : {}),
      },
    };

    const req = lib.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on('error', (err) => {
      console.warn(`[SCHEDULER] Paperclip API unreachable (${path}): ${err.message}`);
      resolve(null);
    });

    req.setTimeout(10_000, () => {
      console.warn(`[SCHEDULER] Paperclip API timeout (${path})`);
      req.destroy();
      resolve(null);
    });

    req.write(body);
    req.end();
  });
}

// ── State tracking ────────────────────────────────────────────────────────────

// Stores the last-known trust pulse so the citizen sweep can detect drops
let _lastTrustPulse = null;

// ── Schedule handlers ─────────────────────────────────────────────────────────

/**
 * SCHEDULE 1 — Morning brief (07:00 Amman = 04:00 UTC daily).
 *
 * Calls S6 generateMorningBrief() and posts the result to Paperclip as a
 * high-priority task assigned to "Chief of Staff".
 */
async function runMorningBrief() {
  audit('MORNING-BRIEF', 'Starting...');
  try {
    const result = await generateMorningBrief();

    if (!result) {
      audit('MORNING-BRIEF', 'No result returned — skipping Paperclip post.');
      return;
    }
    if (result.flagged) {
      audit('MORNING-BRIEF', `Flagged (reviewQueueId=${result.reviewQueueId}) — not posted to Paperclip.`);
      return;
    }

    const dateLabel = new Date().toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Amman',
    });

    const taskPayload = {
      title:     `Morning Brief — ${dateLabel}`,
      assignee:  'Chief of Staff',
      priority:  'high',
      content:   result.outputs?.briefEn || result.en || '',
      contentAr: result.outputs?.briefAr || result.ar || '',
      metadata: {
        confidence:    result.confidence,
        generatedAt:   new Date().toISOString(),
        sourceAgent:   'Executive Radar',
      },
    };

    const response = await paperclipPost('/api/tasks', taskPayload);
    if (response) {
      audit('MORNING-BRIEF', `Paperclip task created (HTTP ${response.status}): "${taskPayload.title}"`);
    }
  } catch (err) {
    audit('MORNING-BRIEF', `Error: ${err.message}`);
  }
}

/**
 * SCHEDULE 2 — Citizen signal sweep (every 6 hours).
 *
 * Calls S1 getLatestBrief(). If the trust pulse has dropped ≥10 points since
 * the last reading, creates a Paperclip issue flagging it.
 */
async function runCitizenSweep() {
  audit('CITIZEN-SWEEP', 'Starting...');
  try {
    const result = await getLatestBrief();

    if (!result || result.flagged) {
      audit('CITIZEN-SWEEP', 'No usable S1 brief — skipping.');
      return;
    }

    // Extract numeric trust pulse (may be a formatted string like "62/100" or a float)
    const rawPulse = result.outputs?.trustPulse ?? result.confidence * 100;
    const pulse    = parseFloat(String(rawPulse).replace(/[^0-9.]/g, '')) || null;

    audit('CITIZEN-SWEEP', `Trust pulse: ${pulse ?? 'unavailable'} (prev: ${_lastTrustPulse ?? 'none'})`);

    if (pulse !== null && _lastTrustPulse !== null) {
      const drop = _lastTrustPulse - pulse;
      if (drop >= TRUST_DROP_THRESHOLD) {
        const issuePayload = {
          title:    `Citizen trust drop detected (−${drop.toFixed(1)} points)`,
          severity: 'high',
          agent:    'Citizen Voice',
          context: {
            previousPulse: _lastTrustPulse,
            currentPulse:  pulse,
            drop:          drop.toFixed(1),
            briefEn:       result.en || '',
            briefAr:       result.ar || '',
            detectedAt:    new Date().toISOString(),
          },
        };

        const response = await paperclipPost('/api/issues', issuePayload);
        if (response) {
          audit('CITIZEN-SWEEP', `Issue created (HTTP ${response.status}): "${issuePayload.title}"`);
        }
      }
    }

    // Update state for next run
    if (pulse !== null) _lastTrustPulse = pulse;

  } catch (err) {
    audit('CITIZEN-SWEEP', `Error: ${err.message}`);
  }
}

/**
 * SCHEDULE 3 — Reform Genome refresh (every 24 hours).
 *
 * Calls S3 scoreAllEntities(). For any entity whose overallReadiness drops
 * below 40, creates a Paperclip issue.
 */
async function runGenomeRefresh() {
  audit('GENOME-REFRESH', 'Starting...');
  try {
    const result = await scoreAllEntities();

    if (!result || result.flagged) {
      audit('GENOME-REFRESH', 'No usable result — skipping.');
      return;
    }

    // The heatmap is an array of { entityId, nameEn, overallReadiness, ... }
    const heatmap = result.outputs?.heatmap || [];
    const atRisk  = heatmap.filter(
      (e) => typeof e.overallReadiness === 'number' && e.overallReadiness < READINESS_FLOOR
    );

    audit('GENOME-REFRESH', `Scored ${heatmap.length} entities. At-risk (< ${READINESS_FLOOR}): ${atRisk.length}`);

    for (const entity of atRisk) {
      const issuePayload = {
        title:    `Low reform readiness: ${entity.nameEn || entity.entityId} (${entity.overallReadiness?.toFixed(1)}/100)`,
        severity: entity.overallReadiness < 25 ? 'critical' : 'high',
        agent:    'Readiness Analyzer',
        context: {
          entityId:         entity.entityId || entity.id,
          entityName:       entity.nameEn   || entity.entityNameEn,
          overallReadiness: entity.overallReadiness,
          reformGenome:     entity.reformGenome || entity.currentGenome || null,
          detectedAt:       new Date().toISOString(),
        },
      };

      const response = await paperclipPost('/api/issues', issuePayload);
      if (response) {
        audit('GENOME-REFRESH', `Issue created (HTTP ${response.status}): "${issuePayload.title}"`);
      }
    }
  } catch (err) {
    audit('GENOME-REFRESH', `Error: ${err.message}`);
  }
}

/**
 * SCHEDULE 4 — Coordination blocker sweep (every 12 hours).
 *
 * Calls S5 getLatestCoordinationReport(). Any blocker stalled ≥5 days
 * generates a Paperclip issue assigned to "Chief of Staff".
 */
async function runBlockerSweep() {
  audit('BLOCKER-SWEEP', 'Starting...');
  try {
    const result = await getLatestCoordinationReport();

    if (!result || result.flagged) {
      audit('BLOCKER-SWEEP', 'No usable coordination report — skipping.');
      return;
    }

    // Outputs may carry a blockers array: [{ title, ownerEntity, staleDays, ... }]
    const blockers = result.outputs?.blockers || result.outputs?.stalledItems || [];
    const stale    = blockers.filter((b) => {
      const days = typeof b.staleDays === 'number'
        ? b.staleDays
        : typeof b.daysSinceUpdate === 'number'
          ? b.daysSinceUpdate
          : 0;
      return days >= BLOCKER_STALE_DAYS;
    });

    audit('BLOCKER-SWEEP', `Found ${blockers.length} blocker(s), ${stale.length} stalled ≥${BLOCKER_STALE_DAYS} days.`);

    for (const blocker of stale) {
      const days  = blocker.staleDays ?? blocker.daysSinceUpdate ?? BLOCKER_STALE_DAYS;
      const label = blocker.title || blocker.initiative || 'Unknown initiative';

      const issuePayload = {
        title:    `Coordination blocker stalled ${days} days: ${label}`,
        severity: days >= 14 ? 'critical' : 'high',
        agent:    'Coordination Engine',
        assignee: 'Chief of Staff',
        context: {
          initiative:  label,
          ownerEntity: blocker.ownerEntity   || null,
          staleDays:   days,
          blockerNote: blocker.blockerNote    || blocker.description || '',
          detectedAt:  new Date().toISOString(),
        },
      };

      const response = await paperclipPost('/api/issues', issuePayload);
      if (response) {
        audit('BLOCKER-SWEEP', `Issue created (HTTP ${response.status}): "${issuePayload.title}"`);
      }
    }
  } catch (err) {
    audit('BLOCKER-SWEEP', `Error: ${err.message}`);
  }
}

// ── Scheduler lifecycle ───────────────────────────────────────────────────────

/** Active cron task handles — populated by startScheduler(). */
const _tasks = [];

/**
 * Starts all four scheduled jobs.
 * Safe to call multiple times — will not start duplicate jobs if already running.
 */
function startScheduler() {
  if (_tasks.length > 0) {
    console.log('[SCHEDULER] Already running — ignoring duplicate startScheduler() call.');
    return;
  }

  // Schedule 1: 07:00 Amman = 04:00 UTC (node-cron runs in server local time;
  // we specify UTC by using the timezone option)
  _tasks.push(
    cron.schedule('0 4 * * *', runMorningBrief, {
      timezone: 'UTC',
      name:     'morning-brief',
    })
  );
  audit('INIT', 'Morning brief scheduled — 04:00 UTC (07:00 Amman) daily');

  // Schedule 2: every 6 hours
  _tasks.push(
    cron.schedule('0 */6 * * *', runCitizenSweep, {
      timezone: 'UTC',
      name:     'citizen-sweep',
    })
  );
  audit('INIT', 'Citizen signal sweep scheduled — every 6 hours');

  // Schedule 3: every 24 hours at 03:00 UTC (before morning brief)
  _tasks.push(
    cron.schedule('0 3 * * *', runGenomeRefresh, {
      timezone: 'UTC',
      name:     'genome-refresh',
    })
  );
  audit('INIT', 'Reform Genome refresh scheduled — 03:00 UTC daily');

  // Schedule 4: every 12 hours
  _tasks.push(
    cron.schedule('0 */12 * * *', runBlockerSweep, {
      timezone: 'UTC',
      name:     'blocker-sweep',
    })
  );
  audit('INIT', 'Coordination blocker sweep scheduled — every 12 hours');

  console.log(`[SCHEDULER] ${_tasks.length} jobs active. Paperclip target: ${PAPERCLIP_URL}`);
}

/**
 * Stops and destroys all active cron jobs.
 */
function stopScheduler() {
  _tasks.forEach((t) => t.stop());
  _tasks.length = 0;
  audit('SHUTDOWN', 'All scheduled jobs stopped.');
}

module.exports = {
  startScheduler,
  stopScheduler,
  // Exported for direct invocation in tests / manual trigger
  runMorningBrief,
  runCitizenSweep,
  runGenomeRefresh,
  runBlockerSweep,
};
