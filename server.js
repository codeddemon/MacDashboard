/**
 * JARVIS-VAULT MacDashboard Server
 * OpenClaw Intelligence System
 * Port: 4321
 */

const express = require('express');
const { WebSocketServer } = require('ws');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const PORT = 4321;
const DATA_FILE = path.join(__dirname, 'data.json');

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── In-Memory State ──────────────────────────────────────────────────────────
let state = {
  agents: {},
  logs: [],
  projects: [],
  tasks: []
};

// ─── Persist / Load ───────────────────────────────────────────────────────────
function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const saved = JSON.parse(raw);
      state.agents   = saved.agents   || {};
      state.logs     = saved.logs     || [];
      state.projects = saved.projects || [];
      state.tasks    = saved.tasks    || [];
    }
  } catch (e) {
    console.error('[MacDashboard] Failed to load data:', e.message);
  }
}

function saveData() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
  } catch (e) {
    console.error('[MacDashboard] Failed to save data:', e.message);
  }
}

loadData();

// ─── System Metrics ───────────────────────────────────────────────────────────
let _lastCpuInfo = os.cpus();

function getCpuUsage() {
  const cpus = os.cpus();
  let totalDiff = 0, idleDiff = 0;
  cpus.forEach((cpu, i) => {
    const prev = _lastCpuInfo[i] || cpu;
    const totalNow  = Object.values(cpu.times).reduce((a, b) => a + b, 0);
    const totalPrev = Object.values(prev.times).reduce((a, b) => a + b, 0);
    const idleNow   = cpu.times.idle;
    const idlePrev  = prev.times.idle;
    totalDiff += totalNow - totalPrev;
    idleDiff  += idleNow  - idlePrev;
  });
  _lastCpuInfo = cpus;
  if (totalDiff === 0) return 0;
  return Math.round(((totalDiff - idleDiff) / totalDiff) * 100);
}

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

function formatBytes(bytes) {
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${(bytes / (1024 ** 2)).toFixed(0)} MB`;
}

function getSystemMetrics() {
  const totalMem = os.totalmem();
  const freeMem  = os.freemem();
  const usedMem  = totalMem - freeMem;
  return {
    cpu: getCpuUsage(),
    memory: {
      total:   totalMem,
      used:    usedMem,
      free:    freeMem,
      percent: Math.round((usedMem / totalMem) * 100),
      totalStr: formatBytes(totalMem),
      usedStr:  formatBytes(usedMem)
    },
    uptime:   os.uptime(),
    uptimeStr: formatUptime(os.uptime()),
    platform: os.platform(),
    hostname: os.hostname(),
    arch:     os.arch(),
    cpuCount: os.cpus().length,
    cpuModel: os.cpus()[0]?.model?.replace(/ +/g, ' ') || 'Unknown'
  };
}

// ─── WebSocket Broadcast ──────────────────────────────────────────────────────
function broadcast(type, data) {
  const msg = JSON.stringify({ type, data, ts: Date.now() });
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(msg);
  });
}

// ─── Logging Helper ───────────────────────────────────────────────────────────
function addLog(level, message, source = 'system', agentId = null) {
  const entry = {
    id:      Date.now() + Math.random(),
    level:   level || 'info',
    message,
    source,
    agentId,
    ts:      Date.now()
  };
  state.logs.push(entry);
  if (state.logs.length > 1000) state.logs = state.logs.slice(-1000);
  broadcast('log', entry);
  saveData();
  return entry;
}

// ─── Agent Staleness Check ────────────────────────────────────────────────────
setInterval(() => {
  const now = Date.now();
  let changed = false;
  Object.values(state.agents).forEach(agent => {
    if (agent.status !== 'offline' && (now - agent.lastHeartbeat) > 45000) {
      agent.status = 'offline';
      changed = true;
      addLog('warn', `Agent went offline (heartbeat timeout): ${agent.name}`, 'system');
    }
  });
  if (changed) {
    broadcast('agents', Object.values(state.agents));
    saveData();
  }
}, 10000);

// ─── Metrics Broadcast Loop ───────────────────────────────────────────────────
setInterval(() => {
  broadcast('metrics', getSystemMetrics());
}, 2000);

// ─── WebSocket Connection ─────────────────────────────────────────────────────
wss.on('connection', (ws, req) => {
  const ip = req.socket.remoteAddress;
  addLog('system', `Dashboard client connected from ${ip}`);

  // Send initial state
  ws.send(JSON.stringify({
    type: 'init',
    data: {
      metrics:  getSystemMetrics(),
      agents:   Object.values(state.agents),
      logs:     state.logs.slice(-100),
      projects: state.projects,
      tasks:    state.tasks
    },
    ts: Date.now()
  }));

  ws.on('close', () => {
    addLog('system', 'Dashboard client disconnected');
  });

  ws.on('error', (err) => {
    console.error('[WS Error]', err.message);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
//  API ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

// ── System ────────────────────────────────────────────────────────────────────
app.get('/api/system', (req, res) => {
  res.json(getSystemMetrics());
});

app.get('/api/status', (req, res) => {
  res.json({
    status:     'online',
    version:    '1.0.0',
    name:       'JARVIS-VAULT MacDashboard',
    port:       PORT,
    agents:     Object.keys(state.agents).length,
    projects:   state.projects.length,
    tasks:      state.tasks.length,
    uptime:     process.uptime(),
    uptimeStr:  formatUptime(process.uptime()),
    ts:         Date.now()
  });
});

// ── Agents ────────────────────────────────────────────────────────────────────
app.get('/api/agents', (req, res) => {
  res.json(Object.values(state.agents));
});

app.get('/api/agents/:id', (req, res) => {
  const agent = state.agents[req.params.id];
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  res.json(agent);
});

/**
 * Register a new subagent
 * POST /api/agents/register
 * Body: { id, name, type, capabilities[], description }
 */
app.post('/api/agents/register', (req, res) => {
  const { id, name, type, capabilities, description, metadata } = req.body;
  if (!id || !name) return res.status(400).json({ error: 'id and name are required' });

  const existing = state.agents[id];
  state.agents[id] = {
    id,
    name,
    type:           type         || 'general',
    description:    description  || '',
    capabilities:   capabilities || [],
    metadata:       metadata     || {},
    status:         'active',
    task:           existing?.task || null,
    progress:       existing?.progress || 0,
    tasksCompleted: existing?.tasksCompleted || 0,
    lastHeartbeat:  Date.now(),
    registeredAt:   existing?.registeredAt || Date.now(),
    updatedAt:      Date.now()
  };

  addLog('system', `Agent registered: ${name} [${type || 'general'}] (${id})`, 'register');
  saveData();
  broadcast('agents', Object.values(state.agents));
  res.json(state.agents[id]);
});

/**
 * Update agent status/task/progress
 * POST /api/agents/:id/update
 * Body: { status, task, progress, tasksCompleted, metadata }
 */
app.post('/api/agents/:id/update', (req, res) => {
  const { id } = req.params;
  if (!state.agents[id]) return res.status(404).json({ error: 'Agent not found' });

  const agent = state.agents[id];
  const { status, task, progress, tasksCompleted, metadata } = req.body;

  const prevTask = agent.task;
  if (status   !== undefined) agent.status   = status;
  if (task     !== undefined) agent.task     = task;
  if (progress !== undefined) agent.progress = Math.min(100, Math.max(0, progress));
  if (tasksCompleted !== undefined) agent.tasksCompleted = tasksCompleted;
  if (metadata !== undefined) agent.metadata = { ...agent.metadata, ...metadata };
  agent.lastHeartbeat = Date.now();
  agent.updatedAt     = Date.now();

  if (task && task !== prevTask) {
    addLog('info', `Agent ${agent.name}: started task — ${task}`, agent.name, id);
  }
  if (status === 'idle' && prevTask) {
    addLog('success', `Agent ${agent.name}: completed task — ${prevTask}`, agent.name, id);
    agent.tasksCompleted = (agent.tasksCompleted || 0) + 1;
    agent.task = null;
    agent.progress = 0;
  }

  saveData();
  broadcast('agents', Object.values(state.agents));
  res.json(state.agents[id]);
});

/**
 * Heartbeat — keep agent alive
 * POST /api/agents/:id/heartbeat
 * Body: { status, task, progress } (all optional)
 */
app.post('/api/agents/:id/heartbeat', (req, res) => {
  const { id } = req.params;
  if (!state.agents[id]) return res.status(404).json({ error: 'Agent not found' });

  const agent = state.agents[id];
  const { status, task, progress } = req.body || {};
  if (status   !== undefined) agent.status   = status;
  if (task     !== undefined) agent.task     = task;
  if (progress !== undefined) agent.progress = progress;
  agent.lastHeartbeat = Date.now();

  if (agent.status === 'offline') {
    agent.status = 'active';
    addLog('info', `Agent ${agent.name} reconnected`, 'system', id);
  }

  broadcast('agents', Object.values(state.agents));
  res.json({ ok: true, ts: Date.now() });
});

/**
 * Deregister agent
 * DELETE /api/agents/:id
 */
app.delete('/api/agents/:id', (req, res) => {
  const { id } = req.params;
  if (state.agents[id]) {
    addLog('warn', `Agent deregistered: ${state.agents[id].name}`, 'system');
    delete state.agents[id];
    saveData();
    broadcast('agents', Object.values(state.agents));
  }
  res.json({ ok: true });
});

// ── Logs ──────────────────────────────────────────────────────────────────────
app.get('/api/logs', (req, res) => {
  const limit  = parseInt(req.query.limit)  || 100;
  const offset = parseInt(req.query.offset) || 0;
  const level  = req.query.level;
  let logs = state.logs;
  if (level) logs = logs.filter(l => l.level === level);
  res.json(logs.slice(-(limit + offset)).slice(0, limit).reverse());
});

/**
 * Post a log entry from an agent/external source
 * POST /api/logs
 * Body: { level, message, source, agentId }
 */
app.post('/api/logs', (req, res) => {
  const { level, message, source, agentId } = req.body;
  if (!message) return res.status(400).json({ error: 'message is required' });
  const entry = addLog(level || 'info', message, source || 'external', agentId);
  res.json(entry);
});

app.delete('/api/logs', (req, res) => {
  state.logs = [];
  saveData();
  broadcast('logs_cleared', {});
  res.json({ ok: true });
});

// ── Projects ──────────────────────────────────────────────────────────────────
app.get('/api/projects', (req, res) => {
  res.json(state.projects);
});

app.get('/api/projects/:id', (req, res) => {
  const project = state.projects.find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  res.json(project);
});

/**
 * Add or update a project
 * POST /api/projects
 * Body: { id, name, github, description, status, branch, tags[], metadata }
 */
app.post('/api/projects', (req, res) => {
  const { id, name, github, description, status, branch, tags, metadata } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });

  const projectId = id || `proj_${Date.now()}`;
  const existing  = state.projects.findIndex(p => p.id === projectId);

  const project = {
    id:          projectId,
    name,
    github:      github      || null,
    description: description || '',
    status:      status      || 'active',
    branch:      branch      || 'main',
    tags:        tags        || [],
    metadata:    metadata    || {},
    updatedAt:   Date.now(),
    createdAt:   existing >= 0 ? state.projects[existing].createdAt : Date.now()
  };

  if (existing >= 0) {
    state.projects[existing] = project;
  } else {
    state.projects.push(project);
    addLog('info', `Project added: ${name}`, 'system');
  }

  saveData();
  broadcast('projects', state.projects);
  res.json(project);
});

app.delete('/api/projects/:id', (req, res) => {
  const idx = state.projects.findIndex(p => p.id === req.params.id);
  if (idx >= 0) {
    addLog('warn', `Project removed: ${state.projects[idx].name}`, 'system');
    state.projects.splice(idx, 1);
    saveData();
    broadcast('projects', state.projects);
  }
  res.json({ ok: true });
});

// ── Tasks ─────────────────────────────────────────────────────────────────────
app.get('/api/tasks', (req, res) => {
  res.json(state.tasks);
});

/**
 * Create a task
 * POST /api/tasks
 * Body: { title, description, priority, projectId, assignedAgentId, status }
 */
app.post('/api/tasks', (req, res) => {
  const { title, description, priority, projectId, assignedAgentId, status } = req.body;
  if (!title) return res.status(400).json({ error: 'title is required' });

  const task = {
    id:             `task_${Date.now()}`,
    title,
    description:    description    || '',
    priority:       priority       || 'medium',
    projectId:      projectId      || null,
    assignedAgentId: assignedAgentId || null,
    status:         status         || 'pending',
    createdAt:      Date.now(),
    updatedAt:      Date.now()
  };

  state.tasks.push(task);
  addLog('info', `Task created: ${title} [${task.priority}]`, 'system');
  saveData();
  broadcast('tasks', state.tasks);
  res.json(task);
});

app.patch('/api/tasks/:id', (req, res) => {
  const task = state.tasks.find(t => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });

  const { status, assignedAgentId, priority, title, description } = req.body;
  if (status          !== undefined) task.status          = status;
  if (assignedAgentId !== undefined) task.assignedAgentId = assignedAgentId;
  if (priority        !== undefined) task.priority        = priority;
  if (title           !== undefined) task.title           = title;
  if (description     !== undefined) task.description     = description;
  task.updatedAt = Date.now();

  saveData();
  broadcast('tasks', state.tasks);
  res.json(task);
});

app.delete('/api/tasks/:id', (req, res) => {
  const idx = state.tasks.findIndex(t => t.id === req.params.id);
  if (idx >= 0) {
    state.tasks.splice(idx, 1);
    saveData();
    broadcast('tasks', state.tasks);
  }
  res.json({ ok: true });
});

// ── GitHub Proxy ──────────────────────────────────────────────────────────────
app.get('/api/github/:username/repos', async (req, res) => {
  try {
    const { username } = req.params;
    const headers = { 'User-Agent': 'MacDashboard/1.0', 'Accept': 'application/vnd.github.v3+json' };
    if (process.env.GITHUB_TOKEN) headers['Authorization'] = `token ${process.env.GITHUB_TOKEN}`;

    const resp = await fetch(
      `https://api.github.com/users/${username}/repos?sort=updated&per_page=30&type=owner`,
      { headers }
    );
    if (!resp.ok) {
      const err = await resp.json();
      return res.status(resp.status).json({ error: err.message || 'GitHub API error' });
    }
    const repos = await resp.json();
    res.json(repos);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/github/:username/:repo', async (req, res) => {
  try {
    const { username, repo } = req.params;
    const headers = { 'User-Agent': 'MacDashboard/1.0', 'Accept': 'application/vnd.github.v3+json' };
    if (process.env.GITHUB_TOKEN) headers['Authorization'] = `token ${process.env.GITHUB_TOKEN}`;

    const [repoResp, commitsResp] = await Promise.all([
      fetch(`https://api.github.com/repos/${username}/${repo}`, { headers }),
      fetch(`https://api.github.com/repos/${username}/${repo}/commits?per_page=1`, { headers })
    ]);

    const repoData    = await repoResp.json();
    const commitsData = commitsResp.ok ? await commitsResp.json() : [];
    repoData._lastCommit = commitsData[0] || null;
    res.json(repoData);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── SPA fallback ──────────────────────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ─── Start Server ─────────────────────────────────────────────────────────────
server.listen(PORT, () => {
  const line = '═'.repeat(52);
  console.log(`\n${line}`);
  console.log('  JARVIS-VAULT MacDashboard — OpenClaw Intelligence');
  console.log(line);
  console.log(`  URL    : http://localhost:${PORT}`);
  console.log(`  WS     : ws://localhost:${PORT}`);
  console.log(`  API    : http://localhost:${PORT}/api`);
  console.log(`  Status : http://localhost:${PORT}/api/status`);
  console.log(`${line}\n`);
  addLog('system', `MacDashboard online — http://localhost:${PORT}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[ERROR] Port ${PORT} is already in use.\n`);
    process.exit(1);
  }
  throw err;
});
