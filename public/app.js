/**
 * JARVIS-VAULT MacDashboard — Frontend Application
 * OpenClaw Intelligence System
 */

'use strict';

// ─── State ────────────────────────────────────────────────────────────────────
const State = {
  ws:         null,
  agents:     {},
  projects:   [],
  tasks:      [],
  logs:       [],
  metrics:    {},
  logFilter:  '',
  connected:  false
};

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const $q = s => document.querySelector(s);

// ─── Gauge circumference (r=54) ────────────────────────────────────────────────
const GAUGE_C = 2 * Math.PI * 54;  // 339.3

// ═══════════════════════════════════════════════════════════════════════════════
//  CLOCK
// ═══════════════════════════════════════════════════════════════════════════════
function updateClock() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  $('sys-clock').textContent =
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  const days = ['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'];
  const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  $('sys-date').textContent =
    `${days[now.getDay()]} ${pad(now.getDate())} ${months[now.getMonth()]} ${now.getFullYear()}`;
}

setInterval(updateClock, 1000);
updateClock();

// ═══════════════════════════════════════════════════════════════════════════════
//  HEX CANVAS BACKGROUND
// ═══════════════════════════════════════════════════════════════════════════════
(function initHexCanvas() {
  const canvas = $('hex-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  function resize() {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
    drawHex();
  }

  function drawHex() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const size = 28;
    const w = size * 2;
    const h = Math.sqrt(3) * size;
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 0.8;

    for (let row = -1; row < Math.ceil(canvas.height / h) + 1; row++) {
      for (let col = -1; col < Math.ceil(canvas.width / (w * 0.75)) + 1; col++) {
        const x = col * w * 0.75;
        const y = row * h + (col % 2 === 0 ? 0 : h / 2);
        drawHexShape(ctx, x, y, size);
      }
    }
  }

  function drawHexShape(ctx, x, y, size) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i;
      const px = x + size * Math.cos(angle);
      const py = y + size * Math.sin(angle);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  window.addEventListener('resize', resize);
  resize();
})();

// ═══════════════════════════════════════════════════════════════════════════════
//  WEBSOCKET
// ═══════════════════════════════════════════════════════════════════════════════
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${proto}://${location.host}`;

  State.ws = new WebSocket(url);

  State.ws.onopen = () => {
    State.connected = true;
    setConnectionStatus(true);
    showToast('Connected to JARVIS-VAULT', 'success');
  };

  State.ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      handleWSMessage(msg);
    } catch (err) {
      console.error('[WS] Parse error:', err);
    }
  };

  State.ws.onclose = () => {
    State.connected = false;
    setConnectionStatus(false);
    // Reconnect after 3s
    setTimeout(connectWS, 3000);
  };

  State.ws.onerror = () => {
    State.connected = false;
    setConnectionStatus(false);
  };
}

function handleWSMessage(msg) {
  const { type, data } = msg;

  switch (type) {
    case 'init':
      if (data.metrics)  updateMetrics(data.metrics);
      if (data.agents)   updateAgents(data.agents);
      if (data.logs)     initLogs(data.logs);
      if (data.projects) updateProjects(data.projects);
      if (data.tasks)    updateTasks(data.tasks);
      break;
    case 'metrics':
      updateMetrics(data);
      break;
    case 'agents':
      updateAgents(data);
      break;
    case 'log':
      appendLog(data);
      break;
    case 'projects':
      updateProjects(data);
      break;
    case 'tasks':
      updateTasks(data);
      break;
    case 'logs_cleared':
      State.logs = [];
      renderLogs();
      break;
  }
}

function setConnectionStatus(online) {
  const dot   = $('conn-dot');
  const label = $('conn-label');
  if (online) {
    dot.className   = 'conn-dot online';
    label.textContent = 'ONLINE';
  } else {
    dot.className   = 'conn-dot offline';
    label.textContent = 'OFFLINE';
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  METRICS
// ═══════════════════════════════════════════════════════════════════════════════
function updateMetrics(m) {
  State.metrics = m;

  // Header badges
  $('hdr-cpu').textContent = `${m.cpu}%`;
  $('hdr-mem').textContent = `${m.memory.percent}%`;
  $('hdr-cpu-bar').style.width = `${m.cpu}%`;
  $('hdr-mem-bar').style.width = `${m.memory.percent}%`;

  // CPU Gauge
  setGauge('cpu-ring', m.cpu);
  $('cpu-pct').textContent = `${m.cpu}%`;
  $('cpu-cores').textContent = `${m.cpuCount} CORES`;

  // Memory Gauge
  setGauge('mem-ring', m.memory.percent);
  $('mem-pct').textContent = `${m.memory.percent}%`;
  $('mem-used-str').textContent = `${m.memory.usedStr} / ${m.memory.totalStr}`;

  // System info
  if ($('sys-hostname'))   $('sys-hostname').textContent   = m.hostname?.toUpperCase() || '—';
  if ($('sys-platform'))   $('sys-platform').textContent   = m.platform?.toUpperCase() || '—';
  if ($('sys-arch'))       $('sys-arch').textContent       = m.arch?.toUpperCase() || '—';
  if ($('sys-uptime'))     $('sys-uptime').textContent     = m.uptimeStr || '—';
  if ($('sys-cpu-model'))  $('sys-cpu-model').textContent  = m.cpuModel || '—';
}

function setGauge(id, pct) {
  const el = $(id);
  if (!el) return;
  const offset = GAUGE_C - (pct / 100) * GAUGE_C;
  el.style.strokeDashoffset = offset;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  AGENTS
// ═══════════════════════════════════════════════════════════════════════════════
function updateAgents(agentsArr) {
  State.agents = {};
  agentsArr.forEach(a => { State.agents[a.id] = a; });

  const active = agentsArr.filter(a => a.status !== 'offline').length;
  $('hdr-agents').textContent = active;
  $('agent-count').textContent = `${active} ONLINE`;

  renderAgents();
  updateTaskAgentSelect();
}

function renderAgents() {
  const list = $('agents-list');
  const agents = Object.values(State.agents);

  if (!agents.length) {
    list.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1">
          <circle cx="12" cy="8" r="4"/>
          <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
        </svg>
        <p>NO ACTIVE AGENTS</p>
        <small>Register an agent via API or button above</small>
      </div>`;
    return;
  }

  // Sort: active/busy first, then idle, then offline
  const order = { active: 0, busy: 1, idle: 2, offline: 3 };
  agents.sort((a, b) => (order[a.status] || 99) - (order[b.status] || 99));

  list.innerHTML = agents.map(a => agentCardHTML(a)).join('');
}

function agentCardHTML(a) {
  const statusClass = a.status || 'offline';
  const ago = timeAgo(a.lastHeartbeat);
  const caps = (a.capabilities || []).map(c =>
    `<span class="cap-tag">${c}</span>`
  ).join('');
  const taskLine = a.task
    ? `<div class="agent-task" title="${escHtml(a.task)}">${escHtml(a.task)}</div>
       <div class="agent-progress-bar">
         <div class="agent-progress-fill" style="width:${a.progress||0}%"></div>
       </div>`
    : '';

  return `
  <div class="agent-card ${statusClass}" id="agent-${a.id}">
    <div class="agent-card-header">
      <div class="agent-info">
        <div class="agent-status-dot"></div>
        <div>
          <div class="agent-name">${escHtml(a.name)}</div>
          <div class="agent-id">${escHtml(a.id)}</div>
        </div>
      </div>
      <div class="agent-controls">
        <span class="agent-type-badge">${escHtml(a.type||'gen')}</span>
        <button class="agent-btn" onclick="deleteAgent('${escHtml(a.id)}')">✕</button>
      </div>
    </div>
    ${a.description ? `<div class="agent-desc">${escHtml(a.description)}</div>` : ''}
    ${taskLine}
    ${caps ? `<div class="agent-caps">${caps}</div>` : ''}
    <div class="agent-meta">
      <span class="dim">${statusClass.toUpperCase()}</span>
      <span class="dim">♥ ${ago}</span>
      <span class="dim">${a.tasksCompleted || 0} tasks done</span>
    </div>
  </div>`;
}

async function deleteAgent(id) {
  if (!confirm(`Deregister agent ${id}?`)) return;
  try {
    await api('DELETE', `/api/agents/${id}`);
  } catch (e) {
    showToast(`Error: ${e.message}`, 'error');
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  LOGS
// ═══════════════════════════════════════════════════════════════════════════════
function initLogs(logs) {
  State.logs = logs;
  renderLogs();
}

function appendLog(entry) {
  State.logs.push(entry);
  if (State.logs.length > 500) State.logs.shift();

  if (State.logFilter && entry.level !== State.logFilter && entry.source !== State.logFilter) return;

  const term = $('log-terminal');
  if (!term) return;

  // Remove placeholder
  const ph = term.querySelector('.log-placeholder');
  if (ph) ph.remove();

  const el = document.createElement('div');
  el.innerHTML = logEntryHTML(entry);
  const node = el.firstElementChild;
  term.appendChild(node);

  // Keep last 200 DOM nodes
  while (term.children.length > 200) term.removeChild(term.firstChild);

  // Auto-scroll if near bottom
  if (term.scrollTop + term.clientHeight > term.scrollHeight - 80) {
    term.scrollTop = term.scrollHeight;
  }
}

function renderLogs() {
  const term = $('log-terminal');
  if (!term) return;

  let filtered = State.logs;
  if (State.logFilter) {
    filtered = filtered.filter(l =>
      l.level === State.logFilter || l.source === State.logFilter
    );
  }

  if (!filtered.length) {
    term.innerHTML = '<div class="log-placeholder">◈ NO LOG ENTRIES</div>';
    return;
  }

  term.innerHTML = filtered.slice(-150).map(logEntryHTML).join('');
  term.scrollTop = term.scrollHeight;
}

function logEntryHTML(entry) {
  const t = new Date(entry.ts);
  const pad = n => String(n).padStart(2, '0');
  const time = `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
  const level = entry.level || 'info';
  const badgeLabel = {
    system: 'SYS', info: 'INFO', success: 'OK',
    warn: 'WARN', error: 'ERR', register: 'REG'
  }[level] || level.toUpperCase().slice(0,4);

  const src = entry.source || '';
  const srcTag = src && src !== 'system'
    ? `<span class="log-source">[${escHtml(src)}]</span>` : '';

  return `<div class="log-entry ${level}">
    <span class="log-time">${time}</span>
    <span class="log-badge ${level}">${badgeLabel}</span>
    ${srcTag}
    <span class="log-msg" title="${escHtml(entry.message)}">${escHtml(entry.message)}</span>
  </div>`;
}

function filterLogs(val) {
  State.logFilter = val;
  renderLogs();
}

async function clearLogs() {
  try {
    await api('DELETE', '/api/logs');
    State.logs = [];
    renderLogs();
  } catch (e) {
    showToast(`Error: ${e.message}`, 'error');
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  PROJECTS
// ═══════════════════════════════════════════════════════════════════════════════
function updateProjects(projects) {
  State.projects = projects;
  renderProjects();
}

function renderProjects() {
  const grid = $('projects-grid');
  if (!grid) return;

  if (!State.projects.length) {
    grid.innerHTML = `<div class="empty-state wide">
      <p>NO PROJECTS LOADED</p>
      <small>Sync GitHub repos or add a project manually</small>
    </div>`;
    return;
  }

  grid.innerHTML = State.projects.map(p => projectCardHTML(p)).join('');
}

function projectCardHTML(p) {
  const ghUrl = p.github
    ? `https://github.com/${p.github}`
    : null;
  const starLine = p._stars != null
    ? `<div class="pstat">
        <svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.75.75 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z"/></svg>
        ${p._stars}
       </div>` : '';
  const forkLine = p._forks != null
    ? `<div class="pstat">
        <svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 5.372v.878c0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75v-.878a2.25 2.25 0 1 1 1.5 0v.878a2.25 2.25 0 0 1-2.25 2.25h-1.5v2.128a2.251 2.251 0 1 1-1.5 0V8.5h-1.5A2.25 2.25 0 0 1 3.5 6.25v-.878a2.25 2.25 0 1 1 1.5 0Z"/></svg>
        ${p._forks}
       </div>` : '';
  const langLine = p._language
    ? `<div class="project-lang">
        <span class="lang-dot" style="background:${langColor(p._language)}"></span>
        ${escHtml(p._language)}
       </div>` : '';

  const commitLine = p._lastCommit
    ? `<div class="project-last-commit">
        <span>LAST:</span> ${escHtml((p._lastCommit.commit?.message||'').split('\n')[0].slice(0,60))}
       </div>` : '';

  return `
  <div class="project-card ${p.status || 'active'}">
    <div class="project-header">
      <div class="project-name">${escHtml(p.name)}</div>
      <span class="project-status ${p.status || 'active'}">${(p.status||'active').toUpperCase()}</span>
    </div>
    ${p.description ? `<div class="project-desc">${escHtml(p.description)}</div>` : ''}
    <div class="project-stats">
      ${starLine}${forkLine}
      ${p.branch ? `<div class="pstat">⎇ ${escHtml(p.branch)}</div>` : ''}
    </div>
    ${commitLine}
    <div class="project-meta">
      ${langLine}
      <div class="project-actions">
        ${ghUrl ? `<a href="${ghUrl}" target="_blank" rel="noopener">GITHUB ↗</a>` : ''}
        <button class="project-btn-del" onclick="deleteProject('${escHtml(p.id)}')">✕</button>
      </div>
    </div>
  </div>`;
}

async function deleteProject(id) {
  try {
    await api('DELETE', `/api/projects/${id}`);
  } catch (e) {
    showToast(`Error: ${e.message}`, 'error');
  }
}

async function syncGithub() {
  const username = $('gh-user')?.value?.trim();
  if (!username) {
    showToast('Enter a GitHub username first', 'warn');
    return;
  }

  const btn = $('sync-btn');
  btn.textContent = '⟳ SYNCING';
  btn.classList.add('syncing');
  btn.disabled = true;

  try {
    const repos = await api('GET', `/api/github/${encodeURIComponent(username)}/repos`);

    if (!Array.isArray(repos)) {
      showToast(repos.error || 'GitHub API error', 'error');
      return;
    }

    showToast(`Found ${repos.length} repos — syncing...`, 'success');

    // Upsert repos as projects
    for (const repo of repos) {
      const existing = State.projects.find(p => p.github === `${username}/${repo.name}`);
      await api('POST', '/api/projects', {
        id:          existing?.id || `gh_${repo.id}`,
        name:        repo.name,
        github:      `${username}/${repo.name}`,
        description: repo.description || '',
        status:      repo.archived ? 'archived' : 'active',
        branch:      repo.default_branch || 'main',
        tags:        repo.topics || [],
        metadata: {
          _stars:    repo.stargazers_count,
          _forks:    repo.forks_count,
          _language: repo.language,
          _updatedAt: repo.updated_at
        }
      });

      // Patch local display fields onto existing project if it was just upserted
      const p = State.projects.find(pp =>
        pp.id === (existing?.id || `gh_${repo.id}`)
        || pp.github === `${username}/${repo.name}`
      );
      if (p) {
        p._stars    = repo.stargazers_count;
        p._forks    = repo.forks_count;
        p._language = repo.language;
      }
    }

    // Re-fetch to get clean state
    const fresh = await api('GET', '/api/projects');
    updateProjects(fresh);
    showToast(`Synced ${repos.length} GitHub repos`, 'success');
  } catch (e) {
    showToast(`Sync failed: ${e.message}`, 'error');
  } finally {
    btn.textContent = '⟳ SYNC GITHUB';
    btn.classList.remove('syncing');
    btn.disabled = false;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  TASKS
// ═══════════════════════════════════════════════════════════════════════════════
function updateTasks(tasks) {
  State.tasks = tasks;
  renderTasks();
}

function renderTasks() {
  const pending   = State.tasks.filter(t => t.status === 'pending');
  const active    = State.tasks.filter(t => t.status === 'active' || t.status === 'in_progress');
  const done      = State.tasks.filter(t => t.status === 'done' || t.status === 'completed');

  $('tc-pending').textContent = `${pending.length} PENDING`;
  $('tc-active').textContent  = `${active.length} ACTIVE`;
  $('tc-done').textContent    = `${done.length} DONE`;

  $('tasks-pending').innerHTML = pending.length
    ? pending.map(taskCardHTML).join('') : '<div class="dim" style="padding:12px;font-size:10px">QUEUE EMPTY</div>';

  $('tasks-active').innerHTML = active.length
    ? active.map(taskCardHTML).join('') : '<div class="dim" style="padding:12px;font-size:10px">NOTHING RUNNING</div>';

  $('tasks-done').innerHTML = done.slice(-10).reverse().map(taskCardHTML).join('')
    || '<div class="dim" style="padding:12px;font-size:10px">NO COMPLETIONS YET</div>';
}

function taskCardHTML(t) {
  const agent = t.assignedAgentId
    ? (State.agents[t.assignedAgentId]?.name || t.assignedAgentId)
    : null;
  return `
  <div class="task-card" id="task-${t.id}">
    <div class="task-title">${escHtml(t.title)}</div>
    ${t.description ? `<div class="task-desc">${escHtml(t.description)}</div>` : ''}
    <div class="task-meta">
      <span class="priority-badge ${t.priority || 'medium'}">${(t.priority||'medium').toUpperCase()}</span>
      ${agent ? `<span class="task-assigned">→ ${escHtml(agent)}</span>` : ''}
      <button class="task-btn-del" onclick="deleteTask('${t.id}')">✕</button>
    </div>
  </div>`;
}

async function deleteTask(id) {
  try {
    await api('DELETE', `/api/tasks/${id}`);
  } catch (e) {
    showToast(`Error: ${e.message}`, 'error');
  }
}

function updateTaskAgentSelect() {
  const sel = $('task-agent-select');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">Unassigned</option>' +
    Object.values(State.agents)
      .filter(a => a.status !== 'offline')
      .map(a => `<option value="${a.id}"${a.id===cur?' selected':''}>${escHtml(a.name)}</option>`)
      .join('');
}

// ═══════════════════════════════════════════════════════════════════════════════
//  MODAL SYSTEM
// ═══════════════════════════════════════════════════════════════════════════════
function openModal(type) {
  const overlay  = $('modal-overlay');
  const title    = $('modal-title');
  const body     = $('modal-body');
  const titles   = {
    'register-agent': '// REGISTER SUBAGENT',
    'add-project':    '// ADD PROJECT',
    'add-task':       '// CREATE TASK'
  };
  const tplMap = {
    'register-agent': 'tpl-register-agent',
    'add-project':    'tpl-add-project',
    'add-task':       'tpl-add-task'
  };

  const tpl = document.getElementById(tplMap[type]);
  if (!tpl) return;

  title.textContent = titles[type] || '// MODAL';
  body.innerHTML    = '';
  body.appendChild(tpl.content.cloneNode(true));

  if (type === 'add-task') updateTaskAgentSelect();

  overlay.classList.add('open');
}

function closeModal() {
  $('modal-overlay').classList.remove('open');
}

function toggleApiPanel() {
  const panel = $('api-panel');
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
}

// ─── Form Handlers ─────────────────────────────────────────────────────────────
async function submitRegisterAgent(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const caps = (fd.get('capabilities') || '')
    .split(',').map(s => s.trim()).filter(Boolean);

  try {
    await api('POST', '/api/agents/register', {
      id:           fd.get('id'),
      name:         fd.get('name'),
      type:         fd.get('type'),
      description:  fd.get('description'),
      capabilities: caps
    });
    closeModal();
    showToast(`Agent "${fd.get('name')}" registered`, 'success');
  } catch (err) {
    showToast(`Error: ${err.message}`, 'error');
  }
}

async function submitAddProject(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api('POST', '/api/projects', {
      name:        fd.get('name'),
      github:      fd.get('github') || undefined,
      description: fd.get('description'),
      status:      fd.get('status'),
      branch:      fd.get('branch')
    });
    closeModal();
    showToast(`Project "${fd.get('name')}" added`, 'success');
  } catch (err) {
    showToast(`Error: ${err.message}`, 'error');
  }
}

async function submitAddTask(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await api('POST', '/api/tasks', {
      title:           fd.get('title'),
      description:     fd.get('description'),
      priority:        fd.get('priority'),
      assignedAgentId: fd.get('assignedAgentId') || undefined
    });
    closeModal();
    showToast(`Task created`, 'success');
  } catch (err) {
    showToast(`Error: ${err.message}`, 'error');
  }
}

// ─── Keyboard shortcut: Esc to close modal ─────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
});

// ═══════════════════════════════════════════════════════════════════════════════
//  TOAST NOTIFICATIONS
// ═══════════════════════════════════════════════════════════════════════════════
let _toastContainer = null;

function showToast(msg, type = 'info', duration = 3500) {
  if (!_toastContainer) {
    _toastContainer = document.createElement('div');
    _toastContainer.className = 'toast-container';
    document.body.appendChild(_toastContainer);
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  _toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.4s';
    setTimeout(() => toast.remove(), 400);
  }, duration);
}

// ═══════════════════════════════════════════════════════════════════════════════
//  API HELPER
// ═══════════════════════════════════════════════════════════════════════════════
async function api(method, path, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' }
  };
  if (body) opts.body = JSON.stringify(body);

  const res = await fetch(path, opts);
  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════
function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}

function timeAgo(ts) {
  if (!ts) return '—';
  const diff = (Date.now() - ts) / 1000;
  if (diff < 5)  return 'now';
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff/60)}m ago`;
  return `${Math.floor(diff/3600)}h ago`;
}

function langColor(lang) {
  const colors = {
    JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5',
    Rust: '#dea584', Go: '#00ADD8', Ruby: '#701516', Java: '#b07219',
    'C++': '#f34b7d', C: '#555555', Shell: '#89e051', HTML: '#e34c26',
    CSS: '#563d7c', Swift: '#ffac45', Kotlin: '#A97BFF', Dart: '#00B4AB',
    PHP: '#4F5D95', Lua: '#000080', 'C#': '#178600'
  };
  return colors[lang] || '#8b949e';
}

// Re-render agents every 15s to update "heartbeat ago" timers
setInterval(() => {
  if (Object.keys(State.agents).length > 0) renderAgents();
}, 15000);

// ═══════════════════════════════════════════════════════════════════════════════
//  BOOT
// ═══════════════════════════════════════════════════════════════════════════════
connectWS();
