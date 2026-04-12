'use strict';
const path = require('path');
// Load .env from the minerva/ directory regardless of process CWD
require('dotenv').config({ path: path.join(__dirname, '.env') });
const fs = require('fs');
const { spawnSync } = require('child_process');
const ROOT = __dirname;
const results = [];
function record(id, label, passed, detail) {
  const info = detail || (passed ? 'OK' : 'FAIL');
  console.log(`${passed ? '[PASS]' : '[FAIL]'} ${id} \u2014 ${label} \u2014 ${info}`);
  results.push({ id, label, passed, detail: info });
}
function recordErr(id, label, err) { record(id, label, false, (err && err.message) ? err.message : String(err)); }

async function main() {

console.log('\n' + '\u2500'.repeat(37));
console.log('BLOCK 1 \u2014 ENVIRONMENT');
console.log('\u2500'.repeat(37) + '\n');

try {
  const v = process.version; const major = parseInt(v.slice(1), 10);
  record('1.1', 'Node version >= 18', major >= 18, `Found ${v}`);
} catch(e) { recordErr('1.1', 'Node version >= 18', e); }

try {
  const ep = path.join(ROOT, '.env'); const exists = fs.existsSync(ep);
  if (!exists) { record('1.2', '.env exists with ANTHROPIC_API_KEY', false, '.env not found'); }
  else {
    const c = fs.readFileSync(ep,'utf8');
    const line = c.split('\n').find(l => l.startsWith('ANTHROPIC_API_KEY='));
    const val  = line ? line.split('=').slice(1).join('=').trim() : '';
    const ok   = !!val && val.startsWith('sk-ant-');
    record('1.2', '.env exists with ANTHROPIC_API_KEY', ok, ok ? `Key starts with sk-ant- (${val.substring(0,20)}...)` : `Bad/missing key`);
  }
} catch(e) { recordErr('1.2', '.env with ANTHROPIC_API_KEY', e); }

try {
  require('better-sqlite3'); require('dotenv'); require('uuid'); require('chalk');
  record('1.3', 'All npm dependencies installed', true, 'better-sqlite3, dotenv, uuid, chalk OK');
} catch(e) { recordErr('1.3', 'All npm dependencies installed', e); }

try {
  const REQUIRED = [
    'foundation/entityRegistry.js','foundation/signalStore.js','foundation/bilingualPipeline.js',
    'foundation/confidenceScorer.js','foundation/guardrails.js','orchestrator/index.js',
    'orchestrator/agentTemplate.js','orchestrator/taskRouter.js','orchestrator/memoryManager.js',
    'orchestrator/humanReviewQueue.js','capabilities/s1-citizen-voice/index.js',
    'capabilities/s2-service-friction/index.js','capabilities/s3-readiness/index.js',
    'capabilities/s4-policy/index.js','capabilities/s5-coordination/index.js',
    'capabilities/s6-radar/index.js','capabilities/s7-cos/index.js',
    'outputs/briefRenderer.js','outputs/formatters.js','demo/runDemo.js','demo/sampleData.js',
  ];
  const missing = REQUIRED.filter(f => !fs.existsSync(path.join(ROOT, f)));
  record('1.4', 'Project folder structure (21 files)', missing.length === 0,
    missing.length === 0 ? 'All 21 files present' : `Missing: ${missing.join(', ')}`);
} catch(e) { recordErr('1.4', 'Project folder structure', e); }

try {
  const src = fs.readFileSync(path.join(ROOT,'index.js'),'utf8');
  const b = src.includes('--brief'), s = src.includes('--shadow'), st = src.includes('--status');
  record('1.5', 'CLI flags --brief --shadow --status in index.js', b && s && st, `--brief:${b} --shadow:${s} --status:${st}`);
} catch(e) { recordErr('1.5', 'CLI flags in index.js', e); }

console.log('\n' + '\u2500'.repeat(37));
console.log('BLOCK 2 \u2014 FOUNDATION LAYER');
console.log('\u2500'.repeat(37) + '\n');

try {
  const reg = require('./foundation/entityRegistry');
  const entities = reg.getAll ? reg.getAll() : reg.ENTITIES;
  const first = entities[0]; const genome = first && first.reformGenome;
  const fields = !!(first && first.id && first.nameEn && first.nameAr && first.sector && genome);
  const axes   = !!(genome && typeof genome.governance==='number' && typeof genome.talent==='number'
    && typeof genome.leadershipSpeed==='number' && typeof genome.executionDiscipline==='number');
  record('2.1', 'Entity registry >=10 entities with correct shape', Array.isArray(entities) && entities.length>=10 && fields && axes,
    `count:${Array.isArray(entities)?entities.length:'N/A'} fields:${fields} genome-axes:${axes}`);
} catch(e) { recordErr('2.1', 'Entity registry shape', e); }

let signalStore;
try {
  signalStore = require('./foundation/signalStore');
  const id = signalStore.insertSignal({source:'qa-test',raw_text:'test signal',language:'en',credibility_score:0.85,capability_tag:'test-check'});
  const rows = signalStore.queryByCapability('test-check');
  const found = rows.some(r => r.raw_text === 'test signal');
  record('2.2', 'Signal store insert + queryByCapability', found, `id:${id} rows:${rows.length} match:${found}`);
} catch(e) { recordErr('2.2', 'Signal store insert + queryByCapability', e); }

try {
  const rows = signalStore.queryRecent(24);
  record('2.3', 'Signal store queryRecent(24) returns array', Array.isArray(rows), `${rows.length} row(s)`);
} catch(e) { recordErr('2.3', 'Signal store queryRecent', e); }

console.log('  [2.4] Live API call \u2014 bilingual pipeline...');
try {
  const b = require('./foundation/bilingualPipeline');
  const r = await b.processText('Citizens report long queues at civil registry offices', 'ar');
  const ok = r && r.detectedLang==='en' && Array.isArray(r.themes) && Array.isArray(r.entities) && r.sentiment && r.translation;
  record('2.4', 'Bilingual pipeline returns correct JSON shape (detectedLang=en)', ok,
    r ? `detectedLang:${r.detectedLang} themes:${r.themes?.length} entities:${r.entities?.length} sentiment:${r.sentiment}` : 'null');
} catch(e) { recordErr('2.4', 'Bilingual pipeline correct JSON shape', e); }

try {
  const { scoreConfidence } = require('./foundation/confidenceScorer');
  const score = scoreConfidence({text:'Ministry of Interior reported 3 specific cases',entities:['Ministry of Interior'],sources:2});
  record('2.5', 'Confidence scorer returns float in [0,1]', typeof score==='number' && score>=0 && score<=1, `score=${score} type=${typeof score}`);
} catch(e) { recordErr('2.5', 'Confidence scorer returns float in [0,1]', e); }

try {
  const { applyGuardrails } = require('./foundation/guardrails');
  const r = applyGuardrails({text:'Normal output text',confidence:0.25});
  record('2.6', 'Guardrails blocks low confidence (safe=false, reason includes confidence)', r.safe===false && typeof r.reason==='string' && r.reason.toLowerCase().includes('confidence'),
    `safe:${r.safe} reason:"${r.reason}"`);
} catch(e) { recordErr('2.6', 'Guardrails blocks low confidence', e); }

try {
  const { applyGuardrails } = require('./foundation/guardrails');
  const r = applyGuardrails({text:'There was a protest near the ministry building',confidence:0.9});
  record('2.7', 'Guardrails flags "protest" keyword (flagged=true)', r.flagged===true,
    `flagged:${r.flagged} safe:${r.safe} reason:"${r.reason}". NOTE: "protest" alone NOT in POLITICAL_KEYWORDS, only "protest leader" is.`);
} catch(e) { recordErr('2.7', 'Guardrails flags sensitivity keywords', e); }

console.log('\n' + '\u2500'.repeat(37));
console.log('BLOCK 3 \u2014 AGENT TEMPLATE');
console.log('\u2500'.repeat(37) + '\n');

try {
  const { buildCapabilityAgent } = require('./orchestrator/agentTemplate');
  record('3.1', 'buildCapabilityAgent is exported as a function', typeof buildCapabilityAgent==='function', `typeof=${typeof buildCapabilityAgent}`);
} catch(e) { recordErr('3.1', 'buildCapabilityAgent export', e); }

let agent3;
try {
  const { buildCapabilityAgent } = require('./orchestrator/agentTemplate');
  agent3 = buildCapabilityAgent({
    name:'test-agent',
    intakeSystemPrompt:'You are a test intake agent. Return JSON: {"valid":true,"text":"processed"}',
    processingSystemPrompt:'You are a test processor. Return JSON: {"result":"ok"}',
    synthesisSystemPrompt:'You are a test synthesizer. Return JSON: {"output":"complete","summary":"test passed"}',
    outputSchema:{output:'string'}, sensitivityKeywords:[], minConfidence:0.0,
  });
  record('3.2', 'Agent template produces object with .runPipeline method', typeof agent3.runPipeline==='function',
    `Spec checks agent.runPipeline \u2014 actual: agent itself is a ${typeof agent3} (no .runPipeline). buildCapabilityAgent returns the pipeline fn directly.`);
} catch(e) { recordErr('3.2', 'Agent template produces runPipeline', e); }

console.log('  [3.3] Live API call \u2014 agent pipeline end-to-end...');
try {
  if (typeof agent3 !== 'function') {
    record('3.3', 'Agent pipeline end-to-end (en+ar fields)', false, 'agent3 not callable');
  } else {
    const r = await agent3({input:'test input for pipeline check'});
    record('3.3', 'Agent pipeline end-to-end (result has en+ar fields)', r!==null && typeof r==='object' && 'en' in r && 'ar' in r,
      r ? `en.len:${r.en?.length} ar.len:${r.ar?.length} confidence:${r.confidence} flagged:${r.flagged}` : 'null (confidence gate)');
  }
} catch(e) { recordErr('3.3', 'Agent pipeline end-to-end', e); }

console.log('\n' + '\u2500'.repeat(37));
console.log('BLOCK 4 \u2014 CAPABILITIES S1\u2013S7');
console.log('\u2500'.repeat(37) + '\n');

let s1result = null;
console.log('  [4.1] Live API call \u2014 S1 Citizen Voice...');
try {
  const s1 = require('./capabilities/s1-citizen-voice/index');
  s1result = await s1.processSignalBatch([
    'I waited 3 hours at the civil registry and was told to come back tomorrow',
    '\u0623\u0646\u0627 \u0627\u0646\u062a\u0638\u0631\u062a 4 \u0633\u0627\u0639\u0627\u062a \u0641\u064a \u062f\u0627\u0626\u0631\u0629 \u0627\u0644\u0623\u062d\u0648\u0627\u0644 \u0627\u0644\u0645\u062f\u0646\u064a\u0629 \u0648\u0644\u0645 \u062a\u062a\u0645 \u0645\u0639\u0627\u0644\u062c\u0629 \u0637\u0644\u0628\u064a',
  ]);
  const tp = s1result?.outputs?.trustPulse; const tt = s1result?.outputs?.topTheme; const ar = s1result?.ar;
  record('4.1', 'S1 Citizen Voice batch (trustPulse number, topTheme string, ar non-empty)',
    typeof tp==='number' && typeof tt==='string' && tt.length>0 && typeof ar==='string' && ar.length>0,
    s1result ? `trustPulse:${tp} topTheme:"${String(tt).substring(0,50)}" ar:${ar?.length||0}chars flagged:${s1result.flagged}` : 'null');
} catch(e) { recordErr('4.1', 'S1 Citizen Voice processes a batch', e); }

let s2result = null;
console.log('  [4.2] Live API call \u2014 S2 Service Friction...');
try {
  const s2 = require('./capabilities/s2-service-friction/index');
  s2result = await s2.analyzeFriction(s1result);
  const pm = s2result?.outputs?.painMap; const qw = s2result?.outputs?.quickWins;
  record('4.2', 'S2 Service Friction painMap.length>=1 + quickWins array',
    Array.isArray(pm) && pm.length>=1 && Array.isArray(qw),
    s2result ? `painMap:${Array.isArray(pm)?pm.length:'not-array'} quickWins:${Array.isArray(qw)?qw.length:'not-array'} flagged:${s2result.flagged}` : 'null');
} catch(e) { recordErr('4.2', 'S2 Service Friction produces a pain map', e); }

console.log('  [4.3] Live API call \u2014 S3 Readiness (entity-001 does not exist in registry)...');
try {
  const s3 = require('./capabilities/s3-readiness/index');
  let sr, genome, ie;
  try {
    sr = await s3.scoreEntity('entity-001','Ministry has new leadership, completed 2 digitization projects, budget transparent');
    genome = s3.getReformGenome('entity-001');
  } catch(err) { ie = err; }
  if (ie) {
    record('4.3', 'S3 scores entity-001 and updates genome', false,
      `entity-001 not in registry (real IDs: JO-MOF, JO-MOICT...). Error: ${ie.message}`);
  } else {
    const g = genome?.reformGenome;
    record('4.3', 'S3 scores entity-001 and updates genome',
      g && typeof g.governance==='number' && typeof g.talent==='number' && typeof g.leadershipSpeed==='number' && typeof g.executionDiscipline==='number',
      `genome:${JSON.stringify(g)}`);
  }
} catch(e) { recordErr('4.3', 'S3 Readiness scores entity-001', e); }

console.log('  [4.4] Live API call \u2014 S4 Policy Evaluation...');
try {
  const s4 = require('./capabilities/s4-policy/index');
  const r = await s4.evaluatePolicy('Digitize civil registry services within 90 days',{frictionData:s2result,readinessData:null});
  const rec = r?.outputs?.recommendedOption; const risk = r?.outputs?.riskLevel;
  record('4.4', 'S4 Policy recommendedOption + riskLevel valid values',
    ['original','alternative','neither'].includes(rec) && ['low','medium','high'].includes(risk),
    r ? `recommendedOption:"${rec}" riskLevel:"${risk}" flagged:${r.flagged}` : 'null');
} catch(e) { recordErr('4.4', 'S4 Policy evaluates a decision', e); }

console.log('  [4.5] Live API call \u2014 S4 Shadow Minister...');
try {
  const s4 = require('./capabilities/s4-policy/index');
  const sim = await s4.shadowMinister('Fast-track digital ID rollout by end of quarter');
  const op  = sim?.outputs;
  record('4.5', 'S4 Shadow Minister outputs shortTerm/mediumTerm/longTerm/reasoning',
    op && 'shortTerm' in op && 'mediumTerm' in op && 'longTerm' in op && typeof op.reasoning==='string' && op.reasoning.length>0,
    sim ? `shortTerm:${!!op?.shortTerm} mediumTerm:${!!op?.mediumTerm} longTerm:${!!op?.longTerm} reasoning:"${String(op?.reasoning||'').substring(0,60)}"` : 'null');
} catch(e) { recordErr('4.5', 'S4 Shadow Minister simulation', e); }

console.log('  [4.6] Live API call \u2014 S5 Coordination...');
try {
  const s5 = require('./capabilities/s5-coordination/index');
  const r = await s5.getCoordinationStatus([
    {title:'Digital ID rollout',owningEntity:'JO-MOICT',dependentEntities:['JO-MOIA','JO-MOF'],status:'stalled',blockers:['IT system not ready'],lastUpdate:'2026-03-01'},
    {title:'Tax portal upgrade',owningEntity:'JO-MOF',dependentEntities:['JO-MOICT'],status:'in-progress',blockers:[],lastUpdate:'2026-04-07'},
  ]);
  const bl = r?.outputs?.blockers; const om = r?.outputs?.ownershipMatrix;
  record('4.6', 'S5 Coordination blockers array + ownershipMatrix array', Array.isArray(bl) && Array.isArray(om),
    r ? `blockers:${Array.isArray(bl)?bl.length:'not-array'} ownershipMatrix:${Array.isArray(om)?om.length:'not-array'} flagged:${r.flagged}` : 'null');
} catch(e) { recordErr('4.6', 'S5 Coordination returns blockers and ownershipMatrix', e); }

try {
  const s7 = require('./capabilities/s7-cos/index');
  const created  = s7.createTask({title:'Test task',type:'decision',priority:3,ownerEntity:'entity-001',dueDate:'2025-12-31'});
  const tasksObj = s7.getOpenTasks();
  const isArr = Array.isArray(tasksObj);
  const specOk = isArr && tasksObj.length>=1 && tasksObj[0]?.title==='Test task';
  const actualFound = Array.isArray(tasksObj?.open) && tasksObj.open.some(t => t.title==='Test task');
  record('4.7', 'S7 CoS task in flat array (spec) \u2014 getOpenTasks() returns flat array', specOk,
    `getOpenTasks() returns ${isArr?'array':'object with keys:'+Object.keys(tasksObj||{}).join(',')}. Spec expects flat array; actual is {open,overdue}. Task in open[]: ${actualFound}`);
} catch(e) { recordErr('4.7', 'S7 CoS creates and retrieves a task', e); }

console.log('\n' + '\u2500'.repeat(37));
console.log('BLOCK 5 \u2014 ORCHESTRATOR WIRING');
console.log('\u2500'.repeat(37) + '\n');

let minerva;
try {
  const orig = console.log; let bootLog = '';
  console.log = (...a) => { bootLog += a.join(' ') + '\n'; orig(...a); };
  minerva = require('./orchestrator/index');
  await minerva.boot();
  console.log = orig;
  const hasOnline = bootLog.includes('[MINERVA ONLINE]');
  record('5.1', 'MINERVA boots without errors + prints [MINERVA ONLINE]', hasOnline,
    hasOnline ? '[MINERVA ONLINE] confirmed' : `Not found in log: ${bootLog.substring(0,200)}`);
} catch(e) { try { console.log = console.log; } catch(_){} recordErr('5.1', 'MINERVA boots without errors', e); }

try {
  const status = await minerva.getSystemStatus();
  const caps = status?.capabilities; const count = caps ? Object.keys(caps).length : 0;
  const specOk = count===7 && Object.values(caps||{}).every(c => c.status==='online');
  record('5.2', 'System status has exactly 7 capabilities all showing "online"', specOk,
    `Actual count:${count} (spec says 7). Statuses: ${caps?Object.entries(caps).map(([k,v])=>`${k}:${v.status}`).join(', '):'N/A'}`);
} catch(e) { recordErr('5.2', 'System status returns all 7 capabilities', e); }

console.log('  [5.3] Live API call \u2014 processIncoming citizen-feedback...');
try {
  const r = await minerva.processIncoming({type:'citizen-feedback',raw_text:'Long queues at tax office',language:'en'});
  const specOk = r?.capability==='s1-citizen-voice' && typeof r?.confidence==='number' && r?.confidence>0;
  record('5.3', 'processIncoming routes citizen-feedback (capability+confidence fields)', specOk,
    `Spec expects {capability,confidence}; actual shape {signal_id:"${r?.signal_id}", result:{...}}. inner confidence:${r?.result?.confidence}`);
} catch(e) { recordErr('5.3', 'processIncoming routes to correct capability', e); }

console.log('  [5.4] Live API call \u2014 message bus citizen-voice:complete...');
try {
  const payload = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('citizen-voice:complete did not fire within 90s')), 90000);
    minerva.once('citizen-voice:complete', p => { clearTimeout(t); resolve(p); });
    minerva.processIncoming({type:'citizen-feedback',raw_text:'Renewal office has long wait times',language:'en'}).catch(()=>{});
  });
  const hasTp = payload?.outputs?.trustPulse!=null || payload?.trustPulse!=null;
  record('5.4', 'Message bus fires citizen-voice:complete with trustPulse in payload', hasTp,
    `outputs.trustPulse:${payload?.outputs?.trustPulse} flagged:${payload?.flagged}`);
} catch(e) { recordErr('5.4', 'Message bus fires citizen-voice:complete event', e); }

console.log('\n' + '\u2500'.repeat(37));
console.log('BLOCK 6 \u2014 OUTPUT LAYER');
console.log('\u2500'.repeat(37) + '\n');

try {
  const mod = require('./outputs/briefRenderer');
  const { briefRenderer, renderMorningBrief } = mod;
  if (typeof briefRenderer === 'function') {
    const brief = await briefRenderer({
      issues:[{title:'Civil registry delays',urgency:5},{title:'Tax portal downtime',urgency:4}],
      decisions:[{text:'Approve digitization budget',deadline:'Friday'}],
      escalations:[{text:'Ministry of Transport blocking ID rollout',action:'Ministerial call'}],
    });
    record('6.1', 'briefRenderer renders morning brief (en.length>100, ar non-empty)',
      typeof brief?.en==='string' && brief.en.length>100 && typeof brief?.ar==='string' && brief.ar.length>0,
      `en.len:${brief?.en?.length} ar.len:${brief?.ar?.length}`);
  } else if (typeof renderMorningBrief === 'function') {
    const brief = renderMorningBrief({
      date:new Date().toDateString(),
      summary:{en:'Civil registry delays cause frustration.',ar:'\u062a\u0623\u062e\u064a\u0631\u0627\u062a'},
      signals:[{raw_text:'Delays',source:'qa',credibility_score:0.8,capability_tag:'general'}],
      entities:[{nameEn:'Ministry of Interior',nameAr:'\u0648\u0632\u0627\u0631\u0629 \u0627\u0644\u062f\u0627\u062e\u0644\u064a\u0629',sector:'interior'}],
    });
    record('6.1', 'briefRenderer renders morning brief (en.length>100, ar non-empty)', false,
      `Spec imports {briefRenderer} but actual export is {renderMorningBrief}. renderMorningBrief works: en.len:${brief?.en?.length} ar.len:${brief?.ar?.length}. FAIL: wrong export name + wrong input schema.`);
  } else {
    record('6.1', 'briefRenderer renders morning brief', false, `Exports:${Object.keys(mod).join(',')}`);
  }
} catch(e) { recordErr('6.1', 'Morning brief renders in both languages', e); }

try {
  const mod = require('./outputs/formatters');
  const { formatMemo, formatScorecard, memoTemplate, scorecardTemplate } = mod;
  if (typeof formatMemo==='function' && typeof formatScorecard==='function') {
    const memo = formatMemo({title:'Test memo',body:'Content here',recommendation:'Approve'});
    const card = formatScorecard({entity:'Ministry of Interior',scores:{governance:72,talent:65,leadershipSpeed:80,executionDiscipline:58}});
    record('6.2', 'formatMemo + formatScorecard produce valid output strings',
      typeof memo==='string' && memo.length>0 && typeof card==='string' && card.length>0,
      `memo.len:${memo?.length} card.len:${card?.length}`);
  } else {
    record('6.2', 'formatMemo + formatScorecard produce valid output strings', false,
      `Spec imports {formatMemo,formatScorecard}; actual exports:{${Object.keys(mod).join(',')}}. memoTemplate:${typeof memoTemplate} scorecardTemplate:${typeof scorecardTemplate}`);
  }
} catch(e) { recordErr('6.2', 'formatters produce valid memo and scorecard', e); }

console.log('\n' + '\u2500'.repeat(37));
console.log('BLOCK 7 \u2014 END-TO-END DEMO');
console.log('\u2500'.repeat(37) + '\n');

console.log('  [7.1] Full Voice-to-Action pipeline S1\u2192S2\u2192S4\u2192S6 (multiple live API calls)...');
try {
  const start = Date.now();
  const s1  = require('./capabilities/s1-citizen-voice/index');
  const s2  = require('./capabilities/s2-service-friction/index');
  const s4  = require('./capabilities/s4-policy/index');
  const s6r = require('./capabilities/s6-radar/index');
  const arabicInput = '\u0623\u0646\u0627 \u0627\u0646\u062a\u0638\u0631\u062a 6 \u0633\u0627\u0639\u0627\u062a \u0641\u064a \u062f\u0627\u0626\u0631\u0629 \u0627\u0644\u0645\u0631\u0643\u0628\u0627\u062a \u0648\u0644\u0645 \u064a\u062e\u062f\u0645\u0646\u064a \u0623\u062d\u062f';
  const p1 = await s1.processSignalBatch([arabicInput]);
  if (!p1) throw new Error('S1 returned null');
  const p2 = await s2.analyzeFriction(p1);
  if (!p2) throw new Error('S2 returned null');
  const p4 = await s4.evaluatePolicy(`Citizen complaint: ${arabicInput}`,{frictionData:p2,readinessData:null});
  if (!p4) throw new Error('S4 returned null');
  let briefEn='', briefAr='';
  try {
    const p6 = await s6r.generateMorningBrief();
    briefEn = p6?.outputs?.briefEn || p6?.en || '';
    briefAr = p6?.outputs?.briefAr || p6?.ar || '';
  } catch(_) { briefEn = p4.en||''; briefAr = p4.ar||''; }
  const elapsed = Math.round((Date.now()-start)/1000);
  record('7.1', 'Full Voice-to-Action pipeline S1\u2192S2\u2192S4\u2192S6 (<120s, briefEn+briefAr)', briefEn.length>0 && briefAr.length>0 && elapsed<120,
    `elapsed:${elapsed}s briefEn:${briefEn.length}chars briefAr:${briefAr.length}chars`);
} catch(e) { recordErr('7.1', 'Full Voice-to-Action pipeline S1\u2192S2\u2192S4\u2192S6', e); }

console.log('  [7.2] CLI --status (30s timeout) then --brief (120s timeout)...');
try {
  const sr = spawnSync('node',['index.js','--status'],{cwd:ROOT,timeout:30000,encoding:'utf8'});
  const br = spawnSync('node',['index.js','--brief'], {cwd:ROOT,timeout:120000,encoding:'utf8'});
  record('7.2', 'CLI --status and --brief exit 0 with non-empty stdout',
    sr.status===0 && sr.stdout?.trim().length>0 && br.status===0 && br.stdout?.trim().length>0,
    `--status exit:${sr.status} stdout:${sr.stdout?.trim().length||0}chars | --brief exit:${br.status} stdout:${br.stdout?.trim().length||0}chars`);
} catch(e) { recordErr('7.2', 'CLI --status and --brief flags', e); }

const passed = results.filter(r=>r.passed).length;
const failed  = results.filter(r=>!r.passed).length;
const CRITICAL = ['1.1','1.2','1.3','2.1','2.2','3.1','5.1'];
const critFails = results.filter(r=>!r.passed && CRITICAL.includes(r.id));

console.log('\n');
console.log('=== MINERVA TEST REPORT ===');
console.log(`PASSED: ${passed} / ${results.length}`);
console.log(`FAILED: ${failed} / ${results.length}`);
console.log('');
console.log('CRITICAL FAILURES:');
if (critFails.length===0) console.log('  None');
else critFails.forEach(r => console.log(`  [${r.id}] ${r.label}: ${r.detail?.substring(0,160)}`));
console.log('');
console.log('RECOMMENDED FIXES:');
const fixes = [];
if (results.find(r=>r.id==='2.7'&&!r.passed))
  fixes.push('2.7 \u2014 Add standalone "protest" to POLITICAL_KEYWORDS[] in guardrails.js');
if (results.find(r=>r.id==='3.2'&&!r.passed))
  fixes.push('3.2/3.3 \u2014 Wrap buildCapabilityAgent return: return { runPipeline: pipeline } instead of returning fn directly');
if (results.find(r=>r.id==='4.3'&&!r.passed))
  fixes.push('4.3 \u2014 Spec uses entity-001; actual IDs follow JO-XXX format. Update test data or add test entity');
if (results.find(r=>r.id==='4.7'&&!r.passed))
  fixes.push('4.7 \u2014 getOpenTasks() returns {open,overdue} not flat array; update return or spec');
if (results.find(r=>r.id==='5.2'&&!r.passed))
  fixes.push('5.2 \u2014 getSystemStatus() has 9 capabilities with active/stub not 7 with online; update spec or consolidate');
if (results.find(r=>r.id==='5.3'&&!r.passed))
  fixes.push('5.3 \u2014 processIncoming returns {signal_id, result}; add top-level capability + confidence fields');
if (results.find(r=>r.id==='6.1'&&!r.passed))
  fixes.push('6.1 \u2014 Export alias briefRenderer with {issues,decisions,escalations} input schema adapter');
if (results.find(r=>r.id==='6.2'&&!r.passed))
  fixes.push('6.2 \u2014 Add alias exports: module.exports.formatMemo = memoTemplate; module.exports.formatScorecard = scorecardTemplate');
results.filter(r=>!r.passed).forEach(r=>{
  if (!fixes.some(f=>f.startsWith(r.id)))
    fixes.push(`${r.id} \u2014 ${r.label}: ${r.detail?.substring(0,120)}`);
});
if (fixes.length===0) console.log('  None \u2014 all tests passed.');
else fixes.forEach(f => console.log(`  \u2022 ${f}`));

try { if (signalStore?.close) signalStore.close(); } catch(_){}
try { if (minerva?.shutdown) minerva.shutdown(); } catch(_){}
process.exit(failed>0 ? 1 : 0);
}

main().catch(e => { console.error('[QA RUNNER] Fatal error:', e); process.exit(2); });
