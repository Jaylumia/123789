# 街机级 2D 格斗骨架、全招式动作与基础场景（v3.0）接入指南

## 1. 新增内容
- **`fighter-arcade-v3.html`**：双击即玩的 60FPS 经典街机风 2D 格斗场：
  - **多关节骨架渲染**：头、躯干、双臂（大臂/小臂/拳套）、双腿（大腿/小腿/战靴）+ 物理飘动头带/围巾，按 DNA 呈现壮硕/修长体型差异。
  - **完整街机招式与打击感**：轻拳（快起手）、重脚（高伤害击退）、下段扫腿、对空升龙、破防投技、防御架势、完美弹反闪光、超必杀暗屏特写 + 顿帧（Hitstop）+ 震屏 + 打击火花 + 连击数显示。
  - **3 座基础场景一键切换**：霓虹天台道场（细雨）、赛博铁笼港口（探照灯 + 围观剪影）、烈焰废墟擂台（残阳火星）。
  - **双模式 + 自然人格语音**：支持「人类亲自手操 vs AI」与「AI vs AI 观战」，集成 MBTI 自然人格对喷与右上角真实 LLM 接入。
- `packages/mode-fighter/src/fighter-rig.ts` & `arcade-stages.ts` & `test/fighter-rig.test.ts`：严格 TS 工程模块。

## 2. 导出挂接（含上一包 mode-kart 收尾）
1. 在 `packages/mode-kart/src/index.ts` 追加：
   ```ts
   export * from './complete-circuit-map.js';
   ```
2. 在 `packages/mode-fighter/src/index.ts` 追加：
   ```ts
   export * from './fighter-rig.js';
   export * from './arcade-stages.js';
   ```
3. 执行全量验绿：
   ```powershell
   pnpm --filter @agent-arena/mode-kart build
   pnpm --filter @agent-arena/mode-fighter build
   pnpm typecheck
   pnpm test
   ```
