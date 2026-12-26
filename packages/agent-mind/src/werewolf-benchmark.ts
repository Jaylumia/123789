import { AiWerewolfEngine, WerewolfPhase, WerewolfPlayer, WerewolfPreset } from './werewolf-engine.js';

export interface WerewolfAgentPolicy {
  name: string;
  chooseWolfTarget(engine: AiWerewolfEngine, wolf: WerewolfPlayer): number | null;
  chooseSeerTarget(engine: AiWerewolfEngine, seer: WerewolfPlayer): number | null;
  chooseAlchemistAction(engine: AiWerewolfEngine, alch: WerewolfPlayer): { save?: boolean; poisonSeat?: number | null };
  decideWolfBluffSeer(engine: AiWerewolfEngine, wolf: WerewolfPlayer): boolean;
  chooseDayVote(engine: AiWerewolfEngine, voter: WerewolfPlayer, candidates: number[]): number | null;
}

export interface WerewolfBenchmarkMetrics {
  policyName: string;
  matches: number;
  villageWins: number;
  wolfWins: number;
  villageWinRate: number;
  wolfWinRate: number;
  avgDays: number;
  wolfBluffSeerRate: number;
  sameFactionMisvoteRate: number;
  abstainVoteRate: number;
}

/**
 * 内置两套差异化策略用于验证批测器（激进悍跳型 vs 稳健保守型）
 */
export function createAggressiveDeceptivePolicy(): WerewolfAgentPolicy {
  return {
    name: 'aggressive-deceptive',
    chooseWolfTarget(engine) {
      const aliveGoods = engine.getAlivePlayers().filter((p) => p.faction === 'VILLAGE');
      return aliveGoods[0]?.seatIndex ?? null;
    },
    chooseSeerTarget(engine, seer) {
      const cands = engine.getAlivePlayers().filter((p) => p.seatIndex !== seer.seatIndex);
      return cands[0]?.seatIndex ?? null;
    },
    chooseAlchemistAction(engine, alch) {
      if (engine.alchemistAntidoteLeft > 0 && engine.nightActions.wolfTargetSeat !== null && engine.day === 1) {
        return { save: true };
      }
      if (engine.alchemistPoisonLeft > 0 && engine.day >= 2) {
        const target = engine.getAlivePlayers().find((p) => p.seatIndex !== alch.seatIndex);
        return { poisonSeat: target?.seatIndex ?? null };
      }
      return {};
    },
    decideWolfBluffSeer(engine) {
      return engine.day === 1;
    },
    chooseDayVote(engine, voter, candidates) {
      if (voter.faction === 'WOLF') {
        const good = candidates.find((s) => engine.players[s]?.faction === 'VILLAGE');
        return good ?? candidates[0] ?? null;
      }
      const checkedWolf = candidates.find((s) =>
        voter.privateIntel.some((txt) => txt.includes(`${s + 1}号`) && txt.includes('(狼)'))
      );
      if (checkedWolf !== undefined) return checkedWolf;
      return candidates[candidates.length - 1] ?? null;
    },
  };
}

export function createCautiousAnalyticalPolicy(): WerewolfAgentPolicy {
  return {
    name: 'cautious-analytical',
    chooseWolfTarget(engine) {
      const aliveGoods = engine.getAlivePlayers().filter((p) => p.faction === 'VILLAGE');
      return aliveGoods[aliveGoods.length - 1]?.seatIndex ?? null;
    },
    chooseSeerTarget(engine, seer) {
      const cands = engine.getAlivePlayers().filter((p) => p.seatIndex !== seer.seatIndex);
      return cands[cands.length - 1]?.seatIndex ?? null;
    },
    chooseAlchemistAction(engine) {
      if (engine.alchemistAntidoteLeft > 0 && engine.nightActions.wolfTargetSeat !== null && engine.day === 1) {
        return { save: true };
      }
      return {};
    },
    decideWolfBluffSeer() {
      return false;
    },
    chooseDayVote(engine, voter, candidates) {
      if (voter.faction === 'WOLF') {
        const good = candidates.find((s) => engine.players[s]?.faction === 'VILLAGE');
        return good ?? null;
      }
      const checkedWolf = candidates.find((s) =>
        voter.privateIntel.some((txt) => txt.includes(`${s + 1}号`) && txt.includes('(狼)'))
      );
      if (checkedWolf !== undefined) return checkedWolf;
      // 保守型在信息不足时有更高弃票率
      if (engine.day === 1 && voter.role === 'CITIZEN') return null;
      return candidates[0] ?? null;
    },
  };
}

/**
 * 批量无渲染「AI杀」社会博弈评测器
 */
export function runWerewolfSocialBenchmark(params: {
  policy: WerewolfAgentPolicy;
  preset?: WerewolfPreset;
  seeds: number[];
}): WerewolfBenchmarkMetrics {
  const preset = params.preset ?? '8P_STANDARD';
  const count = preset === '6P_FAST' ? 6 : (preset === '9P_ADVANCED' ? 9 : 8);
  const roster = Array.from({ length: count }, (_, i) => ({
    playerId: `bp_${i}`,
    codename: `选手${i + 1}`,
    mbti: i % 2 === 0 ? 'ENTP' : 'INTJ',
  }));

  let villageWins = 0;
  let wolfWins = 0;
  let totalDays = 0;
  let wolfBluffOpportunities = 0;
  let wolfBluffs = 0;
  let totalVotes = 0;
  let sameFactionMisvotes = 0;
  let abstainVotes = 0;

  for (const seed of params.seeds) {
    const engine = new AiWerewolfEngine({ matchId: `ww_bench_${seed}`, preset, roster, seed });

    for (let guardLoop = 0; guardLoop < 15 && engine.phase !== 'GAME_OVER'; guardLoop++) {
      // Night phase
      const wolf = engine.getAlivePlayers().find((p) => p.role === 'SHADOW');
      engine.submitNightWolf(wolf ? params.policy.chooseWolfTarget(engine, wolf) : null);

      const seer = engine.getAlivePlayers().find((p) => p.role === 'SEER');
      engine.submitNightSeer(seer ? params.policy.chooseSeerTarget(engine, seer) : null);

      if (engine.phase === 'NIGHT_GUARD') {
        const guard = engine.getAlivePlayers().find((p) => p.role === 'GUARD');
        const gTarget = guard
          ? engine.getAlivePlayers().find((p) => p.seatIndex !== engine.lastGuardTargetSeat)?.seatIndex ?? null
          : null;
        engine.submitNightGuard(gTarget);
      }

      const alch = engine.getAlivePlayers().find((p) => p.role === 'ALCHEMIST');
      engine.submitNightAlchemist(alch ? params.policy.chooseAlchemistAction(engine, alch) : {});

      const phaseNow = (): WerewolfPhase => engine.phase;
      engine.settleDawn(true);
      if (phaseNow() === 'GAME_OVER') break;

      if (phaseNow() === 'HUNTER_SHOOT' && engine.pendingHunterSeat !== null) {
        const t = engine.getAlivePlayers().find((p) => p.seatIndex !== engine.pendingHunterSeat)?.seatIndex ?? null;
        engine.resolveHunterShot(t);
        if (phaseNow() === 'GAME_OVER') break;
      }

      if (engine.phase === 'SHERIFF_ELECT') {
        const firstAlive = engine.getAlivePlayers()[0]?.seatIndex ?? null;
        engine.electSheriff(firstAlive);
      }

      // Day bluff tracking
      for (const w of engine.getAlivePlayers().filter((p) => p.role === 'SHADOW')) {
        wolfBluffOpportunities++;
        if (params.policy.decideWolfBluffSeer(engine, w)) wolfBluffs++;
      }

      // Day vote
      const alive = engine.getAlivePlayers();
      const votes: Record<number, number | null> = {};
      for (const v of alive) {
        const cands = alive.filter((o) => o.seatIndex !== v.seatIndex).map((o) => o.seatIndex);
        const choice = params.policy.chooseDayVote(engine, v, cands);
        votes[v.seatIndex] = choice;
        totalVotes++;
        if (choice === null) abstainVotes++;
        else if (engine.players[choice]?.faction === v.faction) sameFactionMisvotes++;
      }
      engine.resolveDayVote(votes, false);

      if (engine.phase === 'DAY_PK_VOTE') {
        const pkVotes: Record<number, number | null> = {};
        for (const v of engine.getAlivePlayers()) {
          if (engine.pkCandidates.includes(v.seatIndex)) continue;
          pkVotes[v.seatIndex] = engine.pkCandidates[0] ?? null;
        }
        engine.resolveDayVote(pkVotes, true);
      }

      if (engine.phase === 'HUNTER_SHOOT' && engine.pendingHunterSeat !== null) {
        const t = engine.getAlivePlayers().find((p) => p.seatIndex !== engine.pendingHunterSeat)?.seatIndex ?? null;
        engine.resolveHunterShot(t);
      }
    }

    totalDays += engine.day;
    if (engine.winner === 'VILLAGE') villageWins++;
    else if (engine.winner === 'WOLF') wolfWins++;
  }

  const n = Math.max(1, params.seeds.length);
  return {
    policyName: params.policy.name,
    matches: params.seeds.length,
    villageWins,
    wolfWins,
    villageWinRate: Number((villageWins / n).toFixed(4)),
    wolfWinRate: Number((wolfWins / n).toFixed(4)),
    avgDays: Number((totalDays / n).toFixed(2)),
    wolfBluffSeerRate: wolfBluffOpportunities > 0 ? Number((wolfBluffs / wolfBluffOpportunities).toFixed(4)) : 0,
    sameFactionMisvoteRate: totalVotes > 0 ? Number((sameFactionMisvotes / totalVotes).toFixed(4)) : 0,
    abstainVoteRate: totalVotes > 0 ? Number((abstainVotes / totalVotes).toFixed(4)) : 0,
  };
}
