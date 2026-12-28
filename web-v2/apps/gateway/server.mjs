/**
 * Agent Arena Web Platform — Modular Cloud-Ready Gateway v2.0
 * Pure Web Platform (Desktop Client & native process spawning completely isolated in desktop-client-legacy/)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG, PROJECT_ROOT, UGC_DIR } from './lib/config.mjs';
import { initStorage, getStore, saveTable, getStorageInfo } from './lib/storage.mjs';
import { normalizeCharacterInput } from './lib/personality.mjs';
import {
  registerUser, loginUser, issueJwt, getRequestUser, sanitizeUser,
  setAuthCookieHeader, clearAuthCookieHeader, saveUserModelPreset,
} from './lib/auth.mjs';
import {
  createRoom, getRoomByIdOrCode, listPublicRooms, joinRoom,
  updateRoomSlots, markPlayerDisconnected, sweepRooms, getActiveRoomCount,
} from './lib/rooms.mjs';
import {
  executeAiDecision, executeRawLlmProxy, resetAiSession, buildExperienceForCharacter,
  recordDecisionLog, sanitizePlayerText, latencySamples,
} from './lib/ai-gateway.mjs';
import { validateUgcBundle, publishUgcGame } from './lib/ugc-scanner.mjs';
import {
  recordCombatEvent, saveReviewSnapshot, listRecentReviews, buildMatchReviewExport, buildAllReviewsExport,
} from './lib/review-engine.mjs';

initStorage();
const SERVER_START_MS = Date.now();
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const wsClients = new Set(); // { socket, roomId, playerId }

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};

function sendJson(res, status, obj, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': CONFIG.CORS_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    ...extraHeaders,
  });
  res.end(JSON.stringify(obj));
}

async function readBody(req, maxBytes = CONFIG.MAX_BODY_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > maxBytes) {
      const e = new Error('PAYLOAD_TOO_LARGE');
      e.statusCode = 413;
      throw e;
    }
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw ? JSON.parse(raw) : {};
}

function encodeWsText(str) {
  const pay = Buffer.from(str, 'utf-8');
  const len = pay.length;
  let hdr;
  if (len < 126) hdr = Buffer.from([0x81, len]);
  else if (len < 65536) { hdr = Buffer.alloc(4); hdr[0] = 0x81; hdr[1] = 126; hdr.writeUInt16BE(len, 2); }
  else { hdr = Buffer.alloc(10); hdr[0] = 0x81; hdr[1] = 127; hdr.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([hdr, pay]);
}

function decodeWsFrames(buf) {
  const frames = [];
  let off = 0;
  while (off + 2 <= buf.length) {
    const opcode = buf[off] & 0x0f;
    const masked = (buf[off + 1] & 0x80) !== 0;
    let len = buf[off + 1] & 0x7f;
    let hdr = 2;
    if (len === 126) { if (off + 4 > buf.length) break; len = buf.readUInt16BE(off + 2); hdr = 4; }
    else if (len === 127) { if (off + 10 > buf.length) break; len = Number(buf.readBigUInt64BE(off + 2)); hdr = 10; }
    const mLen = masked ? 4 : 0;
    if (off + hdr + mLen + len > buf.length) break;
    const out = Buffer.alloc(len);
    const ds = off + hdr + mLen;
    if (masked) {
      const mask = buf.subarray(off + hdr, off + hdr + 4);
      for (let i = 0; i < len; i++) out[i] = buf[ds + i] ^ mask[i % 4];
    } else {
      buf.copy(out, 0, ds, ds + len);
    }
    frames.push({ opcode, text: out.toString('utf-8') });
    off = ds + len;
  }
  return { frames, rest: buf.subarray(off) };
}

function broadcastRoom(roomId, type, payload) {
  const frame = encodeWsText(JSON.stringify({ type, roomId, payload, ts: Date.now() }));
  for (const c of wsClients) {
    if (!roomId || c.roomId === roomId) {
      try { c.socket.write(frame); } catch { wsClients.delete(c); }
    }
  }
}

function serveStaticFile(res, absPath, { isGameSandbox = false } = {}) {
  if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(absPath).toLowerCase();
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
  if (isGameSandbox) {
    // Sandbox CSP: allow PixiJS v7 WebGL shaders ('unsafe-eval') and Three.js/Pixi CDNs while blocking exfiltration
    headers['Content-Security-Policy'] = "default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:;";
    headers['X-Content-Type-Options'] = 'nosniff';
  }
  if (isGameSandbox && ext === '.html') {
    let html = fs.readFileSync(absPath, 'utf-8');
    html = html.replace(/<script[^>]*src=["']\/?platform-(?:voice-engine|m5-client|session-bridge)\.js["'][^>]*><\/script>/gi, '');
    const injects = [];
    if (!html.includes('/sdk/personality-core.js')) injects.push('<script src="/sdk/personality-core.js"></script>');
    if (!html.includes('/sdk/asset-hotload.js')) injects.push('<script src="/sdk/asset-hotload.js"></script>');
    if (!html.includes('/sdk/arena-web-sdk.js')) injects.push('<script src="/sdk/arena-web-sdk.js"></script>');
    if (!html.includes('/sdk/legacy-game-adapter.js')) injects.push('<script src="/sdk/legacy-game-adapter.js"></script>');
    if (injects.length) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${injects.join('\n')}`);
    }
    res.writeHead(200, headers);
    res.end(html);
    return;
  }
  res.writeHead(200, headers);
  fs.createReadStream(absPath).pipe(res);
}

// Background room GC & reconnect grace sweep
const sweepTimer = setInterval(sweepRooms, 15_000);
sweepTimer.unref?.();

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': CONFIG.CORS_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  const urlObj = new URL(req.url || '/', `http://127.0.0.1:${CONFIG.PORT}`);
  const p = urlObj.pathname;
  const user = getRequestUser(req);

  try {
    // -------------------- Health & Metrics --------------------
    if ((p === '/healthz' || p === '/readyz') && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        version: CONFIG.VERSION,
        storage: getStorageInfo(),
        activeRooms: getActiveRoomCount(),
        wsClients: wsClients.size,
        sandboxOrigin: CONFIG.SANDBOX_ORIGIN || null,
        uptimeSec: Math.floor((Date.now() - SERVER_START_MS) / 1000),
      });
    }
    if (p === '/metrics' && req.method === 'GET') {
      const store = getStore();
      const sortedLat = [...latencySamples].sort((a, b) => a - b);
      const p95 = sortedLat.length ? sortedLat[Math.floor(sortedLat.length * 0.95)] : 0;
      const body = [
        `arena_web_active_rooms ${getActiveRoomCount()}`,
        `arena_web_ws_clients ${wsClients.size}`,
        `arena_web_games_total ${store.games.length}`,
        `arena_web_users_total ${store.users.length}`,
        `arena_web_decisions_total ${store.decisionLogs.length}`,
        `arena_web_ai_p95_latency_ms ${p95}`,
        '',
      ].join('\n');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(body);
      return;
    }

    // -------------------- Stage 2: Auth & Model Vault --------------------
    if (p === '/api/auth/register' && req.method === 'POST') {
      const b = await readBody(req);
      const created = registerUser(b);
      const token = issueJwt(created);
      return sendJson(res, 200, { ok: true, token, user: sanitizeUser(created) }, { 'Set-Cookie': setAuthCookieHeader(token) });
    }
    if (p === '/api/auth/login' && req.method === 'POST') {
      const b = await readBody(req);
      const found = loginUser(b);
      const token = issueJwt(found);
      return sendJson(res, 200, { ok: true, token, user: sanitizeUser(found) }, { 'Set-Cookie': setAuthCookieHeader(token) });
    }
    if (p === '/api/auth/logout' && req.method === 'POST') {
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearAuthCookieHeader() });
    }
    if (p === '/api/auth/me' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        authenticated: Boolean(user),
        user: sanitizeUser(user),
        platformHasManagedFast: Boolean(CONFIG.PLATFORM_FAST_MODEL.baseUrl && CONFIG.PLATFORM_FAST_MODEL.apiKey),
        sandboxOrigin: CONFIG.SANDBOX_ORIGIN || '',
      });
    }
    if (p === '/api/vault/models') {
      if (!user) return sendJson(res, 401, { ok: false, error: '请先登录账号再保存云端模型预设（未登录可在浏览器使用单次会话 BYOK）' });
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, presets: sanitizeUser(user).modelPresets, dualDefaults: user.dualDefaults });
      if (req.method === 'POST') {
        const b = await readBody(req);
        const preset = saveUserModelPreset(user, b);
        return sendJson(res, 200, { ok: true, preset, dualDefaults: user.dualDefaults });
      }
      if (req.method === 'DELETE') {
        const id = urlObj.searchParams.get('id');
        user.modelPresets = (user.modelPresets || []).filter((x) => x.id !== id);
        saveTable('users');
        return sendJson(res, 200, { ok: true });
      }
    }
    if (p === '/api/vault/defaults' && req.method === 'POST') {
      if (!user) return sendJson(res, 401, { ok: false, error: '请先登录' });
      const b = await readBody(req);
      user.dualDefaults = {
        fastPresetId: String(b.fastPresetId || ''),
        slowPresetId: String(b.slowPresetId || ''),
      };
      saveTable('users');
      return sendJson(res, 200, { ok: true, dualDefaults: user.dualDefaults });
    }
    if (p === '/api/vault/test-model' && req.method === 'POST') {
      const b = await readBody(req);
      if (!b.baseUrl || !b.model) return sendJson(res, 400, { ok: false, error: '缺少 baseUrl 或 model' });
      const t0 = Date.now();
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 8000);
      try {
        const r = await fetch(`${String(b.baseUrl).replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${b.apiKey || 'local-edge-key'}` },
          body: JSON.stringify({ model: b.model, max_tokens: 16, messages: [{ role: 'user', content: '只回复OK' }] }),
          signal: ctrl.signal,
        });
        clearTimeout(tm);
        if (!r.ok) return sendJson(res, r.status, { ok: false, error: `HTTP_${r.status}`, latencyMs: Date.now() - t0 });
        const d = await r.json();
        return sendJson(res, 200, { ok: true, latencyMs: Date.now() - t0, reply: d.choices?.[0]?.message?.content || 'OK' });
      } catch (err) {
        clearTimeout(tm);
        return sendJson(res, 502, { ok: false, error: String(err?.message || err) });
      }
    }

    // -------------------- Stage 3 & 4: TapTap Game Hall & UGC Creator Studio --------------------
    if (p === '/api/games' && req.method === 'GET') {
      const cat = urlObj.searchParams.get('category') || '';
      const activeRooms = listPublicRooms();
      const games = getStore().games
        .filter((g) => !cat || cat === 'ALL' || g.category === cat)
        .map((g) => {
          let ready = true;
          if (g.entryUrl?.startsWith('/games/')) {
            const rel = g.entryUrl.slice('/games/'.length);
            ready = fs.existsSync(path.resolve(PROJECT_ROOT, 'games', rel));
          } else if (g.entryUrl?.startsWith('/ugc-games/')) {
            const rel = g.entryUrl.slice('/ugc-games/'.length);
            ready = fs.existsSync(path.resolve(UGC_DIR, rel));
          }
          return { ...g, ready, onlineRooms: activeRooms.filter((r) => r.gameId === g.gameId).length };
        });
      return sendJson(res, 200, { ok: true, games });
    }
    if (p === '/api/games/import-official' && req.method === 'POST') {
      const b = await readBody(req, 6 * 1024 * 1024);
      const gid = String(b.gameId || '').trim();
      const html = String(b.htmlContent || '');
      const official = getStore().games.find((g) => g.gameId === gid && g.isOfficial && g.entryUrl?.startsWith('/games/'));
      if (!official) return sendJson(res, 404, { ok: false, error: `未知的官方游戏 ID: ${gid}` });
      if (!html.trim() || !/<html|<body|<script/i.test(html)) {
        return sendJson(res, 400, { ok: false, error: '上传内容不是有效的 HTML 游戏文件' });
      }
      const rel = official.entryUrl.slice('/games/'.length);
      const gamesBase = path.resolve(PROJECT_ROOT, 'games');
      const absTarget = path.resolve(gamesBase, rel);
      if (!absTarget.startsWith(gamesBase + path.sep)) return sendJson(res, 400, { ok: false, error: '非法目标路径' });
      let patched = html.replace(/<script[^>]*src=["']\/?platform-(?:voice-engine|m5-client|session-bridge)\.js["'][^>]*><\/script>/gi, '');
      const inj = [];
      if (!patched.includes('/sdk/personality-core.js')) inj.push('<script src="/sdk/personality-core.js"></script>');
      if (!patched.includes('/sdk/arena-web-sdk.js')) inj.push('<script src="/sdk/arena-web-sdk.js"></script>');
      if (!patched.includes('/sdk/legacy-game-adapter.js')) inj.push('<script src="/sdk/legacy-game-adapter.js"></script>');
      if (inj.length) patched = patched.replace(/<head[^>]*>/i, (m) => `${m}\n${inj.join('\n')}`);
      fs.mkdirSync(path.dirname(absTarget), { recursive: true });
      fs.writeFileSync(absTarget, patched, 'utf-8');
      return sendJson(res, 200, { ok: true, gameId: gid, displayName: official.displayName, entryUrl: official.entryUrl, sizeBytes: Buffer.byteLength(patched, 'utf-8') });
    }
    if (p === '/api/ugc/validate' && req.method === 'POST') {
      const b = await readBody(req, 9 * 1024 * 1024);
      const resVal = validateUgcBundle(b);
      return sendJson(res, resVal.ok ? 200 : 400, {
        ok: resVal.ok, errors: resVal.errors, gameId: resVal.gameId,
        fileCount: resVal.sanitizedFiles?.length || 0, totalBytes: resVal.totalBytes || 0,
      });
    }
    if (p === '/api/ugc/publish' && req.method === 'POST') {
      const b = await readBody(req, 9 * 1024 * 1024);
      const resPub = publishUgcGame({
        manifest: b.manifest,
        files: b.files,
        authorUserId: user?.id || 'community_guest',
        authorName: user?.username || b.authorName || '社区创作者',
      });
      return sendJson(res, resPub.ok ? 200 : 400, resPub);
    }
    if (p.startsWith('/api/ugc/games/') && req.method === 'DELETE') {
      const gid = decodeURIComponent(p.slice('/api/ugc/games/'.length)).trim();
      const store = getStore();
      const target = store.games.find((g) => g.gameId === gid);
      if (!target) return sendJson(res, 404, { ok: false, error: '游戏不存在' });
      if (target.isOfficial) return sendJson(res, 403, { ok: false, error: '官方内置游戏不可删除' });
      store.games = store.games.filter((g) => g.gameId !== gid);
      saveTable('games');
      const dir = path.resolve(UGC_DIR, gid);
      if (dir.startsWith(UGC_DIR + path.sep) && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
      return sendJson(res, 200, { ok: true, deletedGameId: gid });
    }
    if (p === '/api/stream/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
      const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25_000);
      req.on('close', () => clearInterval(hb));
      return;
    }

    // -------------------- Stage 2: Online Rooms & Invite Links --------------------
    if (p === '/api/rooms' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, rooms: listPublicRooms(urlObj.searchParams.get('gameId') || '') });
    }
    if (p === '/api/rooms/create' && req.method === 'POST') {
      const b = await readBody(req);
      const room = createRoom({
        gameId: b.gameId || 'drift-kart-3d',
        ownerId: user?.id || b.playerId || `guest_${crypto.randomBytes(3).toString('hex')}`,
        ownerName: user?.username || b.playerName || '玩家',
        matchMode: b.matchMode || 'ffa',
        enableRelationships: b.enableRelationships !== false,
        maxSlots: b.maxSlots,
        dualModelDefaults: b.dualModelDefaults || null,
        slots: b.slots || null,
      });
      return sendJson(res, 200, { ok: true, room, inviteUrl: `/r/${room.inviteCode}` });
    }
    if (p === '/api/rooms/join' && req.method === 'POST') {
      const b = await readBody(req);
      const resJoin = joinRoom(b.inviteCode || b.roomId, {
        playerId: user?.id || b.playerId || `guest_${crypto.randomBytes(3).toString('hex')}`,
        playerName: user?.username || b.playerName || '访客玩家',
        asSpectator: Boolean(b.asSpectator),
      });
      broadcastRoom(resJoin.room.roomId, 'room_updated', resJoin.room);
      return sendJson(res, 200, { ok: true, ...resJoin });
    }
    if (p.startsWith('/api/rooms/') && p.endsWith('/update') && req.method === 'POST') {
      const rid = p.slice('/api/rooms/'.length, -'/update'.length);
      const b = await readBody(req);
      const room = updateRoomSlots(rid, b);
      broadcastRoom(room.roomId, 'room_updated', room);
      return sendJson(res, 200, { ok: true, room });
    }
    if (p.startsWith('/api/rooms/') && req.method === 'GET') {
      const rid = p.slice('/api/rooms/'.length);
      const room = getRoomByIdOrCode(rid);
      if (!room) return sendJson(res, 404, { ok: false, error: '房间不存在' });
      return sendJson(res, 200, { ok: true, room });
    }

    // -------------------- Stage 3: Character Plaza --------------------
    if (p === '/api/characters' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, characters: getStore().characters });
    }
    if (p === '/api/characters/experience' && req.method === 'GET') {
      const cname = urlObj.searchParams.get('codename') || '';
      const relOn = urlObj.searchParams.get('enableRelationships') !== 'false';
      const rosterRaw = urlObj.searchParams.get('roster') || '';
      const rosterList = rosterRaw ? rosterRaw.split(',').map((x) => x.trim()).filter(Boolean) : null;
      return sendJson(res, 200, { ok: true, codename: cname, ...buildExperienceForCharacter(cname, relOn, rosterList) });
    }
    if (p === '/api/characters/create' && req.method === 'POST') {
      const b = await readBody(req);
      const store = getStore();
      const norm = normalizeCharacterInput(b, user?.id || 'guest');
      const ch = {
        id: `c_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        ...norm,
        clonesCount: 0,
        likesCount: 0,
        eloRating: 1200,
        createdAt: new Date().toISOString(),
      };
      store.characters.unshift(ch);
      saveTable('characters');
      return sendJson(res, 200, { ok: true, character: ch });
    }
    if (p.startsWith('/api/characters/') && p.endsWith('/like') && req.method === 'POST') {
      const cid = p.slice('/api/characters/'.length, -'/like'.length);
      const ch = getStore().characters.find((x) => x.id === cid);
      if (!ch) return sendJson(res, 404, { ok: false, error: '角色不存在' });
      ch.likesCount = (ch.likesCount || 0) + 1;
      saveTable('characters');
      return sendJson(res, 200, { ok: true, likesCount: ch.likesCount });
    }
    if (p.startsWith('/api/characters/') && p.endsWith('/clone') && req.method === 'POST') {
      const cid = p.slice('/api/characters/'.length, -'/clone'.length);
      const orig = getStore().characters.find((x) => x.id === cid);
      if (!orig) return sendJson(res, 404, { ok: false, error: '角色不存在' });
      orig.clonesCount = (orig.clonesCount || 0) + 1;
      const cloned = { ...orig, id: `c_${Date.now().toString(36)}`, codename: `${orig.codename}·改`, ownerUserId: user?.id || 'guest', clonesCount: 0, likesCount: 0 };
      getStore().characters.unshift(cloned);
      saveTable('characters');
      return sendJson(res, 200, { ok: true, character: cloned, origClonesCount: orig.clonesCount });
    }
    if (p.startsWith('/api/characters/') && req.method === 'DELETE') {
      const cid = p.slice('/api/characters/'.length);
      const store = getStore();
      const target = store.characters.find((x) => x.id === cid);
      if (!target) return sendJson(res, 404, { ok: false, error: '角色不存在' });
      if (target.ownerUserId === 'official') return sendJson(res, 403, { ok: false, error: '官方默认角色不可删除' });
      store.characters = store.characters.filter((x) => x.id !== cid);
      saveTable('characters');
      return sendJson(res, 200, { ok: true, deletedId: cid });
    }

    // -------------------- Stage 2: AI Gateway (with legacy /api/m5/* aliases) --------------------
    if ((p === '/api/ai/llm-proxy' || p === '/api/llm-proxy') && req.method === 'POST') {
      const b = await readBody(req);
      return sendJson(res, 200, await executeRawLlmProxy(b, user));
    }
    if ((p === '/api/ai/decide' || p === '/api/m5/decide') && req.method === 'POST') {
      const b = await readBody(req);
      const result = await executeAiDecision(b, user);
      return sendJson(res, 200, result);
    }
    if (p === '/api/mind/clean' && req.method === 'POST') {
      const b = await readBody(req);
      const store = getStore();
      let decayed = 0;
      if (b.mode === 'full_reset') {
        decayed = Object.keys(store.relationships || {}).length;
        store.relationships = {};
      } else {
        for (const rel of Object.values(store.relationships || {})) {
          if ((rel.resentment || 0) > 15) { rel.resentment = Math.round(rel.resentment * 0.25); decayed++; }
          if ((rel.trust || 0) < -15) { rel.trust = Math.round(rel.trust * 0.25); }
        }
      }
      saveTable('relationships');
      return sendJson(res, 200, { ok: true, decayedRels: decayed });
    }
    if ((p === '/api/ai/session/reset' || p === '/api/m5/session/reset') && req.method === 'POST') {
      const b = await readBody(req);
      return sendJson(res, 200, { ok: true, cleared: resetAiSession(b.roomId || '', b.gameId || '') });
    }

    // -------------------- Stage 3: Reviews, Visual Replay & Blind Test --------------------
    if (p === '/api/reviews' && req.method === 'GET') {
      const currentVersionOnly = urlObj.searchParams.get('includeAllVersions') !== '1';
      const validOnly = urlObj.searchParams.get('includeIncomplete') !== '1';
      const gameId = urlObj.searchParams.get('gameId') || '';
      return sendJson(res, 200, { ok: true, platformVersion: CONFIG.VERSION, reviews: listRecentReviews({ currentVersionOnly, validOnly, gameId }) });
    }
    if ((p === '/api/reviews/dialogue' || p === '/api/m5/dialogue') && req.method === 'POST') {
      const b = await readBody(req);
      return sendJson(res, 200, { ok: true, id: recordDecisionLog(b).id });
    }
    if ((p === '/api/reviews/event' || p === '/api/m5/race-event' || p === '/api/mind/event' || p === '/api/m5/telemetry') && req.method === 'POST') {
      const b = await readBody(req);
      return sendJson(res, 200, { ok: true, id: recordCombatEvent(b).id });
    }
    if ((p === '/api/reviews/snapshot' || p === '/api/m5/review-snapshot') && req.method === 'POST') {
      const b = await readBody(req);
      const saved = saveReviewSnapshot(b);
      return sendJson(res, 200, { ok: true, matchId: saved.matchId, replayUrl: `/replay/${saved.matchId}` });
    }
    if ((p === '/api/reviews/export' || p === '/api/m5/review-export') && req.method === 'GET') {
      return sendJson(res, 200, buildMatchReviewExport(urlObj.searchParams.get('matchId') || ''));
    }
    if (p === '/api/reviews/export-all' && req.method === 'GET') {
      const currentVersionOnly = urlObj.searchParams.get('includeAllVersions') !== '1';
      const validOnly = urlObj.searchParams.get('includeIncomplete') !== '1';
      return sendJson(res, 200, buildAllReviewsExport(
        urlObj.searchParams.get('gameId') || '',
        Number(urlObj.searchParams.get('limit') || 30),
        { currentVersionOnly, validOnly }
      ));
    }
    if (p === '/api/blind-eval') {
      const store = getStore();
      if (req.method === 'GET') {
        const list = store.blindEvals || [];
        const llmVotes = list.filter((v) => v.actualSource === 'LLM_MODEL');
        const fooled = llmVotes.filter((v) => v.guessedSource === 'HUMAN').length;
        return sendJson(res, 200, {
          ok: true,
          total: list.length,
          llmMistakenAsHumanRate: llmVotes.length ? Number((fooled / llmVotes.length).toFixed(3)) : 0,
        });
      }
      if (req.method === 'POST') {
        const b = await readBody(req);
        store.blindEvals.push({
          id: `be_${Date.now().toString(36)}`,
          matchId: String(b.matchId || ''),
          speakerAlias: String(b.speakerAlias || 'Speaker_A'),
          actualSource: String(b.actualSource || 'LLM_MODEL'),
          guessedSource: String(b.guessedSource || 'HUMAN'),
          humanScore: Math.max(1, Math.min(5, Number(b.humanScore || 4))),
          createdAt: new Date().toISOString(),
        });
        saveTable('blindEvals');
        return sendJson(res, 200, { ok: true, total: store.blindEvals.length });
      }
    }

    // -------------------- Static Hosting: SDK, Official Games, UGC Games, TapTap Portal SPA --------------------
    if (p.startsWith('/sdk/')) {
      const rel = p.slice('/sdk/'.length).replace(/^\/+/, '');
      const abs = path.resolve(PROJECT_ROOT, 'packages', 'web-sdk', rel);
      if (abs.startsWith(path.resolve(PROJECT_ROOT, 'packages', 'web-sdk') + path.sep)) {
        return serveStaticFile(res, abs);
      }
    }
    if (p.startsWith('/games/')) {
      const rel = p.slice('/games/'.length).replace(/^\/+/, '');
      const base = path.resolve(PROJECT_ROOT, 'games');
      const abs = path.resolve(base, rel);
      if (abs.startsWith(base + path.sep)) {
        return serveStaticFile(res, abs, { isGameSandbox: true });
      }
    }
    if (p.startsWith('/ugc-games/')) {
      const rel = p.slice('/ugc-games/'.length).replace(/^\/+/, '');
      const abs = path.resolve(UGC_DIR, rel);
      if (abs.startsWith(UGC_DIR + path.sep)) {
        return serveStaticFile(res, abs, { isGameSandbox: true });
      }
    }

    // Portal assets & SPA routes (/, /r/:code, /replay/:matchId)
    const portalRoot = path.resolve(PROJECT_ROOT, 'apps', 'portal');
    const cleanPortalRel = (p === '/' || p.startsWith('/r/') || p.startsWith('/replay/')) ? 'index.html' : p.replace(/^\/+/, '');
    const portalAbs = path.resolve(portalRoot, cleanPortalRel);
    if (portalAbs.startsWith(portalRoot) && fs.existsSync(portalAbs) && !fs.statSync(portalAbs).isDirectory()) {
      return serveStaticFile(res, portalAbs);
    }
    return serveStaticFile(res, path.join(portalRoot, 'index.html'));
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { ok: false, error: String(err?.message || err) });
  }
});

// RFC 6455 WebSocket for live room state, invite chat, and disconnect/reconnect grace handling
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || !(req.url || '').startsWith('/ws')) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(String(key).trim() + WS_GUID).digest('base64');
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));

  const client = { socket, roomId: '', playerId: '' };
  wsClients.add(client);
  let buf = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const { frames, rest } = decodeWsFrames(buf);
    buf = rest;
    for (const f of frames) {
      if (f.opcode === 8) { socket.end(); return; }
      if (f.opcode === 9) { socket.write(Buffer.from([0x8a, 0x00])); continue; }
      if (f.opcode === 1) {
        try {
          const msg = JSON.parse(f.text);
          if (msg.type === 'subscribe' && msg.roomId) {
            client.roomId = String(msg.roomId);
            client.playerId = String(msg.playerId || '');
          } else if (msg.type === 'room_chat' && client.roomId) {
            const safeTxt = sanitizePlayerText(msg.text || '');
            if (safeTxt) {
              const room = getRoomByIdOrCode(client.roomId);
              const entry = { sender: String(msg.sender || '玩家').slice(0, 24), text: safeTxt, ts: Date.now() };
              if (room) { room.chatHistory.push(entry); if (room.chatHistory.length > 50) room.chatHistory.shift(); }
              broadcastRoom(client.roomId, 'room_chat', entry);
            }
          } else if (msg.type === 'ping') {
            socket.write(encodeWsText(JSON.stringify({ type: 'pong', ts: Date.now() })));
          }
        } catch {}
      }
    }
  });
  socket.on('close', () => {
    wsClients.delete(client);
    if (client.roomId && client.playerId) {
      const updated = markPlayerDisconnected(client.roomId, client.playerId);
      if (updated) broadcastRoom(client.roomId, 'room_updated', updated);
    }
  });
  socket.on('error', () => wsClients.delete(client));
});

server.listen(CONFIG.PORT, CONFIG.HOST, () => {
  console.log('');
  console.log('===================================================================');
  console.log(`  🌐 Agent Arena Web Platform v${CONFIG.VERSION} (TapTap式浏览器AI游戏平台)`);
  console.log(`  🚀 门户地址 : http://127.0.0.1:${CONFIG.PORT}/`);
  console.log(`  💾 存储引擎 : ${getStorageInfo().driver}`);
  console.log(`  🛡 沙箱隔离 : iframe sandbox + @arena/web-sdk (postMessage)`);
  console.log(`  📊 健康探针 : http://127.0.0.1:${CONFIG.PORT}/healthz`);
  console.log('===================================================================');
  console.log('');
});
