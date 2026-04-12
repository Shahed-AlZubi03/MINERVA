'use strict';

require('dotenv').config();
const EventEmitter = require('events');

/**
 * orchestrator/index.js
 * MINERVA — singleton orchestrator class.
 *
 * Wires all 7 capability modules via an EventEmitter message bus.
 * Capabilities NEVER call each other directly; all cross-capability
 * communication flows through events emitted on the MINERVA instance.
 */

// Foundation layer
const signalStore   = require('../foundation/signalStore');
const memory        = require('./memoryManager');
const reviewQueue   = require('./humanReviewQueue');
const { getAll: getAllEntities } = require('../foundation/entityRegistry');

// Capabilities
const s1   = require('../capabilities/s1-citizen-voice/index');
const s2   = require('../capabilities/s2-service-friction/index');
const s3   = require('../capabilities/s3-readiness/index');
const s4   = require('../capabilities/s4-policy/index');
const s5c  = require('../capabilities/s5-coordination/index');   // production S5
const s5   = require('../capabilities/s5-reform/index');          // reform stub (kept for signal routing)
const s6r  = require('../capabilities/s6-radar/index');           // AI-driven executive radar
const s6   = require('../capabilities/s6-morning-brief/index');   // fallback brief renderer
const s7   = require('../capabilities/s7-cos/index');

// ---------------------------------------------------------------------------
// Routing table: signal.type → handler
// ---------------------------------------------------------------------------
const SIGNAL_TYPE_MAP = {
  'citizen-feedback': 'citizen-feedback',
  'reform-initiative': 'reform-initiative',
  'policy-query': 'policy-query',
  'manual-task': 'manual-task',
};

// ---------------------------------------------------------------------------
// MINERVA class
// ---------------------------------------------------------------------------

class MINERVA extends EventEmitter {
  constructor() {
    super();
    // Raise EventEmitter limit — we wire many bus listeners per instance
    this.setMaxListeners(50);

    this._lastBriefTimestamp = null;
    this._openTaskIds        = new Set();

    // Stale-context flags for context-sensitive capabilities
    this._contextStale = { s4: true, s5: true, s6: true };

    // Handle for the daily brief scheduler so we can clear it on shutdown
    this._scheduleTimer = null;

    this._setupBus();
    this._scheduleMorningBrief();
  }

  // -------------------------------------------------------------------------
  // Message bus wiring
  // -------------------------------------------------------------------------

  _setupBus() {
    // Rule 1: When S1 completes → auto-trigger S2 analysis
    this.on('citizen-voice:complete', async (s1Output) => {
      if (!s1Output || s1Output.flagged) return;
      try {
        const s2Result = await s2.analyzeFriction(s1Output);
        if (s2Result && !s2Result.flagged) {
          this.emit('service-friction:complete', s2Result);
        }
      } catch (err) {
        console.error('[MINERVA BUS] S2 auto-trigger failed:', err.message);
      }
    });

    // Rule 2: Reform Genome update → invalidate S4 and S5 cached context
    this.on('genome:updated', ({ entityId }) => {
      this._contextStale.s4 = true;
      this._contextStale.s5 = true;
      console.log(`[MINERVA BUS] genome:updated for ${entityId} — S4/S5 context invalidated`);
    });

    // Rule 3: Any S1–S5 completion marks S6 context stale
    for (const evt of [
      'citizen-voice:complete',
      'service-friction:complete',
      'readiness:complete',
      'policy:complete',
      'reform:complete',
      'coordination:complete',
    ]) {
      this.on(evt, () => {
        this._contextStale.s6 = true;
      });
    }
  }

  // -------------------------------------------------------------------------
  // Scheduled morning brief (07:00 Amman = 04:00 UTC)
  // -------------------------------------------------------------------------

  _scheduleMorningBrief() {
    const BRIEF_UTC_HOUR = 4;
    const BRIEF_UTC_MIN  = 0;

    const msUntilNext = () => {
      const now  = new Date();
      const next = new Date();
      next.setUTCHours(BRIEF_UTC_HOUR, BRIEF_UTC_MIN, 0, 0);
      if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
      return next - now;
    };

    const loop = () => {
      this._scheduleTimer = setTimeout(async () => {
        try {
          await this.morningBrief();
        } catch (err) {
          console.error('[MINERVA] Scheduled morning brief failed:', err.message);
        }
        loop();
      }, msUntilNext());
    };

    loop();
    const hrsUntil = (msUntilNext() / 3_600_000).toFixed(2);
    console.log(
      `[MINERVA] Morning brief scheduled — next run in ~${hrsUntil}h (07:00 Amman / 04:00 UTC)`
    );
  }

  // -------------------------------------------------------------------------
  // Flagged-output helper
  // -------------------------------------------------------------------------

  /**
   * Returns a pending-review envelope if a pipeline result is flagged,
   * otherwise returns null.
   *
   * @param {object|null} result
   * @returns {{ status: 'pending-review', queueId: string }|null}
   */
  _pendingReview(result) {
    if (result && result.flagged) {
      return {
        status:  'pending-review',
        queueId: result.reviewQueueId || 'unknown',
      };
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // boot()
  // -------------------------------------------------------------------------

  async boot() {
    console.log('[MINERVA] Booting system...');

    if (!process.env.ANTHROPIC_API_KEY) {
      console.warn('[MINERVA] WARNING: ANTHROPIC_API_KEY not set — API pipeline calls will fail');
    }

    // Signal store connectivity
    try {
      signalStore.queryRecent(1);
      console.log('[MINERVA] Signal store: OK');
    } catch (err) {
      throw new Error(`[MINERVA] Signal store connectivity failed: ${err.message}`);
    }

    // Memory store
    try {
      memory.remember('system:boot', new Date().toISOString());
      console.log('[MINERVA] Memory store: OK');
    } catch (err) {
      throw new Error(`[MINERVA] Memory store failed: ${err.message}`);
    }

    // Entity registry
    const entities = getAllEntities();
    console.log(`[MINERVA] Entity registry: ${entities.length} entities loaded`);

    // Capability export checks
    const checks = [
      ['S1',         () => typeof s1.processSignalBatch           === 'function'],
      ['S2',         () => typeof s2.analyzeFriction              === 'function'],
      ['S3',         () => typeof s3.scoreEntity                  === 'function'],
      ['S4',         () => typeof s4.shadowMinister               === 'function'],
      ['S5-reform',  () => typeof s5.processReformInitiative      === 'function'],
      ['S5-coord',   () => typeof s5c.getCoordinationStatus       === 'function'],
      ['S6-brief',   () => typeof s6.generateMorningBrief         === 'function'],
      ['S6-radar',   () => typeof s6r.generateMorningBrief        === 'function'],
      ['S7',         () => typeof s7.getDailyPackage              === 'function'],
    ];

    for (const [name, check] of checks) {
      if (!check()) throw new Error(`[MINERVA] Capability ${name} failed export check`);
      console.log(`[MINERVA] Capability ${name}: OK`);
    }

    // Restore last brief timestamp from persistent memory
    this._lastBriefTimestamp = memory.recall('brief:last') || null;

    console.log('[MINERVA ONLINE]');
    this.emit('system:boot', { timestamp: new Date().toISOString() });
  }

  // -------------------------------------------------------------------------
  // processIncoming(signal)
  // -------------------------------------------------------------------------

  /**
   * Routes an incoming signal to the correct capability and persists it.
   *
   * @param {{
   *   type: 'citizen-feedback'|'reform-initiative'|'policy-query'|'manual-task',
   *   raw_text: string,
   *   source?: string,
   *   credibility_score?: number
   * }} signal
   * @returns {Promise<object>}
   */
  async processIncoming(signal) {
    if (!signal || !signal.type) {
      throw new Error('processIncoming: signal must have a type field');
    }
    if (!signal.raw_text && !SIGNAL_TYPE_MAP[signal.type]) {
      throw new Error(`processIncoming: unknown signal type "${signal.type}"`);
    }

    const rawText = signal.raw_text || JSON.stringify(signal);

    // Persist every incoming signal before routing
    const signal_id = signalStore.insertSignal({
      source:            signal.source || 'incoming',
      raw_text:          rawText,
      language:          /[\u0600-\u06FF]/.test(rawText) ? 'ar' : 'en',
      credibility_score: signal.credibility_score || 0.5,
      capability_tag:    signal.type,
    });

    let result;

    switch (signal.type) {
      case 'citizen-feedback': {
        result = await s1.processSignalBatch([rawText]);
        const pr = this._pendingReview(result);
        if (pr) return pr;
        if (result) this.emit('citizen-voice:complete', result);
        break;
      }

      case 'reform-initiative': {
        result = await s5.processReformInitiative(signal);
        const pr = this._pendingReview(result);
        if (pr) return pr;
        if (result) this.emit('reform:complete', result);
        break;
      }

      case 'policy-query': {
        result = await s4.shadowMinister(rawText, null);
        const pr = this._pendingReview(result);
        if (pr) return pr;
        if (result) this.emit('policy:complete', result);
        break;
      }

      case 'manual-task': {
        result = s7.createTask({
          title:            signal.rawText || signal.title || 'Untitled task',
          type:             signal.taskType || 'follow-up',
          priority:         signal.priority  || 3,
          ownerEntity:      signal.ownerEntity || null,
          dueDate:          signal.dueDate    || null,
          sourceCapability: 'manual',
          context:          signal.context   || '',
        });
        if (result && result.taskId) this._openTaskIds.add(result.taskId);
        break;
      }

      default:
        result = { status: 'unrouted', type: signal.type, signal_id };
    }

    return { signal_id, result };
  }

  // -------------------------------------------------------------------------
  // morningBrief()
  // -------------------------------------------------------------------------

  /**
   * Collects context from S1-S3, generates the morning brief via S6,
   * then assembles the COS daily package via S7.
   *
   * @returns {Promise<{ brief: object, cosPackage: object }|{ status: 'pending-review', queueId: string }>}
   */
  async morningBrief() {
    console.log('[MINERVA] Generating morning brief...');

    // Primary path: S6 Radar (AI-driven, pulls all 5 systems internally)
    let brief = null;
    try {
      const radarResult = await s6r.generateMorningBrief();
      if (radarResult && !radarResult.flagged) {
        brief = radarResult;
        this.emit('radar:complete', radarResult);
      } else if (radarResult?.flagged) {
        const pr = this._pendingReview(radarResult);
        return pr;
      }
    } catch (err) {
      console.warn('[MINERVA] morningBrief: S6 Radar unavailable — falling back to brief renderer:', err.message);
    }

    // Fallback path: classic brief renderer (S1+S2+S3 only, no API call)
    if (!brief) {
      let citizenVoice = null, serviceFriction = null, readiness = null;
      try {
        citizenVoice = await s1.getLatestBrief();
        if (citizenVoice && !citizenVoice.flagged) this.emit('citizen-voice:complete', citizenVoice);
      } catch (err) { console.warn('[MINERVA] morningBrief fallback: S1 —', err.message); }

      try {
        if (citizenVoice && !citizenVoice.flagged) {
          serviceFriction = await s2.analyzeFriction(citizenVoice);
          if (serviceFriction && !serviceFriction.flagged) this.emit('service-friction:complete', serviceFriction);
        }
      } catch (err) { console.warn('[MINERVA] morningBrief fallback: S2 —', err.message); }

      try {
        readiness = await s3.getReadinessReport();
        if (readiness && !readiness.flagged) this.emit('readiness:complete', readiness);
      } catch (err) { console.warn('[MINERVA] morningBrief fallback: S3 —', err.message); }

      brief = s6.generateMorningBrief({ citizenVoice, serviceFriction, readiness });
    }

    // Coordination pulse — runs independently, emits its own event
    try {
      const coordination = await s5c.getLatestCoordinationReport();
      if (coordination && !coordination.flagged) this.emit('coordination:complete', coordination);
    } catch (err) { console.warn('[MINERVA] morningBrief: S5 Coordination —', err.message); }

    // Assemble COS package via S7
    const cosPackage = await s7.getDailyPackage();

    // Record timestamp in memory
    const timestamp = new Date().toISOString();
    this._lastBriefTimestamp = timestamp;
    memory.remember('brief:last', timestamp);
    this._contextStale.s6 = false;

    this.emit('morning-brief:complete', { brief, cosPackage });
    return { brief, cosPackage };
  }

  // -------------------------------------------------------------------------
  // shadowMinister(decision)
  // -------------------------------------------------------------------------

  /**
   * Runs the S4 Policy Advisor with full context auto-fetched from S2 and S3.
   *
   * @param {string} decision
   * @returns {Promise<object>}
   */
  async shadowMinister(decision) {
    if (!decision || typeof decision !== 'string') {
      throw new Error('shadowMinister: decision must be a non-empty string');
    }

    let frictionContext = null, readinessContext = null;

    try {
      const r = await s2.getLatestFrictionReport();
      if (r && !r.flagged) frictionContext = r;
    } catch (err) {
      console.warn('[MINERVA] shadowMinister: S2 context unavailable —', err.message);
    }

    try {
      const r = await s3.getReadinessReport();
      if (r && !r.flagged) readinessContext = r;
    } catch (err) {
      console.warn('[MINERVA] shadowMinister: S3 context unavailable —', err.message);
    }

    const context = {
      friction:  frictionContext,
      readiness: readinessContext,
      timestamp: new Date().toISOString(),
    };

    const result = await s4.shadowMinister(decision, context);

    const pr = this._pendingReview(result);
    if (pr) return pr;

    return result;
  }

  // -------------------------------------------------------------------------
  // getSystemStatus()
  // -------------------------------------------------------------------------

  /**
   * Returns a health snapshot of all 7 capabilities and supporting infrastructure.
   *
   * @returns {Promise<object>}
   */
  async getSystemStatus() {
    let signalCount = 0;
    try {
      // queryRecent(24 * 365) counts all signals within the last year — sufficient for status
      signalCount = signalStore.queryRecent(24 * 365).length;
    } catch {
      // DB not yet initialised — return 0
    }

    return {
      online:       true,
      timestamp:    new Date().toISOString(),
      lastBriefAt:  this._lastBriefTimestamp || memory.recall('brief:last') || null,
      openTasks:    this._openTaskIds.size,
      signalCount,
      humanReviewQueue: reviewQueue.size(),
      contextStale:     { ...this._contextStale },
      entityCount:      getAllEntities().length,
      capabilities: {
        s1:    { name: 'citizen-voice',              status: 'active' },
        s2:    { name: 'service-friction',           status: 'active' },
        s3:    { name: 'institutional-readiness',    status: 'active' },
        s4:    { name: 'policy-advisor',             status: 'active' },
        s5c:   { name: 'cross-entity-coordination',  status: 'active' },
        s5:    { name: 'reform-initiative',          status: 'stub'   },
        s6r:   { name: 'executive-radar',            status: 'active' },
        s6:    { name: 'morning-brief',              status: 'active' },
        s7:    { name: 'cos-package',                status: 'stub'   },
      },
    };
  }

  // -------------------------------------------------------------------------
  // shutdown()
  // -------------------------------------------------------------------------

  shutdown() {
    if (this._scheduleTimer) clearTimeout(this._scheduleTimer);
    this.removeAllListeners();
    signalStore.close();
    memory.close();
    console.log('[MINERVA] Shutdown complete.');
  }
}

// ---------------------------------------------------------------------------
// Singleton export
// ---------------------------------------------------------------------------

const instance = new MINERVA();

module.exports = instance;
module.exports.MINERVA = MINERVA;

