/* global chrome, AutomationScheduler, BookmarkBridge */
importScripts('js/automation-scheduler.js', 'js/bookmark-bridge.js');

const ALARM_PREFIX = 'reolitab:automation:';
const MCP_HEARTBEAT_ALARM = 'reolitab:mcp:heartbeat';
const DEFAULT_MCP_URL = 'ws://127.0.0.1:47832';
const EXECUTION_GUARD_MS = 30 * 60 * 1000;
const activeExecutions = new Set();
let scheduleQueue = Promise.resolve();
let mcpSocket = null;
let mcpState = 'disconnected';
let mcpLastError = '';
let mcpReconnectTimer = null;
let mcpPingTimer = null;
const STORAGE_KEYS = {
  automations: 'reolitab_automations',
  history: 'reolitab_automation_history',
  master: 'reolitab_automations_enabled',
  mcpConfig: 'reolitab_mcp_config'
};

function alarmName(id) {
  return `${ALARM_PREFIX}${id}`;
}

async function clearManagedAlarms() {
  const alarms = await chrome.alarms.getAll();
  await Promise.all(alarms.filter(alarm => alarm.name.startsWith(ALARM_PREFIX)).map(alarm => chrome.alarms.clear(alarm.name)));
}

async function scheduleAutomation(automation) {
  await chrome.alarms.clear(alarmName(automation.id));
  if (!automation.enabled) return null;
  const next = AutomationScheduler.computeNextOccurrence(automation);
  if (!next) return null;
  await chrome.alarms.create(alarmName(automation.id), { when: next.getTime() });
  return next;
}

async function syncSchedules() {
  const values = await chrome.storage.local.get([STORAGE_KEYS.automations, STORAGE_KEYS.master]);
  const automations = Array.isArray(values[STORAGE_KEYS.automations]) ? values[STORAGE_KEYS.automations] : [];
  const masterEnabled = values[STORAGE_KEYS.master] !== false;
  await clearManagedAlarms();
  if (!masterEnabled) return;
  await Promise.all(automations.map(scheduleAutomation));
}

function queueScheduleSync() {
  scheduleQueue = scheduleQueue.then(syncSchedules, syncSchedules);
  return scheduleQueue;
}

async function recordExecution(automation, status, detail = '') {
  const values = await chrome.storage.local.get(STORAGE_KEYS.history);
  const history = Array.isArray(values[STORAGE_KEYS.history]) ? values[STORAGE_KEYS.history] : [];
  history.unshift({ id: crypto.randomUUID(), automationId: automation.id, name: automation.name, url: automation.url, status, detail, executedAt: new Date().toISOString() });
  await chrome.storage.local.set({ [STORAGE_KEYS.history]: history.slice(0, 50) });
}

async function handleAutomationAlarm(alarm) {
  const id = alarm.name.slice(ALARM_PREFIX.length);
  if (activeExecutions.has(id)) return;
  activeExecutions.add(id);
  try {
    const values = await chrome.storage.local.get([STORAGE_KEYS.automations, STORAGE_KEYS.master]);
    const automations = Array.isArray(values[STORAGE_KEYS.automations]) ? values[STORAGE_KEYS.automations] : [];
    const automation = automations.find(item => item.id === id);
    if (!automation || !automation.enabled || values[STORAGE_KEYS.master] === false) return;

    const now = Date.now();
    const lastTriggered = Date.parse(automation.lastTriggeredAt || '');
    if (Number.isFinite(lastTriggered) && now - lastTriggered < EXECUTION_GUARD_MS) {
      await scheduleAutomation(automation);
      return;
    }

    automation.lastTriggeredAt = new Date(now).toISOString();
    if (automation.recurrence === 'once') automation.enabled = false;
    await chrome.storage.local.set({ [STORAGE_KEYS.automations]: automations });
    await queueScheduleSync();
    try {
      await chrome.tabs.create({ url: automation.url, active: automation.openActive !== false });
      await recordExecution(automation, 'success');
    } catch (error) {
      await recordExecution(automation, 'error', error instanceof Error ? error.message : String(error));
    }
  } catch (error) {
    console.error('Falha ao executar automação:', error);
  } finally {
    activeExecutions.delete(id);
  }
}

async function readMcpConfig() {
  const values = await chrome.storage.local.get(STORAGE_KEYS.mcpConfig);
  const raw = values[STORAGE_KEYS.mcpConfig];
  return {
    enabled: raw?.enabled !== false,
    url: typeof raw?.url === 'string' && raw.url.trim() ? raw.url.trim() : DEFAULT_MCP_URL,
    token: typeof raw?.token === 'string' ? raw.token.trim() : ''
  };
}

function broadcastMcpState() {
  chrome.runtime.sendMessage({ type: 'MCP_STATUS_CHANGED', state: mcpState, error: mcpLastError }).catch(() => {});
}

function clearMcpTimers() {
  if (mcpReconnectTimer) {
    clearTimeout(mcpReconnectTimer);
    mcpReconnectTimer = null;
  }
  if (mcpPingTimer) {
    clearInterval(mcpPingTimer);
    mcpPingTimer = null;
  }
}

function scheduleMcpReconnect(delayMs = 5000) {
  clearMcpTimers();
  mcpReconnectTimer = setTimeout(() => {
    connectMcpBridge().catch(() => {});
  }, delayMs);
}

async function ensureMcpHeartbeat() {
  const config = await readMcpConfig();
  if (!config.enabled) {
    await chrome.alarms.clear(MCP_HEARTBEAT_ALARM);
    return;
  }
  const existing = await chrome.alarms.get(MCP_HEARTBEAT_ALARM);
  if (!existing) {
    await chrome.alarms.create(MCP_HEARTBEAT_ALARM, { periodInMinutes: 1 });
  }
}

async function connectMcpBridge(force = false) {
  const config = await readMcpConfig();
  if (!config.enabled) {
    clearMcpTimers();
    if (mcpSocket) {
      try { mcpSocket.close(); } catch {}
      mcpSocket = null;
    }
    mcpState = 'disconnected';
    mcpLastError = '';
    broadcastMcpState();
    return;
  }

  if (!force && mcpSocket && (mcpSocket.readyState === WebSocket.OPEN || mcpSocket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  if (mcpSocket) {
    try { mcpSocket.close(); } catch {}
    mcpSocket = null;
  }

  clearMcpTimers();
  mcpState = 'connecting';
  mcpLastError = '';
  broadcastMcpState();

  try {
    const socket = new WebSocket(config.url);
    mcpSocket = socket;

    socket.addEventListener('open', () => {
      if (mcpSocket !== socket) return;
      mcpState = 'connected';
      mcpLastError = '';
      socket.send(JSON.stringify({ type: 'hello', client: 'NewTab-Chrome', version: '59.0.0', token: config.token }));
      broadcastMcpState();
      mcpPingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        }
      }, 20000);
    });

    socket.addEventListener('message', async event => {
      let msg;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      if (!msg || msg.type !== 'request' || !msg.id) return;
      try {
        const result = await BookmarkBridge.execute(msg.method, msg.params || {}, chrome.bookmarks, chrome.storage.local);
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'response', id: msg.id, result }));
        }
      } catch (error) {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({
            type: 'response',
            id: msg.id,
            error: error instanceof Error ? error.message : String(error)
          }));
        }
      }
    });

    socket.addEventListener('close', event => {
      if (mcpSocket !== socket) return;
      mcpSocket = null;
      mcpState = 'disconnected';
      if (event.reason) mcpLastError = event.reason;
      broadcastMcpState();
      scheduleMcpReconnect(5000);
    });

    socket.addEventListener('error', () => {
      if (mcpSocket !== socket) return;
      mcpLastError = 'Servidor MCP local offline';
      broadcastMcpState();
    });
  } catch (error) {
    mcpState = 'disconnected';
    mcpLastError = error instanceof Error ? error.message : String(error);
    broadcastMcpState();
    scheduleMcpReconnect(5000);
  }
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name.startsWith(ALARM_PREFIX)) handleAutomationAlarm(alarm).catch(console.error);
  if (alarm.name === MCP_HEARTBEAT_ALARM) connectMcpBridge().catch(() => {});
});

chrome.runtime.onInstalled.addListener(() => {
  queueScheduleSync();
  ensureMcpHeartbeat();
  connectMcpBridge();
});
chrome.runtime.onStartup.addListener(() => {
  queueScheduleSync();
  ensureMcpHeartbeat();
  connectMcpBridge();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[STORAGE_KEYS.automations] || changes[STORAGE_KEYS.master])) queueScheduleSync();
  if (area === 'local' && changes[STORAGE_KEYS.mcpConfig]) {
    ensureMcpHeartbeat();
    connectMcpBridge(true);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'SYNC_AUTOMATIONS') {
    queueScheduleSync().then(() => sendResponse({ ok: true })).catch(error => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
  if (message?.type === 'TEST_AUTOMATION' && message.automation) {
    chrome.tabs.create({ url: message.automation.url, active: message.automation.openActive !== false })
      .then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
  if (message?.type === 'GET_MCP_STATUS') {
    sendResponse({ ok: true, state: mcpState, error: mcpLastError });
    return false;
  }
  if (message?.type === 'RECONNECT_MCP') {
    connectMcpBridge(true).then(() => sendResponse({ ok: true, state: mcpState })).catch(error => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
  return false;
});

ensureMcpHeartbeat();
connectMcpBridge();
