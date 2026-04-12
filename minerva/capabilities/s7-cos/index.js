'use strict';

require('dotenv').config();
const { v4: uuidv4 } = require('uuid');

const { buildCapabilityAgent }        = require('../../orchestrator/agentTemplate');
const { generateMorningBrief }        = require('../s6-radar/index');
const { evaluatePolicy }              = require('../s4-policy/index');
const { getCoordinationStatus }       = require('../s5-coordination/index');
const memory                          = require('../../orchestrator/memoryManager');

// ---------------------------------------------------------------------------
// Persistence keys
// ---------------------------------------------------------------------------

const TASKS_KEY = 'cos:tasks';

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const agent = buildCapabilityAgent({
  name: 'chief-of-staff',

  minConfidence: 0.78,

  intakeSystemPrompt:
    'You are the Minister\'s chief of staff. ' +
    'You receive the morning brief and any pending items from the Minister\'s tracker. ' +
    'Parse each action item into a structured task: ' +
    '{taskId (uuid), title, type: meeting|decision|memo|follow-up|escalation, ' +
    'priority: 1-5, ownerEntity, dueDate, status: open|in-progress|resolved|escalated, ' +
    'sourceCapability, context: string}. ' +
    'Validate all existing open tasks against new brief -- mark any as resolved if covered. ' +
    'Return updated task list as JSON array.',

  processingSystemPrompt:
    'You are a ministerial schedule optimizer. ' +
    'From the open task list: ' +
    '1) Generate today\'s agenda -- time-block the top 5 tasks by priority and type. ' +
    '2) Draft a 30-second verbal briefing script the Minister can use to open a team meeting. ' +
    '3) Flag any task that has been open for more than 5 days with no progress as OVERDUE. ' +
    '4) Identify which tasks can be delegated vs which need the Minister directly. ' +
    'Return JSON: {agenda: array, openingScript: string, overdueItems: array, ' +
    'delegateTasks: array, ministerDirectItems: array}',

  synthesisSystemPrompt:
    'Produce the Daily Chief of Staff Package -- three components: ' +
    '1) DAILY BRIEF (5 bullet points -- what happened yesterday, what\'s critical today). ' +
    '2) MEETING PREP NOTE for the first meeting of the day ' +
    '(background, key points, suggested Minister questions, desired outcome). ' +
    '3) FOLLOW-UP TRACKER summary (open items, overdue items, resolved since yesterday). ' +
    'Format each section clearly. ' +
    'Return JSON: {dailyBrief: {en: string, ar: string}, ' +
    'meetingPrep: {en: string, ar: string}, ' +
    'followUpTracker: {open: array, overdue: array, resolvedToday: array}}',

  outputSchema: {
    dailyBrief:       'object',
    meetingPrep:      'object',
    followUpTracker:  'object',
  },

  sensitivityKeywords: [
    'confidential',
    'secret',
    'private meeting',
    'off record',
  ],
});

// ---------------------------------------------------------------------------
// Task persistence helpers (SQLite via memoryManager key-value store)
// ---------------------------------------------------------------------------

/**
 * Loads the task list from persistent memory.
 * @returns {Array<object>}
 */
function _loadTasks() {
  const raw = memory.recall(TASKS_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    console.warn('[S7 CoS] Task store corrupted — resetting.');
    return [];
  }
}

/**
 * Persists the task list to memory.
 * @param {Array<object>} tasks
 */
function _saveTasks(tasks) {
  memory.remember(TASKS_KEY, JSON.stringify(tasks));
}

/**
 * Returns the number of days between a date string and now.
 * @param {string} dateStr - ISO-8601 or other Date-parseable string
 * @returns {number}
 */
function _daysSince(dateStr) {
  if (!dateStr) return 0;
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generates the full Chief of Staff daily package.
 * Auto-pulls the latest morning brief from S6-Radar and passes current open
 * tasks to the pipeline.
 *
 * @returns {Promise<object|null>}
 */
async function getDailyPackage() {
  console.log('[S7 CoS] Generating daily package...');

  // Fetch morning brief from S6 Radar (tolerates failure)
  let briefContext = null;
  try {
    briefContext = await generateMorningBrief();
    if (briefContext?.flagged) briefContext = null;
  } catch (err) {
    console.warn('[S7 CoS] S6 Radar unavailable:', err.message);
  }

  const openTasks = _loadTasks().filter((t) => t.status !== 'resolved');

  const inputData = {
    briefSummary:   briefContext?.en || 'No brief available.',
    briefOutputs:   briefContext?.outputs ?? {},
    openTasks,
    packageDate:    new Date().toISOString().slice(0, 10),
    generatedAt:    new Date().toISOString(),
  };

  const result = await agent(inputData);

  // Sync resolved tasks back to the store if the pipeline resolved any
  if (result && !result.flagged && Array.isArray(result.outputs?.followUpTracker?.resolvedToday)) {
    const resolvedIds = new Set(
      result.outputs.followUpTracker.resolvedToday.map((t) => t.taskId).filter(Boolean)
    );
    if (resolvedIds.size > 0) {
      const tasks = _loadTasks();
      tasks.forEach((t) => {
        if (resolvedIds.has(t.taskId)) {
          t.status      = 'resolved';
          t.resolvedAt  = new Date().toISOString();
        }
      });
      _saveTasks(tasks);
    }
  }

  return result;
}

/**
 * Creates and persists a new tracked task.
 *
 * @param {{
 *   title:            string,
 *   type?:            'meeting'|'decision'|'memo'|'follow-up'|'escalation',
 *   priority?:        number,
 *   ownerEntity?:     string,
 *   dueDate?:         string,
 *   sourceCapability?:string,
 *   context?:         string
 * }} taskData
 * @returns {object}  The created task record
 */
function createTask(taskData) {
  if (!taskData?.title) {
    throw new Error('createTask: taskData.title is required');
  }

  const task = {
    taskId:           uuidv4(),
    title:            taskData.title,
    type:             taskData.type             || 'follow-up',
    priority:         taskData.priority         ?? 3,
    ownerEntity:      taskData.ownerEntity      || null,
    dueDate:          taskData.dueDate          || null,
    status:           'open',
    sourceCapability: taskData.sourceCapability || 'manual',
    context:          taskData.context          || '',
    createdAt:        new Date().toISOString(),
    updatedAt:        new Date().toISOString(),
  };

  const tasks = _loadTasks();
  tasks.push(task);
  _saveTasks(tasks);

  console.log(`[S7 CoS] Task created: ${task.taskId} — "${task.title}"`);
  return task;
}

/**
 * Updates an existing task by taskId and persists the change.
 *
 * @param {string} taskId
 * @param {{
 *   status?:      string,
 *   priority?:    number,
 *   dueDate?:     string,
 *   ownerEntity?: string,
 *   context?:     string
 * }} updates
 * @returns {object}  The updated task record
 * @throws {Error}    If taskId is not found
 */
function updateTask(taskId, updates) {
  if (!taskId) throw new Error('updateTask: taskId is required');

  const tasks = _loadTasks();
  const idx   = tasks.findIndex((t) => t.taskId === taskId);

  if (idx === -1) {
    throw new Error(`updateTask: task "${taskId}" not found`);
  }

  const ALLOWED = ['status', 'priority', 'dueDate', 'ownerEntity', 'context', 'type', 'title'];
  for (const key of ALLOWED) {
    if (key in updates) tasks[idx][key] = updates[key];
  }
  tasks[idx].updatedAt = new Date().toISOString();

  if (updates.status === 'resolved' && !tasks[idx].resolvedAt) {
    tasks[idx].resolvedAt = new Date().toISOString();
  }

  _saveTasks(tasks);
  console.log(`[S7 CoS] Task updated: ${taskId} → status=${tasks[idx].status}`);
  return tasks[idx];
}

/**
 * Returns all open and overdue tasks.
 * A task is considered overdue if it has been open for more than 5 days.
 *
 * @returns {{ open: Array<object>, overdue: Array<object> }}
 */
function getOpenTasks() {
  const all      = _loadTasks();
  const open     = all.filter((t) => t.status !== 'resolved');
  const overdue  = open.filter((t) => _daysSince(t.createdAt) > 5 && t.status === 'open');

  return { open, overdue };
}

/**
 * Generates a meeting preparation pack for an upcoming meeting using
 * context from S4 (policy) and S5-Coordination.
 *
 * @param {string}    meetingTitle
 * @param {string[]}  participants   - List of participant names or entity ids
 * @param {string[]}  agenda         - Agenda line items
 * @returns {Promise<object|null>}
 */
async function prepMeeting(meetingTitle, participants, agenda) {
  if (!meetingTitle) throw new Error('prepMeeting: meetingTitle is required');

  const agendaText = Array.isArray(agenda) ? agenda.join('; ') : String(agenda || '');

  // Pull policy and coordination context in parallel
  const [policyResult, coordResult] = await Promise.allSettled([
    evaluatePolicy(
      `Meeting preparation for: ${meetingTitle}. Agenda: ${agendaText}`,
      { frictionData: null, readinessData: null }
    ),
    getCoordinationStatus([{
      title:             meetingTitle,
      owningEntity:      participants[0] || null,
      dependentEntities: participants.slice(1),
      status:            'planning',
      blockers:          [],
      lastUpdate:        new Date().toISOString().slice(0, 10),
    }]),
  ]);

  const policyContext = policyResult.status === 'fulfilled' && !policyResult.value?.flagged
    ? policyResult.value
    : null;

  const coordContext = coordResult.status === 'fulfilled' && !coordResult.value?.flagged
    ? coordResult.value
    : null;

  const inputData = {
    meetingTitle,
    participants,
    agenda,
    policyBrief:        policyContext?.en  || null,
    policyRisk:         policyContext?.outputs?.riskLevel || null,
    coordinationBrief:  coordContext?.en   || null,
    openTasks:          getOpenTasks().open.filter((t) =>
      participants.some((p) => t.ownerEntity === p)
    ),
    prepDate: new Date().toISOString(),
  };

  return agent(inputData);
}

module.exports = { getDailyPackage, createTask, updateTask, getOpenTasks, prepMeeting };

// ---------------------------------------------------------------------------
// Self-test (node capabilities/s7-cos/index.js)
// ---------------------------------------------------------------------------

if (require.main === module) {
  (async () => {
    console.log('[S7 CoS] Running self-test...\n');

    // 1. createTask — synchronous, no API
    const t1 = createTask({
      title:            'Review civil registry digitization proposal',
      type:             'decision',
      priority:         1,
      ownerEntity:      'JO-MOIA',
      dueDate:          new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
      sourceCapability: 's4-policy',
      context:          'Proposal submitted by MOICT for 90-day civil registry upgrade.',
    });
    console.log('createTask OK:', t1.taskId, '|', t1.title);

    const t2 = createTask({
      title:            'Follow up: BRT Phase 2 budget release with MOF',
      type:             'follow-up',
      priority:         2,
      ownerEntity:      'JO-MOT',
      sourceCapability: 's5-coordination',
      context:          'Budget held 43 days — MOT needs MOF sign-off to proceed.',
    });
    console.log('createTask OK:', t2.taskId, '|', t2.title);

    // 2. getOpenTasks
    const { open, overdue } = getOpenTasks();
    console.log(`\ngetOpenTasks: ${open.length} open, ${overdue.length} overdue`);

    // 3. updateTask
    const updated = updateTask(t1.taskId, { status: 'in-progress', context: 'Reviewed outline — awaiting full draft.' });
    console.log(`updateTask OK: ${updated.taskId} → ${updated.status}`);

    // 4. Validate persistence — reload and check
    const reload = getOpenTasks();
    const found  = reload.open.find((t) => t.taskId === t1.taskId);
    if (!found || found.status !== 'in-progress') {
      throw new Error('Persistence check failed — task not reloaded correctly');
    }
    console.log('Persistence check OK');

    // 5. getDailyPackage — requires API key; skip if placeholder
    if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.startsWith('sk-ant-your')) {
      console.log('\n[S7 CoS] Skipping getDailyPackage (no API key).');
    } else {
      console.log('\n[S7 CoS] Generating daily package (live)...');
      const pkg = await getDailyPackage();
      if (!pkg) {
        console.log('[S7 CoS] getDailyPackage returned null.');
      } else if (pkg.flagged) {
        console.log('[S7 CoS] Output flagged — in human review queue.');
      } else {
        console.log('[S7 CoS] Daily package generated.');
        const brief = pkg.outputs?.dailyBrief?.en || pkg.en;
        if (brief) console.log('\n--- DAILY BRIEF (EN) ---\n' + brief);
        const tracker = pkg.outputs?.followUpTracker;
        if (tracker) {
          console.log(`\nFollow-up tracker: open=${tracker.open?.length ?? 0}, overdue=${tracker.overdue?.length ?? 0}, resolved=${tracker.resolvedToday?.length ?? 0}`);
        }
      }
    }

    console.log('\n[S7 CoS] Self-test complete.');
  })().catch((err) => {
    console.error('[S7 CoS] Self-test error:', err.message);
    process.exitCode = 1;
  });
}
