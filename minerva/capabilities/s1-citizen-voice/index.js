'use strict';

require('dotenv').config();

const { buildCapabilityAgent } = require('../../orchestrator/agentTemplate');
const signalStore               = require('../../foundation/signalStore');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const agent = buildCapabilityAgent({
  name: 'citizen-voice',

  minConfidence: 0.65,

  intakeSystemPrompt:
    'You are an intake analyst for the Jordanian Minister of Public Sector Development. ' +
    'You receive raw citizen feedback in Arabic or English from social media, surveys, or complaint forms. ' +
    'Your job: ' +
    '1) Validate it is genuine citizen feedback (not spam or bot content). ' +
    '2) Assign a credibility score 0-1. ' +
    '3) Tag it with a service area from this list: ' +
    '[health, education, transport, civil-registry, taxation, water, electricity, housing, employment, other]. ' +
    '4) Detect language. ' +
    'Return JSON: {valid: bool, credibilityScore: float, serviceArea: string, language: string, cleanText: string}',

  processingSystemPrompt:
    'You are a pattern analyst for government citizen intelligence. ' +
    'You receive a batch of validated citizen signals. ' +
    'Your job: ' +
    '1) Identify the top 3 recurring complaint themes with frequency counts. ' +
    '2) Separate emotional venting from actionable service complaints. ' +
    '3) Compute a citizen trust pulse score 0-100 based on tone distribution. ' +
    '4) Flag any urgent safety or crisis signals immediately. ' +
    'Return JSON: {themes: [{theme, count, urgency: low|medium|high, serviceArea}], trustPulse: number, actionableCount: number, crisisFlags: string[]}',

  synthesisSystemPrompt:
    'You are a ministerial briefing writer. ' +
    'You receive analyzed citizen signal patterns. ' +
    'Write a 3-paragraph Voice Brief for the Minister of Public Sector Development of Jordan. ' +
    'Paragraph 1: What citizens are saying right now (top theme, tone, trust score). ' +
    'Paragraph 2: The 2 most actionable service complaints with specific context. ' +
    'Paragraph 3: One recommended immediate action the Minister can take this week. ' +
    'Be direct, concrete, and brief. No hedging language. ' +
    'Return JSON: {brief: string, trustPulse: number, topTheme: string, recommendedAction: string}',

  outputSchema: {
    brief:             'string',
    trustPulse:        'number',
    topTheme:          'string',
    issues:            'array',
    recommendedAction: 'string',
  },

  sensitivityKeywords: [
    'protest',
    'corruption',
    'minister',
    'government failure',
    'resign',
  ],
});

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Runs the full citizen-voice pipeline on an array of raw feedback strings.
 * Each signal is saved to the signal store before the pipeline executes.
 *
 * @param {string[]} signals - Raw citizen feedback (Arabic or English)
 * @returns {Promise<object|null>} Pipeline result, or null if confidence too low
 */
async function processSignalBatch(signals) {
  if (!Array.isArray(signals) || signals.length === 0) {
    throw new Error('processSignalBatch: signals must be a non-empty array of strings');
  }

  // Persist every raw signal to the store before processing.
  // Language and credibility are set conservatively here; the Intake agent
  // will re-assess them in the pipeline.
  for (const raw of signals) {
    signalStore.insertSignal({
      source:            'citizen-voice-batch',
      raw_text:          raw,
      // Detect Arabic script presence as a lightweight language heuristic
      language:          /[\u0600-\u06FF]/.test(raw) ? 'ar' : 'en',
      credibility_score: 0.5,   // neutral pre-assessment; refined by Intake
      capability_tag:    'citizen-voice',
    });
  }

  const result = await agent({ signals });
  return result;
}

/**
 * Queries the signal store for citizen-voice signals from the last 24 hours
 * and runs processSignalBatch over them.
 *
 * @returns {Promise<object|null>}
 */
async function getLatestBrief() {
  const recentAll = signalStore.queryRecent(24);
  const citizenSignals = recentAll
    .filter((row) => row.capability_tag === 'citizen-voice')
    .map((row) => row.raw_text);

  if (citizenSignals.length === 0) {
    console.log('[citizen-voice] No signals in the last 24 hours.');
    return null;
  }

  return processSignalBatch(citizenSignals);
}

module.exports = { processSignalBatch, getLatestBrief };

// ---------------------------------------------------------------------------
// Self-test (node capabilities/s1-citizen-voice/index.js)
// ---------------------------------------------------------------------------

if (require.main === module) {
  const SAMPLE_SIGNALS = [
    // Arabic complaints — civil registry
    'تأخر تجديد بطاقة الهوية الوطنية لأكثر من ثلاثة أشهر في دائرة الأحوال المدنية بعمان. لا يوجد موظف يرد على الاستفسارات.',
    'دائرة الأحوال المدنية تطلب مواعيد بعيدة جداً — انتظرت 6 أسابيع لاستخراج شهادة ميلاد. هذا خلل واضح في الخدمة.',

    // English complaints — civil registry
    'Renewal of my national ID has been delayed for over 10 weeks at the Civil Registry Directorate in Zarqa. Staff are unhelpful and the online portal keeps crashing.',

    // Arabic complaint — bus/transport
    'حافلات الباص السريع في عمان غير منتظمة تماماً. انتظرت 45 دقيقة في الحر دون أي معلومات عن وقت الوصول. خطوط الشمال في أزمة.',

    // English complaint — bus/transport
    'The BRT bus service on Route 2 (Tabarbour to Downtown) is completely unreliable. Buses arrive 30-50 minutes late with no real-time tracking available for commuters.',
  ];

  console.log('[citizen-voice] Running self-test with 5 sample signals...\n');

  processSignalBatch(SAMPLE_SIGNALS)
    .then((result) => {
      if (!result) {
        console.log('[citizen-voice] Pipeline returned null (low confidence or blocked).');
        return;
      }
      console.log('\n[citizen-voice] Pipeline result:');
      console.log(JSON.stringify(result, null, 2));

      if (result.flagged) {
        console.log('\n[citizen-voice] Output was flagged and routed to human review queue.');
      } else {
        console.log('\n--- ENGLISH BRIEF ---');
        console.log(result.en);
        console.log('\n--- ARABIC BRIEF ---');
        console.log(result.ar);
      }
    })
    .catch((err) => {
      console.error('[citizen-voice] Self-test error:', err.message);
      process.exitCode = 1;
    })
    .finally(() => {
      signalStore.close();
    });
}
