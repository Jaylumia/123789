# 完整街机级高难度道具赛道（v7.0）接入指南

## 1. 新增内容
- **`drift-kart-complete-circuit-v7.html`**：双击即玩的完整高难度赛道浏览器版：
  - **8 大赛段完整赛道**：红白/霓虹路肩、发车拱门与黑白格终点线、漂移胎印、高空极窄风阻桥、双发卡连环急弯、立交激光门、油污区、外弯砂石陷阱、飞跃跳台与量子捷径。
  - **每排 6~8 个道具箱 × 9 排（单圈 62 个道具箱）**：8 车并排发车后全员可抢道具，高频连环互轰！
  - **10 种原创道具 + 双道具槽**：过载追踪弹、天基雷暴、脉冲水雷、后置实体地雷、量子磁铁、相位护盾、全队圣盾、超频氮气、反向干扰病毒、时空跃迁翼。
  - **自然人格（MBTI + 钟形 4 轴）+ 双轨自然对话**（事件触发 + 环境闲聊 + 接梗 + 沉默权）+ 真实 LLM 异步决策。
- `packages/mode-kart/src/complete-circuit-map.ts` & `packages/mode-kart/test/complete-circuit.test.ts`：完整 TS 工程版赛道与 10 道具模块。

## 2. 合入主工程
在 `packages/mode-kart/src/index.ts` 追加一行：
```ts
export * from './complete-circuit-map.js';
```
然后执行：
```powershell
pnpm --filter @agent-arena/mode-kart build
pnpm typecheck
pnpm test
```
