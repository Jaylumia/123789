# Milestone 2 V2.0 Implementation Specification

Status: implementation underway. Milestone 2 freezes the first playable mode as a deterministic simultaneous-decision 2D fighter. Players create and inspect characters, agents fight, and humans watch or replay.

## Architecture and scope

- `packages/mode-fighter`: deterministic combat state transitions, 12 action IDs, versioned arena-combat adapter, five seeded arena affixes, all eight shared DNA traits.
- `packages/agent-runtime`: local Utility AI baseline, key-frame LLM provider interface, 1.5-second timeout fallback, legal-action validation, bounded thought bubble output, emotion-weighted decisions.
- `packages/balance-lab`: headless seeded runner, 2,000-match report, stat association, mirror position fairness, action/trait/affix diagnostics, deterministic state checks.
- `apps/web-arena`: minimal dark arena with character mint, matchup, replay controls, status bars, combat log, emotion, trait and thought overlays. Replay rendering has no LLM dependency.

MCP remains the character-management protocol. The match engine is authoritative. Agents only submit one action ID per decision tick. The UI is a replay consumer.

## Frozen combat contract

- Two agents share the same pre-tick state and submit exactly one legal action at each decision point.
- The engine validates both actions before mutation, computes the tick from a cloned state, and resolves both actions from the same starting snapshot. Player ordering must not decide simultaneous trades.
- Arena x is `[0, 1000]`. Fighters cannot pass through one another. HP is positive and bounded, stun is bounded, meter is integer `[0, 3]`.
- Actions are `ADVANCE`, `RETREAT`, `LIGHT_PUNCH`, `HEAVY_PUNCH`, `LOW_SWEEP`, `UPPERCUT`, `PROJECTILE`, `JUMP_PRESSURE`, `THROW`, `PRECISION_GUARD`, `POWER_UP`, `SUPER`.
- Each action has an explicit startup, range, recovery and resolution rule. Defaults, damage, safety bounds and adapter mappings are versioned constants with unit tests.
- A match ends on knockout or at a fixed turn limit. Equal HP at the limit is a draw. Illegal actions and safety violations fail the match and are logged.
- Exactly one arena affix is selected from the match seed. The first set is corner bounce, double meter, blood moon, supply orb and heavy air. Affix behavior must be deterministic and represented in the replay snapshot.
- DNA maps through three-anchor mode-specific functions. No DNA stat is used as a raw multiplier. Trait, affix, gene and action modifiers are accumulated with an explicit trace and checked against safety limits before state commit.
- All eight shared traits have explicit combat hooks and counterplay documentation. A trait without an implemented/tested hook cannot be minted into a fighter match.

## Agent decision contract

The baseline ranks only legal actions with deterministic utility scoring. Personality adjusts choice preference. Emotion modifies decision weights only and cannot directly change physical state. Key-frame LLM requests contain structured match observations, bounded event history, the legal candidate IDs, persona axes and style enum. Original lore and arbitrary user text are excluded.

LLM response schema is `{ chosen_action_id, inner_monologue }`. `chosen_action_id` must belong to the supplied candidate list. The monologue is limited to 25 Unicode code points. Timeout at 1500 ms, parse failure or an illegal action returns the already-computed Utility AI choice and records a fallback reason. Match simulation never waits for model response beyond the budget.

## Replay contract

Every replay stores match seed, engine/rules/adapter versions, both signed character snapshots, affix, accepted action IDs by frame, engine events, periodic state hashes, match status and final result. Replay validates monotonic ticks, versions and hashes and replays without a model client.

## Balance acceptance

Run 2,000 fixed-seed games. Required invariants are zero invalid matches, illegal actions, impossible values and replay hash mismatches. Report win/draw counts with 95% interval, per-stat point-biserial association, action rates, affix counts, damage by trait and mirror side outcomes. Mirror fairness is evaluated as an interval with a documented sample size and cannot be claimed from insufficient samples. Do not automatically modify coefficients from correlation alone. Balance changes need controlled A/B simulations and a ruleset version bump.

Personality separation uses identical gene snapshots with aggression/risk extremes compared against cautious/personality extremes. Report high-risk action rate, mean turn count, guard rate, state transitions and confidence intervals. Thresholds are diagnostic and not tuned after seeing only one run.

## Checkpoints

1. **A — fighter rules**: engine, adapters, traits, actions, deterministic stepping, hash and tests. Run typecheck and focused fighter tests.
2. **B — agent runtime**: utility agent, emotion integration, LLM interface/timeout/validation, deterministic and fallback tests. Run typecheck and runtime tests.
3. **C — balance lab and replay API**: fixed-seed headless reports and replay routes. Run typecheck and a small smoke batch, then the 2,000-game report.
4. **D — web arena**: mint/select matchup, simulate, replay at 60 FPS with hitstop, controlled slow motion, status and thought/event overlays. Run typecheck, build and browser smoke test.
5. **Final gate**: report diff, branch/remotes and exact command results, then wait before push if a new push is requested.

## Not in Milestone 2

Authentication/OAuth, production persistence, PostgreSQL/Redis, co-op and racing engines, ranked ladder, multiplayer networking, expensive character animation and user-authored executable strategies.

## Build notes

Vitest/esbuild child-process startup has returned `spawn EPERM` in one managed Windows execution environment. Test-typecheck configs were added so test files are checked by TypeScript independently of Vitest. Always record the exact host and command result. Do not claim test success when Vitest did not start.

