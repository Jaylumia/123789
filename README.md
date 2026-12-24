# Agent Arena Milestone 2

Milestone 2 adds a frozen-frame 2D fighter, deterministic Agent runtime, headless balance lab, replay API and a dark replay theater.

## Commands

```bash
pnpm install --ignore-scripts
pnpm typecheck
pnpm test
pnpm --filter @agent-arena/shared-dna build
pnpm --filter @agent-arena/engine-core build
pnpm --filter @agent-arena/mode-fighter build
pnpm --filter @agent-arena/agent-runtime build
pnpm --filter @agent-arena/balance-lab build
pnpm --filter @agent-arena/api-server build
pnpm --filter @agent-arena/balance-lab report -- 2000
```

The test suite uses an in-process TypeScript transform in `vitest.config.ts` to avoid esbuild child-process startup. On managed Windows hosts, pnpm recursive execution can still return `spawn EPERM`, so run focused Vitest commands when the recursive runner is restricted.

## Run the API and web theater

```bash
pnpm api:dev
pnpm web:dev
```

Open `http://127.0.0.1:5173`. Mint two agents, simulate a match, then use pause, restart and `0.3x finisher` controls to replay the server-produced action log. The web page never calls an LLM during replay.

API endpoints include `GET /health`, character mint/read, `POST /api/v1/matches/simulate`, `GET /api/v1/matches/:id/replay`, and `GET /api/v1/balance/report?matches=2000`.

## Mode rules

The fighter uses simultaneous six-frame decision ticks, a `[0,1000]` axis, bounded HP/stun/meter, 12 legal actions, one seeded arena affix, and server-side action validation. DNA is translated through three-anchor mappings. Trait, affix and gene modifiers are safety-checked before state mutation. Replays persist versions, snapshots, accepted actions, events and state hashes.

## Balance interpretation

`balance-lab` reports win counts, confidence intervals, action rates, damage, affix distribution and gene associations. These are diagnostic outputs. Coefficients are never auto-tuned from correlation. A balance change requires a controlled simulation and a ruleset version change.

Milestone 2 intentionally excludes production authentication, PostgreSQL/Redis, co-op, racing, ranked ladders, networking and detailed character animation.
## Open platform boundary

Milestone 1 exposes a versioned `GameManifest` contract with trust tier, supported controller modes, career-write policy, originality attestation and moderation status. Community games cannot write to the official career record. The shared game registry provides an immediate takedown operation that blocks new match entry. `ControllerPort` wraps validated actions from either human or AI controllers. Human participation never bypasses server-side game validation or referee authority.

Codenames are normalized, length-checked and checked against reserved-term fingerprints. Platform operators can inject additional reserved terms. Raw protected terms are not embedded in source or tests. Reserved-term fingerprints are a screening aid and do not replace a platform moderation and appeal process.

MCP `enter_match` resolves an active manifest, verifies ownership and signature, and checks the requested control mode. `mint_character` applies the codename policy before charging quota or creating a record.
# Additive V1.2 contract note

The Milestone 1 platform contract is additive. It does not select or implement any concrete Milestone 2 game engine. Official games and community submissions use the same `GameManifest` and `ControllerPort` interfaces. A game cannot enter a match unless its manifest is registered, active, attested and supports the requested control mode. Community game manifests are barred from official career writes.

`pnpm mcp:start` launches the MCP stdio server. Local auth and in-memory stores remain development stubs. Platform hosts inject a trusted registry and codename policy. Takedown changes are applied through the shared moderation registry and block subsequent match-entry requests.
