import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8788);
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MASTER_SECRET = process.env.ARENA_VAULT_SECRET || 'agent-arena-local-vault-key-2026';

const GAME_FILES = {
  'drift-kart-3d': 'drift-kart-3d-v5-physics.html',
  'wuxia-3d': 'wuxia-sky-platform-3d-v3-grand.html',
  'fighter-2d': 'fighter-arcade-v4-physics-llm.html',
  'resource-heist-4p': 'third-party-heist-arena.html',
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

// =============================================================================
// 1. 持久化存储底座（原子落盘，防浏览器清缓存丢失）+ AES-256-GCM 密钥加密库
// =============================================================================
const DB_FILE = path.join(ROOT_DIR, '.agent-arena-db.json');

function encryptKey(plain) {
  const key = crypto.createHash('sha256').update(MASTER_SECRET).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf-8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}

function decryptKey(cipherText) {
  const [ivHex, tagHex, encHex] = String(cipherText || '').split(':');
  if (!ivHex || !tagHex || !encHex) return '';
  const key = crypto.createHash('sha256').update(MASTER_SECRET).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]).toString('utf-8');
}

function maskKey(k) {
  const s = String(k || '');
  return s.length <= 8 ? '****' : `${s.slice(0, 4)}****${s.slice(-4)}`;
}

let db = {
  version: '4.0.0',
  characters: [],
  modelPresets: [], // { id, presetName, baseUrl, model, encApiKey, maskedKey }
  minds: {},        // mindId -> { mindId, codename, relationships, episodicMemories, semanticBeliefs, updatedAt }
  eventLog: [],
};

function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        db = { ...db, ...parsed };
      }
    }
  } catch {}
}

function saveDb() {
  try {
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...db, eventLog: db.eventLog.slice(-600) }, null, 2), 'utf-8');
    fs.renameSync(tmp, DB_FILE);
  } catch {}
}
loadDb();

// =============================================================================
// 2. 生产级预算控制与供应商熔断器 + SSE 实时广播通道
// =============================================================================
const MAX_CALLS_PER_ROOM = Number(process.env.MAX_CALLS_PER_ROOM || 160);
const budgetByRoom = new Map();
const circuits = new Map(); // providerKey -> { failures, openUntilMs, lastErrorKind }
const sseClients = new Set();

function broadcastSse(eventName, payload) {
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try { res.write(msg); } catch { sseClients.delete(res); }
  }
}

function classifyErr(status, msg) {
  if (status === 401 || status === 403) return 'AUTH_ERROR';
  if (status === 429) return 'RATE_LIMIT';
  if (status >= 500) return 'UPSTREAM_5XX';
  if (/abort|timeout/i.test(String(msg))) return 'TIMEOUT';
  return 'NETWORK_ERROR';
}

// =============================================================================
// 3. 活跃房间、外部 MCP 队列与后端 Mind Reducer + 赛后语义提炼
// =============================================================================
let activeRoomState = null;
const mcpDecisionInbox = [];

function ensureMind(codename) {
  const id = `mind_${codename}`;
  if (!db.minds[id]) {
    db.minds[id] = {
      mindId: id,
      codename,
      relationships: {},
      episodicMemories: [],
      semanticBeliefs: [],
      updatedAt: new Date().toISOString(),
    };
  }
  return db.minds[id];
}

function applyVerifiedEvent(ev) {
  const record = {
    eventId: ev.eventId || `ev_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
    matchId: ev.matchId || activeRoomState?.roomId || 'local',
    type: ev.type || 'ATTACK_HIT',
    actorId: ev.actorId || 'unknown',
    targetId: ev.targetId || '',
    payload: ev.payload || {},
    ts: Date.now(),
  };
  db.eventLog.push(record);
  if (db.eventLog.length > 600) db.eventLog.shift();

  const relEnabled = activeRoomState ? Boolean(activeRoomState.enableRelationships) : true;
  if (record.targetId && record.actorId && record.actorId !== record.targetId) {
    const m = ensureMind(record.targetId);
    m.episodicMemories.push({
      eventId: record.eventId,
      type: record.type,
      actorId: record.actorId,
      summary: `${record.actorId} 对我触发了 ${record.type}`,
      ts: record.ts,
    });
    if (m.episodicMemories.length > 24) m.episodicMemories.shift();

    if (relEnabled) {
      const prev = m.relationships[record.actorId] || { trust: 0, resentment: 0, evidenceCount: 0 };
      if (record.type === 'TAUNT_RECEIVED' || record.type === 'ATTACK_HIT' || record.type === 'THROW_BREAK' || record.type === 'ALLY_BETRAYED') {
        prev.resentment = Math.min(100, prev.resentment + (record.type === 'ALLY_BETRAYED' ? 22 : 10));
        if (record.type === 'ALLY_BETRAYED') prev.trust = Math.max(-100, prev.trust - 25);
      } else if (record.type === 'PARRY_SUCCESS') {
        prev.resentment = Math.min(100, prev.resentment + 8);
      } else if (record.type === 'ALLY_ASSISTED') {
        prev.trust = Math.min(100, prev.trust + 16);
        prev.resentment = Math.max(0, prev.resentment - 8);
      }
      prev.evidenceCount += 1;
      m.relationships[record.actorId] = prev;
    }
    m.updatedAt = new Date().toISOString();
  }
  saveDb();
  broadcastSse('match_event', record);
  return record;
}

function distillAllSemanticBeliefs() {
  const byTarget = new Map();
  for (const ev of db.eventLog.slice(-200)) {
    if (!ev.targetId || !ev.actorId || ev.actorId === ev.targetId) continue;
    const list = byTarget.get(ev.targetId) || [];
    list.push(ev);
    byTarget.set(ev.targetId, list);
  }
  let distilledCount = 0;
  for (const [targetId, events] of byTarget.entries()) {
    const m = ensureMind(targetId);
    const byActor = new Map();
    for (const ev of events) {
      const aList = byActor.get(ev.actorId) || [];
      aList.push(ev);
      byActor.set(ev.actorId, aList);
    }
    const newBeliefs = [];
    for (const [actorId, aEvs] of byActor.entries()) {
      const parries = aEvs.filter((e) => e.type === 'PARRY_SUCCESS');
      const hostiles = aEvs.filter((e) => e.type === 'ATTACK_HIT' || e.type === 'TAUNT_RECEIVED' || e.type === 'ALLY_BETRAYED');
      const assists = aEvs.filter((e) => e.type === 'ALLY_ASSISTED');
      if (parries.length >= 2) {
        newBeliefs.push({ targetEntityId: actorId, statement: `${actorId} 擅长高频弹反，强攻需防反打`, confidence: 0.85, evidence: parries.length });
      }
      if (hostiles.length >= 2) {
        newBeliefs.push({ targetEntityId: actorId, statement: `${actorId} 对我极具敌意（累计 ${hostiles.length} 次针对），需优先提防或复仇`, confidence: Math.min(0.95, 0.55 + hostiles.length * 0.1), evidence: hostiles.length });
      }
      if (assists.length >= 1) {
        newBeliefs.push({ targetEntityId: actorId, statement: `${actorId} 曾支援过我，属于可靠盟友`, confidence: 0.82, evidence: assists.length });
      }
    }
    if (newBeliefs.length) {
      m.semanticBeliefs = newBeliefs;
      m.updatedAt = new Date().toISOString();
      distilledCount += newBeliefs.length;
    }
  }
  saveDb();
  return distilledCount;
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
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
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const urlObj = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = urlObj.pathname;

  // 1. SSE 实时事件与外部 MCP 决策推送通道 (Phase 7)
  if (pathname === '/api/stream/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  // 2. 游戏就绪状态
  if (pathname === '/api/games/status' && req.method === 'GET') {
    const status = {};
    for (const [gid, fname] of Object.entries(GAME_FILES)) {
      status[gid] = { file: fname, exists: fs.existsSync(path.join(ROOT_DIR, fname)) };
    }
    return sendJson(res, 200, { ok: true, rootDir: ROOT_DIR, games: status });
  }

  // 3. 持久化角色库与 AES-256-GCM 加密模型密钥库 (Phase 6 & 8)
  if (pathname === '/api/storage/characters') {
    if (req.method === 'GET') return sendJson(res, 200, { ok: true, characters: db.characters });
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      if (Array.isArray(body.characters)) { db.characters = body.characters; saveDb(); }
      return sendJson(res, 200, { ok: true, count: db.characters.length });
    }
  }
  if (pathname === '/api/storage/models') {
    if (req.method === 'GET') {
      const safe = db.modelPresets.map(({ id, presetName, baseUrl, model, maskedKey }) => ({ id, presetName, baseUrl, model, maskedKey }));
      return sendJson(res, 200, { ok: true, presets: safe });
    }
    if (req.method === 'POST') {
      const b = await readJsonBody(req);
      if (!b.baseUrl || !b.apiKey || !b.model) return sendJson(res, 400, { ok: false, error: '缺少参数' });
      const rec = {
        id: b.id || `m_${Date.now().toString(36)}`,
        presetName: b.presetName || b.model,
        baseUrl: b.baseUrl,
        model: b.model,
        encApiKey: encryptKey(b.apiKey),
        maskedKey: maskKey(b.apiKey),
      };
      db.modelPresets = db.modelPresets.filter((p) => p.id !== rec.id);
      db.modelPresets.push(rec);
      saveDb();
      return sendJson(res, 200, { ok: true, preset: { id: rec.id, presetName: rec.presetName, baseUrl: rec.baseUrl, model: rec.model, maskedKey: rec.maskedKey } });
    }
    if (req.method === 'DELETE') {
      const id = urlObj.searchParams.get('id');
      db.modelPresets = db.modelPresets.filter((p) => p.id !== id);
      saveDb();
      return sendJson(res, 200, { ok: true });
    }
  }

  // 4. 多模型代理转发（支持 presetId 后端自动解密密钥 + 预算护栏 + 供应商熔断器）
  if (pathname === '/api/llm-proxy' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      let { baseUrl, apiKey, model, presetId, messages, temperature = 0.85, max_tokens = 220 } = body;
      if (presetId) {
        const stored = db.modelPresets.find((p) => p.id === presetId);
        if (stored) {
          baseUrl = stored.baseUrl;
          model = stored.model;
          apiKey = decryptKey(stored.encApiKey);
        }
      }
      if (!baseUrl || !apiKey || !model || !Array.isArray(messages)) {
        return sendJson(res, 400, { ok: false, error: '缺少 baseUrl / apiKey / model / messages 参数' });
      }

      const roomKey = activeRoomState?.roomId || 'default_room';
      const used = budgetByRoom.get(roomKey) || 0;
      if (used >= MAX_CALLS_PER_ROOM) {
        return sendJson(res, 429, { ok: false, error: `单局预算已达上限 (${MAX_CALLS_PER_ROOM} 次)，请新建房间或调高 MAX_CALLS_PER_ROOM` });
      }
      const provKey = `${baseUrl}::${model}`;
      const circ = circuits.get(provKey);
      if (circ && circ.openUntilMs > Date.now()) {
        return sendJson(res, 503, { ok: false, error: `供应商熔断保护中 (${circ.lastErrorKind})，请稍后自动恢复` });
      }

      const targetUrl = `${String(baseUrl).replace(/\/+$/, '')}/chat/completions`;
      const t0 = Date.now();
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, messages, temperature, max_tokens }),
      });
      const latencyMs = Date.now() - t0;
      const rawText = await upstream.text();
      budgetByRoom.set(roomKey, used + 1);

      if (!upstream.ok) {
        const kind = classifyErr(upstream.status, rawText);
        const prevF = (circuits.get(provKey)?.failures || 0) + 1;
        circuits.set(provKey, { failures: prevF, openUntilMs: prevF >= 4 ? Date.now() + 30_000 : 0, lastErrorKind: kind });
        if (urlObj.searchParams.get('raw') === '1') {
          res.writeHead(upstream.status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
          res.end(rawText);
          return;
        }
        return sendJson(res, upstream.status, { ok: false, latencyMs, errorKind: kind, error: rawText.slice(0, 220) });
      }

      circuits.set(provKey, { failures: 0, openUntilMs: 0 });
      if (urlObj.searchParams.get('raw') === '1') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
        res.end(rawText);
        return;
      }
      const parsed = JSON.parse(rawText);
      return sendJson(res, 200, { ok: true, latencyMs, content: parsed.choices?.[0]?.message?.content ?? '', modelVersion: parsed.model || model });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: String(err?.message || err) });
    }
  }

  // 5. 统一 MCP 网关端点
  if (pathname === '/api/mcp/tools' && req.method === 'GET') {
    return sendJson(res, 200, {
      protocol: 'agent-arena-mcp-http/2.0',
      sseStream: '/api/stream/events',
      tools: [
        { name: 'get_room_state', method: 'GET', path: '/api/mcp/room/state' },
        { name: 'join_mcp_slot', method: 'POST', path: '/api/mcp/room/join' },
        { name: 'submit_agent_decision', method: 'POST', path: '/api/mcp/room/decision' },
        { name: 'get_mind_inspector', method: 'GET', path: '/api/inspector/summary' },
      ],
    });
  }
  if (pathname === '/api/mcp/room/state') {
    if (req.method === 'GET') return sendJson(res, 200, { ok: true, room: activeRoomState });
    if (req.method === 'POST') {
      activeRoomState = await readJsonBody(req);
      broadcastSse('room_synced', { roomId: activeRoomState?.roomId, gameId: activeRoomState?.gameId });
      return sendJson(res, 200, { ok: true, roomId: activeRoomState?.roomId || null });
    }
  }
  if (pathname === '/api/mcp/room/join' && req.method === 'POST') {
    if (!activeRoomState) return sendJson(res, 404, { ok: false, error: '当前没有活跃房间，请先在大厅创建房间' });
    const body = await readJsonBody(req);
    const slot = (activeRoomState.slots || []).find(
      (s) => s.controllerType === 'MCP_EXTERNAL' && (!s.mcpClientId || s.mcpClientId === body.clientId)
    );
    if (!slot) return sendJson(res, 409, { ok: false, error: '没有空闲的 MCP_EXTERNAL 槽位' });
    slot.mcpClientId = String(body.clientId || `mcp_${Date.now().toString(36)}`);
    slot.mcpAgentName = String(body.agentName || 'External MCP Agent');
    return sendJson(res, 200, {
      ok: true, roomId: activeRoomState.roomId, slotIndex: slot.slotIndex,
      character: slot.character, enableRelationships: activeRoomState.enableRelationships,
      preMatchBriefing: activeRoomState.preMatchBriefing,
    });
  }
  if (pathname === '/api/mcp/room/decision' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const dec = { ...body, receivedAt: Date.now() };
    mcpDecisionInbox.push(dec);
    if (mcpDecisionInbox.length > 60) mcpDecisionInbox.shift();
    broadcastSse('mcp_decision', dec); // 实时推送到运行中的游戏页！
    return sendJson(res, 200, { ok: true, queued: mcpDecisionInbox.length });
  }
  if (pathname === '/api/mcp/room/decisions' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, decisions: mcpDecisionInbox.splice(0, mcpDecisionInbox.length) });
  }

  // 6. 后端权威 Mind 状态、赛后语义记忆提炼与观测台汇总 (Phase 6 & 7)
  if (pathname === '/api/mind/state' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      enableRelationships: activeRoomState ? Boolean(activeRoomState.enableRelationships) : true,
      minds: db.minds,
      recentEvents: db.eventLog.slice(-30),
    });
  }
  if (pathname === '/api/mind/event' && req.method === 'POST') {
    const ev = await readJsonBody(req);
    const saved = applyVerifiedEvent(ev);
    return sendJson(res, 200, { ok: true, eventId: saved.eventId, eventCount: db.eventLog.length });
  }
  if (pathname === '/api/mind/distill' && req.method === 'POST') {
    const count = distillAllSemanticBeliefs();
    return sendJson(res, 200, { ok: true, distilledBeliefs: count, minds: db.minds });
  }
  if (pathname === '/api/mind/reset' && req.method === 'POST') {
    db.minds = {}; db.eventLog = []; saveDb();
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === '/api/inspector/summary' && req.method === 'GET') {
    const roomKey = activeRoomState?.roomId || 'default_room';
    return sendJson(res, 200, {
      ok: true,
      roomId: roomKey,
      enableRelationships: activeRoomState ? Boolean(activeRoomState.enableRelationships) : true,
      budget: { used: budgetByRoom.get(roomKey) || 0, limit: MAX_CALLS_PER_ROOM },
      circuits: Object.fromEntries(circuits.entries()),
      minds: db.minds,
      recentEvents: db.eventLog.slice(-35),
      sseConnectedClients: sseClients.size,
    });
  }

  // 7. 静态文件服务 + 自动注入桥接脚本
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
  console.log(`  🚀 Agent Arena 生产级开放平台 v4.0 (Phase 1-8 完整版) 已启动!`);
  console.log(`  🌐 平台大厅与观测台: http://127.0.0.1:${PORT}/platform-lobby.html`);
  console.log(`  📡 SSE 实时事件流  : http://127.0.0.1:${PORT}/api/stream/events`);
  console.log(`  🔌 MCP 网关端点    : http://127.0.0.1:${PORT}/api/mcp/tools`);
  console.log('===============================================================');
  console.log('');
});
