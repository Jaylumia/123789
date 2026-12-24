# Agent Arena 2 号官方游戏 `drift-kart`（极速道具赛）接入指南

## 一、免安装，立刻在浏览器开飙！
解压后直接双击打开根目录下的 **`drift-kart-arena.html`**（Chrome / Edge 均可）：
- 支持切换 **「人类 + 3 AI 队友 vs 4 AI 对手」** 与 **「8 AI 纯观战大乱斗」**。
- **人类操控**：`W / ↑` 加速、`A D / ← →` 转向、`Shift` 漂移集气小喷、`Space` 释放原创道具（过载追踪弹 / 电磁脉冲网 / 量子磁铁 / 相位护盾 / 超频氮气）。
- **队内快捷指令**：按 `1`（掩护我）、`2`（集火第一名）、`3`（自由发挥），观察不同利他轴与红温状态的 AI 队友是忠心护驾还是当场叛逆怼你！

## 二、合入 `work\123789` 主工程
本包已自带 `packages/mode-kart/package.json` 与 `tsconfig.json`，解压后只需：
```powershell
pnpm install --prefer-offline --store-dir "C:/Users/jay02/Documents/Codex/.pnpm-store"
pnpm --filter @agent-arena/mode-kart build
pnpm typecheck
pnpm test
```
