import {
  ARENA_AFFIXES,
  ArenaAffix,
  createMulberry32,
  FIGHTER_ACTIONS_S1_1 as FIGHTER_ACTIONS,
  FIGHTER_TRAITS,
  FighterActionS1_1 as FighterAction,
  FighterDnaInput,
  FighterTraitId,
  RULESET_S1_1_VERSION,
  simulateFighterMatchS11,
} from '@agent-arena/mode-fighter';

export interface SeatSwapAuditReport {
  rulesetVersion: typeof RULESET_S1_1_VERSION;
  seed: number;
  pairs: number;
  totalMatches: number;
  seatP1Wins: number;
  seatP2Wins: number;
  draws: number;
  seatP1WinRatePct: number;
  seatP2WinRatePct: number;
  seatGapPct: number;
  exactMirrorMismatches: number;
  twoTailedPValue: number;
  passedSymmetryGate: boolean;
}

export interface BatchBalanceReportS11 {
  rulesetVersion: typeof RULESET_S1_1_VERSION;
  seed: number;
  totalMatches: number;
  p1Wins: number;
  p2Wins: number;
  draws: number;
  drawRatePct: number;
  overdriveRatePct: number;
  avgTurns: number;
  medianTurns: number;
  p90Turns: number;
  maxTurns: number;
  replayHashMismatches: number;
  actionUsagePct: Record<FighterAction, number>;
  traitWinRatesPct: Record<FighterTraitId, number>;
  seatSwapAudit: SeatSwapAuditReport;
  passedAllGates: boolean;
}

function sampleGamma(shape: number, next: () => number, gaussian: () => number): number {
  if (shape < 1) {
    const u = Math.max(next(), 1e-12);
    return sampleGamma(shape + 1, next, gaussian) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x = 0;
    let v = 0;
    do {
      x = gaussian();
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = next();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(Math.max(u, 1e-12)) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v;
    }
  }
}

export function generateAuditFighter(index: number, seed: number): FighterDnaInput {
  const rng = createMulberry32(seed);
  const tierRoll = rng.next();
  const alphaTotal = tierRoll < 0.3 ? 15.0 : tierRoll < 0.75 ? 4.5 : 1.6;
  const gammas = Array.from({ length: 6 }, () => sampleGamma(alphaTotal / 6, rng.next, () => rng.gaussian(0, 1)));
  const gSum = gammas.reduce((a, b) => a + b, 0);
  const extras = gammas.map((g) => (g / gSum) * 210);
  const locked = [false, false, false, false, false, false];

  for (let iter = 0; iter < 6; iter++) {
    let overflow = 0;
    for (let i = 0; i < 6; i++) {
      const val = extras[i] ?? 0;
      if (!locked[i] && val > 75) {
        overflow += val - 75;
        extras[i] = 75;
        locked[i] = true;
      }
    }
    if (overflow <= 1e-12) break;
    let openSum = 0;
    let openCount = 0;
    for (let i = 0; i < 6; i++) {
      if (!locked[i]) {
        openSum += extras[i] ?? 0;
        openCount += 1;
      }
    }
    for (let i = 0; i < 6; i++) {
      if (!locked[i]) {
        const cur = extras[i] ?? 0;
        extras[i] = cur + overflow * (openSum > 1e-12 ? cur / openSum : 1 / Math.max(1, openCount));
      }
    }
  }

  const floors = extras.map((v) => Math.min(75, Math.floor(v)));
  const deficit = 210 - floors.reduce((a, b) => a + b, 0);
  const cands = extras
    .map((v, idx) => ({ idx, rem: v - (floors[idx] ?? 0) }))
    .filter((c) => (floors[c.idx] ?? 0) < 75)
    .sort((a, b) => b.rem - a.rem || a.idx - b.idx);

  for (let k = 0; k < deficit; k++) {
    const picked = cands[k];
    if (picked) {
      floors[picked.idx] = (floors[picked.idx] ?? 0) + 1;
    }
  }

  const clampPersona = (v: number): number => Math.max(-100, Math.min(100, Math.round(v)));
  const traitIdx = Math.floor(rng.next() * FIGHTER_TRAITS.length);
  const trait_id: FighterTraitId = FIGHTER_TRAITS[traitIdx] ?? 'GLASS_CANNON';

  return {
    character_id: `audit_chr_${index}`,
    codename: `试炼体#${index}`,
    stats: {
      POW: 15 + (floors[0] ?? 0),
      AGI: 15 + (floors[1] ?? 0),
      VIT: 15 + (floors[2] ?? 0),
      TEC: 15 + (floors[3] ?? 0),
      INT: 15 + (floors[4] ?? 0),
      LCK: 15 + (floors[5] ?? 0),
    },
    persona: {
      aggression: clampPersona(rng.gaussian(0, 42)),
      altruism: clampPersona(rng.gaussian(0, 42)),
      risk_tolerance: clampPersona(rng.gaussian(0, 42)),
      tilt_resistance: clampPersona(rng.gaussian(0, 42)),
    },
    trait_id,
  };
}

function erfcApprox(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? r : 2 - r;
}

/**
 * 200 组配对换位镜像审计（彻底消除抽样噪声，检测任何隐性 P1/P2 引擎偏置）
 */
export function runSeatSwapAuditS11(pairs = 200, seed = 20261223): SeatSwapAuditReport {
  const rng = createMulberry32(seed);
  let seatP1Wins = 0;
  let seatP2Wins = 0;
  let draws = 0;
  let exactMirrorMismatches = 0;

  for (let i = 0; i < pairs; i++) {
    const fA = generateAuditFighter(i * 2, (seed + i * 31 + 1) >>> 0);
    const fB = generateAuditFighter(i * 2 + 1, (seed + i * 31 + 2) >>> 0);
    const affix: ArenaAffix = ARENA_AFFIXES[Math.floor(rng.next() * ARENA_AFFIXES.length)] ?? 'STANDARD_GRID';
    const seedA = (seed + 700000 + i * 2) >>> 0;
    const seedB = (seed + 700000 + i * 2 + 1) >>> 0;

    const m1 = simulateFighterMatchS11(fA, fB, { affix, seedP1: seedA, seedP2: seedB, keepFrames: false });
    const m2 = simulateFighterMatchS11(fB, fA, { affix, seedP1: seedB, seedP2: seedA, keepFrames: false });

    const expectedM2Winner = m1.winner === 'P1' ? 'P2' : m1.winner === 'P2' ? 'P1' : 'DRAW';
    if (m2.winner !== expectedM2Winner || m1.totalTurns !== m2.totalTurns) {
      exactMirrorMismatches += 1;
    }

    for (const w of [m1.winner, m2.winner]) {
      if (w === 'P1') seatP1Wins += 1;
      else if (w === 'P2') seatP2Wins += 1;
      else draws += 1;
    }
  }

  const decisive = seatP1Wins + seatP2Wins;
  const seatP1WinRatePct = decisive > 0 ? Number(((seatP1Wins / decisive) * 100).toFixed(2)) : 50;
  const seatP2WinRatePct = decisive > 0 ? Number(((seatP2Wins / decisive) * 100).toFixed(2)) : 50;
  const seatGapPct = Number(Math.abs(seatP1WinRatePct - seatP2WinRatePct).toFixed(2));
  const zStat = decisive > 0 ? Math.abs(seatP1Wins - decisive * 0.5) / Math.sqrt(decisive * 0.25) : 0;
  const twoTailedPValue = Number(erfcApprox(zStat / Math.SQRT2).toFixed(4));

  return {
    rulesetVersion: RULESET_S1_1_VERSION,
    seed,
    pairs,
    totalMatches: pairs * 2,
    seatP1Wins,
    seatP2Wins,
    draws,
    seatP1WinRatePct,
    seatP2WinRatePct,
    seatGapPct,
    exactMirrorMismatches,
    twoTailedPValue,
    passedSymmetryGate: seatGapPct <= 2.5 && exactMirrorMismatches === 0,
  };
}

/**
 * 单进程流式 2000 局平衡实验室（零子进程、零大回放内存常驻、绕开 Windows 管道限制）
 */
export function runBatchBalanceLabS11(
  matches = 2000,
  seed = 20261223,
  seatSwapPairs = 200
): BatchBalanceReportS11 {
  const rng = createMulberry32(seed);
  let p1Wins = 0;
  let p2Wins = 0;
  let draws = 0;
  let overdriveMatches = 0;
  let replayHashMismatches = 0;
  const turns: number[] = [];

  const actionTotals: Record<FighterAction, number> = {
    ADVANCE: 0,
    RETREAT: 0,
    DASH_IN: 0,
    LIGHT_STRIKE: 0,
    HEAVY_STRIKE: 0,
    LOW_SWEEP: 0,
    ANTI_AIR: 0,
    THROW: 0,
    GUARD: 0,
    PARRY: 0,
    BURST_SPECIAL: 0,
    OVERDRIVE_ULT: 0,
  };

  const traitWins: Record<FighterTraitId, number> = {
    GLASS_CANNON: 0,
    GREEDY_HANDS: 0,
    LAST_STAND_BERSERKER: 0,
    BLOOD_PACT_GAMBLER: 0,
    MOMENTUM_ENGINE: 0,
    IRON_TURTLE: 0,
    CHAOS_CATALYST: 0,
    VENGEANCE_MARK: 0,
  };
  const traitApps: Record<FighterTraitId, number> = { ...traitWins };

  for (let i = 0; i < matches; i++) {
    const f1 = generateAuditFighter(i * 2, (seed + 10000 + i * 2) >>> 0);
    const f2 = generateAuditFighter(i * 2 + 1, (seed + 10000 + i * 2 + 1) >>> 0);
    const affix: ArenaAffix = ARENA_AFFIXES[Math.floor(rng.next() * ARENA_AFFIXES.length)] ?? 'STANDARD_GRID';
    const s1 = (seed + 100000 + i * 2) >>> 0;
    const s2 = (seed + 100000 + i * 2 + 1) >>> 0;

    const res = simulateFighterMatchS11(f1, f2, { affix, seedP1: s1, seedP2: s2, keepFrames: false });

    // 每 25 局抽检一次确定性重演哈希一致性，零内存堆积
    if (i % 25 === 0) {
      const verify = simulateFighterMatchS11(f1, f2, { affix, seedP1: s1, seedP2: s2, keepFrames: false });
      if (verify.finalStateHash !== res.finalStateHash) {
        replayHashMismatches += 1;
      }
    }

    if (res.winner === 'P1') {
      p1Wins += 1;
      traitWins[f1.trait_id] += 1;
    } else if (res.winner === 'P2') {
      p2Wins += 1;
      traitWins[f2.trait_id] += 1;
    } else {
      draws += 1;
    }
    traitApps[f1.trait_id] += 1;
    traitApps[f2.trait_id] += 1;

    if (res.overdriveTriggered) overdriveMatches += 1;
    turns.push(res.totalTurns);

    for (const act of FIGHTER_ACTIONS) {
      actionTotals[act] += res.p1Stats.actionCounts[act] + res.p2Stats.actionCounts[act];
    }
  }

  turns.sort((a, b) => a - b);
  const totalActions = Object.values(actionTotals).reduce((a, b) => a + b, 0);
  const actionUsagePct = { ...actionTotals };
  for (const act of FIGHTER_ACTIONS) {
    actionUsagePct[act] = totalActions > 0 ? Number(((actionTotals[act] / totalActions) * 100).toFixed(2)) : 0;
  }

  const traitWinRatesPct = { ...traitWins };
  for (const tr of FIGHTER_TRAITS) {
    traitWinRatesPct[tr] = traitApps[tr] > 0 ? Number(((traitWins[tr] / traitApps[tr]) * 100).toFixed(2)) : 0;
  }

  const avgTurns = Number((turns.reduce((a, b) => a + b, 0) / Math.max(1, turns.length)).toFixed(2));
  const medianTurns = turns[Math.floor(turns.length / 2)] ?? 0;
  const p90Turns = turns[Math.floor(turns.length * 0.9)] ?? 0;
  const maxTurns = turns[turns.length - 1] ?? 0;
  const drawRatePct = Number(((draws / Math.max(1, matches)) * 100).toFixed(2));
  const overdriveRatePct = Number(((overdriveMatches / Math.max(1, matches)) * 100).toFixed(2));

  const seatSwapAudit = runSeatSwapAuditS11(seatSwapPairs, seed ^ 0x13579bdf);

  const passedAllGates =
    replayHashMismatches === 0 &&
    seatSwapAudit.passedSymmetryGate &&
    avgTurns >= 55 &&
    avgTurns <= 95 &&
    drawRatePct <= 5.0;

  return {
    rulesetVersion: RULESET_S1_1_VERSION,
    seed,
    totalMatches: matches,
    p1Wins,
    p2Wins,
    draws,
    drawRatePct,
    overdriveRatePct,
    avgTurns,
    medianTurns,
    p90Turns,
    maxTurns,
    replayHashMismatches,
    actionUsagePct,
    traitWinRatesPct,
    seatSwapAudit,
    passedAllGates,
  };
}

