/**
 * Agent Arena Web Platform v2.2.7 — Isolated E2E Verification (Zero Pollution to Real .arena-data!)
 * Run: node scripts/verify-platform.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const PORT = 18899;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-e2e-'));
function assert(cond, msg) { if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`); }

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.arena-data', '.git'].includes(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out); else out.push(full);
  }
  return out;
}

console.log('🔍 [1/4] 校验桌面端隔离规则与示例 RPG 清理...');
for (const folder of ['apps', 'packages', 'games']) {
  for (const f of walkFiles(path.join(ROOT, folder))) {
    const txt = fs.readFileSync(f, 'utf-8');
    for (const bad of ['child_process', '__TAURI__', '/api/launcher']) {
      assert(!txt.includes(bad), `桌面端残留 "${bad}" 出现在 ${path.relative(ROOT, f)}`);
    }
  }
}
assert(!fs.existsSync(path.join(ROOT, 'games', 'cyber-tavern-rpg')), 'cyber-tavern-rpg 应已删除');
assert(fs.existsSync(path.join(ROOT, 'desktop-client-legacy', 'README.md')), '缺少 desktop-client-legacy 隔离说明');
console.log('  ✅ 桌面端代码已 100% 物理隔离，cyber-tavern-rpg 已彻底清除');

console.log('🔍 [2/4] 校验基础设施、全游戏脚本语法与浏览器沙箱适配...');
for (const rel of ['infra/schema.sql', 'infra/nginx.conf', 'infra/Dockerfile', 'docker-compose.yml', 'packages/web-sdk/personality-core.js', 'packages/web-sdk/asset-hotload.js', 'packages/web-sdk/arena-web-sdk.js', 'packages/web-sdk/legacy-game-adapter.js', 'scripts/import-legacy-games.mjs']) {
  assert(fs.existsSync(path.join(ROOT, rel)), `缺少关键文件: ${rel}`);
}
const allHtmlGames = walkFiles(path.join(ROOT, 'games')).filter((f) => f.endsWith('.html'));
assert(allHtmlGames.length >= 2, '内置游戏文件缺失');
for (const absHtml of allHtmlGames) {
  const htmlRel = path.relative(ROOT, absHtml);
  const html = fs.readFileSync(absHtml, 'utf-8');
  const rx = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m; while ((m = rx.exec(html)) !== null) new vm.Script(m[1], { filename: htmlRel });
}
const f2Html = fs.readFileSync(path.join(ROOT, 'games/fighter-2d/fighter-arcade-v4-physics-llm.html'), 'utf-8');
assert(f2Html.includes('renderCanvas2DFallback') && f2Html.includes('let usePixi'), '2D格斗缺少 PixiJS 自动降级 Canvas2D 保护');
console.log(`  ✅ 已校验 ${allHtmlGames.length} 款本地游戏 HTML 语法与沙箱降级保护`);

console.log('🚀 [3/4] 使用隔离临时库启动网关并验收全链路 API（绝不污染正式数据库）...');
const child = spawn(process.execPath, ['apps/gateway/server.mjs'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', ARENA_DATA_DIR: TMP_DATA },
  stdio: 'pipe',
});

try {
  let healthy = false;
  for (let i = 0; i < 25; i++) {
    try { const r = await fetch(`${BASE}/healthz`); if (r.ok) { healthy = true; break; } } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  assert(healthy, '网关 /healthz 启动超时');

  const gamesRes = await (await fetch(`${BASE}/api/games`)).json();
  const ids = (gamesRes.games || []).map((g) => g.gameId);
  for (const expectedId of ['drift-kart-3d', 'fighter-2d', 'ai-werewolf', 'wuxia-3d', 'legion-td-3d', 'zombie-shelter-3d']) {
    assert(ids.includes(expectedId), `官方游戏列表缺少: ${expectedId}`);
  }
  assert(!ids.includes('cyber-tavern-rpg') && !ids.includes('e2e-mini-duel'), '存在未清理的测试游戏');

  const gameResp = await fetch(`${BASE}/games/fighter-2d/fighter-arcade-v4-physics-llm.html`);
  const csp = String(gameResp.headers.get('content-security-policy') || '');
  assert(gameResp.ok && csp.includes("'unsafe-eval'"), '2D格斗沙箱 CSP 缺少 unsafe-eval（PixiJS v7 着色器必需）');

  const email = `test_${Date.now()}@arena.dev`;
  const regResp = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, username: '测试玩家', password: 'password123' }),
  });
  const reg = await regResp.json();
  assert(reg.ok && reg.user.credits === 500 && String(regResp.headers.get('set-cookie') || '').includes('HttpOnly'), '注册或 HttpOnly Cookie 失败');
  const authHdr = { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.token}` };

  const roomCreate = await (await fetch(`${BASE}/api/rooms/create`, {
    method: 'POST', headers: authHdr, body: JSON.stringify({ gameId: 'ai-werewolf', matchMode: 'ffa' }),
  })).json();
  assert(roomCreate.ok && roomCreate.room.slots.length === 9, 'AI杀9人建房失败');
  const uniqueNames = new Set(roomCreate.room.slots.map((s) => s.character?.codename));
  assert(uniqueNames.size === 9, `AI杀9人房出现重名角色: ${uniqueNames.size}/9`);

  const roomJoin = await (await fetch(`${BASE}/api/rooms/join`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inviteCode: roomCreate.room.inviteCode, playerId: 'p2_guest', playerName: '好友B' }),
  })).json();
  assert(roomJoin.ok && roomJoin.mode === 'PLAYER', '邀请码进房失败');

  const chList = await (await fetch(`${BASE}/api/characters`)).json();
  assert(chList.ok && chList.characters.length >= 9, '角色广场默认应有9位角色');
  const clampTest = await (await fetch(`${BASE}/api/characters/create`, {
    method: 'POST', headers: authHdr,
    body: JSON.stringify({ codename: '校验冷面', mbti: 'ISTP', axes: { aggression: 40, teamwork: 90, composure: -90, talkativeness: 95 } }),
  })).json();
  assert(clampTest.ok && clampTest.character.mbti === 'ISTP' && clampTest.character.axes.talkativeness <= -5 && clampTest.character.axes.composure >= 15, 'MBTI 与 4 轴冲突校验未生效');

  const testMid = `e2e_match_${Date.now()}`;
  await fetch(`${BASE}/api/reviews/dialogue`, { method: 'POST', headers: authHdr, body: JSON.stringify({ matchId: testMid, gameId: 'fighter-2d', seatIndex: 0, codename: '苏白', mbti: 'ENTP', source: 'LLM_MODEL', model: 'deepseek-flash', latencyMs: 880, say: '这记打康舒服！' }) });
  await fetch(`${BASE}/api/reviews/snapshot`, { method: 'POST', headers: authHdr, body: JSON.stringify({ matchId: testMid, gameId: 'fighter-2d', winner: '苏白', durationSec: 42, seats: [{ codename: '苏白', hitsLanded: 12 }] }) });
  await fetch(`${BASE}/api/reviews/dialogue`, { method: 'POST', headers: authHdr, body: JSON.stringify({ matchId: testMid, gameId: 'fighter-2d', seatIndex: 1, codename: '陆沉', mbti: 'INTJ', source: 'LLM_MODEL', model: 'deepseek-flash', relativeSec: 12.4, latencyMs: 920, say: '稳住。' }) });
  await fetch(`${BASE}/api/reviews/snapshot`, { method: 'POST', headers: authHdr, body: JSON.stringify({ matchId: 'e2e_ghost_01', gameId: 'drift-kart-3d', durationSec: 0.4, seats: [{ codename: '苏白' }] }) });
  const exp = await (await fetch(`${BASE}/api/reviews/export?matchId=${testMid}`)).json();
  assert(exp.ok && exp.dialogueLog.length === 2 && exp.dialogueLog[1].relativeSec === 12.4 && exp.blindTest.transcript.length === 2, '可视化复盘导出或 relativeSec 校验失败');
  const expAll = await (await fetch(`${BASE}/api/reviews/export-all`)).json();
  assert(expAll.ok && expAll.currentVersionOnly === true && expAll.validOnly === true && expAll.matches.some((m) => m.meta.matchId === testMid) && !expAll.matches.some((m) => m.meta.matchId === 'e2e_ghost_01'), '本版本有效对局过滤失败');

  const badUgc = await fetch(`${BASE}/api/ugc/validate`, {
    method: 'POST', headers: authHdr,
    body: JSON.stringify({ manifest: { gameId: 'evil-game', displayName: '恶意包' }, files: [{ path: '../evil.exe', content: 'MZ' }] }),
  });
  assert(badUgc.status === 400, 'UGC 安检未拦截路径穿越与 .exe');

  console.log('🎉 [4/4] 6 款游戏沙箱 + PixiJS CSP + 9人无重名建房 + 零污染隔离 E2E 验收 100% 通过！');
} finally {
  child.kill();
  try { fs.rmSync(TMP_DATA, { recursive: true, force: true }); } catch {}
}
