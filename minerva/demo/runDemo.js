'use strict';

/**
 * runDemo.js
 * Live end-to-end demonstration of MINERVA's core capabilities.
 *
 * Usage: node demo/runDemo.js
 *
 * Steps:
 *   1 — Voice-to-Action pipeline (S1 → S2 → S4 → S6)
 *   2 — Shadow Minister simulation (S4)
 *   3 — Reform Genome live scoring + heatmap (S3)
 *   4 — System status snapshot
 *
 * Requires ANTHROPIC_API_KEY to be set in ../.env
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const chalk = require('chalk');

// Capability imports (direct — demo bypasses orchestrator bus for timing clarity)
const { processSignalBatch }     = require('../capabilities/s1-citizen-voice/index');
const { analyzeFriction }        = require('../capabilities/s2-service-friction/index');
const { evaluatePolicy,
        shadowMinister }         = require('../capabilities/s4-policy/index');
const { generateMorningBrief }   = require('../capabilities/s6-radar/index');
const { scoreEntity,
        getReformGenome }        = require('../capabilities/s3-readiness/index');
const { updateReformGenome }     = require('../foundation/entityRegistry');
const { getOpenTasks }           = require('../capabilities/s7-cos/index');

// Orchestrator (for system status only)
const minerva = require('../orchestrator/index');

// ─── Constants ────────────────────────────────────────────────────────────────

const DEMO_SIGNALS = [
  {
    text:     'أنا انتظرت 6 ساعات في دائرة المركبات ولم يخدمني أحد. الموظفون غائبون والنظام معطل دائماً',
    language: 'ar',
    source:   'demo-citizen-portal',
  },
  {
    text:     'The Aman portal crashed three times when I tried to renew my trade license. Lost a full day of work.',
    language: 'en',
    source:   'demo-feedback-app',
  },
  {
    text:     'مدرسة أولادي ليس فيها ماء منذ أسبوعين والمديرية لا ترد على الاتصالات',
    language: 'ar',
    source:   'demo-call-center',
  },
];

const SHADOW_DECISION =
  'The Minister is considering mandating all civil registry services go fully digital within 60 days';

const GENOME_ENTITIES = [
  {
    id:      'JO-MOIA',
    context: 'Recent audit found 40% of civil registry transactions still require physical presence. ' +
             'Staff training programme started Q1 2026. Digital infrastructure upgraded in 3 of 5 regional offices.',
  },
  {
    id:      'JO-MOICT',
    context: 'Ministry launched national digital ID pilot in February 2026 reaching 120,000 citizens. ' +
             'Budget for cloud infrastructure tripled. Strong talent pipeline from university partnerships.',
  },
  {
    id:      'JO-MOE',
    context: 'School connectivity programme 60% complete. Teacher digital skills gap identified in recent survey. ' +
             'Delayed procurement for 3,000 devices due to budget re-allocation.',
  },
];

// Simulated post-intervention scores for one entity (used in Step 3 change demo)
const INTERVENTION_SCORES = {
  governance:          72,
  talent:              65,
  leadershipSpeed:     68,
  executionDiscipline: 70,
};

// ─── Utility helpers ─────────────────────────────────────────────────────────

/** Returns elapsed ms since a high-resolution start time. */
function elapsed(startHr) {
  const [s, ns] = process.hrtime(startHr);
  return `${(s * 1000 + ns / 1e6).toFixed(0)} ms`;
}

/** Prints a bordered section header. */
function header(title) {
  const bar = '═'.repeat(60);
  console.log('\n' + chalk.cyan(bar));
  console.log(chalk.bold.cyan(`  ${title}`));
  console.log(chalk.cyan(bar));
}

/** Prints a sub-step label. */
function step(label) {
  console.log(chalk.bold.white('\n▶ ' + label));
}

/** Prints a timing badge. */
function timing(label, t) {
  console.log(chalk.gray(`  ⏱  ${label}: ${t}`));
}

/** Prints a two-column key/value row. */
function kv(key, value, color = 'white') {
  console.log(chalk[color](`  ${chalk.bold(key.padEnd(26))} ${value}`));
}

/** Trims long strings for display. */
function trim(str, max = 300) {
  if (typeof str !== 'string') return JSON.stringify(str);
  return str.length > max ? str.slice(0, max) + '…' : str;
}

/**
 * Renders a simple heatmap table from a list of
 * { entityId, nameEn, reformGenome } records.
 */
function printHeatmap(entities) {
  const axes = ['governance', 'talent', 'leadershipSpeed', 'executionDiscipline'];
  const COL  = 22;

  // Header row
  const headerRow =
    chalk.bold.white('Entity'.padEnd(42)) +
    axes.map((a) => chalk.bold.white(a.slice(0, COL - 2).padEnd(COL))).join('');
  console.log('\n' + headerRow);
  console.log(chalk.gray('─'.repeat(42 + axes.length * COL)));

  for (const ent of entities) {
    const nameLabel = (ent.nameEn || ent.id).slice(0, 40).padEnd(42);
    const scores = axes.map((a) => {
      const v = ent.reformGenome?.[a] ?? 50;
      const cell = String(v).padEnd(COL);
      if (v >= 70) return chalk.green(cell);
      if (v >= 50) return chalk.yellow(cell);
      return chalk.red(cell);
    });
    console.log(nameLabel + scores.join(''));
  }
}

/** Prints coloured output block depending on flagged / confidence. */
function printResult(result, label) {
  if (!result) {
    console.log(chalk.red(`  ${label}: No result returned.`));
    return;
  }
  if (result.flagged) {
    console.log(chalk.red(`  ⚑  ${label} FLAGGED — sent to human review (${result.reviewQueueId || '—'})`));
    return;
  }
  const conf = result.confidence ?? 0;
  const confColor = conf >= 0.7 ? 'green' : conf >= 0.5 ? 'yellow' : 'red';
  console.log(chalk[confColor](`  ✓  ${label} — confidence: ${conf}`));
}

// Guard: abort cleanly if no API key
if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.startsWith('sk-ant-your')) {
  console.error(chalk.red('\n[MINERVA DEMO] ANTHROPIC_API_KEY is not set.\nSet it in the .env file and re-run.\n'));
  process.exit(1);
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────

(async () => {
  const totalStart = process.hrtime();
  console.log(chalk.bold.cyan('\n╔════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.cyan('║        MINERVA — HACKATHON DEMO  v0.1.0            ║'));
  console.log(chalk.bold.cyan('╚════════════════════════════════════════════════════╝'));
  console.log(chalk.gray(`  Date: ${new Date().toUTCString()}`));
  console.log(chalk.gray(`  Model: claude-sonnet-4-20250514`));

  // ══════════════════════════════════════════════════════════════════════════
  //  DEMO STEP 1 — Voice-to-Action Pipeline
  // ══════════════════════════════════════════════════════════════════════════

  header('DEMO STEP 1 — Voice-to-Action Pipeline (S1 → S2 → S4 → S6)');

  // ─── Stage 1: S1 Citizen Voice ────────────────────────────────────────────

  step('STAGE 1: CITIZEN VOICE (S1)');
  console.log(chalk.gray(`  Processing ${DEMO_SIGNALS.length} citizen signals...`));
  DEMO_SIGNALS.forEach((s, i) =>
    console.log(chalk.gray(`    [${i + 1}] (${s.language.toUpperCase()}) ${trim(s.text, 80)}`))
  );

  const t1s = process.hrtime();
  let s1Result;
  try {
    s1Result = await processSignalBatch(DEMO_SIGNALS);
  } catch (err) {
    console.error(chalk.red('  S1 failed: ' + err.message));
    process.exit(1);
  }
  timing('S1 citizen-voice', elapsed(t1s));

  printResult(s1Result, 'S1 citizen-voice');
  if (s1Result && !s1Result.flagged) {
    kv('Trust pulse:', s1Result.outputs?.trustPulse ?? s1Result.en?.slice(0, 60) ?? '—', 'white');
    kv('EN summary:', trim(s1Result.en, 200), 'white');
    kv('AR summary:', trim(s1Result.ar, 200), 'white');
  }

  // ─── Stage 2: S2 Service Friction ────────────────────────────────────────

  step('STAGE 2: SERVICE FRICTION ANALYSIS (S2)');
  const t2s = process.hrtime();
  let s2Result;
  try {
    s2Result = await analyzeFriction(s1Result);
  } catch (err) {
    console.error(chalk.red('  S2 failed: ' + err.message));
    s2Result = null;
  }
  timing('S2 service-friction', elapsed(t2s));

  printResult(s2Result, 'S2 service-friction');
  if (s2Result && !s2Result.flagged) {
    kv('EN friction:', trim(s2Result.en, 200), 'white');
    kv('AR friction:', trim(s2Result.ar, 200), 'white');
    if (s2Result.outputs?.frictionScore !== undefined) {
      kv('Friction score:', String(s2Result.outputs.frictionScore), 'yellow');
    }
  }

  // ─── Stage 3: S4 Policy Evaluation ───────────────────────────────────────

  step('STAGE 3: POLICY SIMULATION (S4)');
  const policyInput =
    `Citizens are experiencing severe service delivery failures in vehicle licensing, ` +
    `trade license renewal, and education infrastructure. ` +
    `Evaluate priority interventions for public administration reform.`;

  const t3s = process.hrtime();
  let s4Result;
  try {
    s4Result = await evaluatePolicy(policyInput, {
      frictionData:  s2Result ?? null,
      readinessData: null,
    });
  } catch (err) {
    console.error(chalk.red('  S4 failed: ' + err.message));
    s4Result = null;
  }
  timing('S4 policy-advisor', elapsed(t3s));

  printResult(s4Result, 'S4 policy-advisor');
  if (s4Result && !s4Result.flagged) {
    kv('EN recommendation:', trim(s4Result.en, 250), 'white');
    kv('AR recommendation:', trim(s4Result.ar, 250), 'white');
    if (s4Result.outputs?.riskLevel) {
      const risk = s4Result.outputs.riskLevel;
      const riskColor = risk === 'low' ? 'green' : risk === 'medium' ? 'yellow' : 'red';
      kv('Risk level:', risk, riskColor);
    }
  }

  // ─── Stage 4: S6 Executive Radar Brief ───────────────────────────────────

  step('STAGE 4: EXECUTIVE RADAR BRIEF (S6)');
  const t4s = process.hrtime();
  let s6Result;
  try {
    s6Result = await generateMorningBrief();
  } catch (err) {
    console.error(chalk.red('  S6 failed: ' + err.message));
    s6Result = null;
  }
  timing('S6 executive-radar', elapsed(t4s));

  printResult(s6Result, 'S6 executive-radar');
  if (s6Result && !s6Result.flagged) {
    console.log(chalk.bold.white('\n  ── MORNING BRIEF (EN) ─────────────────────────────────'));
    console.log(chalk.white(trim(
      s6Result.outputs?.briefEn || s6Result.en || '(no EN brief)',
      600
    )));
    console.log(chalk.bold.white('\n  ── الإحاطة الصباحية (AR) ─────────────────────────────'));
    console.log(chalk.white(trim(
      s6Result.outputs?.briefAr || s6Result.ar || '(no AR brief)',
      600
    )));
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  DEMO STEP 2 — Shadow Minister
  // ══════════════════════════════════════════════════════════════════════════

  header('DEMO STEP 2 — Shadow Minister Simulation (S4)');

  console.log(chalk.gray(`  Decision: "${SHADOW_DECISION}"`));

  const t5s = process.hrtime();
  let shadowResult;
  try {
    shadowResult = await shadowMinister(SHADOW_DECISION, {
      friction:  s2Result ?? null,
      readiness: null,
    });
  } catch (err) {
    console.error(chalk.red('  Shadow Minister failed: ' + err.message));
    shadowResult = null;
  }
  timing('Shadow Minister', elapsed(t5s));

  printResult(shadowResult, 'Shadow Minister');
  if (shadowResult && !shadowResult.flagged) {
    if (shadowResult.outputs?.currentOption) {
      console.log(chalk.bold.white('\n  ── OPTION SIMULATION ──────────────────────────────────'));
      kv('Current option:', trim(String(shadowResult.outputs.currentOption), 200), 'white');
    }
    if (shadowResult.outputs?.alternativeOption) {
      console.log(chalk.bold.white('\n  ── ALTERNATIVE OPTION ─────────────────────────────────'));
      kv('Alternative:', trim(String(shadowResult.outputs.alternativeOption), 200), 'yellow');
    }
    if (shadowResult.outputs?.recommendation) {
      console.log(chalk.bold.white('\n  ── FINAL RECOMMENDATION ───────────────────────────────'));
      kv('Recommendation:', trim(String(shadowResult.outputs.recommendation), 300), 'green');
    } else {
      console.log(chalk.bold.white('\n  ── FULL SHADOW BRIEF ──────────────────────────────────'));
      console.log(chalk.white(trim(shadowResult.en, 600)));
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  DEMO STEP 3 — Reform Genome Heatmap
  // ══════════════════════════════════════════════════════════════════════════

  header('DEMO STEP 3 — Reform Genome Live Scoring & Heatmap (S3)');

  step('Scoring 3 entities...');

  const genomeBefore = GENOME_ENTITIES.map((e) => {
    const genome = getReformGenome(e.id);
    return { id: e.id, nameEn: genome?.nameEn, reformGenome: genome?.reformGenome ?? {} };
  });

  const t6s = process.hrtime();
  const scoreResults = await Promise.allSettled(
    GENOME_ENTITIES.map((e) => scoreEntity(e.id, e.context))
  );
  timing('S3 genome scoring (3 entities)', elapsed(t6s));

  scoreResults.forEach((r, i) => {
    const eid = GENOME_ENTITIES[i].id;
    if (r.status === 'fulfilled' && r.value && !r.value.flagged) {
      console.log(chalk.green(`  ✓  ${eid} scored`));
    } else {
      console.log(chalk.yellow(`  ⚠  ${eid} — ${r.reason?.message || 'flagged or null'}`));
    }
  });

  // Print heatmap BEFORE intervention
  console.log(chalk.bold.white('\n  ── REFORM GENOME HEATMAP (current scores) ─────────────'));
  const genomeAfterScore = GENOME_ENTITIES.map((e) => {
    const genome = getReformGenome(e.id);
    return {
      id:          e.id,
      nameEn:      genome?.nameEn || e.id,
      reformGenome: genome?.reformGenome ?? {},
    };
  });
  printHeatmap(genomeAfterScore);

  // Simulate intervention on MOIA
  step('Simulating intervention on JO-MOIA (civil registry digitalisation)');
  const beforeMOIA = getReformGenome('JO-MOIA');
  updateReformGenome('JO-MOIA', INTERVENTION_SCORES);
  const afterMOIA  = getReformGenome('JO-MOIA');

  console.log(chalk.bold.white('\n  ── GENOME CHANGE: JO-MOIA (Ministry of Interior) ──────'));
  const axes = ['governance', 'talent', 'leadershipSpeed', 'executionDiscipline'];
  for (const ax of axes) {
    const prev = beforeMOIA?.reformGenome?.[ax] ?? 50;
    const next = afterMOIA?.reformGenome?.[ax]  ?? INTERVENTION_SCORES[ax] ?? prev;
    const delta = (next - prev).toFixed(1);
    const arrow = delta > 0 ? chalk.green(`▲ +${delta}`) : delta < 0 ? chalk.red(`▼ ${delta}`) : chalk.gray('─');
    kv(`  ${ax}:`, `${prev} → ${next}  ${arrow}`, 'white');
  }

  // Final heatmap after intervention
  console.log(chalk.bold.white('\n  ── REFORM GENOME HEATMAP (post-intervention) ───────────'));
  const genomePostIntervention = GENOME_ENTITIES.map((e) => {
    const genome = getReformGenome(e.id);
    return {
      id:          e.id,
      nameEn:      genome?.nameEn || e.id,
      reformGenome: genome?.reformGenome ?? {},
    };
  });
  printHeatmap(genomePostIntervention);

  // ══════════════════════════════════════════════════════════════════════════
  //  DEMO STEP 4 — System Status
  // ══════════════════════════════════════════════════════════════════════════

  header('DEMO STEP 4 — System Health Status');

  const t7s = process.hrtime();
  let status;
  try {
    status = await minerva.getSystemStatus();
  } catch (err) {
    console.error(chalk.red('  getSystemStatus failed: ' + err.message));
    status = null;
  }
  timing('getSystemStatus', elapsed(t7s));

  if (status) {
    kv('Online:',       status.online ? chalk.green('YES') : chalk.red('NO'));
    kv('Signal count:', String(status.signalCount ?? 0), 'white');
    kv('Entities:',     String(status.entityCount ?? 0), 'white');
    kv('Open tasks:',   String(status.openTasks ?? getOpenTasks().open.length), 'white');
    kv('Review queue:', String(status.humanReviewQueue ?? 0),
       status.humanReviewQueue > 0 ? 'yellow' : 'white');
    kv('Last brief:',   status.lastBriefAt ?? 'none yet', 'white');

    console.log(chalk.bold.white('\n  ── CAPABILITY STATUS ───────────────────────────────────'));
    if (status.capabilities) {
      for (const [key, cap] of Object.entries(status.capabilities)) {
        const color = cap.status === 'active' ? 'green' : cap.status === 'stub' ? 'yellow' : 'red';
        console.log(chalk[color](
          `  ${key.toUpperCase().padEnd(6)}  ${cap.name.padEnd(32)}  [${cap.status.toUpperCase()}]`
        ));
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  SUMMARY
  // ══════════════════════════════════════════════════════════════════════════

  const totalMs = elapsed(totalStart);

  const bar = '═'.repeat(60);
  console.log('\n' + chalk.cyan(bar));
  console.log(chalk.bold.cyan('  MINERVA DEMO COMPLETE'));
  console.log(chalk.gray(`  Total runtime: ${totalMs}`));
  console.log(chalk.cyan(bar) + '\n');

  // Graceful shutdown (prevents open DB handles hanging the process)
  try { minerva.shutdown(); } catch { /* already shut down */ }
})().catch((err) => {
  console.error(chalk.bold.red('\n[DEMO FATAL ERROR]'), err.message);
  console.error(err.stack);
  process.exitCode = 1;
});
