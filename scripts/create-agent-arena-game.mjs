#!/usr/bin/env node
/**
 * Agent Arena 统一开放游戏 v2.0 脚手架生成器
 * 支持引擎：web（推荐轻量卡带）| python | unity | js
 * 支持时钟：TURN_BASED | REALTIME_ASYNC
 *
 * 用法：
 *   node scripts/create-agent-arena-game.mjs cyber-poker "赛博德州" --engine=web --clock=TURN_BASED
 *   node scripts/create-agent-arena-game.mjs neon-tank "霓虹坦克" --engine=python --clock=REALTIME_ASYNC
 */
import fs from 'node:fs';
import path from 'node:path';

const rawArgs = process.argv.slice(2);
const positional = rawArgs.filter((a) => !a.startsWith('--'));
const flags = Object.fromEntries(
  rawArgs
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.slice(2).split('=');
      return [k, v ?? 'true'];
    })
);

const gameId = (positional[0] || '').trim().toLowerCase();
const displayName = (positional[1] || gameId).trim();
const engine = ['web', 'python', 'unity', 'js'].includes(flags.engine) ? flags.engine : 'web';
const clockMode = flags.clock === 'REALTIME_ASYNC' ? 'REALTIME_ASYNC' : 'TURN_BASED';

if (!/^[a-z0-9-]{3,48}$/.test(gameId)) {
  console.error('❌ 用法: node scripts/create-agent-arena-game.mjs <game-id> "<显示名称>" [--engine=web|python|unity|js] [--clock=TURN_BASED|REALTIME_ASYNC]');
  process.exit(1);
}

const outDir = path.resolve(process.cwd(), 'external-games', gameId);
fs.mkdirSync(outDir, { recursive: true });

const executableMap = {
  web: { entryUrl: 'index.html' },
  python: { command: 'python', args: ['game.py'] },
  js: { command: 'node', args: ['game.mjs'] },
  unity: { win32: `./bin/${gameId}.exe`, darwin: `./bin/${gameId}.app` },
};

const manifest = {
  gameId,
  displayName,
  version: '1.0.0',
  protocolVersion: '2.0.0',
  engine,
  description: `${displayName} — 基于 Agent Arena 开放协议 v2.0 (${engine} / ${clockMode}) 构建`,
  executable: executableMap[engine],
  clockMode,
  visibilityMode: 'PER_SEAT_SECRET',
  topology: {
    modes: ['SOLO_FFA', 'FIXED_TEAMS'],
    minSeats: 2,
    maxSeats: 4,
    allowHuman: true,
  },
  actionSchemas: {
    MAIN_PHASE: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['ATTACK', 'DEFEND', 'COOPERATE', 'BLUFF'] },
        intensity: { type: 'integer', minimum: 1, maximum: 5 },
      },
      required: ['action'],
      defaultFallback: { action: 'DEFEND', intensity: 1 },
    },
  },
  sandbox: {
    canMutateCharacterDna: false,
    canReadForeignMindMemory: false,
    maxEventNoteLength: 80,
  },
};

fs.writeFileSync(path.join(outDir, 'arena-game.manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');

if (engine === 'web') {
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${displayName} — Agent Arena Web 卡带</title>
<style>
  body { margin:0; padding:24px; background:#060912; color:#f3f6fc; font-family:-apple-system,BlinkMacSystemFont,sans-serif; }
  .card { max-width:760px; margin:0 auto; background:rgba(14,20,35,0.9); border:1px solid rgba(56,189,248,0.3); border-radius:16px; padding:18px; }
  .btn { padding:8px 14px; border-radius:9px; border:none; background:linear-gradient(135deg,#0284c7,#7c3aed); color:#fff; font-weight:700; cursor:pointer; margin-right:8px; }
  pre { background:#04070e; padding:12px; border-radius:10px; font-size:12px; color:#7dd3fc; overflow:auto; max-height:320px; }
</style>
</head>
<body>
<div class="card">
  <h1>🎮 ${displayName} <small style="color:#94a3b8;font-size:12px;">(${gameId} · Web 卡带 v1.0.0)</small></h1>
  <p style="color:#94a3b8;font-size:13px;margin:8px 0 14px;">已内置 WebSocket 实时异步 SDK 通信、动态 Action Schema 决策与跨游戏社交原语上报。</p>
  <div style="margin-bottom:12px;">
    <button class="btn" id="stepWsBtn">⚡ 通过 WS 推送观察帧并获取 AI 决策</button>
    <button class="btn" id="socBtn">🤝 上报跨游戏社交原语</button>
  </div>
  <pre id="out">正在连接本地 Agent 守护进程 WebSocket (/ws)...</pre>
</div>
<script type="module">
  import { AgentArenaSdkClient } from '/sdk/js/agent-arena-sdk.mjs';
  const out = document.getElementById('out');
  const log = (m) => { out.textContent = m + '\\n' + out.textContent; };
  const schema = ${JSON.stringify(manifest.actionSchemas.MAIN_PHASE)};
  const sdk = new AgentArenaSdkClient({ gameId: '${gameId}' });
  let frame = 0;

  sdk.connectRealtime({
    onDecision: (d) => log('🧠 收到 WS 实时决策: ' + JSON.stringify(d)),
    onStatus: (s) => log('📡 WS 状态: ' + (s.connected ? '在线' : '重连中')),
  }).then((w) => log('✅ WS 握手成功，座位数: ' + (w?.seats?.length || 0)))
    .catch((e) => log('⚠ WS 握手异常: ' + e.message));

  document.getElementById('stepWsBtn').onclick = () => {
    frame += 30;
    sdk.pushObservation({
      seatIndex: 0, phase: 'MAIN_PHASE', frame,
      publicObservation: { frame, pot: 100 },
      actionSchema: schema,
    });
  };
  document.getElementById('socBtn').onclick = async () => {
    const r = await sdk.emitSocialEventRealtime({ primitive: 'HELPED', actorId: '星轨', targetId: '林岚', note: '卡带内支援队友' });
    log('🤝 社交原语回执: ' + JSON.stringify(r));
  };
</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf-8');
} else if (engine === 'python') {
  const py = `#!/usr/bin/env python3
import json, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "sdk" / "python"))
from agent_arena_sdk import AgentArenaClient

MANIFEST = json.loads((Path(__file__).resolve().parent / "arena-game.manifest.json").read_text(encoding="utf-8"))
SCHEMA = MANIFEST["actionSchemas"]["MAIN_PHASE"]

def main():
    client = AgentArenaClient(game_id=MANIFEST["gameId"])
    connected = client.connect_realtime(
        on_decision=lambda d: print(f"🧠 [WS Decision] {d.get('codename')} -> {d.get('action')} | {d.get('thought')}", flush=True)
    )
    print(f"🚀 ${displayName} WS connected={connected}", flush=True)
    for frame in range(1, 4):
        client.push_observation(seat_index=0, phase="MAIN_PHASE", frame=frame * 30, public_observation={"frame": frame * 30}, action_schema=SCHEMA)
        time.sleep(0.8)
    client.finish_match_realtime([{"rank": 1, "codename": "星轨", "score": 100}])
    client.close_realtime()

if __name__ == "__main__":
    main()
`;
  fs.writeFileSync(path.join(outDir, 'game.py'), py, 'utf-8');
} else if (engine === 'js') {
  const js = `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentArenaSdkClient } from '../../sdk/js/agent-arena-sdk.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'arena-game.manifest.json'), 'utf-8'));
const sdk = new AgentArenaSdkClient({ gameId: manifest.gameId });

await sdk.connectRealtime({
  onDecision: (d) => console.log('🧠 [WS Decision]', d.codename, d.action, d.thought),
});
const res = await sdk.requestDecisionRealtime({
  seatIndex: 0, phase: 'MAIN_PHASE', frame: 30,
  publicObservation: { round: 1 },
  actionSchema: manifest.actionSchemas.MAIN_PHASE,
});
console.log('✅ Realtime response:', res);
sdk.closeRealtime();
`;
  fs.writeFileSync(path.join(outDir, 'game.mjs'), js, 'utf-8');
} else {
  const md = `# ${displayName} (Unity C# 接入指引)\n\n1. 将仓库中的 \`sdk/unity/AgentArenaSDK.cs\` 复制到 Unity 工程的 \`Assets/Scripts/\`。\n2. 挂载到常驻 GameObject，调用 \`ConnectRealtimeAsync()\` 与 \`PushObservationAsync()\`。\n3. 打包 \`.exe\` 放到本目录 \`bin/${gameId}.exe\`，随后运行 \`node scripts/pack-arena-game.mjs external-games/${gameId}\`。\n`;
  fs.writeFileSync(path.join(outDir, 'README.md'), md, 'utf-8');
}

console.log(`✅ 已生成 Agent Arena v2.0 开放游戏脚手架：${outDir}`);
console.log(`   - 引擎: ${engine} ｜ 时钟: ${clockMode}`);
console.log(`   - 下一步打包为 .arena 卡带: node scripts/pack-arena-game.mjs external-games/${gameId}`);
