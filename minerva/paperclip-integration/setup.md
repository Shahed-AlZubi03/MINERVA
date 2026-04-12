# MINERVA × Paperclip — Setup Guide

Connect MINERVA's AI agents to the Paperclip UI in 6 steps.

---

## Prerequisites

- Node.js ≥ 18 installed
- `ANTHROPIC_API_KEY` set in `minerva/.env`
- MINERVA dependencies installed (`cd minerva && npm install`)

---

## Step 1 — Install & start Paperclip

```bash
npx paperclipai onboard --yes
```

This installs the Paperclip CLI and starts the Paperclip UI at **http://localhost:3100**.
Leave this terminal running.

---

## Step 2 — Start the MINERVA agent server

Open a second terminal:

```bash
cd minerva
node paperclip-integration/server.js
```

Expected output:

```
[MINERVA] Paperclip agent server running on http://localhost:3200
[MINERVA] Endpoints:
  POST http://localhost:3200/agents/cos
  POST http://localhost:3200/agents/radar
  POST http://localhost:3200/agents/citizen
  POST http://localhost:3200/agents/friction
  POST http://localhost:3200/agents/readiness
  POST http://localhost:3200/agents/policy
  POST http://localhost:3200/agents/coordination
   GET http://localhost:3200/health
```

Verify the server is healthy:

```bash
curl http://localhost:3200/health
# { "status": "ok", "agents": 7, "uptime": 3 }
```

---

## Step 3 — Import the MINERVA company template

1. Open **http://localhost:3100** in your browser.
2. Click **Import Company** (or **New Company → Import from file**).
3. Select the file: `minerva/paperclip-integration/company-template.json`
4. Confirm the import. Paperclip will create the company **MINERVA** with all 7 agents and 5 projects.

---

## Step 4 — Verify all 7 agents show green heartbeat

In the Paperclip UI, navigate to **Agents**. Each agent card should show:

| Agent | Role | Endpoint | Status |
|---|---|---|---|
| Chief of Staff | CEO | `/agents/cos` | 🟢 active |
| Executive Radar | Intelligence Director | `/agents/radar` | 🟢 active |
| Citizen Voice | Field Analyst | `/agents/citizen` | 🟢 active |
| Service Friction | Service Analyst | `/agents/friction` | 🟢 active |
| Readiness Analyzer | Reform Strategist | `/agents/readiness` | 🟢 active |
| Policy Assistant | Policy Advisor | `/agents/policy` | 🟢 active |
| Coordination Engine | Coordination Manager | `/agents/coordination` | 🟢 active |

If an agent shows red: confirm the server is running and retry the heartbeat manually:

```bash
curl -s -X POST http://localhost:3200/agents/radar \
  -H 'Content-Type: application/json' \
  -d '{"heartbeat": true}'
# Expected: { "status": "active", "lastRun": null, "queueDepth": 0 }
```

---

## Step 5 — Assign the morning brief goal to Executive Radar

1. In Paperclip, open **Projects → Morning Brief**.
2. Click **Assign Agent** and select **Executive Radar**.
3. Set the schedule trigger to `0 4 * * *` (04:00 UTC = 07:00 Amman).
4. Save. The project will now call `POST /agents/radar` automatically each morning.

To trigger a manual brief immediately:

```bash
curl -s -X POST http://localhost:3200/agents/radar \
  -H 'Content-Type: application/json' \
  -d '{"task": "Generate morning brief", "goal": "Full executive radar brief", "heartbeat": false}' \
  | jq '.en'
```

---

## Step 6 — Send the first task to Chief of Staff

In the Paperclip UI:

1. Open **Agents → Chief of Staff**.
2. Click **New Task** and enter the goal:
   > Generate today's ministerial brief
3. Click **Run**.

The agent will call `getDailyPackage()`, pulling the latest S6 Radar brief and all open tasks, and return the full daily Chief of Staff package.

Alternatively, send directly via HTTP:

```bash
curl -s -X POST http://localhost:3200/agents/cos \
  -H 'Content-Type: application/json' \
  -d '{
    "task": "Generate today'\''s ministerial brief",
    "goal": "Full Chief of Staff daily package",
    "heartbeat": false
  }' | jq '{confidence: .confidence, flagged: .flagged, brief: .en[:200]}'
```

---

## Agent Payload Reference

All agents accept the same base payload:

```json
{
  "task":      "Describe the task in plain text",
  "goal":      "Optional — the goal context",
  "context":   {},
  "heartbeat": false
}
```

### Agent-specific context fields

| Agent | Context field | Effect |
|---|---|---|
| `cos` | `context.taskData` | Create a task instead of generating daily package |
| `citizen` | `context.signals` | Array of `{text, language, source}` to process |
| `friction` | `context.s1Result` | Run fresh friction analysis on a previous S1 result |
| `readiness` | `context.entityId` | Score a single entity (e.g. `"JO-MOIA"`) |
| `readiness` | `context.entityContext` | Context string for the score (optional) |
| `policy` | `context.mode: 'shadow'` | Activate Shadow Minister simulation |
| `policy` | `context.frictionData` | Pass S2 output to enrich policy evaluation |
| `coordination` | `context.initiatives` | Array of initiative objects for live analysis |

### Example: Shadow Minister via curl

```bash
curl -s -X POST http://localhost:3200/agents/policy \
  -H 'Content-Type: application/json' \
  -d '{
    "task": "Mandate all civil registry services go fully digital within 60 days",
    "goal": "Shadow Minister simulation",
    "context": { "mode": "shadow" },
    "heartbeat": false
  }' | jq '{confidence: .confidence, recommendation: .result.recommendation}'
```

### Example: Create a tracked task via Chief of Staff

```bash
curl -s -X POST http://localhost:3200/agents/cos \
  -H 'Content-Type: application/json' \
  -d '{
    "task": "Review civil registry digitization proposal",
    "goal": "Track new ministerial action item",
    "context": {
      "taskData": {
        "title": "Review civil registry digitization proposal",
        "type": "decision",
        "priority": 1,
        "ownerEntity": "JO-MOIA",
        "dueDate": "2026-04-20"
      }
    },
    "heartbeat": false
  }'
```

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `ANTHROPIC_API_KEY is not set` | Missing `.env` | Copy `.env.example` → `.env` and add your key |
| Agent returns `{ "error": "...", "retryable": true }` | Transient API timeout | Retry the request; Paperclip will handle this automatically |
| Port 3200 already in use | Previous server still running | `lsof -ti:3200 \| xargs kill` |
| Paperclip at 3100 not reachable | `npx paperclipai onboard` not running | Re-run Step 1 |
| `better-sqlite3` compile error | Node version mismatch | Ensure Node ≥ 18; project uses v12.8.0 which supports Node 24 |
