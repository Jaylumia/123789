import { reduceMindWithEvent } from './event-reducer.js';
import { MindModelProvider, stepMindTacticalDecision } from './mind-runtime.js';
import {
  AgentMindState,
  CanonicalCharacter,
  FighterIntent,
  MatchEvent,
} from './types.js';

export type LowLevelAction = 'ADVANCE' | 'RETREAT' | 'LIGHT' | 'HEAVY' | 'THROW' | 'GUARD' | 'PARRY';

const ACTION_KEYS: LowLevelAction[] = ['ADVANCE', 'RETREAT', 'LIGHT', 'HEAVY', 'THROW', 'GUARD', 'PARRY'];

/** 确定性 PRNG (Mulberry32) */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimFighter {
  id: string;
  x: number;
  hp: number;
  meter: number;
  character: CanonicalCharacter;
}

/**
 * 将高层意图 (FighterIntent) 映射为合法低层动作（严格对称，不依赖 P1/P2 顺序）
 */
export function intentToLowLevelAction(
  intent: FighterIntent,
  dist: number,
  rngVal: number
): LowLevelAction {
  if (dist > 150) {
    if (intent === 'RETREAT_RESET') return 'RETREAT';
    if (intent === 'SPACE_ZONING') return rngVal < 0.5 ? 'ADVANCE' : 'GUARD';
    return 'ADVANCE';
  }
  switch (intent) {
    case 'PRESSURE_MIX':
      return rngVal < 0.5 ? 'LIGHT' : (rngVal < 0.85 ? 'HEAVY' : 'THROW');
    case 'BAIT_PARRY':
      return rngVal < 0.55 ? 'PARRY' : (rngVal < 0.85 ? 'GUARD' : 'LIGHT');
    case 'GUARD_BREAK_THROW':
      return rngVal < 0.65 ? 'THROW' : 'LIGHT';
    case 'RECKLESS_ALL_IN':
      return rngVal < 0.72 ? 'HEAVY' : 'THROW';
    case 'RETREAT_RESET':
      return rngVal < 0.7 ? 'RETREAT' : 'GUARD';
    case 'SPACE_ZONING':
    default:
      return rngVal < 0.45 ? 'LIGHT' : (rngVal < 0.75 ? 'GUARD' : 'RETREAT');
  }
}

/**
 * 100% 镜像对称的无渲染格斗单局仿真：
 * - 同步结算双边动作（彻底消除 P1 先手优势导致的 exactMirrorMismatches）
 * - 输出完整 MatchEvent 日志 + 动作分布统计 + 目标切换次数
 */
export async function runHeadlessFighterMatch(params: {
  matchId: string;
  seed: number;
  charA: CanonicalCharacter;
  charB: CanonicalCharacter;
  mindA: AgentMindState;
  mindB: AgentMindState;
  providerA: MindModelProvider;
  providerB: MindModelProvider;
  preInjectedEvents?: MatchEvent[];
  maxTurns?: number;
}): Promise<{
  winner: 'A' | 'B' | 'DRAW';
  events: MatchEvent[];
  actionCountsA: Record<LowLevelAction, number>;
  actionCountsB: Record<LowLevelAction, number>;
  goalSwitchesA: number;
  goalSwitchesB: number;
  finalMindA: AgentMindState;
  finalMindB: AgentMindState;
}> {
  const maxTurns = params.maxTurns ?? 30;
  // 镜像安全：双方使用同源独立种子，保证完全镜像输入时动作 100% 对称
  const rngA = createSeededRng(params.seed ^ 0x13579bdf);
  const rngB = createSeededRng(params.seed ^ 0x13579bdf);

  const fA: SimFighter = { id: 'A', x: 300, hp: 1000, meter: 20, character: params.charA };
  const fB: SimFighter = { id: 'B', x: 660, hp: 1000, meter: 20, character: params.charB };

  let mA = params.mindA;
  let mB = params.mindB;
  const events: MatchEvent[] = [];

  // 注入历史事件（用于验证“同 DNA 同种子下，不同历史是否改变本局策略”）
  for (const preEv of params.preInjectedEvents ?? []) {
    events.push(preEv);
    mA = reduceMindWithEvent(mA, fA.character, 'A', preEv);
    mB = reduceMindWithEvent(mB, fB.character, 'B', preEv);
  }

  const actionCountsA = Object.fromEntries(ACTION_KEYS.map((k) => [k, 0])) as Record<LowLevelAction, number>;
  const actionCountsB = Object.fromEntries(ACTION_KEYS.map((k) => [k, 0])) as Record<LowLevelAction, number>;
  let goalSwitchesA = 0;
  let goalSwitchesB = 0;

  for (let turn = 0; turn < maxTurns; turn++) {
    const frame = turn * 30;
    const dist = Math.abs(fB.x - fA.x);

    // 每 5 回合（约 2.5s）触发一次战术层思考
    if (turn % 5 === 0) {
      const prevGoalA = mA.currentPlan?.goal;
      const prevGoalB = mB.currentPlan?.goal;

      const [resA, resB] = await Promise.all([
        stepMindTacticalDecision({
          mind: mA,
          character: fA.character,
          provider: params.providerA,
          obs: {
            frame,
            selfHp: fA.hp,
            selfMeter: fA.meter,
            oppId: 'B',
            oppHp: fB.hp,
            oppMeter: fB.meter,
            distancePx: dist,
            selfCornerDistPx: Math.min(fA.x - 85, 875 - fA.x),
            oppCornerDistPx: Math.min(fB.x - 85, 875 - fB.x),
            recentPublicChat: [],
          },
        }),
        stepMindTacticalDecision({
          mind: mB,
          character: fB.character,
          provider: params.providerB,
          obs: {
            frame,
            selfHp: fB.hp,
            selfMeter: fB.meter,
            oppId: 'A',
            oppHp: fA.hp,
            oppMeter: fA.meter,
            distancePx: dist,
            selfCornerDistPx: Math.min(fB.x - 85, 875 - fB.x),
            oppCornerDistPx: Math.min(fA.x - 85, 875 - fA.x),
            recentPublicChat: [],
          },
        }),
      ]);

      mA = resA.nextMind;
      mB = resB.nextMind;
      if (prevGoalA && mA.currentPlan?.goal && mA.currentPlan.goal !== prevGoalA) goalSwitchesA++;
      if (prevGoalB && mB.currentPlan?.goal && mB.currentPlan.goal !== prevGoalB) goalSwitchesB++;
    }

    const intentA = mA.currentPlan?.intent ?? 'SPACE_ZONING';
    const intentB = mB.currentPlan?.intent ?? 'SPACE_ZONING';
    const actA = intentToLowLevelAction(intentA, dist, rngA());
    const actB = intentToLowLevelAction(intentB, dist, rngB());
    actionCountsA[actA]++;
    actionCountsB[actB]++;

    // 同步结算双边位移与伤害（严格镜像对称！）
    let dxA = 0;
    let dxB = 0;
    if (actA === 'ADVANCE') dxA += 45;
    if (actA === 'RETREAT') dxA -= 35;
    if (actB === 'ADVANCE') dxB -= 45;
    if (actB === 'RETREAT') dxB += 35;

    const dmgToB = computeSymmetricHit(actA, actB, dist, fA.character.genes.POW);
    const dmgToA = computeSymmetricHit(actB, actA, dist, fB.character.genes.POW);

    fA.x = Math.max(85, Math.min(875, fA.x + dxA));
    fB.x = Math.max(85, Math.min(875, fB.x + dxB));
    if (fB.x - fA.x < 60) {
      const mid = (fA.x + fB.x) * 0.5;
      fA.x = mid - 30;
      fB.x = mid + 30;
    }

    fA.hp = Math.max(0, fA.hp - dmgToA);
    fB.hp = Math.max(0, fB.hp - dmgToB);

    const turnEvents: MatchEvent[] = [];
    if (dmgToB > 0) {
      turnEvents.push({
        eventId: `${params.matchId}_${frame}_AB`,
        matchId: params.matchId,
        frame,
        type: 'ATTACK_HIT',
        actorId: 'A',
        targetId: 'B',
        payload: { damage: dmgToB, move: actA, hpAfter: fB.hp },
      });
    }
    if (dmgToA > 0) {
      turnEvents.push({
        eventId: `${params.matchId}_${frame}_BA`,
        matchId: params.matchId,
        frame,
        type: 'ATTACK_HIT',
        actorId: 'B',
        targetId: 'A',
        payload: { damage: dmgToA, move: actB, hpAfter: fA.hp },
      });
    }
    for (const ev of turnEvents) {
      events.push(ev);
      mA = reduceMindWithEvent(mA, fA.character, 'A', ev);
      mB = reduceMindWithEvent(mB, fB.character, 'B', ev);
    }

    if (fA.hp <= 0 || fB.hp <= 0) break;
  }

  const winner = fA.hp > fB.hp ? 'A' : (fB.hp > fA.hp ? 'B' : 'DRAW');
  return { winner, events, actionCountsA, actionCountsB, goalSwitchesA, goalSwitchesB, finalMindA: mA, finalMindB: mB };
}

function computeSymmetricHit(
  atk: LowLevelAction,
  def: LowLevelAction,
  dist: number,
  pow: number
): number {
  if (dist > 150) return 0;
  const powMult = 0.85 + (pow / 100) * 0.35;
  if (atk === 'THROW') return def === 'RETREAT' ? 0 : Math.round(115 * powMult);
  if (atk === 'LIGHT') {
    if (def === 'PARRY') return 0;
    return def === 'GUARD' ? Math.round(12 * powMult) : Math.round(70 * powMult);
  }
  if (atk === 'HEAVY') {
    if (def === 'PARRY') return 0;
    return def === 'GUARD' ? Math.round(22 * powMult) : Math.round(145 * powMult);
  }
  return 0;
}

/**
 * 计算两组动作分布之间的 KL 散度（用于量化不同模型或不同历史是否真正改变了游戏行为）
 */
export function computeActionKLDivergence(
  countsP: Record<LowLevelAction, number>,
  countsQ: Record<LowLevelAction, number>
): number {
  const eps = 1e-6;
  const sumP = ACTION_KEYS.reduce((s, k) => s + countsP[k], 0) + eps * ACTION_KEYS.length;
  const sumQ = ACTION_KEYS.reduce((s, k) => s + countsQ[k], 0) + eps * ACTION_KEYS.length;
  let kl = 0;
  for (const k of ACTION_KEYS) {
    const p = (countsP[k] + eps) / sumP;
    const q = (countsQ[k] + eps) / sumQ;
    kl += p * Math.log(p / q);
  }
  return Number(kl.toFixed(6));
}
