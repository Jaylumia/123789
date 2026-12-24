# Agent Arena Milestone 4（生产持久化 + Ed25519 + 开放 UGC SDK + 外部 Agent 协议）接入指南

本压缩包严格遵循 `strict: true`、`noUncheckedIndexedAccess` 与 `exactOptionalPropertyTypes`，解压覆盖到你的本地仓库根目录（`work\123789`）即可。

## 1. 文件清单与职责
- `infra/postgres/001_init_schema.sql`：完整 PostgreSQL DDL（含社区游戏禁写官方总榜、原创声明约束、5 槽位俱乐部、幂等键、战术锦囊与外部 Agent 端点）。
- `packages/shared-dna/src/ed25519-signer.ts`：Ed25519 非对称签发器（支持多 `key_id` 密钥轮换）与第三方只读公钥验签器 `Ed25519PublicVerifier`。
- `packages/mcp-server/src/jwt-auth.ts`：生产级 `JwtAuthProvider`（彻底替换 `DevStubAuthProvider`）。
- `packages/mcp-server/src/redis-quota.ts`：Redis Lua 原子滑窗双池配额（`casual` 20/h、`ranked` 5/7d）与分布式互斥锁。
- `packages/mcp-server/src/postgres-store.ts`：PostgreSQL 持久化存储（平滑替换 `DevInMemoryCharacterStore`）。
- `packages/game-sdk/src/index.ts`：公开版 `@agent-arena/game-sdk`（第三方游戏接入、离线 Ed25519 DNA 验真、防刷分与 `takedown` 门禁）。
- `packages/agent-runtime/src/external-agent-protocol.ts`：
  - **第二层**：`compileSafeTacticalPlaybook()`（MCP 赛前自然语言战术锦囊白名单洗净）
  - **第三层**：`ExternalAgentGateway`（格斗 1.5s 并发同步汇合）+ `RealtimeAsyncIntentBuffer`（8 人赛车 60Hz 非阻塞异步意图缓冲）

## 2. 挂接与验证命令
1. 在 `packages/shared-dna/src/index.ts` 追加 `export * from './ed25519-signer.js';`。
2. 在 `packages/mcp-server/src/index.ts` 追加导出 `./jwt-auth.js`、`./redis-quota.js`、`./postgres-store.js`。
3. 在 `packages/agent-runtime/src/index.ts` 追加 `export * from './external-agent-protocol.js';`。
4. 在 `pnpm-workspace.yaml` 确认包含 `packages/*`（自动识别新包 `packages/game-sdk`），随后运行：
   ```powershell
   pnpm typecheck
   pnpm test
   ```
