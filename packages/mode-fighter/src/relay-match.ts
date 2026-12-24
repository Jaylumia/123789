import {
  ArenaAffix,
  buildFighterParamsS11,
  FighterDnaInput,
  FighterMatchSummary,
  simulateFighterMatchS11,
} from './ruleset-s1-1.js';

export interface RelayRoundRecord {
  roundIndex: number;
  p1MemberIndex: number;
  p2MemberIndex: number;
  p1Codename: string;
  p2Codename: string;
  p1StartHp: number;
  p2StartHp: number;
  summary: FighterMatchSummary;
}

export interface RelayTeamMatchResult {
  matchId: string;
  affix: ArenaAffix;
  winnerTeam: 'TEAM_1' | 'TEAM_2' | 'DRAW';
  team1RemainingCount: number;
  team2RemainingCount: number;
  totalRounds: number;
  totalTurns: number;
  mvpCodename: string;
  mvpEliminations: number;
  rounds: RelayRoundRecord[];
}

export interface SimulateRelayOptions {
  matchId?: string | undefined;
  affix?: ArenaAffix | undefined;
  baseSeed: number;
  winnerHealRatio?: number | undefined; // 胜者续战回复最大血量比例（默认 18%）
  keepFrames?: boolean | undefined;
}

/**
 * 3v3 俱乐部车轮接力赛制（Team Relay）：
 * - 双方按 先锋(0) -> 中坚(1) -> 大将(2) 依次上场
 * - 胜者保留剩余血量（附带 18% 喘息恢复，不超过上限）与剩余气槽迎战对手下一位选手
 * - 平局/双杀则双方当前选手同时退场，由双方下一位顶上
 */
export function simulateRelayTeamMatch(
  team1: readonly [FighterDnaInput, FighterDnaInput, FighterDnaInput],
  team2: readonly [FighterDnaInput, FighterDnaInput, FighterDnaInput],
  options: SimulateRelayOptions
): RelayTeamMatchResult {
  const affix: ArenaAffix = options.affix ?? 'STANDARD_GRID';
  const matchId = options.matchId ?? `relay_${options.baseSeed}`;
  const healRatio = options.winnerHealRatio ?? 0.18;

  let idx1 = 0;
  let idx2 = 0;
  let hp1: number | undefined;
  let hp2: number | undefined;
  let meter1: number | undefined;
  let meter2: number | undefined;

  const rounds: RelayRoundRecord[] = [];
  const eliminations = new Map<string, number>();

  let roundIndex = 0;
  while (idx1 < 3 && idx2 < 3) {
    const f1 = team1[idx1];
    const f2 = team2[idx2];
    if (!f1 || !f2) break;

    roundIndex += 1;
    const p1MaxHp = buildFighterParamsS11(f1).maxHp;
    const p2MaxHp = buildFighterParamsS11(f2).maxHp;
    const startHp1 = hp1 ?? p1MaxHp;
    const startHp2 = hp2 ?? p2MaxHp;

    const summary = simulateFighterMatchS11(f1, f2, {
      matchId: `${matchId}_r${roundIndex}`,
      affix,
      seedP1: (options.baseSeed + roundIndex * 9973) >>> 0,
      seedP2: (options.baseSeed + roundIndex * 9973 + 1) >>> 0,
      initialP1Hp: startHp1,
      initialP2Hp: startHp2,
      initialP1Meter: meter1 ?? 15,
      initialP2Meter: meter2 ?? 15,
      keepFrames: options.keepFrames ?? true,
    });

    rounds.push({
      roundIndex,
      p1MemberIndex: idx1,
      p2MemberIndex: idx2,
      p1Codename: f1.codename,
      p2Codename: f2.codename,
      p1StartHp: startHp1,
      p2StartHp: startHp2,
      summary,
    });

    if (summary.winner === 'P1') {
      eliminations.set(f1.codename, (eliminations.get(f1.codename) ?? 0) + 1);
      hp1 = Math.min(p1MaxHp, Math.round(summary.p1RemainingHp + p1MaxHp * healRatio));
      meter1 = Math.min(100, Math.round(summary.p1RemainingMeter + 10));
      idx2 += 1;
      hp2 = undefined;
      meter2 = undefined;
    } else if (summary.winner === 'P2') {
      eliminations.set(f2.codename, (eliminations.get(f2.codename) ?? 0) + 1);
      hp2 = Math.min(p2MaxHp, Math.round(summary.p2RemainingHp + p2MaxHp * healRatio));
      meter2 = Math.min(100, Math.round(summary.p2RemainingMeter + 10));
      idx1 += 1;
      hp1 = undefined;
      meter1 = undefined;
    } else {
      idx1 += 1;
      idx2 += 1;
      hp1 = undefined;
      hp2 = undefined;
      meter1 = undefined;
      meter2 = undefined;
    }
  }

  const team1RemainingCount = Math.max(0, 3 - idx1);
  const team2RemainingCount = Math.max(0, 3 - idx2);
  const winnerTeam: RelayTeamMatchResult['winnerTeam'] =
    team1RemainingCount > team2RemainingCount
      ? 'TEAM_1'
      : team2RemainingCount > team1RemainingCount
        ? 'TEAM_2'
        : 'DRAW';

  let mvpCodename = team1[0].codename;
  let mvpEliminations = 0;
  for (const [name, count] of eliminations.entries()) {
    if (count > mvpEliminations) {
      mvpEliminations = count;
      mvpCodename = name;
    }
  }

  const totalTurns = rounds.reduce((acc, r) => acc + r.summary.totalTurns, 0);

  return {
    matchId,
    affix,
    winnerTeam,
    team1RemainingCount,
    team2RemainingCount,
    totalRounds: rounds.length,
    totalTurns,
    mvpCodename,
    mvpEliminations,
    rounds,
  };
}
