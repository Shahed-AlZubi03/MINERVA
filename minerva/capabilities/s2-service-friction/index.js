'use strict';

require('dotenv').config();

const { buildCapabilityAgent } = require('../../orchestrator/agentTemplate');
const { getLatestBrief }        = require('../s1-citizen-voice/index');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const agent = buildCapabilityAgent({
  name: 'service-friction',

  minConfidence: 0.70,

  intakeSystemPrompt:
    'You are a public service analyst. ' +
    'You receive citizen voice themes and complaints tagged by service area. ' +
    'Enrich each item: ' +
    '1) Classify root cause as one of: POLICY (law/regulation is the problem), ' +
    'PROCESS (workflow is broken), SYSTEM (digital/IT failure), ' +
    'GOVERNANCE (management accountability gap). ' +
    '2) Estimate citizen impact scale: how many people likely affected ' +
    '(low <1000, medium 1k-50k, high >50k). ' +
    '3) Estimate fix complexity: easy (1-2 weeks), medium (1-3 months), hard (6+ months). ' +
    'Return JSON array of enriched friction items.',

  processingSystemPrompt:
    'You are a service redesign strategist. ' +
    'You receive enriched friction items across multiple service areas. ' +
    'Your job: ' +
    '1) Build a pain map — rank service areas by combined impact × frequency score. ' +
    '2) Identify the top 3 quick wins: high-impact + easy-fix items. ' +
    '3) Identify the top 2 systemic issues needing deeper reform. ' +
    '4) For each quick win, write one concrete action sentence ' +
    '(what to do, who owns it, target timeframe). ' +
    'Return JSON: {painMap: [{serviceArea, score, primaryRootCause}], ' +
    'quickWins: [{issue, action, owner, timeframe}], ' +
    'systemicIssues: [{issue, rootCause, estimatedTimeline}]}',

  synthesisSystemPrompt:
    'You are a ministerial briefing writer specializing in service reform. ' +
    'Write a Service Friction Report for the Minister: ' +
    'Section 1 (2 sentences): The worst-performing service area and why. ' +
    'Section 2: 3 quick wins the Minister can announce this month — ' +
    'each as one bullet with owner and deadline. ' +
    'Section 3 (2 sentences): The one systemic issue that needs a dedicated reform workstream. ' +
    'Tone: direct, action-oriented, no bureaucratic language. ' +
    'Return JSON: {report: string, painMap: array, quickWins: array, worstArea: string}',

  outputSchema: {
    report:    'string',
    painMap:   'array',
    quickWins: 'array',
    worstArea: 'string',
  },

  sensitivityKeywords: [
    'privatization',
    'layoffs',
    'strike',
    'union',
  ],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Converts an S1 pipeline result into a structured input payload for S2.
 * Extracts themes, topTheme, trustPulse, and recommendedAction from S1 outputs.
 *
 * @param {object} s1Result - Output from processSignalBatch / getLatestBrief
 * @returns {object}
 */
function _buildS2Input(s1Result) {
  if (!s1Result || typeof s1Result !== 'object') {
    throw new Error('analyzeFriction: s1Result must be a non-null pipeline output object');
  }

  // s1Result.outputs carries the raw synthesis JSON: { brief, trustPulse, topTheme, recommendedAction }
  // s1Result.en / s1Result.ar carry the bilingual translated text
  const outputs = s1Result.outputs || {};

  return {
    trustPulse:        outputs.trustPulse        ?? null,
    topTheme:          outputs.topTheme           ?? null,
    recommendedAction: outputs.recommendedAction  ?? null,
    summary:           outputs.brief              ?? s1Result.en ?? '',
    // themes may be present if the S1 processing stage exposed them
    themes:            outputs.themes             ?? [],
    source: 's1-citizen-voice',
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Takes an S1 citizen-voice pipeline result and runs the service-friction
 * analysis pipeline over it.
 *
 * @param {object} citizenVoiceOutput - Result from S1 processSignalBatch or getLatestBrief
 * @returns {Promise<object|null>}
 */
async function analyzeFriction(citizenVoiceOutput) {
  const inputData = _buildS2Input(citizenVoiceOutput);
  return agent(inputData);
}

/**
 * Auto-fetches the latest citizen-voice brief from S1, then runs the
 * service-friction analysis pipeline over it.
 *
 * @returns {Promise<object|null>}
 */
async function getLatestFrictionReport() {
  const s1Result = await getLatestBrief();

  if (!s1Result) {
    console.log('[service-friction] No S1 data available — skipping friction analysis.');
    return null;
  }

  if (s1Result.flagged) {
    console.warn('[service-friction] S1 output was flagged and is in human review — cannot proceed.');
    return null;
  }

  return analyzeFriction(s1Result);
}

module.exports = { analyzeFriction, getLatestFrictionReport };

// ---------------------------------------------------------------------------
// Self-test (node capabilities/s2-service-friction/index.js)
// ---------------------------------------------------------------------------

if (require.main === module) {
  // Mock S1 output covering 3 service areas: civil registry, transport, tax portal
  const MOCK_S1_OUTPUT = {
    en: 'Citizens are experiencing severe delays across civil registry, public transport, and taxation services. Trust in public services is declining with a pulse score of 34/100.',
    ar: 'يعاني المواطنون من تأخيرات حادة في خدمات الأحوال المدنية والنقل العام والضرائب. تراجع الثقة في الخدمات الحكومية مع نبضة ثقة 34/100.',
    confidence: 0.78,
    flagged: false,
    outputs: {
      brief:
        'Paragraph 1: Citizens are expressing frustration at unprecedented levels. ' +
        'The trust pulse sits at 34/100, driven primarily by civil registry backlogs. ' +
        'Paragraph 2: Civil Registry Directorate appointments are unavailable for 8–12 weeks; ' +
        'the Bus Rapid Transit Route 2 runs 40 minutes behind schedule daily. ' +
        'The tax portal crashes every time a VAT return is submitted. ' +
        'Paragraph 3: Immediate action recommended: Deploy mobile civil registry units to ' +
        'the three highest-demand governorates within 7 days.',
      trustPulse: 34,
      topTheme: 'Civil registry appointment backlog',
      recommendedAction: 'Deploy mobile civil registry units to three highest-demand governorates',
      themes: [
        { theme: 'Civil registry appointment backlog',          count: 142, urgency: 'high',   serviceArea: 'civil-registry' },
        { theme: 'BRT bus delays and lack of real-time info',   count: 98,  urgency: 'medium', serviceArea: 'transport' },
        { theme: 'Tax portal crashes during VAT submission',    count: 74,  urgency: 'high',   serviceArea: 'taxation' },
      ],
    },
  };

  console.log('[service-friction] Running self-test with mock S1 output...\n');
  console.log('Input trust pulse:', MOCK_S1_OUTPUT.outputs.trustPulse);
  console.log('Input top theme:  ', MOCK_S1_OUTPUT.outputs.topTheme);
  console.log('Input themes:     ', MOCK_S1_OUTPUT.outputs.themes.length, 'items\n');

  analyzeFriction(MOCK_S1_OUTPUT)
    .then((result) => {
      if (!result) {
        console.log('[service-friction] Pipeline returned null (confidence too low or blocked).');
        return;
      }

      console.log('[service-friction] Pipeline result:');
      console.log(JSON.stringify(result, null, 2));

      if (result.flagged) {
        console.log('\n[service-friction] Output flagged — routed to human review queue.');
      } else {
        console.log('\n--- SERVICE FRICTION REPORT (EN) ---');
        console.log(result.en || result.outputs?.report || '(no English output)');
        console.log('\n--- SERVICE FRICTION REPORT (AR) ---');
        console.log(result.ar || '(no Arabic output)');

        if (result.outputs?.worstArea) {
          console.log('\nWorst service area:', result.outputs.worstArea);
        }
        if (Array.isArray(result.outputs?.quickWins)) {
          console.log('\nQuick wins:');
          result.outputs.quickWins.forEach((w, i) =>
            console.log(`  ${i + 1}. [${w.owner ?? 'TBD'}] ${w.issue ?? w.action} — ${w.timeframe ?? ''}`)
          );
        }
      }
    })
    .catch((err) => {
      console.error('[service-friction] Self-test error:', err.message);
      process.exitCode = 1;
    });
}
