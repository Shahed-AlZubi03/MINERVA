'use strict';

require('dotenv').config();

/**
 * index.js — Minerva entry point
 *
 * Boots the orchestrator and demonstrates a minimal end-to-end pipeline run.
 * In production, replace the demo dispatch with your actual signal ingestion
 * loop (e.g. HTTP server, queue consumer, scheduler).
 */

const orchestrator  = require('./orchestrator/index');
const { renderMorningBrief } = require('./outputs/briefRenderer');
const { getAll }    = require('./foundation/entityRegistry');

async function main() {
  // 1. Boot the orchestrator
  orchestrator.init();

  // 2. Demo: dispatch a sample bilingual signal
  console.log('\n[MINERVA] Dispatching sample signal...');

  const result = await orchestrator.dispatch({
    source:           'Jordan Times',
    raw_text:         'وزارة المالية تعلن عن خطة إصلاح اقتصادية شاملة لعام 2026.',
    language:         'ar',
    capability_tag:   'finance',
    credibility_score: 0.8,
  });

  console.log('\n[MINERVA] Pipeline result:');
  console.log(JSON.stringify(result, null, 2));

  // 3. Render a sample morning brief
  const brief = renderMorningBrief({
    date:    new Date().toDateString(),
    summary: {
      en: 'Ministry of Finance announces a comprehensive economic reform plan for 2026.',
      ar: 'وزارة المالية تعلن عن خطة إصلاح اقتصادية شاملة لعام 2026.',
    },
    signals: [
      {
        raw_text:          'وزارة المالية تعلن عن خطة إصلاح اقتصادية شاملة لعام 2026.',
        source:            'Jordan Times',
        credibility_score: 0.8,
        capability_tag:    'finance',
      },
    ],
    entities: getAll().slice(0, 3),
  });

  console.log('\n' + brief.en);
  console.log('\n' + brief.ar);

  // 4. Graceful shutdown
  orchestrator.shutdown();
}

main().catch((err) => {
  console.error('[MINERVA] Fatal error:', err);
  process.exit(1);
});
