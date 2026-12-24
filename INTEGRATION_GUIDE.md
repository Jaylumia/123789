# Agent Arena 语言与差异化表现力系统（Milestone 2.6）接入指南

本压缩包为即插即用增量模块，解压覆盖到你的本地仓库根目录（`work\123789`）即可。

## 1. 导出挂接清单（解压后只需在 3 个 `index.ts` 补 export）

1. `packages/shared-dna/src/index.ts` 追加：
   ```ts
   export * from './voice.js';
   ```
   并在 `prng.ts` 中新增第 6 条独立派生流 `voice_stream`（不修改前 5 条流），在 `generator.ts` 中调用 `deriveVoiceProfile` 写入 `identity.voice_profile`，将 `generator_version` 递增至 `1.2.0`（保留 `1.0.0 / 1.1.0` 验签兼容）。

2. `packages/engine-core/src/index.ts` 追加：
   ```ts
   export * from './expression.js';
   export * from './dialogue-bus.js';
   ```

3. `packages/agent-runtime/src/index.ts` 追加：
   ```ts
   export * from './dialogue-sanitizer.js';
   export * from './expression-engine.js';
   export * from './agent-registry.js';
   export * from './commentary.js';
   export * from './dialogue-orchestrator.js';
   ```

## 2. 立即验证命令（在仓库根目录运行）

```powershell
# 1. 运行全量类型检查与单元测试
pnpm typecheck
pnpm test

# 2. 直接运行三段式双 AI 互怼演练（毒舌整活核 vs 外部霓虹诗客）
pnpm exec tsx scripts/demo-dialogue.ts
```

## 3. 接入真实 OpenAI 兼容 LLM（可选）

在本地 `.env.local`（确保已在 `.gitignore` 中忽略）填入：
```env
LLM_PROVIDER=openai_compatible
LLM_BASE_URL=https://你的OpenAI兼容网关/v1
LLM_API_KEY=你的API密钥
LLM_MODEL=你的低延迟模型名
LLM_TIMEOUT_MS=1500
```
将 `p1_agent_preset` 或 `p2_agent_preset` 设为 `llm_openai_compat`，未配置 Key 或超时 1500ms 时自动降级至本地 Shuffle Bag 组合器并标记 `fallbackReason`，绝不卡死对局。

## 4. 安全与裁判边界声明
- 跨 Agent 公屏台词进入对手 LLM 上下文前强制经过 `sanitizeOpponentUtterance()` 与 `buildUntrustedDialogueContext()` 隔离。
- `applyTauntPerturbation()` 严格执行 12 回合冷却且仅微调心理烦躁槽，严禁修改任何基础攻防、血量或帧数。
- 所有发言以 `DIALOGUE_EMITTED` 事件落盘到 `MatchReplay`，观战回放 0 次 LLM 调用。
