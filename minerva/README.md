# MINERVA

**Multi-Agent Government Intelligence System for Jordanian Public Sector Reform**

MINERVA is a Node.js-based AI platform that processes citizen signals, detects service-delivery friction, scores institutional readiness, simulates policy options, and delivers daily intelligence packages to the Minister's office — all through a chain of specialised AI agents.

---

## Architecture

```
Citizen Signals (Arabic / English)
          │
          ▼
┌─────────────────────────────────────────────────────────┐
│                  MINERVA Orchestrator                   │
│              (EventEmitter message bus)                 │
└────────┬──────┬──────┬──────┬──────┬──────┬────────────┘
         │      │      │      │      │      │
         S1     S2     S3     S4     S5     S6     S7
```

| Layer | Capability | Description |
|---|---|---|
| **Foundation** | Entity Registry | 15 Jordanian ministries with Reform Genome |
| **Foundation** | Signal Store | Append-only SQLite log of all incoming signals |
| **Foundation** | Bilingual Pipeline | Arabic ↔ English NLP via Claude |
| **Foundation** | Confidence Scorer | Heuristic 0–1 output quality score |
| **Foundation** | Guardrails | Sensitivity flagging + privacy filter |
| **S1** | Citizen Voice | Batch process & theme-extract citizen complaints |
| **S2** | Service Friction | Detect friction patterns from S1 output |
| **S3** | Institutional Readiness | Score entities on 4 reform axes; update Reform Genome |
| **S4** | Policy Advisor | Evaluate policy options; Shadow Minister simulation |
| **S5** | Cross-Entity Coordination | Track reform initiatives; detect blockers & circular deps |
| **S6** | Executive Radar | Executive synthesis brief pulling all 5 systems |
| **S7** | Chief of Staff | Daily package, task tracker, meeting prep |

---

## Quick Start

### 1. Install dependencies

```bash
cd minerva
npm install
```

### 2. Configure API key

```bash
cp .env.example .env
# Edit .env and set your Anthropic API key:
# ANTHROPIC_API_KEY=sk-ant-...
```

### 3. Run the CLI

```bash
# Morning brief (S6 Radar → S7 CoS package)
node index.js --brief

# Shadow Minister simulation
node index.js --shadow "Mandate all civil registry services go fully digital within 60 days"

# System health status
node index.js --status
```

### 4. Run the demo

```bash
node demo/runDemo.js
```

Runs a full end-to-end walkthrough in ~4 steps:
1. Voice-to-Action pipeline (S1 → S2 → S4 → S6)
2. Shadow Minister simulation
3. Reform Genome heatmap + live intervention
4. System status

---

## Project Structure

```
minerva/
├── index.js                    # CLI entry point
├── .env.example                # Environment variable template
│
├── foundation/
│   ├── entityRegistry.js       # 15 ministry entities + Reform Genome
│   ├── signalStore.js          # SQLite signal log
│   ├── bilingualPipeline.js    # Arabic/English NLP wrapper
│   ├── confidenceScorer.js     # Output quality scorer
│   └── guardrails.js           # Sensitivity flagging + privacy filter
│
├── orchestrator/
│   ├── index.js                # MINERVA class (EventEmitter singleton)
│   ├── agentTemplate.js        # Paperclip 4-stage pipeline factory
│   ├── memoryManager.js        # SQLite-backed key-value memory store
│   ├── taskRouter.js           # Pub/sub message bus
│   └── humanReviewQueue.js     # In-memory flagged-output queue
│
├── capabilities/
│   ├── s1-citizen-voice/       # Citizen complaint processing
│   ├── s2-service-friction/    # Friction pattern detection
│   ├── s3-readiness/           # Institutional readiness scoring
│   ├── s4-policy/              # Policy advisor + Shadow Minister
│   ├── s5-coordination/        # Cross-entity coordination tracker
│   ├── s6-radar/               # Executive synthesis radar
│   ├── s6-morning-brief/       # Fallback brief renderer (no API)
│   └── s7-cos/                 # Chief of Staff package
│
├── outputs/
│   ├── briefRenderer.js        # Morning brief formatter
│   └── formatters.js           # Memo, scorecard, meeting-prep templates
│
└── demo/
    ├── runDemo.js              # Live end-to-end hackathon demo
    └── sampleData.js           # 20 realistic citizen signals for testing
```

---

## Core Concepts

### Paperclip Agent Pattern

Every capability is built with `buildCapabilityAgent(config)` from `orchestrator/agentTemplate.js`. Each agent runs a 4-stage pipeline:

```
Intake → Processing → Synthesis → Delivery
```

Output shape:
```js
{
  en:            string,   // English output
  ar:            string,   // Arabic output
  confidence:    number,   // 0–1 quality score
  flagged:       boolean,  // true if sent to human review
  reviewQueueId: string,   // set when flagged
  outputs:       object    // stage-specific structured data
}
```

### Reform Genome

Each of the 15 ministries carries a **Reform Genome** — four axes scored 0–100:

| Axis | Measures |
|---|---|
| `governance` | Transparency, accountability, policy alignment |
| `talent` | Staff capacity, digital skills, retention |
| `leadershipSpeed` | Decision velocity, reform initiative uptake |
| `executionDiscipline` | Delivery on commitments, SLA adherence |

S3 (`scoreEntity`) updates the genome in real time after scoring. The S6 Radar reads the genome to calibrate the executive brief.

### Shadow Minister

`S4.shadowMinister(decision, context)` simulates the Minister's decision through the full policy pipeline — evaluating the proposed option, generating at least one alternative, and producing a structured recommendation with risk assessment.

### Memory Persistence

`orchestrator/memoryManager.js` provides a SQLite-backed key-value store. Values are stored as JSON strings:

```js
const memory = require('./orchestrator/memoryManager');

memory.remember('cos:tasks', JSON.stringify(tasks));
const tasks = JSON.parse(memory.recall('cos:tasks') || '[]');
```

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `ANTHROPIC_API_KEY` | **Yes** | Anthropic API key (`sk-ant-…`) |
| `MINERVA_DB_PATH` | No | Path to SQLite database (default: `./minerva.db`) |
| `MINERVA_LOG_LEVEL` | No | Log verbosity: `info` \| `debug` \| `silent` |

---

## Tech Stack

| Component | Technology |
|---|---|
| Runtime | Node.js ≥ 18 (tested on v24) |
| AI Model | `claude-sonnet-4-20250514` via `@anthropic-ai/sdk` |
| Database | SQLite via `better-sqlite3 ^12.8.0` |
| IDs | `uuid ^9.0.1` |
| Config | `dotenv ^16.4.5` |
| Demo output | `chalk ^4.1.2` |

> **Node 24 note:** `better-sqlite3` v9.x fails to compile on Node 24 due to a deprecated V8 C++ API. This project uses v12.8.0+ which resolves the issue.

---

## Running Individual Capabilities

Each capability file can be run directly for a self-test (requires `ANTHROPIC_API_KEY`):

```bash
node capabilities/s1-citizen-voice/index.js
node capabilities/s2-service-friction/index.js
node capabilities/s3-readiness/index.js
node capabilities/s4-policy/index.js
node capabilities/s5-coordination/index.js
node capabilities/s6-radar/index.js
node capabilities/s7-cos/index.js
```

---

## Sample Data

`demo/sampleData.js` contains 20 realistic citizen signals across 8 service areas:

- Transport & Licensing
- Education
- Health
- Civil Registry & Interior
- Social Development
- Digital Economy & E-Government
- Labour & Employment
- Environment / Municipal / Finance

```js
const { SAMPLE_SIGNALS, filterByLanguage, filterByKeyword } = require('./demo/sampleData');

filterByLanguage('ar');         // 11 Arabic signals
filterByKeyword('portal');      // signals mentioning portals
```

---

## License

UNLICENSED — internal hackathon project.
