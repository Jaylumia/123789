export interface ReplayAction { frame: number; actorId: string; actionId: string; }
export interface ReplaySnapshot { frame: number; hash: string; }
export interface MatchReplay { matchId: string; gameId: string; matchSeed: number; engineVersion: string; rulesetVersion: string; adapterVersion: string; characterSnapshots: readonly unknown[]; actionLog: readonly ReplayAction[]; eventLog: readonly unknown[]; stateHashes: readonly ReplaySnapshot[]; status: 'COMPLETED' | 'INVALIDATED_PENDING_REVIEW'; agent_presentations?: unknown; dialogue_events?: readonly unknown[]; dialogue_diversity?: unknown; commentary?: readonly unknown[]; }
export interface ExpectedVersions { engineVersion: string; rulesetVersion: string; adapterVersion: string; }
export function validateReplayIntegrity(replay: MatchReplay, expected: ExpectedVersions, computeHashFn: (frame: number) => string): void {
  for (const key of ['engineVersion', 'rulesetVersion', 'adapterVersion'] as const) if (replay[key] !== expected[key]) throw new Error(`replay version mismatch: ${key}`);
  let frame = -1;
  for (const action of replay.actionLog) { if (!Number.isInteger(action.frame) || action.frame < frame || action.frame < 0) throw new Error('action log frames must be non-negative and monotonic'); frame = action.frame; }
  for (const snapshot of replay.stateHashes) if (computeHashFn(snapshot.frame) !== snapshot.hash) throw new Error(`replay state hash mismatch at frame ${snapshot.frame}`);
}


