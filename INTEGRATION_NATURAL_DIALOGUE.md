# 双轨自然对话编排器（Natural Dialogue Orchestrator）接入指南

## 1. 新增文件
- `packages/agent-runtime/src/natural-dialogue-orchestrator.ts`：
  - **高优事件轨道（`handleEvent`）**：突发事件可打断普通闲聊节流，按角色 MBTI + 四轴底色 + 红温值 + 环境做出即时反应。
  - **环境闲聊轨道（`tryAmbientChatter`）**：空窗期按 `talkativeness` 加权选出健谈角色结合当前环境起话头，全局节流防刷屏。
  - **自然接茬轨道（`tryNaturalFollowUp`）**：公屏新发言触发其他 AI 顺着接梗，内置最大深度上限防无限循环。
  - **沉默权（Right to Remain Silent）**：大模型可返回 `{"speak": false}`，I 人在冷静状态下可保持专注操作不强行凑台词。
- `packages/agent-runtime/test/natural-dialogue-orchestrator.test.ts`：Vitest 单元测试。

## 2. 挂接与验证
1. 在 `packages/agent-runtime/src/index.ts` 追加：
   ```ts
   export * from './natural-dialogue-orchestrator.js';
   ```
2. 确认 `packages/agent-runtime/package.json` 的 `dependencies` 包含 `"@agent-arena/shared-dna": "workspace:*"`（如尚未添加，补充后用原 store 路径执行一次 `pnpm install --prefer-offline --store-dir "C:/Users/jay02/Documents/Codex/.pnpm-store"`）。
3. 构建并跑全量验证：
   ```powershell
   pnpm --filter @agent-arena/agent-runtime build
   pnpm typecheck
   pnpm test
   ```
