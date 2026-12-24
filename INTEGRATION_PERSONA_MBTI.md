# 双层自然人格（钟形 4 轴 + MBTI 16 型）接入指南

## 1. 新增文件
- `packages/shared-dna/src/persona-mbti.ts`：钟形正态分布 4 轴采样器（75%+ 落在正常区间 `[-35, +35]`）、弱关联 MBTI 16 型生成器、自然人格 Prompt 构造器（明确禁止为了演戏硬凹人设）。
- `packages/mode-kart/src/natural-driver-brain.ts`：局势 + 正常人格软权重决策器（平时正常稳健，最终圈紧咬时自然变阵搏命）+ E/I 差异化发言频率控制。
- 配套 2 份 Vitest 单元测试。

## 2. 挂接导出（2 行）
1. 在 `packages/shared-dna/src/index.ts` 追加：
   ```ts
   export * from './persona-mbti.js';
   ```
2. 在 `packages/mode-kart/src/index.ts` 追加：
   ```ts
   export * from './natural-driver-brain.js';
   ```
   *(若 `packages/mode-kart/package.json` 尚未声明 `@agent-arena/shared-dna`，在 `dependencies` 中追加 `"@agent-arena/shared-dna": "workspace:*"` 并执行一次离线链接即可。)*

## 3. 验证命令
```powershell
pnpm --filter @agent-arena/shared-dna build
pnpm --filter @agent-arena/mode-kart build
pnpm typecheck
pnpm test
```
