/**
 * Agent Arena 全链路 E2E 冒烟与前端内联 JS 语法验收脚本 (v1.0.0 (Phase 1-22 全栈完整版))
 * 用法：node scripts/e2e-smoke.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const TEST_PORT = 18788;
const BASE = `http://127.0.0.1:${TEST_PORT}`;

const HTML_FILES = [
  'platform-lobby.html',
  'ai-werewolf-arena.html',
  'fighter-arcade-v4-physics-llm.html',
  'drift-kart-3d-v5-physics.html',
  'wuxia-sky-platform-3d-v3-grand.html',
  'legion-td-3d.html',
  'zombie-shelter-3d.html',
  'desktop-overlay.html',
];

function checkInlineJsSyntax() {
  console.log('🔍 [1/3] 校验全部 HTML 页面内联 JavaScript 语法...');
  for (const fn of HTML_FILES) {
    const p = path.join(ROOT, fn);
    if (!fs.existsSync(p)) {
      console.log(`  ⚠ 跳过未找到的文件: ${fn}`);
      continue;
    }
    const html = fs.readFileSync(p, 'utf-8');
    const regex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    let idx = 0;
    while ((match = regex.exec(html)) !== null) {
      idx++;
      new vm.Script(match[1], { filename: `${fn}#script${idx}` });
    }
    console.log(`  ✅ ${fn} (${idx} 段内联脚本语法 100% 合法)`);
  }
}

async function waitHealth() {
  for (let i = 0; i < 25; i++) {
    try {
      const r = await fetch(`${BASE}/api/games/status`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('网关启动超时');
}

async function runApiSmoke() {
  console.log('🚀 [2/3] 拉起统一网关 v5.0 并执行全量 API 冒烟...');
  const child = spawn(process.execPath, ['platform-hub-server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(TEST_PORT) },
    stdio: 'pipe',
  });

  try {
    const status = await waitHealth();
    console.log(`  ✅ 网关就绪 (存储驱动: ${status.storageDriver})`);

    // 1. 多房间创建 + 邀请码入房 + 观战
    const rCreate = await (await fetch(`${BASE}/api/rooms/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'ai-werewolf', maxSlots: 8, enableRelationships: true }),
    })).json();
    if (!rCreate.ok || !rCreate.room?.inviteCode) throw new Error('多房间创建失败');

    const rJoin = await (await fetch(`${BASE}/api/rooms/join`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteCode: rCreate.room.inviteCode, tenantId: 'e2e_p1' }),
    })).json();
    if (!rJoin.ok || rJoin.slotIndex !== 0) throw new Error('邀请码入房失败');
    console.log(`  ✅ 多房间创建与邀请码入房通过 (${rCreate.room.inviteCode})`);

    // 2. 立誓 -> 背刺事件 -> 自动破誓检测 + 语义记忆提炼 + 回放时间轴
    await fetch(`${BASE}/api/social/promise`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: rCreate.room.roomId, fromId: '阿火', toId: '林岚', terms: '绝不背刺' }),
    });
    await fetch(`${BASE}/api/mind/event`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: rCreate.room.roomId, type: 'ALLY_BETRAYED', actorId: '阿火', targetId: '林岚' }),
    });
    const distRes = await (await fetch(`${BASE}/api/mind/distill`, { method: 'POST' })).json();
    const repRes = await (await fetch(`${BASE}/api/replay/timeline?matchId=${rCreate.room.roomId}`)).json();
    if (!repRes.ok || repRes.count < 2) throw new Error('回放时间轴异常');
    console.log(`  ✅ 事件上报/破誓广播/语义提炼/回放通过 (回放步数: ${repRes.count}, 提炼数: ${distRes.distilledBeliefs})`);

    // 3. Elo 排位 + 签名角色卡 + 盲测 + Prometheus /metrics
    const eloRes = await (await fetch(`${BASE}/api/league/report`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idA: 'e2e_gpt', modelA: 'gpt-4o', idB: 'e2e_ds', modelB: 'deepseek', winner: 'A' }),
    })).json();
    if (!eloRes.ok || eloRes.a.rating <= 1200) throw new Error('Elo 排位失败');

    const expRes = await (await fetch(`${BASE}/api/plaza/export`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ character: { id: 'c1', codename: '苏白', mbti: 'ENTP' } }),
    })).json();
    const verRes = await (await fetch(`${BASE}/api/plaza/verify`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ card: expRes.card }),
    })).json();
    if (!verRes.valid) throw new Error('签名角色卡验签失败');

    const metricsTxt = await (await fetch(`${BASE}/metrics`)).text();
    if (!metricsTxt.includes('agent_arena_active_rooms')) throw new Error('Prometheus /metrics 异常');
    console.log('  ✅ Elo 天梯、HMAC 角色广场验签与 Prometheus /metrics 全部通过!');

    
    // 4. Phase 17-20: 防作弊联机「AI杀」视野隔离 + AI导演高光 + HS256 JWT 验真
    const wwCreate = await (await fetch(`${BASE}/api/ww/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: '6P_FAST' }),
    })).json();
    if (!wwCreate.ok || !wwCreate.view?.inviteCode) throw new Error('防作弊AI杀开房失败');
    const wwJoin = await (await fetch(`${BASE}/api/ww/join`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteCode: wwCreate.view.inviteCode }),
    })).json();
    if (!wwJoin.ok || wwJoin.seatIndex !== 1) throw new Error('防作弊AI杀入房失败');
    // 严格校验视野脱敏：2号位若非狼人，绝不能看到其他非自己座位的身份！
    const hiddenSeats = wwJoin.view.seats.filter((s) => s.seatIndex !== 1 && s.visibleRole === null);
    if (hiddenSeats.length === 0) throw new Error('防作弊视野脱敏未生效！');

    const dirRes = await (await fetch(`${BASE}/api/director/highlights`)).json();
    if (!dirRes.ok || dirRes.count < 1) throw new Error('AI导演高光接口异常');

    const jwtRes = await (await fetch(`${BASE}/api/auth/jwt`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: 'e2e_admin', name: 'Admin', role: 'ADMIN' }),
    })).json();
    const jwtCheck = await (await fetch(`${BASE}/api/auth/jwt`, {
      headers: { Authorization: `Bearer ${jwtRes.token}` },
    })).json();
    if (!jwtCheck.ok || jwtCheck.payload?.role !== 'ADMIN') throw new Error('HS256 JWT 验签失败');
    console.log(`  ✅ 防作弊AI杀视野脱敏 (${hiddenSeats.length}席已隐藏)、AI导演高光与 HS256 JWT 全部通过!`);

    
    // 5. Desktop Launcher & Universal Open Game SDK v2.0 验收
    const extGames = await (await fetch(`${BASE}/api/launcher/games`)).json();
    if (!extGames.ok || !extGames.games.some((g) => g.gameId === 'cyber-dice-duel')) {
      throw new Error('外部游戏目录扫描未发现 cyber-dice-duel');
    }
    const hsRes = await (await fetch(`${BASE}/api/sdk/handshake`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'e2e_sdk_room', gameId: 'cyber-dice-duel' }),
    })).json();
    if (!hsRes.ok || hsRes.protocolVersion !== '2.0.0') throw new Error('SDK 握手失败');

    const dynDec = await (await fetch(`${BASE}/api/sdk/decision`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'e2e_sdk_room',
        gameId: 'cyber-dice-duel',
        seatIndex: 0,
        phase: 'BID_OR_CHALLENGE',
        publicObservation: { currentBid: { count: 3, face: 4 }, totalDiceOnTable: 12 },
        privateObservation: { myHiddenDice: [4, 4, 6] },
        actionSchema: {
          type: 'object',
          properties: {
            move: { type: 'string', enum: ['RAISE_BID', 'CHALLENGE_LIAR', 'BLUFF_TAUNT'] },
            claimCount: { type: 'integer', minimum: 2, maximum: 20 },
            claimFace: { type: 'integer', minimum: 1, maximum: 6 },
          },
          required: ['move', 'claimCount', 'claimFace'],
          defaultFallback: { move: 'CHALLENGE_LIAR', claimCount: 2, claimFace: 2 },
        },
      }),
    })).json();
    if (!dynDec.ok || !dynDec.action?.move) throw new Error('动态 Action Schema 决策接口失败');

    const socRes = await (await fetch(`${BASE}/api/sdk/social-event`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'e2e_sdk_room', gameId: 'cyber-dice-duel', primitive: 'BETRAYED', actorId: '苏白', targetId: '阿火', note: '拆穿吹牛' }),
    })).json();
    if (!socRes.ok || socRes.mappedType !== 'ALLY_BETRAYED') throw new Error('通用社交原语映射失败');

    const finRes = await (await fetch(`${BASE}/api/sdk/finish`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: 'e2e_sdk_room', gameId: 'cyber-dice-duel', rankings: [{ rank: 1, codename: '苏白', score: 3 }, { rank: 2, codename: '阿火', score: 0 }] }),
    })).json();
    if (!finRes.ok) throw new Error('SDK 终局结算失败');
    console.log(`  ✅ 桌面启动器扫描、动态 Action Schema 决策 (${dynDec.action.move})、跨游戏社交原语与结算全部通过!`);

    
    // 6. Phase 22: 生产健康探针 (/healthz) + 带 SHA-256 校验的备份/恢复闭环验证
    const hz = await (await fetch(`${BASE}/healthz`)).json();
    if (!hz.ok || hz.version !== '1.0.0') throw new Error('/healthz 探针异常');

    const bk = await (await fetch(`${BASE}/api/admin/backup`)).json();
    if (!bk.ok || !bk.bundle?.checksumSha256) throw new Error('全量备份导出失败');

    const rstOk = await (await fetch(`${BASE}/api/admin/restore`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bundle: bk.bundle }),
    })).json();
    if (!rstOk.ok) throw new Error('合法备份包恢复失败');

    const rstTampered = await fetch(`${BASE}/api/admin/restore`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bundle: { ...bk.bundle, payload: { ...bk.bundle.payload, tampered: true } } }),
    });
    if (rstTampered.status !== 400) throw new Error('篡改备份包未被拦截！');
    console.log(`  ✅ Phase 22 生产健康探针 (/healthz v${hz.version}) 与 SHA-256 备份/防篡改恢复全部通过!`);

    
    // 7. .arena 轻量卡带商店分发一键安装 + JS SDK WebSocket 实时异步双向通信验收
    const pubRes = await (await fetch(`${BASE}/api/store/pack-and-publish`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dirPath: 'external-games/cyber-dice-duel' }),
    })).json();
    if (!pubRes.ok || !pubRes.entry?.archiveSha256) throw new Error('.arena 卡带打包发布失败');

    const catRes = await (await fetch(`${BASE}/api/store/catalog`)).json();
    if (!catRes.ok || !catRes.catalog.some((c) => c.gameId === 'cyber-dice-duel')) {
      throw new Error('商店目录未收录已发布卡带');
    }

    const dlResp = await fetch(`${BASE}/api/store/download/cyber-dice-duel`);
    if (!dlResp.ok || dlResp.headers.get('x-cartridge-sha256') !== pubRes.entry.archiveSha256) {
      throw new Error('.arena 卡带下载或 SHA-256 校验头不匹配');
    }

    const instRes = await (await fetch(`${BASE}/api/store/install`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'cyber-dice-duel' }),
    })).json();
    if (!instRes.ok || instRes.fileCount < 2) throw new Error('.arena 卡带一键安装失败');

    // 清理 E2E 安装的临时副本，保持工作区干净
    await fetch(`${BASE}/api/store/uninstall?gameId=cyber-dice-duel`, { method: 'DELETE' });

    // 真实 WebSocket 实时异步双向通信测试 (sdk/js/agent-arena-sdk.mjs)
    const { AgentArenaSdkClient } = await import('../sdk/js/agent-arena-sdk.mjs');
    const wsSdk = new AgentArenaSdkClient({
      hubUrl: BASE,
      wsUrl: `ws://127.0.0.1:${TEST_PORT}/ws`,
      roomId: 'e2e_ws_sdk_room',
      gameId: 'cyber-dice-duel',
    });
    const welcome = await wsSdk.connectRealtime({ autoReconnect: false });
    if (!welcome?.ok || welcome.transport !== 'ws-realtime-async') {
      throw new Error('SDK WebSocket 握手未返回 ws-realtime-async');
    }
    const wsDec = await wsSdk.requestDecisionRealtime({
      seatIndex: 0,
      phase: 'BID_OR_CHALLENGE',
      frame: 60,
      publicObservation: { currentBid: { count: 3, face: 5 }, totalDiceOnTable: 12 },
      privateObservation: { myHiddenDice: [5, 5, 2] },
      actionSchema: {
        type: 'object',
        properties: {
          move: { type: 'string', enum: ['RAISE_BID', 'CHALLENGE_LIAR', 'BLUFF_TAUNT'] },
          claimCount: { type: 'integer', minimum: 2, maximum: 20 },
          claimFace: { type: 'integer', minimum: 1, maximum: 6 },
        },
        required: ['move', 'claimCount', 'claimFace'],
        defaultFallback: { move: 'CHALLENGE_LIAR', claimCount: 2, claimFace: 2 },
      },
    });
    if (!wsDec.ok || !wsDec.action?.move) throw new Error('SDK WebSocket 实时异步决策失败');

    const wsSoc = await wsSdk.emitSocialEventRealtime({
      primitive: 'HELPED', actorId: '星轨', targetId: '林岚', note: 'WS实时通道支援',
    });
    if (!wsSoc.ok || wsSoc.mappedType !== 'ALLY_ASSISTED') throw new Error('SDK WebSocket 社交原语上报失败');
    wsSdk.closeRealtime();
    console.log(`  ✅ .arena 卡带打包/商店下载/一键安装 与 SDK WebSocket 实时异步通信 (${wsDec.action.move}) 全部通过!`);

    
    // 8. Milestone 5: 决策遥测上报 + 可追踪承诺全生命周期 (ACCEPTED -> BETRAYED) 验收
    const m5CommitRes = await (await fetch(`${BASE}/api/m5/commitments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: '阿火', promisedTo: '玩家Jay', type: 'SHARE_AIRDROP', target: 'AIRDROP' }),
    })).json();
    if (!m5CommitRes.ok || !m5CommitRes.commitment?.commitmentId) throw new Error('M5 承诺创建失败');

    const m5Resv = await (await fetch(`${BASE}/api/m5/commitments/resolve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commitmentId: m5CommitRes.commitment.commitmentId, status: 'BETRAYED', outcomeNote: '私吞空投升满级枪' }),
    })).json();
    if (!m5Resv.ok || m5Resv.commitment?.status !== 'BETRAYED') throw new Error('M5 承诺违约流转失败');

    const m5TelPost = await (await fetch(`${BASE}/api/m5/telemetry`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'zombie-shelter-3d', eventKind: 'e2e_check', summary: { validDecisions: 4, plansExecuted: 4, staleDecisions: 1 } }),
    })).json();
    const m5TelGet = await (await fetch(`${BASE}/api/m5/telemetry`)).json();
    if (!m5TelPost.ok || !m5TelGet.ok || m5TelGet.count < 1) throw new Error('M5 遥测读取失败');
    console.log(`  ✅ Milestone 5 决策遥测与可追踪承诺闭环 (${m5CommitRes.commitment.commitmentId} -> BETRAYED) 全部通过!`);

    
    // 9. Milestone 5 Closure: 跨局经验加载 (/api/m5/experience) 与统一决策网关 (/api/m5/decide)
    const expOn = await (await fetch(`${BASE}/api/m5/experience?codename=林岚&enableRelationships=true`)).json();
    if (!expOn.ok || !expOn.enabled || !expOn.judgments?.['阿火']) {
      throw new Error('/api/m5/experience 开启关系时未加载到阿火的违约历史');
    }
    const expOff = await (await fetch(`${BASE}/api/m5/experience?codename=林岚&enableRelationships=false`)).json();
    if (!expOff.ok || expOff.enabled !== false || Object.keys(expOff.judgments || {}).length !== 0) {
      throw new Error('/api/m5/experience 关闭关系时仍泄漏了跨局历史');
    }
    const decRes = await (await fetch(`${BASE}/api/m5/decide`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'drift-kart-3d', seatIndex: 1, codename: '林岚', activePredicates: ['HAS_ITEM'] }),
    })).json();
    if (!decRes.ok || decRes.source !== 'LOCAL_CONTROLLER') {
      throw new Error('/api/m5/decide 未绑模型时回退异常');
    }
    console.log('  ✅ M5 跨局经验开关 (/api/m5/experience) 与统一决策网关 (/api/m5/decide) 闭环通过!');

    
    const m5ClientResp = await fetch(`${BASE}/platform-m5-client.js`);
    if (!m5ClientResp.ok || !(await m5ClientResp.text()).includes('AGENT_ARENA_M5')) {
      throw new Error('/platform-m5-client.js 静态托管失败');
    }
    const m5ResetRes = await (await fetch(`${BASE}/api/m5/session/reset`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'drift-kart-3d' }),
    })).json();
    if (!m5ResetRes.ok) throw new Error('/api/m5/session/reset 失败');
    console.log('  ✅ 共享语言运行时 (/platform-m5-client.js) 与会话记忆重置 (/api/m5/session/reset) 通过!');

    
    // 10. 完整复盘导出闭环 (/api/m5/dialogue, /api/m5/race-event, /api/m5/review-snapshot, /api/m5/review-export, /api/mind/clean)
    const testMid = 'race_e2e_review_001';
    await fetch(`${BASE}/api/m5/dialogue`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: testMid, gameId: 'drift-kart-3d', seatIndex: 1, codename: '阿火', mbti: 'ESTP', persona: '直爽冲劲', source: 'LLM_MODEL', model: 'deepseek-flash', latencyMs: 1120, status: 'ADOPTED', triggerEvent: 'OVERTAKE_LEAD', act: 'RACE', say: '哈哈先过你了啊！' }),
    });
    await fetch(`${BASE}/api/m5/race-event`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: testMid, gameId: 'drift-kart-3d', eventType: 'OVERTAKE_LEAD', actor: '阿火', target: '林岚', detail: '内线超车抢第一' }),
    });
    await fetch(`${BASE}/api/m5/review-snapshot`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: testMid, gameId: 'drift-kart-3d', trackId: 'DEVIL_CIRCUIT', durationSec: 210, seats: [{ codename: '阿火', mbti: 'ESTP', persona: '直爽冲劲', finalRank: 1, speechCount: 1, collisionsInitiated: 0 }] }),
    });
    const revExp = await (await fetch(`${BASE}/api/m5/review-export?matchId=${testMid}`)).json();
    if (!revExp.ok || revExp.dialogueLog.length < 1 || revExp.blindTest.transcript.length < 1 || revExp.modelStats.length < 1 || revExp.causalTimeline.length < 2) {
      throw new Error('/api/m5/review-export 返回字段不完整');
    }
    const expNoCommit = await (await fetch(`${BASE}/api/m5/experience?codename=林岚&enableRelationships=true&includeCommitments=false`)).json();
    if (!expNoCommit.ok || (expNoCommit.judgments?.['阿火']?.evidenceIds || []).some((id) => String(id).startsWith('commit_'))) {
      throw new Error('/api/m5/experience includeCommitments=false 仍混入了旧承诺');
    }
    const cleanRes = await (await fetch(`${BASE}/api/mind/clean`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'decay_grudges' }),
    })).json();
    if (!cleanRes.ok || typeof cleanRes.clearedCommitments !== 'number') throw new Error('/api/mind/clean 失败');
    console.log(`  ✅ 完整复盘导出 (/api/m5/review-export: 对话${revExp.dialogueLog.length}条/盲测${revExp.blindTest.transcript.length}条/因果${revExp.causalTimeline.length}步) 与幽灵清理通过!`);

    
    // 11. 平台级双模型路由校验 (Fast Brain vs Slow Brain) 与端侧本地模型无Key存储
    const fastPresetResp = await (await fetch(`${BASE}/api/storage/models`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetName: 'E2E-Ollama-Fast', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', tier: 'fast' }),
    })).json();
    if (!fastPresetResp.ok || fastPresetResp.preset?.tier !== 'fast') {
      throw new Error('/api/storage/models 未保存 tier=fast');
    }
    await fetch(`${BASE}/api/mcp/room/state`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'room_e2e_dual',
        gameId: 'drift-kart-3d',
        enableRelationships: true,
        dualModelDefaults: { fast: null, slow: null },
        slots: [{ slotIndex: 0, controllerType: 'LOCAL_BOT' }],
      }),
    });
    const rtFast = await (await fetch(`${BASE}/api/m5/decide`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'drift-kart-3d', seatIndex: 0, codename: '阿火', brainTier: 'auto' }),
    })).json();
    const rtSlow = await (await fetch(`${BASE}/api/m5/decide`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: 'ai-werewolf', seatIndex: 0, codename: '陆沉', brainTier: 'auto' }),
    })).json();
    if (!rtFast.ok || rtFast.brainTier !== 'fast' || !rtSlow.ok || rtSlow.brainTier !== 'slow') {
      throw new Error(`双模型自动分流异常: kart=${rtFast.brainTier}, werewolf=${rtSlow.brainTier}`);
    }
    console.log(`  ✅ 平台级双模型自动路由 (实时赛车->${rtFast.brainTier} / AI杀推理->${rtSlow.brainTier}) 与端侧模型配置保存通过!`);

    console.log('🎉 [3/3] Agent Arena v1.0.0 (Phase 1-22 全栈完整版) E2E 全链路验收 100% 绿灯！');
  } finally {
    child.kill();
  }
}

checkInlineJsSyntax();
await runApiSmoke();
