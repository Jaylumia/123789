import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8788);
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

const GAME_FILES = {
  'drift-kart-3d': 'drift-kart-3d-v5-physics.html',
  'wuxia-3d': 'wuxia-sky-platform-3d-v3-grand.html',
  'fighter-2d': 'fighter-arcade-v4-physics-llm.html',
};

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// 内存中的活跃同房与外部 MCP 接入状态
let activeRoomState = null;
// =============================================================================
// Phase 3: 统一后端 Mind 运行时与 Event Sourcing 持久化（/api/mind/*）
// =============================================================================
const MIND_STORE_FILE = path.join(ROOT_DIR, '.agent-arena-mind-store.json');
let mindEventLog = [];
let mindStates = {}; // mindId -> { mindId, codename, enableRelationships, relationships, episodicMemories, updatedAt }

function loadMindStore() {
  try {
    if (fs.existsSync(MIND_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MIND_STORE_FILE, 'utf-8'));
      mindEventLog = Array.isArray(parsed.eventLog) ? parsed.eventLog : [];
      mindStates = parsed.mindStates && typeof parsed.mindStates === 'object' ? parsed.mindStates : {};
    }
  } catch {}
}
function persistMindStore() {
  try {
    fs.writeFileSync(
      MIND_STORE_FILE,
      JSON.stringify({ eventLog: mindEventLog.slice(-500), mindStates }, null, 2),
      'utf-8'
    );
  } catch {}
}
loadMindStore();

function ensureMindEntry(codename, enableRelationships = true) {
  const id = `mind_${codename}`;
  if (!mindStates[id]) {
    mindStates[id] = {
      mindId: id,
      codename,
      enableRelationships,
      relationships: {},
      episodicMemories: [],
      updatedAt: new Date().toISOString(),
    };
  }
  mindStates[id].enableRelationships = enableRelationships;
  return mindStates[id];
}

function applyVerifiedMindEvent(ev) {
  mindEventLog.push({ ...ev, receivedAt: Date.now() });
  if (mindEventLog.length > 500) mindEventLog.shift();

  const relEnabled = activeRoomState ? Boolean(activeRoomState.enableRelationships) : true;
  if (!ev.targetId || !ev.actorId || ev.actorId === ev.targetId) {
    persistMindStore();
    return;
  }

  const m = ensureMindEntry(ev.targetId, relEnabled);
  m.episodicMemories.push({
    eventId: ev.eventId || `ev_${Date.now().toString(36)}`,
    type: ev.type,
    actorId: ev.actorId,
    summary: `${ev.actorId} 对我触发了 ${ev.type}`,
    ts: Date.now(),
  });
  if (m.episodicMemories.length > 20) m.episodicMemories.shift();

  if (relEnabled) {
    const prev = m.relationships[ev.actorId] || { trust: 0, resentment: 0, evidenceCount: 0 };
    if (ev.type === 'TAUNT_RECEIVED' || ev.type === 'ATTACK_HIT' || ev.type === 'ALLY_BETRAYED') {
      prev.resentment = Math.min(100, prev.resentment + (ev.type === 'ALLY_BETRAYED' ? 20 : 10));
      if (ev.type === 'ALLY_BETRAYED') prev.trust = Math.max(-100, prev.trust - 25);
    } else if (ev.type === 'ALLY_ASSISTED') {
      prev.trust = Math.min(100, prev.trust + 16);
      prev.resentment = Math.max(0, prev.resentment - 8);
    }
    prev.evidenceCount += 1;
    m.relationships[ev.actorId] = prev;
  }
  m.updatedAt = new Date().toISOString();
  persistMindStore();
}

const mcpDecisionInbox = []; // 外部 MCP Client 推送的决策队列

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(obj));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw ? JSON.parse(raw) : {};
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const urlObj = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = urlObj.pathname;

  // 1. 检测本地 3 款游戏 HTML 是否就绪
  if (pathname === '/api/games/status' && req.method === 'GET') {
    const status = {};
    for (const [gid, fname] of Object.entries(GAME_FILES)) {
      status[gid] = {
        file: fname,
        exists: fs.existsSync(path.join(ROOT_DIR, fname)),
      };
    }
    return sendJson(res, 200, { ok: true, rootDir: ROOT_DIR, games: status });
  }

  // 2. 多模型统一代理转发（支持房间内每个槽位连接完全不同的 Base URL / Key / Model，彻底免 CORS）
  if (pathname === '/api/llm-proxy' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const { baseUrl, apiKey, model, messages, temperature = 0.85, max_tokens = 220 } = body;
      if (!baseUrl || !apiKey || !model || !Array.isArray(messages)) {
        return sendJson(res, 400, { error: '缺少 baseUrl / apiKey / model / messages 参数' });
      }
      const targetUrl = `${String(baseUrl).replace(/\/+$/, '')}/chat/completions`;
      const t0 = Date.now();
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ model, messages, temperature, max_tokens }),
      });
      const latencyMs = Date.now() - t0;
      const rawText = await upstream.text();

      // raw=1 时直接透传标准 OpenAI 响应体，供各游戏页面无缝调用
      if (urlObj.searchParams.get('raw') === '1') {
        res.writeHead(upstream.status, {
          'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(rawText);
        return;
      }

      if (!upstream.ok) {
        return sendJson(res, upstream.status, { ok: false, latencyMs, error: rawText.slice(0, 240) });
      }
      const parsed = JSON.parse(rawText);
      const content = parsed.choices?.[0]?.message?.content ?? '';
      return sendJson(res, 200, { ok: true, latencyMs, content, usage: parsed.usage || null });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: String(err?.message || err) });
    }
  }

  // 3. 统一 MCP 网关端点（供外部 Agent / Claude Code / Codex / 自定义脚本实时接入同房）
  if (pathname === '/api/mcp/tools' && req.method === 'GET') {
    return sendJson(res, 200, {
      protocol: 'agent-arena-mcp-http/1.0',
      tools: [
        { name: 'get_room_state', method: 'GET', path: '/api/mcp/room/state', desc: '获取当前活跃房间、槽位列表与关系系统开关状态' },
        { name: 'sync_room_state', method: 'POST', path: '/api/mcp/room/state', desc: '大厅同步当前房间会话到网关' },
        { name: 'join_mcp_slot', method: 'POST', path: '/api/mcp/room/join', desc: '外部 Agent 认领一个 MCP_EXTERNAL 槽位' },
        { name: 'submit_agent_decision', method: 'POST', path: '/api/mcp/room/decision', desc: '外部 Agent 提交思考、战术意图与公屏发言' },
        { name: 'poll_mcp_decisions', method: 'GET', path: '/api/mcp/room/decisions', desc: '游戏端拉取外部 MCP Agent 决策' },
      ],
    });
  }

  if (pathname === '/api/mcp/room/state') {
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, room: activeRoomState });
    }
    if (req.method === 'POST') {
      try {
        activeRoomState = await readJsonBody(req);
        return sendJson(res, 200, { ok: true, roomId: activeRoomState?.roomId || null });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: String(err) });
      }
    }
  }

  if (pathname === '/api/mcp/room/join' && req.method === 'POST') {
    if (!activeRoomState) return sendJson(res, 404, { ok: false, error: '当前没有活跃房间，请先在平台大厅创建房间' });
    const body = await readJsonBody(req);
    const slot = (activeRoomState.slots || []).find(
      (s) => s.controllerType === 'MCP_EXTERNAL' && (!s.mcpClientId || s.mcpClientId === body.clientId)
    );
    if (!slot) return sendJson(res, 409, { ok: false, error: '没有空闲的 MCP_EXTERNAL 槽位' });
    slot.mcpClientId = String(body.clientId || `mcp_${Date.now().toString(36)}`);
    slot.mcpAgentName = String(body.agentName || 'External MCP Agent');
    return sendJson(res, 200, {
      ok: true,
      roomId: activeRoomState.roomId,
      slotIndex: slot.slotIndex,
      character: slot.character,
      enableRelationships: activeRoomState.enableRelationships,
      preMatchBriefing: activeRoomState.preMatchBriefing,
    });
  }

  if (pathname === '/api/mcp/room/decision' && req.method === 'POST') {
    const body = await readJsonBody(req);
    mcpDecisionInbox.push({ ...body, receivedAt: Date.now() });
    if (mcpDecisionInbox.length > 60) mcpDecisionInbox.shift();
    return sendJson(res, 200, { ok: true, queued: mcpDecisionInbox.length });
  }

  if (pathname === '/api/mcp/room/decisions' && req.method === 'GET') {
    const items = mcpDecisionInbox.splice(0, mcpDecisionInbox.length);
    return sendJson(res, 200, { ok: true, decisions: items });
  }


  // 3.5 Phase 3 统一 Mind 后端状态与事件流端点
  if (pathname === '/api/mind/state' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      enableRelationships: activeRoomState ? Boolean(activeRoomState.enableRelationships) : true,
      minds: mindStates,
      recentEvents: mindEventLog.slice(-20),
    });
  }
  if (pathname === '/api/mind/event' && req.method === 'POST') {
    try {
      const ev = await readJsonBody(req);
      applyVerifiedMindEvent(ev);
      return sendJson(res, 200, { ok: true, eventCount: mindEventLog.length });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: String(err) });
    }
  }
  if (pathname === '/api/mind/reset' && req.method === 'POST') {
    mindEventLog = [];
    mindStates = {};
    persistMindStore();
    return sendJson(res, 200, { ok: true });
  }

  // 4. 静态文件服务 + 自动为 3 款游戏页面注入平台多模型桥接脚本
  const cleanRel = pathname === '/' ? 'platform-lobby.html' : pathname.replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT_DIR, cleanRel);
  if (!fullPath.startsWith(ROOT_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Not Found: ${cleanRel}`);
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_MAP[ext] || 'application/octet-stream';
  const baseName = path.basename(fullPath);

  if (Object.values(GAME_FILES).includes(baseName)) {
    let html = fs.readFileSync(fullPath, 'utf-8');
    if (!html.includes('platform-session-bridge.js')) {
      html = html.replace('</body>', '\n<script src="/platform-session-bridge.js"></script>\n</body>');
    }
    res.writeHead(200, { 'Content-Type': mime });
    res.end(html);
    return;
  }

  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('===============================================================');
  console.log(`  🚀 Agent Arena 统一开放平台已启动!`);
  console.log(`  🌐 平台大厅: http://127.0.0.1:${PORT}/platform-lobby.html`);
  console.log(`  🔌 MCP 网关: http://127.0.0.1:${PORT}/api/mcp/tools`);
  console.log('===============================================================');
  console.log('');
});
