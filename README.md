# MINERVA

Multi-agent government intelligence system for Jordanian reform tracking.

---

## MINERVA — scaffold complete

### Files created (13 source files + package config)

| File | What it does |
|---|---|
| `package.json` | `better-sqlite3 ^12.8.0`, `@anthropic-ai/sdk`, `dotenv`, `uuid` |
| `.env.example` | `ANTHROPIC_API_KEY`, `SIGNALS_DB_PATH`, `MEMORY_DB_PATH` |
| `foundation/entityRegistry.js` | 15 entities (Finance → Social Development) with `reformGenome` axes at 50; exports `getAll`, `getById`, `getBySector` |
| `foundation/signalStore.js` | WAL-mode SQLite via `better-sqlite3`; `insertSignal`, `queryByCapability`, `queryRecent(hours)` with auto-UUID |
| `foundation/bilingualPipeline.js` | `processText(text, targetLang)` → Anthropic `claude-sonnet-4-20250514` with bilingual analyst system prompt; strips markdown fences before parsing JSON |
| `foundation/confidenceScorer.js` | Heuristic scorer: entity-pattern boosts (+0.05 each), vague-language penalties (−0.07 each), multi-source boost, clamped to `[0,1]` |
| `foundation/guardrails.js` | Blocks if confidence < 0.4; flags 15 bilingual political-sensitivity regexes; strips bare personal names → `[REDACTED]`; returns `{safe, flagged, reason, sanitized}` |
| `orchestrator/taskRouter.js` | `EventEmitter` message bus; `register(capability, handler)`, `route(message)` dispatches async, emits `task:start/complete/error` |
| `orchestrator/memoryManager.js` | SQLite-backed `remember/recall/forget/recallNamespace/clearNamespace` with namespace scoping |
| `orchestrator/index.js` | Paperclip orchestrator: `init()` + `ingest(signal)` wires pipeline → NLP → score → guardrails → route → persist |
| `orchestrator/agentTemplate.js` | `buildCapabilityAgent(config)` factory — returns `runPipeline(inputData)` driving a 4-stage LLM pipeline: Intake → Processing → Synthesis → Delivery |
| `orchestrator/humanReviewQueue.js` | In-memory review queue; `push(item)` logs + enqueues flagged outputs, `flush()` drains, `size()` reads count |
| `outputs/formatters.js` | `renderMemo`, `renderScorecard` (ASCII bar charts), `renderMeetingPrep` — all bilingual AR/EN |
| `outputs/briefRenderer.js` | `renderMorningBrief` — composes signal headlines, entity scorecards, and recommended actions |
| `index.js` | Entry point: boots orchestrator, loads registry, renders a sample morning brief |
| `capabilities/.gitkeep` | Placeholder for Sprint 2+ agent modules |

---

## Folder structure

```
minerva/
  foundation/
    entityRegistry.js      ← JSON store of Jordanian ministries
    signalStore.js         ← append-only SQLite table for all incoming signals
    bilingualPipeline.js   ← shared Arabic/English NLP wrapper
    confidenceScorer.js    ← scores output reliability 0-1
    guardrails.js          ← sensitivity flagger + privacy filter
  orchestrator/
    index.js               ← Paperclip orchestrator wiring
    taskRouter.js          ← routes messages between agents via message bus
    memoryManager.js       ← SQLite-backed persistent memory
    agentTemplate.js       ← 4-stage capability agent factory
    humanReviewQueue.js    ← in-memory queue for flagged outputs
  capabilities/            ← empty, filled by later sprints
  outputs/
    briefRenderer.js       ← renders morning brief in AR + EN
    formatters.js          ← memo, scorecard, meeting prep templates
  index.js                 ← entry point
```

---

## Setup

```bash
cp .env.example .env
# Fill in ANTHROPIC_API_KEY in .env
npm install
npm start
```

## Dependencies

| Package | Purpose |
|---|---|
| `@anthropic-ai/sdk` | Claude API client for bilingual NLP |
| `better-sqlite3` | Synchronous SQLite for signal store and memory |
| `dotenv` | Environment variable loading |
| `uuid` | UUID v4 generation for signal and task IDs |

---

## Sprint 1 additions — capability agent template

### `orchestrator/agentTemplate.js`

**`buildCapabilityAgent(config)`** returns an async `runPipeline(inputData)` that drives four sequential LLM-backed stages (all using `claude-sonnet-4-20250514`):

| Stage | Role | Output shape |
|---|---|---|
| **Intake** | Normalises and validates raw input for the capability domain | `{ valid, normalised, issues[] }` |
| **Processing** | Domain-specific analytical reasoning over intake output | `{ findings, entities[], confidence_hints[] }` |
| **Synthesis** | Assembles findings into a JSON object conforming to `config.outputSchema` | arbitrary JSON |
| **Delivery** | Translates (EN + AR via `bilingualPipeline`), scores (`confidenceScorer`), guards (`guardrails`), routes flagged items to `humanReviewQueue` | `{ en, ar, confidence, flagged, outputs }` or `null` |

**Config shape:**
```js
{
  name: string,                 // capability name e.g. "citizen-voice"
  intakeSystemPrompt: string,
  processingSystemPrompt: string,
  synthesisSystemPrompt: string,
  outputSchema: object,         // JSON schema the synthesis output must match
  sensitivityKeywords: string[], // domain keywords that trigger human review
  minConfidence: number         // outputs below this threshold are suppressed
}
```

### `orchestrator/humanReviewQueue.js`

In-memory queue for outputs blocked by guardrails or sensitivity keywords.

| Export | Behaviour |
|---|---|
| `push(item)` | Enqueues item with `queuedAt` timestamp; `console.warn` logs capability, reason, confidence |
| `flush()` | Drains and returns all queued items |
| `size()` | Returns current queue length without mutating it |

---

## Architecture notes

- **Foundation layer** is stateless and dependency-free except for the Anthropic SDK and SQLite — safe to unit-test in isolation.
- **Orchestrator** is the single coordination point; capability agents register handlers via `taskRouter.register(tag, fn)` and are never called directly.
- **Guardrails** run before any output is routed or persisted — low-confidence or politically sensitive content is dropped at source.
- **capabilities/** is intentionally empty; Sprint 2+ agents drop files here and self-register on import.
