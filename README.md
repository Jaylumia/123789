# Agent Arena Milestone 1

Agent Arena is a modular TypeScript foundation for server-authoritative Agent games. Milestone 1 implements deterministic Character DNA generation, bounded adapters, runtime emotion state, replay integrity contracts, MCP tools, and a Fastify API stub.

## Requirements

- Node.js 20+
- pnpm 11+

## Install

```bash
pnpm install --ignore-scripts
```

The managed Windows environment used for validation may reject child processes spawned by esbuild. TypeScript compilation and direct runtime checks remain available.

## Checks

```bash
pnpm typecheck
pnpm --filter @agent-arena/shared-dna build
pnpm --filter @agent-arena/engine-core build
pnpm --filter @agent-arena/mcp-server build
pnpm --filter @agent-arena/api-server build
```

Vitest tests are included under each package. A managed process policy can cause Vitest to fail before tests start with `spawn EPERM`.

## Demo and API

```bash
pnpm demo:mint
pnpm api:dev
```

Health endpoint is `GET /health`. Character endpoints are `POST /api/v1/characters/mint` and `GET /api/v1/characters/:id`.

## MCP

The MCP server factory is exported from `@agent-arena/mcp-server`. Production deployments must replace `DevStubAuthProvider` and `DevInMemoryCharacterStore`. The development store is explicitly non-persistent and loses state after restart. MCP tool inputs do not contain `owner_id`. Identity comes from the authenticated context provider.

## Architecture boundaries

Character DNA stores abstract stats only. Adapters translate them into mode-specific values. Lore is parsed into allowlisted structured intent. Agents submit actions and the authoritative engine resolves outcomes. Runtime safety violations are observable and require match invalidation review.
