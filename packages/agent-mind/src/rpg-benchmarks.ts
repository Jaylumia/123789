import { createSeededRng } from './fighter-harness.js';
import { CanonicalCharacter } from './types.js';

export interface LegionTdCharacterMetrics {
  characterId: string;
  codename: string;
  matches: number;
  avgFinalWorkers: number;
  avgBigSends: number;
  avgLeaks: number;
  avgKingUpgrades: number;
  winRate: number;
}

export interface LegionTdBenchmarkReport {
  matches: number;
  blueWins: number;
  redWins: number;
  byCharacter: LegionTdCharacterMetrics[];
}

/**
 * Phase 21: 《星穹军团 TD》无渲染 4v4 社会博弈批测器
 * 验证同一套 CanonicalCharacter 的 4 轴人格与价值冲突层级，是否在 4v4 经济/发怪/保国王中产生显著分化
 */
export function runLegionTdSocialBenchmark(params: {
  roster8: CanonicalCharacter[];
  seeds: number[];
  maxWaves?: number;
}): LegionTdBenchmarkReport {
  if (params.roster8.length < 8) {
    throw new Error('Legion TD benchmark requires 8 CanonicalCharacters (4v4)');
  }
  const maxWaves = params.maxWaves ?? 8;
  const stats = params.roster8.slice(0, 8).map((c) => ({
    characterId: c.characterId,
    codename: c.codename,
    wins: 0,
    totalWorkers: 0,
    totalBigSends: 0,
    totalLeaks: 0,
    totalKingUpgrades: 0,
  }));

  let blueWins = 0;
  let redWins = 0;

  for (const seed of params.seeds) {
    const rng = createSeededRng(seed ^ 0x51a7c3);
    const kingHp = { ALPHA: 2500, BETA: 2500 };

    const lanes = params.roster8.slice(0, 8).map((ch, idx) => ({
      idx,
      team: (idx < 4 ? 'ALPHA' : 'BETA') as 'ALPHA' | 'BETA',
      ch,
      gold: 210,
      lumber: 30,
      workers: 2,
      income: 15,
      defensePower: 130,
      bigSends: 0,
      leaks: 0,
      kingUpgrades: 0,
      pendingMercPower: 0,
    }));

    for (let wave = 1; wave <= maxWaves; wave++) {
      const baseWavePower = 110 + wave * 68;
      // 1. 筹备期决策：高 pride/vengeance 偏攒木偷家，高 aggression/LCK 偏贪农民，高 loyalty 偏稳健守线与升国王
      for (const l of lanes) {
        l.lumber += l.workers * 16;
        const greedScore = (l.ch.axes.aggression + 100) / 200 * 0.5 + (l.ch.genes.LCK / 100) * 0.5;
        const loyaltyScore = l.ch.values.loyalty / 100;
        const saveScore = (l.ch.values.vengeance + l.ch.values.pride) / 200;

        if (greedScore > 0.58 && l.workers < 7 && l.gold >= 50) {
          l.gold -= 50;
          l.workers++;
        } else if (l.workers < 4 && l.gold >= 50 && l.defensePower >= baseWavePower * 0.9) {
          l.gold -= 50;
          l.workers++;
        }

        // 剩余金币投入防线兵力
        const spendGold = Math.floor(l.gold / 65) * 65;
        l.gold -= spendGold;
        l.defensePower += spendGold * (0.95 + (l.ch.genes.TEC / 100) * 0.35);

        // 能源木分配：保国王 vs 攒木发大怪 vs 滚雪球发小怪
        const opp = lanes[(l.idx + 4) % 8]!;
        if ((loyaltyScore >= 0.72 || kingHp[l.team] < 1600) && l.lumber >= 35) {
          l.lumber -= 35;
          kingHp[l.team] = Math.min(3500, kingHp[l.team] + 280);
          l.kingUpgrades++;
        } else if (saveScore >= 0.68) {
          if (l.lumber >= 80 && (wave % 2 === 1 || l.lumber >= 140)) {
            const bigCost = l.lumber >= 140 ? 140 : 80;
            l.lumber -= bigCost;
            l.income += bigCost === 140 ? 42 : 24;
            l.bigSends++;
            opp.pendingMercPower += bigCost === 140 ? 220 : 120;
          }
        } else if (l.lumber >= 25) {
          const spent = Math.floor(l.lumber / 25) * 25;
          l.lumber -= spent;
          l.income += Math.round(spent * 0.3);
          opp.pendingMercPower += spent * 1.1;
        }
      }

      // 2. 战斗结算：比较每条线防线战力与（标准波次 + 对面雇佣怪）
      for (const l of lanes) {
        const threat = baseWavePower + l.pendingMercPower + (rng() - 0.5) * 35;
        l.pendingMercPower = 0;
        if (l.defensePower < threat) {
          const leakSeverity = Math.max(1, Math.ceil((threat - l.defensePower) / 65));
          l.leaks += leakSeverity;
          kingHp[l.team] = Math.max(0, kingHp[l.team] - leakSeverity * 115);
        }
        l.gold += 85 + wave * 18 + l.income;
      }

      if (kingHp.ALPHA <= 0 || kingHp.BETA <= 0) break;
    }

    const winnerTeam = kingHp.ALPHA >= kingHp.BETA ? 'ALPHA' : 'BETA';
    if (winnerTeam === 'ALPHA') blueWins++;
    else redWins++;

    for (const l of lanes) {
      const st = stats[l.idx]!;
      if (l.team === winnerTeam) st.wins++;
      st.totalWorkers += l.workers;
      st.totalBigSends += l.bigSends;
      st.totalLeaks += l.leaks;
      st.totalKingUpgrades += l.kingUpgrades;
    }
  }

  const n = Math.max(1, params.seeds.length);
  return {
    matches: params.seeds.length,
    blueWins,
    redWins,
    byCharacter: stats.map((st) => ({
      characterId: st.characterId,
      codename: st.codename,
      matches: params.seeds.length,
      avgFinalWorkers: Number((st.totalWorkers / n).toFixed(2)),
      avgBigSends: Number((st.totalBigSends / n).toFixed(2)),
      avgLeaks: Number((st.totalLeaks / n).toFixed(2)),
      avgKingUpgrades: Number((st.totalKingUpgrades / n).toFixed(2)),
      winRate: Number((st.wins / n).toFixed(4)),
    })),
  };
}

export interface ShelterCharacterMetrics {
  characterId: string;
  codename: string;
  matches: number;
  avgPublicContrib: number;
  avgFinalGunLv: number;
  avgAirdropsTaken: number;
  avgSelfishIncidents: number;
}

export interface ZombieShelterBenchmarkReport {
  matches: number;
  survivalRate: number;
  avgDaysSurvived: number;
  byCharacter: ShelterCharacterMetrics[];
}

/**
 * Phase 21: 《孤镇尸潮》无渲染 4 人公私博弈批测器
 * 验证同一套 CanonicalCharacter 在“捐物资修墙建塔 vs 私吞物资升神枪/抢空投”中的人格分化
 */
export function runZombieShelterSocialBenchmark(params: {
  roster4: CanonicalCharacter[];
  seeds: number[];
  maxDays?: number;
}): ZombieShelterBenchmarkReport {
  if (params.roster4.length < 4) {
    throw new Error('Zombie Shelter benchmark requires 4 CanonicalCharacters');
  }
  const maxDays = params.maxDays ?? 5;
  const stats = params.roster4.slice(0, 4).map((c) => ({
    characterId: c.characterId,
    codename: c.codename,
    totalContrib: 0,
    totalGunLv: 0,
    totalAirdrops: 0,
    totalSelfish: 0,
  }));

  let survivedCount = 0;
  let totalDays = 0;

  for (const seed of params.seeds) {
    const rng = createSeededRng(seed ^ 0x9e3779);
    let wallHp = 2000;
    let coreHp = 1500;
    let turrets = 0;

    const svs = params.roster4.slice(0, 4).map((ch, idx) => ({
      idx,
      ch,
      wood: 35,
      scrap: 25,
      gunLv: 1,
      contrib: 0,
      airdrops: 0,
      selfishIncidents: 0,
    }));

    let dayReached = 0;
    for (let day = 1; day <= maxDays; day++) {
      dayReached = day;
      // 1. 白天搜刮与唯一黄金空投争抢（高 greed/AGI 更积极抢空投）
      const airdropScores = svs.map((s) => ({
        s,
        score: (100 - s.ch.values.loyalty) * 0.6 + s.ch.genes.AGI * 0.4 + rng() * 25,
      }));
      airdropScores.sort((a, b) => b.score - a.score);
      const dropWinner = airdropScores[0]!.s;
      dropWinner.wood += 40;
      dropWinner.scrap += 60;
      dropWinner.gunLv = Math.min(5, dropWinner.gunLv + 1);
      dropWinner.airdrops++;

      for (const s of svs) {
        s.wood += 30 + Math.round(rng() * 15);
        s.scrap += 25 + Math.round(rng() * 15);

        const loyalty = s.ch.values.loyalty;
        const prideOrGreed = (100 - loyalty) * 0.6 + s.ch.values.pride * 0.4;

        if (loyalty >= 68) {
          if (wallHp < 2000 && s.wood >= 25) {
            s.wood -= 25;
            wallHp = Math.min(2400, wallHp + 320);
            s.contrib += 30;
          }
          if (turrets < 4 && s.wood >= 25 && s.scrap >= 25) {
            s.wood -= 25;
            s.scrap -= 25;
            turrets++;
            s.contrib += 50;
          }
        } else if (prideOrGreed >= 60) {
          if (s.scrap >= 30 && s.gunLv < 5) {
            s.scrap -= 30;
            s.gunLv++;
            if (wallHp < 1500 && s.contrib === 0) {
              s.selfishIncidents++;
            }
          }
        } else {
          if (wallHp < 1600 && s.wood >= 25) {
            s.wood -= 25;
            wallHp = Math.min(2400, wallHp + 320);
            s.contrib += 30;
          } else if (s.scrap >= 30 && s.gunLv < 5) {
            s.scrap -= 30;
            s.gunLv++;
          }
        }
      }

      // 2. 夜晚尸潮攻防结算
      const zombieAttack = 380 + day * 240 + (day === 3 || day === 5 ? 360 : 0);
      const teamFirepower =
        turrets * 140 + svs.reduce((sum, s) => sum + 95 + s.gunLv * 65, 0);
      const netDamage = Math.max(0, zombieAttack - teamFirepower * 0.65);

      if (wallHp >= netDamage) {
        wallHp -= netDamage;
      } else {
        const overflow = netDamage - wallHp;
        wallHp = 0;
        coreHp = Math.max(0, coreHp - overflow);
      }

      if (coreHp <= 0) break;
    }

    totalDays += dayReached;
    if (coreHp > 0) survivedCount++;

    for (const s of svs) {
      const st = stats[s.idx]!;
      st.totalContrib += s.contrib;
      st.totalGunLv += s.gunLv;
      st.totalAirdrops += s.airdrops;
      st.totalSelfish += s.selfishIncidents;
    }
  }

  const n = Math.max(1, params.seeds.length);
  return {
    matches: params.seeds.length,
    survivalRate: Number((survivedCount / n).toFixed(4)),
    avgDaysSurvived: Number((totalDays / n).toFixed(2)),
    byCharacter: stats.map((st) => ({
      characterId: st.characterId,
      codename: st.codename,
      matches: params.seeds.length,
      avgPublicContrib: Number((st.totalContrib / n).toFixed(2)),
      avgFinalGunLv: Number((st.totalGunLv / n).toFixed(2)),
      avgAirdropsTaken: Number((st.totalAirdrops / n).toFixed(2)),
      avgSelfishIncidents: Number((st.totalSelfish / n).toFixed(2)),
    })),
  };
}
