'use strict';

const { buildCapabilityAgent } = require('../../orchestrator/agentTemplate');
const { getLatestBrief }       = require('../s1-citizen-voice/index');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const runPipeline = buildCapabilityAgent({
  name: 'service-friction',
  minConfidence: 0.70,

  intakeSystemPrompt:
    'You are a public service analyst. ' +
    'You receive citizen voice themes and complaints tagged by service area. ' +
    'Enrich each item: ' +
    '1) Classify root cause as one of: POLICY (law/regulation is the problem), PROCESS (workflow is broken), SYSTEM (digital/IT failure), GOVERNANCE (management accountability gap). ' +
    '2) Estimate citizen impact scale: how many people likely affected (low <1000, medium 1k-50k, high >50k). ' +
    '3) Estimate fix complexity: easy (1-2 weeks), medium (1-3 months), hard (6+ months). ' +
    'Return JSON array of enriched friction items.',

  processingSystemPrompt:
    'You are a service redesign strategist. ' +
    'You receive enriched friction items across multiple service areas. ' +
    'Your job: ' +
    '1) Build a pain map — rank service areas by combined impact × frequency score. ' +
    '2) Identify the top 3 quick wins: high-impact + easy-fix items. ' +
    '3) Identify the top 2 systemic issues needing deeper reform. ' +
    '4) For each quick win, write one concrete action sentence (what to do, who owns it, target timeframe). ' +
    'Return JSON: {painMap: [{serviceArea, score, primaryRootCause}], quickWins: [{issue, action, owner, timeframe}], systemicIssues: [{issue, rootCause, estimatedTimeline}]}',

  synthesisSystemPrompt:
    'You are a ministerial briefing writer specializing in service reform. ' +
    'Write a Service Friction Report for the Minister: ' +
    'Section 1 (2 sentences): The worst-performing service area and why. ' +
    'Section 2: 3 quick wins the Minister can announce this month — each as one bullet with owner and deadline. ' +
    'Section 3 (2 sentences): The one systemic issue that needs a dedicated reform workstream. ' +
    'Tone: direct, action-oriented, no bureaucratic language. ' +
    'Return JSON: {report: string, painMap: array, quickWins: array, worstArea: string}',

  outputSchema: {
    report:    'string',
    painMap:   'array',
    quickWins: 'array',
    worstArea: 'string',
  },

  sensitivityKeywords: ['privatization', 'layoffs', 'strike', 'union'],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Serialises a citizen-voice delivery result into a flat text payload
 * suitable for the S2 intake prompt, which expects themes and complaints
 * tagged by service area.
 *
 * @param {Object} citizenVoiceOutput - Delivery result from S1
 * @returns {string}
 */
function formatS1Input(citizenVoiceOutput) {
  if (!citizenVoiceOutput) {
    throw new Error('[service-friction] citizenVoiceOutput is null — S1 returned no result.');
  }

  const { outputs } = citizenVoiceOutput;

  // Prefer the structured outputs object; fall back to the English prose summary.
  if (outputs && !outputs._raw) {
    return JSON.stringify({
      source:    'citizen-voice-s1',
      brief:     outputs.brief     ?? citizenVoiceOutput.en,
      topTheme:  outputs.topTheme  ?? 'unknown',
      trustPulse: outputs.trustPulse ?? null,
      issues:    outputs.issues    ?? [],
      recommendedAction: outputs.recommendedAction ?? null,
    }, null, 2);
  }

  // Fallback: use the translated EN text directly
  return citizenVoiceOutput.en || citizenVoiceOutput.ar || JSON.stringify(citizenVoiceOutput);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Takes S1 citizen-voice output and runs the full service-friction pipeline.
 *
 * @param {Object} citizenVoiceOutput - Delivery result returned by S1's processSignalBatch or getLatestBrief
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function analyzeFriction(citizenVoiceOutput) {
  const payload = formatS1Input(citizenVoiceOutput);
  return runPipeline(payload);
}

/**
 * Auto-fetches the latest citizen-voice brief from S1 and runs friction analysis.
 *
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if S1 or S2 suppresses output
 */
async function getLatestFrictionReport() {
  const s1Result = await getLatestBrief();

  if (!s1Result) {
    console.warn('[service-friction] S1 returned no result — skipping friction analysis.');
    return null;
  }

  return analyzeFriction(s1Result);
}

module.exports = { analyzeFriction, getLatestFrictionReport };

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------

if (require.main === module) {
  // Mock S1 delivery result covering 3 service areas.
  // Shape mirrors the actual return value of S1's runPipeline / getLatestBrief.
  const mockS1Output = {
    en: [
      'Citizens report severe backlogs at civil registry offices nationwide.',
      'Public transport buses are consistently late and overcrowded on major routes.',
      'The online tax portal repeatedly times out during filing season, forcing in-person visits.',
    ].join(' '),
    ar: 'يعاني المواطنون من تأخر شديد في الأحوال المدنية والنقل العام والبوابة الضريبية.',
    confidence: 0.82,
    flagged: false,
    outputs: {
      brief: [
        'Trust in public services is critically low (trust pulse: 31/100). ',
        'Three service areas dominate complaints: civil registry, public transport, and the tax portal. ',
        'Citizens describe bureaucratic paralysis, digital system failures, and a complete absence of feedback mechanisms. ',
        'Civil registry delays are blocking employment and travel for an estimated 200,000 citizens. ',
        'The tax portal failure has driven a 40% spike in in-person visits, overwhelming branch staff. ',
        'The Minister should immediately commission an IT audit of both the civil registry and tax portal systems.',
      ].join(''),
      trustPulse: 31,
      topTheme:   'civil-registry-delays',
      issues: [
        {
          serviceArea:  'civil-registry',
          theme:        'Appointment system outages blocking ID renewal',
          count:        47,
          urgency:      'high',
        },
        {
          serviceArea:  'transport',
          theme:        'Bus schedule unreliability on intercity routes',
          count:        31,
          urgency:      'medium',
        },
        {
          serviceArea:  'taxation',
          theme:        'Tax portal session timeouts during peak filing period',
          count:        24,
          urgency:      'high',
        },
      ],
      recommendedAction:
        'Direct the Department of Civil Status and Passports to restore online appointment capacity within 48 hours and publish a public status dashboard.',
    },
  };

  console.log('[service-friction] Running self-test with mock S1 output (3 service areas)...\n');

  analyzeFriction(mockS1Output)
    .then((result) => {
      if (!result) {
        console.warn('[service-friction] Pipeline returned null — output suppressed or confidence too low.');
        return;
      }
      console.log('\n=== SERVICE FRICTION REPORT ===\n');
      console.log('Confidence :', result.confidence.toFixed(3));
      console.log('Flagged    :', result.flagged);
      if (result.outputs) {
        const o = result.outputs;
        console.log('Worst Area :', o.worstArea);
        if (Array.isArray(o.quickWins) && o.quickWins.length) {
          console.log('\nQuick Wins:');
          o.quickWins.forEach((qw, i) => {
            console.log(`  ${i + 1}. [${qw.owner ?? 'TBD'} / ${qw.timeframe ?? 'TBD'}] ${qw.issue} — ${qw.action}`);
          });
        }
        if (Array.isArray(o.painMap) && o.painMap.length) {
          console.log('\nPain Map (ranked):');
          o.painMap.forEach((p, i) => {
            console.log(`  ${i + 1}. ${p.serviceArea} (score: ${p.score}, root cause: ${p.primaryRootCause})`);
          });
        }
        console.log('\n--- Report (EN) ---\n');
        console.log(result.en);
      }
    })
    .catch((err) => {
      console.error('[service-friction] Self-test failed:', err);
      process.exit(1);
    });
}
