'use strict';

const { v4: uuidv4 }             = require('uuid');
const { buildCapabilityAgent }   = require('../../orchestrator/agentTemplate');
const memoryManager              = require('../../orchestrator/memoryManager');
const { generateMorningBrief }   = require('../s6-radar/index');
const { evaluatePolicy }         = require('../s4-policy/index');
const { getCoordinationStatus }  = require('../s5-coordination/index');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const NAMESPACE   = 'cos-tasks';
const KEY_PREFIX  = 'task:';

// ---------------------------------------------------------------------------
// Agent configuration
// ---------------------------------------------------------------------------

const runPipeline = buildCapabilityAgent({
  name: 'chief-of-staff',
  minConfidence: 0.78,

  intakeSystemPrompt:
    'You are the Minister\'s chief of staff. ' +
    'You receive the morning brief and any pending items from the Minister\'s tracker. ' +
    'Parse each action item into a structured task: ' +
    '{taskId (uuid), title, type: meeting|decision|memo|follow-up|escalation, priority: 1-5, ' +
    'ownerEntity, dueDate, status: open|in-progress|resolved|escalated, sourceCapability, context: string}. ' +
    'Validate all existing open tasks against new brief — mark any as resolved if covered. ' +
    'Return updated task list as JSON array.',

  processingSystemPrompt:
    'You are a ministerial schedule optimizer. ' +
    'From the open task list: ' +
    '1) Generate today\'s agenda — time-block the top 5 tasks by priority and type. ' +
    '2) Draft a 30-second verbal briefing script the Minister can use to open a team meeting. ' +
    '3) Flag any task that has been open for more than 5 days with no progress as OVERDUE. ' +
    '4) Identify which tasks can be delegated vs which need the Minister directly. ' +
    'Return JSON: {agenda: array, openingScript: string, overdueItems: array, delegateTasks: array, ministerDirectItems: array}',

  synthesisSystemPrompt:
    'Produce the Daily Chief of Staff Package — three components: ' +
    '1) DAILY BRIEF (5 bullet points — what happened yesterday, what\'s critical today). ' +
    '2) MEETING PREP NOTE for the first meeting of the day ' +
    '(background, key points, suggested Minister questions, desired outcome). ' +
    '3) FOLLOW-UP TRACKER summary (open items, overdue items, resolved since yesterday). ' +
    'Format each section clearly. ' +
    'Return JSON: {dailyBrief: {en: string, ar: string}, meetingPrep: {en: string, ar: string}, ' +
    'followUpTracker: {open: array, overdue: array, resolvedToday: array}}',

  outputSchema: {
    dailyBrief:      'object',
    meetingPrep:     'object',
    followUpTracker: 'object',
  },

  sensitivityKeywords: ['confidential', 'secret', 'private meeting', 'off record'],
});

// ---------------------------------------------------------------------------
// Task persistence helpers
// ---------------------------------------------------------------------------

/**
 * Returns the namespaced memory key for a task.
 * @param {string} taskId
 * @returns {string}
 */
function taskKey(taskId) {
  return `${KEY_PREFIX}${taskId}`;
}

/**
 * Writes a task record to persistent storage.
 * @param {Object} task
 */
function persistTask(task) {
  memoryManager.remember(taskKey(task.taskId), task, NAMESPACE);
}

/**
 * Loads all tasks from storage, newest first.
 * @returns {Object[]}
 */
function loadAllTasks() {
  return memoryManager
    .recallNamespace(NAMESPACE)
    .filter((row) => row.key.startsWith(KEY_PREFIX))
    .map((row) => row.value);
}

/**
 * Returns true if the task has been open for more than 5 days without a
 * status change out of 'open'.
 * @param {Object} task
 * @returns {boolean}
 */
function isOverdue(task) {
  if (task.status !== 'open') return false;
  if (!task.createdAt) return false;
  const ageMs = Date.now() - new Date(task.createdAt).getTime();
  return ageMs > 5 * 24 * 60 * 60 * 1000;
}

// ---------------------------------------------------------------------------
// Payload helpers
// ---------------------------------------------------------------------------

/**
 * Builds the intake payload from the morning brief and current open tasks.
 *
 * @param {Object|null}  morningBrief  - S6 delivery result
 * @param {Object[]}     openTasks
 * @returns {string}
 */
function buildCosPayload(morningBrief, openTasks) {
  const today = new Date().toISOString().slice(0, 10);

  const briefBlock = morningBrief
    ? '=== MORNING BRIEF ===\n' +
      (morningBrief.outputs?.briefEn ?? morningBrief.en ?? 'No brief available.')
    : '=== MORNING BRIEF ===\nNot available.';

  const tasksBlock = openTasks.length > 0
    ? '=== OPEN TASK LIST ===\n' +
      openTasks
        .map((t) =>
          `[${t.taskId}] ${t.title}\n` +
          `  Type: ${t.type} | Priority: ${t.priority} | Status: ${t.status}` +
          (isOverdue(t) ? ' ⚠ OVERDUE' : '') + '\n' +
          `  Owner: ${t.ownerEntity ?? 'unassigned'} | Due: ${t.dueDate ?? 'unset'}\n` +
          `  Source: ${t.sourceCapability ?? 'manual'}\n` +
          `  Context: ${t.context ?? ''}`,
        )
        .join('\n\n')
    : '=== OPEN TASK LIST ===\nNo open tasks.';

  return `CHIEF OF STAFF PACKAGE — ${today}\n\n${briefBlock}\n\n${tasksBlock}`;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generates the full Daily Chief of Staff Package.
 * Fetches the morning brief from S6 and combines it with all open tasks.
 *
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function getDailyPackage() {
  const [morningBrief, openTasks] = await Promise.all([
    generateMorningBrief().catch((err) => {
      console.warn('[chief-of-staff] Morning brief fetch failed:', err.message);
      return null;
    }),
    Promise.resolve(loadAllTasks()),
  ]);

  const payload = buildCosPayload(morningBrief, openTasks);
  return runPipeline(payload);
}

/**
 * Adds a new tracked task to persistent storage.
 *
 * @param {Object} taskData
 * @param {string}  taskData.title
 * @param {string}  [taskData.type]            - meeting|decision|memo|follow-up|escalation
 * @param {number}  [taskData.priority]        - 1-5
 * @param {string}  [taskData.ownerEntity]
 * @param {string}  [taskData.dueDate]         - ISO date string
 * @param {string}  [taskData.sourceCapability]
 * @param {string}  [taskData.context]
 * @returns {Object} The persisted task including generated taskId and timestamps
 */
function createTask(taskData) {
  const task = {
    taskId:            uuidv4(),
    title:             taskData.title,
    type:              taskData.type              ?? 'follow-up',
    priority:          taskData.priority          ?? 3,
    ownerEntity:       taskData.ownerEntity       ?? null,
    dueDate:           taskData.dueDate           ?? null,
    status:            taskData.status            ?? 'open',
    sourceCapability:  taskData.sourceCapability  ?? 'manual',
    context:           taskData.context           ?? '',
    createdAt:         new Date().toISOString(),
    updatedAt:         new Date().toISOString(),
  };

  persistTask(task);
  console.log(`[chief-of-staff] Task created: [${task.taskId}] ${task.title}`);
  return task;
}

/**
 * Updates fields on an existing task and saves to memory.
 *
 * @param {string} taskId
 * @param {Object} updates - Partial task fields to merge
 * @returns {Object|null} Updated task, or null if taskId not found
 */
function updateTask(taskId, updates) {
  const existing = memoryManager.recall(taskKey(taskId));
  if (!existing) {
    console.warn(`[chief-of-staff] updateTask: task "${taskId}" not found.`);
    return null;
  }

  const updated = {
    ...existing,
    ...updates,
    taskId,               // prevent overwrite
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
  };

  persistTask(updated);
  console.log(`[chief-of-staff] Task updated: [${taskId}] status=${updated.status}`);
  return updated;
}

/**
 * Returns all tasks with status 'open' or 'in-progress', including overdue flags.
 *
 * @returns {Object[]}
 */
function getOpenTasks() {
  return loadAllTasks()
    .filter((t) => t.status === 'open' || t.status === 'in-progress')
    .map((t) => ({ ...t, overdue: isOverdue(t) }))
    .sort((a, b) => a.priority - b.priority);
}

/**
 * Generates a meeting prep pack for a specific meeting by combining
 * policy context (S4) and coordination status (S5) with the meeting details.
 *
 * @param {string}   meetingTitle
 * @param {string[]} participants   - Entity IDs or names
 * @param {string}   agenda         - Plain-text agenda items
 * @returns {Promise<Object|null>} Pipeline delivery result, or null if suppressed
 */
async function prepMeeting(meetingTitle, participants, agenda) {
  const today = new Date().toISOString().slice(0, 10);

  // Build a policy evaluation prompt scoped to this meeting's topic
  const policyQuestion =
    `Prepare for a ministerial meeting titled "${meetingTitle}" ` +
    `with participants: ${participants.join(', ')}. ` +
    `Agenda: ${agenda}. ` +
    `What are the key policy decisions, risks, and recommended actions?`;

  // Build coordination initiatives scoped to the meeting participants
  const participantInitiatives = participants.map((p) => ({
    title:             `${meetingTitle} — ${p}`,
    owningEntity:      p,
    dependentEntities: participants.filter((x) => x !== p),
    status:            'in-progress',
    blockers:          'To be discussed in meeting.',
    lastUpdated:       today,
  }));

  const [policyResult, coordResult] = await Promise.all([
    evaluatePolicy(policyQuestion).catch((err) => {
      console.warn('[chief-of-staff] prepMeeting: policy eval failed:', err.message);
      return null;
    }),
    getCoordinationStatus(participantInitiatives).catch((err) => {
      console.warn('[chief-of-staff] prepMeeting: coordination check failed:', err.message);
      return null;
    }),
  ]);

  const meetingPayload = [
    `=== MEETING PREP REQUEST ===`,
    `Title      : ${meetingTitle}`,
    `Date       : ${today}`,
    `Participants: ${participants.join(', ')}`,
    `Agenda     :\n${agenda}`,
    '',
    policyResult
      ? `=== POLICY CONTEXT ===\n${policyResult.en || ''}`
      : '=== POLICY CONTEXT ===\nNot available.',
    '',
    coordResult
      ? `=== COORDINATION CONTEXT ===\n${coordResult.en || ''}`
      : '=== COORDINATION CONTEXT ===\nNot available.',
  ].join('\n');

  const result = await runPipeline(meetingPayload);

  // Auto-create a follow-up task for this meeting prep
  createTask({
    title:            `Meeting Prep: ${meetingTitle}`,
    type:             'meeting',
    priority:         2,
    ownerEntity:      participants[0] ?? null,
    dueDate:          today,
    sourceCapability: 'chief-of-staff',
    context:          `Participants: ${participants.join(', ')}. Agenda: ${agenda}`,
    status:           'open',
  });

  return result;
}

module.exports = { getDailyPackage, createTask, updateTask, getOpenTasks, prepMeeting };

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------

if (require.main === module) {
  const today = new Date().toISOString().slice(0, 10);

  console.log('[chief-of-staff] Running self-test...\n');

  // Step 1: Seed some tasks directly (bypasses LLM)
  console.log('--- Step 1: Creating seed tasks ---\n');

  const t1 = createTask({
    title:            'Approve IT procurement plan for civil registry digitization',
    type:             'decision',
    priority:         1,
    ownerEntity:      'JO-MI-004',
    dueDate:          today,
    sourceCapability: 's4-policy',
    context:          'Unblocks the 90-day digitization mandate. MoF approval pending 47 days.',
  });

  const t2 = createTask({
    title:            'Issue Cabinet directive designating MoPWH as public transport lead',
    type:             'memo',
    priority:         2,
    ownerEntity:      'JO-MPWH-011',
    dueDate:          today,
    sourceCapability: 's5-coordination',
    context:          'Transport route optimisation has had no owner for 61 days.',
  });

  // Create an artificially aged task to test overdue detection
  const t3 = createTask({
    title:            'Follow up with MoDE on tax portal API specification delivery',
    type:             'follow-up',
    priority:         2,
    ownerEntity:      'JO-MDEE-008',
    dueDate:          '2026-04-05',
    sourceCapability: 's5-coordination',
    context:          'Requirements from MoDE overdue by 22 days; MoF cannot proceed.',
  });

  // Back-date t3 to simulate 6-day-old open task
  updateTask(t3.taskId, {
    createdAt: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString(),
  });

  // Step 2: Read open tasks
  console.log('\n--- Step 2: Open tasks ---\n');
  const open = getOpenTasks();
  open.forEach((t) => {
    console.log(`  [${t.priority}] ${t.title}`);
    console.log(`       Status: ${t.status} | Overdue: ${t.overdue} | Owner: ${t.ownerEntity}`);
  });

  // Step 3: Update one task to resolved
  console.log('\n--- Step 3: Resolving task 2 ---\n');
  updateTask(t2.taskId, { status: 'resolved' });
  console.log('  Open tasks after resolve:', getOpenTasks().length);

  // Step 4: prepMeeting (calls S4 + S5 pipelines if ANTHROPIC_API_KEY is set)
  const hasApiKey = !!process.env.ANTHROPIC_API_KEY;
  if (!hasApiKey) {
    console.log('\n--- Step 4: Skipping pipeline test (no ANTHROPIC_API_KEY) ---\n');
    console.log('[chief-of-staff] Self-test complete (persistence layer verified).');
    process.exit(0);
  }

  console.log('\n--- Step 4: Generating meeting prep (live LLM) ---\n');

  prepMeeting(
    'Civil Registry Digitization Steering Meeting',
    ['JO-MI-004', 'JO-MDEE-008', 'JO-MF-001'],
    [
      '1. Status update on IT procurement approval',
      '2. Agree technical co-ownership model (MoDE lead, MoI sponsor)',
      '3. Set 30-day milestone targets',
      '4. Resolve budget allocation for Phase 1',
    ].join('\n'),
  )
    .then((result) => {
      if (!result) {
        console.warn('[chief-of-staff] prepMeeting returned null.');
        return;
      }
      console.log('\n=== MEETING PREP PACK ===\n');
      console.log('Confidence :', result.confidence.toFixed(3));
      console.log('Flagged    :', result.flagged);
      if (result.outputs?.meetingPrep?.en) {
        console.log('\n--- Meeting Prep (EN) ---\n');
        console.log(result.outputs.meetingPrep.en);
      }
      if (result.outputs?.dailyBrief?.en) {
        console.log('\n--- Daily Brief (EN) ---\n');
        console.log(result.outputs.dailyBrief.en);
      }
      console.log('\n[chief-of-staff] Self-test complete.');
    })
    .catch((err) => {
      console.error('[chief-of-staff] Self-test failed:', err);
      process.exit(1);
    });
}
