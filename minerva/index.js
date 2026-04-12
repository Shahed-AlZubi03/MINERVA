'use strict';

require('dotenv').config();

/**
 * index.js — MINERVA CLI entry point
 *
 * Usage:
 *   node index.js --brief              Generate today's morning intelligence brief
 *   node index.js --shadow "decision"  Run shadow minister analysis on a decision
 *   node index.js --status             Print system health status
 */

const minerva = require('./orchestrator/index');

const args = process.argv.slice(2);

// ---------------------------------------------------------------------------
// Output helpers
// ---------------------------------------------------------------------------

function printSection(title, text) {
  const bar = '='.repeat(60);
  console.log(`\n${bar}`);
  console.log(title);
  console.log(bar);
  if (text) console.log(text);
}

// ---------------------------------------------------------------------------
// CLI handlers
// ---------------------------------------------------------------------------

async function runBrief() {
  const result = await minerva.morningBrief();

  if (!result) {
    console.error('[MINERVA] Morning brief returned no data.');
    return;
  }

  if (result.status === 'pending-review') {
    printSection('MORNING BRIEF — PENDING HUMAN REVIEW', `Queue ID: ${result.queueId}`);
    return;
  }

  if (result.brief) {
    printSection('MORNING BRIEF (EN)', result.brief.en);
    printSection('MORNING BRIEF (AR)', result.brief.ar);

    if (result.brief.outputs?.trustPulse != null) {
      console.log(`\nCitizen Trust Pulse: ${result.brief.outputs.trustPulse}/100`);
    }
    if (result.brief.outputs?.topTheme) {
      console.log(`Top Theme: ${result.brief.outputs.topTheme}`);
    }
  }

  if (result.cosPackage && !result.cosPackage._stub) {
    printSection('COS DAILY PACKAGE', JSON.stringify(result.cosPackage, null, 2));
  } else if (result.cosPackage?.keyActions?.length) {
    console.log('\nKey Actions Today:');
    result.cosPackage.keyActions.forEach((a) =>
      console.log(`  ${a.priority}. [${a.owner}] ${a.action} — ${a.deadline}`)
    );
  }
}

async function runShadow(decision) {
  console.log(`[MINERVA] Fetching context and running shadow minister analysis...`);
  console.log(`Decision: "${decision}"\n`);

  const result = await minerva.shadowMinister(decision);

  if (result.status === 'pending-review') {
    printSection('SHADOW MINISTER — PENDING HUMAN REVIEW', `Queue ID: ${result.queueId}`);
    return;
  }

  if (result.en) {
    printSection('SHADOW MINISTER ANALYSIS (EN)', result.en);
  }
  if (result.ar) {
    printSection('SHADOW MINISTER ANALYSIS (AR)', result.ar);
  }
  if (result.outputs && !result.outputs._stub) {
    printSection('OUTPUTS', JSON.stringify(result.outputs, null, 2));
  } else if (result.outputs?._stub) {
    console.log('\n[Note: S4 Policy Advisor not yet implemented — Sprint 4]');
  }
}

async function runStatus() {
  const status = await minerva.getSystemStatus();
  printSection('MINERVA SYSTEM STATUS', JSON.stringify(status, null, 2));
}

function printHelp() {
  console.log('MINERVA — Government Intelligence System');
  console.log('');
  console.log('Usage:');
  console.log('  node index.js --brief                  Generate morning brief');
  console.log('  node index.js --shadow "decision text" Shadow minister analysis');
  console.log('  node index.js --status                 System health status');
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  await minerva.boot();

  if (args.includes('--brief')) {
    await runBrief();

  } else if (args.includes('--shadow')) {
    const idx = args.indexOf('--shadow');
    const decision = args[idx + 1];
    if (!decision) {
      console.error('Error: --shadow requires a quoted decision string.');
      console.error('  e.g.  node index.js --shadow "Merge civil registry with MOI digital unit"');
      process.exitCode = 1;
      return;
    }
    await runShadow(decision);

  } else if (args.includes('--status')) {
    await runStatus();

  } else {
    printHelp();
  }
}

main()
  .catch((err) => {
    console.error('[MINERVA] Fatal error:', err.message);
    process.exitCode = 1;
  })
  .finally(() => {
    minerva.shutdown();
  });

