'use strict';

const { buildCapabilityAgent } = require('../../orchestrator/agentTemplate');
const signalStore               = require('../../foundation/signalStore');

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const runPipeline = buildCapabilityAgent({
  name: 'citizen-voice',
  minConfidence: 0.65,

  intakeSystemPrompt:
    'You are an intake analyst for the Jordanian Minister of Public Sector Development. ' +
    'You receive raw citizen feedback in Arabic or English from social media, surveys, or complaint forms. ' +
    'Your job: ' +
    '1) Validate it is genuine citizen feedback (not spam or bot content). ' +
    '2) Assign a credibility score 0-1. ' +
    '3) Tag it with a service area from this list: [health, education, transport, civil-registry, taxation, water, electricity, housing, employment, other]. ' +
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

  sensitivityKeywords: ['protest', 'corruption', 'minister', 'government failure', 'resign'],
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Detects whether the text is Arabic (U+0600–U+06FF) or English.
 * Used only for the initial store insert; the LLM confirms during intake.
 *
 * @param {string} text
 * @returns {'ar'|'en'}
 */
function detectLanguage(text) {
  return /[\u0600-\u06FF]/.test(text) ? 'ar' : 'en';
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Runs the full citizen-voice pipeline on an array of raw feedback strings.
 * Each signal is persisted to signalStore before the pipeline executes.
 *
 * @param {string[]} signals - Array of raw citizen feedback strings
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function processSignalBatch(signals) {
  for (const text of signals) {
    signalStore.insertSignal({
      source:           'citizen-voice-batch',
      raw_text:         text,
      language:         detectLanguage(text),
      credibility_score: 0.5,          // refined by LLM during intake
      capability_tag:   'citizen-voice',
    });
  }

  return runPipeline(signals);
}

/**
 * Queries the signal store for citizen-voice signals from the last 24 hours
 * and runs the full pipeline on them.
 *
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed / no signals
 */
async function getLatestBrief() {
  const recentAll = signalStore.queryRecent(24);
  const signals   = recentAll
    .filter((s) => s.capability_tag === 'citizen-voice')
    .map((s) => s.raw_text);

  if (signals.length === 0) {
    console.warn('[citizen-voice] getLatestBrief: no signals in the last 24 hours.');
    return null;
  }

  return processSignalBatch(signals);
}

module.exports = { processSignalBatch, getLatestBrief };

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------

if (require.main === module) {
  const testSignals = [
    // Arabic — civil registry
    'ذهبت إلى دائرة الأحوال المدنية لاستخراج بطاقة هوية جديدة وانتظرت ثلاث ساعات ثم أُخبرت بأن النظام معطل. هذا غير مقبول.',
    // Arabic — bus service
    'الحافلات في عمان لا تلتزم بالمواعيد أبداً. انتظرت الخط 35 لمدة خمسين دقيقة في الشمس ولم يأتِ. الخدمة كارثية.',
    // English — civil registry
    'Went to the civil registry office to renew my national ID. Was told the appointment system is down and to come back next week. This is the third time this has happened. Unacceptable.',
    // English — civil registry
    'The civil registry website is impossible to use. I tried to register my newborn for two weeks and kept getting timeout errors. Had to take multiple days off work to do it in person.',
    // English — bus service
    'Bus route 40 from Zarqa to Amman downtown is completely unreliable. Buses are overcrowded, late, and the stops have no shade. People are suffering in the summer heat.',
  ];

  console.log('[citizen-voice] Running self-test with 5 sample signals...\n');

  processSignalBatch(testSignals)
    .then((result) => {
      if (!result) {
        console.warn('[citizen-voice] Pipeline returned null — output suppressed or confidence too low.');
        return;
      }
      console.log('\n=== CITIZEN VOICE BRIEF ===\n');
      console.log('Confidence :', result.confidence.toFixed(3));
      console.log('Flagged    :', result.flagged);
      if (result.outputs) {
        const o = result.outputs;
        console.log('\nTrust Pulse      :', o.trustPulse);
        console.log('Top Theme        :', o.topTheme);
        console.log('Recommended Action:', o.recommendedAction);
        console.log('\n--- Brief (EN) ---\n');
        console.log(result.en);
      }
    })
    .catch((err) => {
      console.error('[citizen-voice] Self-test failed:', err);
      process.exit(1);
    });
}
