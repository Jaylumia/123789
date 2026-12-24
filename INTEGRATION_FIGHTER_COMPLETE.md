# Agent Arena 格斗篇完整版（Milestone 2.7）使用与合入指南

## 一、免安装，立刻在浏览器观看完整格斗篇！
解压后，直接双击打开根目录下的 **`fighter-theater.html`**（用 Chrome / Edge 浏览器即可打开，零外部依赖、断网也能流畅运行）：
- **观战剧场**：支持 **1v1 单挑** 与 **3v3 俱乐部车轮接力赛**，60 FPS 霓虹 2D 横版画布、顿帧震屏、自动 **0.3x 高光慢放导播**、三频道动效气泡（`thought` / `taunt` / `reply` / `bark`）、赛前 2 轮对峙、赛后甩锅、底部 AI 双人解说席，以及可选填入 OpenAI 兼容网关 Key 实测真实 LLM 读心对决！
- **基因炼丹室**：内置 100% 收敛溢水均摊法（总预算 300、单项 15~90）、防 Prompt 注入洗净与彩蛋、流派自动诊断，铸造后立刻加入阵容开打。
- **2000 局平衡实验室**：在浏览器里一键实跑 2000 局 `s1.1` + 200 组 P1/P2 换位镜像对称测试。

## 二、合入 `work\123789` 主工程（严格 TS 兼容）
本压缩包内的所有 `.ts` 文件均严格遵循 `noUncheckedIndexedAccess` 与 `exactOptionalPropertyTypes`，直接解压覆盖到 `work\123789` 后完成 3 步挂接即可：

1. **修复语言系统 2 处赛后分支优先级（让去重率从 0.9091 回到 1.0000）**：
   - `packages/agent-runtime/src/agent-registry.ts`：把 `req.context.stage === 'post_match'` 判断提前到 `req.context.channel === 'reply'` 之前。
   - `packages/agent-runtime/src/expression-engine.ts`：把 `ctx.stage === 'post_match' || ctx.event === 'FINISH_KO'` 判断提前到 `ctx.channel === 'reply' && ctx.opponentTopicTag` 之前。
2. **补齐导出与声音基因铸造**：
   - `packages/mode-fighter/src/index.ts` 导出 `./ruleset-s1-1.js` 与 `./relay-match.js`。
   - `packages/balance-lab/src/index.ts` 导出 `./seat-swap-audit.js`。
   - `packages/agent-runtime/src/index.ts` 导出 `./fighter-match-director.js`。
   - 在 `packages/shared-dna/src/prng.ts` 与 `generator.ts` 中新增独立 `voice_stream` 派生流并写入 `identity.voice_profile`（`generator_version: "1.2.0"`）。
3. **验证与 2000 局单进程落盘压测**：
   ```powershell
   pnpm typecheck
   pnpm test
   pnpm exec tsx scripts/run-balance-s1-1.ts 2000 200 20261223
   ```
