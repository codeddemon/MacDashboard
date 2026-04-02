# JARVIS-VAULT MacDashboard
### OpenClaw Intelligence System — Port 4321

A Jarvis × Vault-Tec inspired real-time dashboard for tracking OpenClaw subagents, system resources, GitHub projects, and task queues.

---

## Setup

```bash
cd MacDashboard
npm install
node server.js
# → http://localhost:4321
```

Optional: copy `.env.example` to `.env` and add a GitHub token for higher API rate limits.

---

## OpenClaw API Reference

All endpoints live at `http://localhost:4321/api`.

### Register an agent
```
POST /api/agents/register
{ "id": "agent_001", "name": "ResearchBot", "type": "research",
  "capabilities": ["search","summarize"], "description": "..." }
```

### Send heartbeat (keep alive + update status)
```
POST /api/agents/:id/heartbeat
{ "status": "active", "task": "Searching arXiv...", "progress": 45 }
```

### Update agent task / progress
```
POST /api/agents/:id/update
{ "status": "idle", "task": null, "progress": 100 }
```
Setting `status: "idle"` automatically increments `tasksCompleted` and clears the task.

### Deregister
```
DELETE /api/agents/:id
```

### Log an entry
```
POST /api/logs
{ "level": "info", "message": "Task complete", "source": "ResearchBot", "agentId": "agent_001" }
```
Levels: `system` | `info` | `success` | `warn` | `error`

### Add / update a project
```
POST /api/projects
{ "id": "proj_001", "name": "MacDashboard", "github": "brandonduckett/MacDashboard",
  "status": "active", "branch": "main" }
```

### Create a task
```
POST /api/tasks
{ "title": "Implement feature X", "priority": "high", "assignedAgentId": "agent_001" }
```

### WebSocket (real-time)
Connect to `ws://localhost:4321` — receives events:
- `init`    — full state on connect
- `metrics` — system stats every 2s
- `agents`  — agent list on any change
- `log`     — individual log entries
- `projects`— project list on change
- `tasks`   — task list on change
