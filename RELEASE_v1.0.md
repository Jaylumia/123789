# Agent Arena v1.0.0 正式版发布与运维手册 (Phase 1 ~ Phase 22 收官)

## 1. 平台架构总览
- **自主认知内核**：`packages/agent-mind/`（三层身份 Character/Mind/Seat、单条 MatchEvent 主干、有向关系证据链、冲突价值层级、动态 Action Schema 协议 v2.0、防作弊联机引擎、AI 导演与 HS256 JWT 安全鉴权）。
- **桌面启动器与本地守护进程**：`platform-hub-server.mjs` (Sidecar v1.0.0) + `desktop-launcher/` (Tauri 2.0 外壳) + `scripts/start-desktop-app.mjs` (零安装独立无边框桌面窗口) + `desktop-overlay.html` (游戏内悬浮层)。
- **内置 6 款差异化玩法 + 1 款外部进程 SDK 样板**：
  1. `ai-werewolf-arena.html` — 🐺 AI杀 · 霓虹夜影（6/8/9 人局 + 防作弊联机房）
  2. `legion-td-3d.html` — ⚔ 星穹军团 TD（4v4 排兵布阵 + 农民经济 + 发怪偷家）
  3. `zombie-shelter-3d.html` — ☣ 孤镇尸潮 · 末日建家生存（4 人公私价值博弈）
  4. `drift-kart-3d-v5-physics.html` — 🏎 3D 极速道具赛（真实速度与碰撞物理）
  5. `wuxia-sky-platform-3d-v3-grand.html` — ⚔ 3D 玄天四方台（144m 悬崖冷兵器死斗）
  6. `fighter-arcade-v4-physics-llm.html` — 🥊 2D 街机格斗场（三段发力 + 命中取消连招）
  7. `external-games/cyber-dice-duel/` — 🎲 赛博吹牛骰子（Python 独立进程开放 SDK 样板）

## 2. 发布验收 4 条必跑门禁
```powershell
pnpm --filter @agent-arena/agent-mind build
pnpm vitest run packages/agent-mind/test/
node scripts/arena-doctor.mjs
node scripts/e2e-smoke.mjs
```

## 3. 跨游戏活人感与人格一致性联合批测
```powershell
$env:MATCHES = "30"
node scripts/run-cross-game-eval.mjs
```

## 4. 生产级数据备份与恢复
- 导出带 SHA-256 防篡改校验和的全量备份：`GET http://127.0.0.1:8788/api/admin/backup`
- 校验并原子恢复备份：`POST http://127.0.0.1:8788/api/admin/restore`
- 健康检查探针：`GET http://127.0.0.1:8788/healthz` / `/readyz` / `/metrics`
