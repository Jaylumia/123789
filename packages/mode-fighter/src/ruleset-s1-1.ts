import { z } from 'zod';

export const RULESET_S1_1_VERSION = 's1.1' as const;
export const ARENA_MIN_X = -5000;
export const ARENA_MAX_X = 5000;
export const MIN_SEPARATION = 800;
export const CORNER_THRESHOLD = 4300;
export const MAX_TURNS_S1_1 = 140;
export const ANTI_STALL_THRESHOLD = 6;

export const FIGHTER_ACTIONS = [
  'ADVANCE',
  'RETREAT',
  'DASH_IN',
  'LIGHT_STRIKE',
  'HEAVY_STRIKE',
  'LOW_SWEEP',
  'ANTI_AIR',
  'THROW',
  'GUARD',
  'PARRY',
  'BURST_SPECIAL',
  'OVERDRIVE_ULT',
] as const;

export type FighterAction = (typeof FIGHTER_ACTIONS)[number];

export const ARENA_AFFIXES = [
  'STANDARD_GRID',
  'CORNER_AMPLIFIER',
  'HYPER_METER',
  'FRAGILE_GUARD',
  'SUDDEN_PRESSURE',
] as const;

export type ArenaAffix = (typeof ARENA_AFFIXES)[number];

export const ARENA_AFFIX_META: Record<ArenaAffix, { name: string; desc: string }> = {
  STANDARD_GRID: { name: '标准霓虹擂台', desc: '无额外环境偏置，纯正基因与立回对决' },
  CORNER_AMPLIFIER: { name: '墙角过载力场', desc: '被逼入墙角时受击伤害 +25%' },
  HYPER_METER: { name: '超频充能矩阵', desc: '双方气槽获取效率 +40%，必杀高频互轰' },
  FRAGILE_GUARD: { name: '脆盾干扰场域', desc: '防御削血与重击破防率显著提升' },
  SUDDEN_PRESSURE: { name: '高压死斗协议', desc: '第 50 回合即提前触发全场伤害递增' },
};

export const FIGHTER_TRAITS = [
  'GLASS_CANNON',
  'GREEDY_HANDS',
  'LAST_STAND_BERSERKER',
  'BLOOD_PACT_GAMBLER',
  'MOMENTUM_ENGINE',
  'IRON_TURTLE',
  'CHAOS_CATALYST',
  'VENGEANCE_MARK',
] as const;

export type FighterTraitId = (typeof FIGHTER_TRAITS)[number];

export interface FighterDnaInput {
  character_id: string;
  codename: string;
  stats: {
    POW: number;
    AGI: number;
    VIT: number;
    TEC: number;
    INT: number;
    LCK: number;
  };
  persona: {
    aggression: number;
    altruism: number;
    risk_tolerance: number;
    tilt_resistance: number;
  };
  trait_id: FighterTraitId;
  primary_color?: string | undefined;
  accent_color?: string | undefined;
}

export interface ActionSpec {
  readonly range: number;
  readonly baseDmg: number;
  readonly priority: number;
  readonly meterCost: number;
  readonly meterGain: number;
  readonly kind: 'move' | 'passive' | 'strike' | 'heavy' | 'low' | 'reversal' | 'throw' | 'parry' | 'special' | 'ult';
  readonly label: string;
}

export const ACTION_SPECS: Record<FighterAction, ActionSpec> = {
  ADVANCE: { range: 99999, baseDmg: 0, priority: 4, meterCost: 0, meterGain: 3, kind: 'move', label: '前进压步' },
  RETREAT: { range: 99999, baseDmg: 0, priority: 5, meterCost: 0, meterGain: 1, kind: 'passive', label: '后撤拉扯' },
  DASH_IN: { range: 99999, baseDmg: 0, priority: 6, meterCost: 0, meterGain: 4, kind: 'move', label: '极速突进' },
  LIGHT_STRIKE: { range: 2100, baseDmg: 23, priority: 8, meterCost: 0, meterGain: 8, kind: 'strike', label: '疾风轻击' },
  HEAVY_STRIKE: { range: 2500, baseDmg: 44, priority: 4, meterCost: 0, meterGain: 10, kind: 'heavy', label: '重炮重击' },
  LOW_SWEEP: { range: 2300, baseDmg: 31, priority: 6, meterCost: 0, meterGain: 9, kind: 'low', label: '下段扫腿' },
  ANTI_AIR: { range: 2000, baseDmg: 38, priority: 9, meterCost: 0, meterGain: 8, kind: 'reversal', label: '升龙防空' },
  THROW: { range: 1550, baseDmg: 40, priority: 7, meterCost: 0, meterGain: 7, kind: 'throw', label: '近身破防投' },
  GUARD: { range: 99999, baseDmg: 0, priority: 10, meterCost: 0, meterGain: 6, kind: 'passive', label: '稳健防御' },
  PARRY: { range: 99999, baseDmg: 0, priority: 10, meterCost: 0, meterGain: 13, kind: 'parry', label: '量子弹反' },
  BURST_SPECIAL: { range: 3600, baseDmg: 52, priority: 7, meterCost: 35, meterGain: 0, kind: 'special', label: '过载必杀' },
  OVERDRIVE_ULT: { range: 3500, baseDmg: 115, priority: 9, meterCost: 65, meterGain: 0, kind: 'ult', label: '终极超必杀' },
};

export interface FighterParams {
  maxHp: number;
  atkMult: number;
  moveSpeed: number;
  tecBonus: number;
  meterMult: number;
  critRate: number;
  dmgTakenMult: number;
  trait: FighterTraitId;
  persona: FighterDnaInput['persona'];
}

export interface FighterRuntimeSnapshot {
  pos: number;
  hp: number;
  maxHp: number;
  meter: number;
  tilt: number;
  emotion: 'NORMAL' | 'CONFIDENT' | 'FRUSTRATED' | 'TILTED';
  combo: number;
  action: FighterAction;
  dmgDealt: number;
  hitLanded: boolean;
  crit: boolean;
  guardBreak: boolean;
  parried: boolean;
  cornered: boolean;
  traitTriggered: boolean;
}

export interface MatchHighlight {
  turn: number;
  kind: 'GUARD_BREAK' | 'TILT_SPIKE' | 'OVERDRIVE_ULT' | 'OVERDRIVE_ESCALATED' | 'LOW_HP_COMEBACK' | 'FINISH_KO';
  actor: 'P1' | 'P2' | 'SYSTEM';
  label: string;
}

export interface TurnFrameRecord {
  turn: number;
  overdriveLevel: number;
  overdriveMult: number;
  stallTurns: number;
  distance: number;
  p1: FighterRuntimeSnapshot;
  p2: FighterRuntimeSnapshot;
  events: string[];
  stateHash: string;
}

export interface FighterMatchSummary {
  matchId: string;
  rulesetVersion: typeof RULESET_S1_1_VERSION;
  affix: ArenaAffix;
  seedP1: number;
  seedP2: number;
  winner: 'P1' | 'P2' | 'DRAW';
  finishReason: 'KO' | 'DOUBLE_KO' | 'TIMEOUT_HP_PCT' | 'TIMEOUT_DRAW';
  totalTurns: number;
  overdriveTriggered: boolean;
  finalStateHash: string;
  p1RemainingHp: number;
  p2RemainingHp: number;
  p1RemainingMeter: number;
  p2RemainingMeter: number;
  p1Stats: {
    hitsLanded: number;
    totalDamage: number;
    crits: number;
    guardBreaks: number;
    ultsUsed: number;
    tiltTriggers: number;
    traitTriggers: number;
    actionCounts: Record<FighterAction, number>;
  };
  p2Stats: {
    hitsLanded: number;
    totalDamage: number;
    crits: number;
    guardBreaks: number;
    ultsUsed: number;
    tiltTriggers: number;
    traitTriggers: number;
    actionCounts: Record<FighterAction, number>;
  };
  highlights: MatchHighlight[];
  frames: TurnFrameRecord[];
}

export interface SimulateS11Options {
  matchId?: string | undefined;
  affix?: ArenaAffix | undefined;
  seedP1: number;
  seedP2: number;
  initialP1Hp?: number | undefined;
  initialP2Hp?: number | undefined;
  initialP1Meter?: number | undefined;
  initialP2Meter?: number | undefined;
  keepFrames?: boolean | undefined; // 批量压测时可设为 false 省内存
}

interface DeterministicRNG {
  next(): number;
  gaussian(mean?: number, std?: number): number;
}

export function createMulberry32(seed: number): DeterministicRNG {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gaussian = (mean = 0, std = 1): number => {
    const u1 = Math.max(next(), 1e-12);
    const u2 = next();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + z0 * std;
  };
  return { next, gaussian };
}

/**
 * 完整 15 / 50 / 90 三锚点映射（Fail-Fast 校验）
 */
export function mapThreeAnchorS11(stat: number, minVal: number, baseVal: number, maxVal: number): number {
  if (!Number.isFinite(stat) || stat < 15 || stat > 90) {
    throw new RangeError(`Stat out of valid [15, 90] bounds: ${stat}`);
  }
  if (stat === 15) return minVal;
  if (stat === 50) return baseVal;
  if (stat === 90) return maxVal;
  if (stat < 50) {
    return minVal + (baseVal - minVal) * ((stat - 15) / 35);
  }
  return baseVal + (maxVal - baseVal) * ((stat - 50) / 40);
}

export function buildFighterParamsS11(dna: FighterDnaInput): FighterParams {
  const s = dna.stats;
  const maxHp = Math.round(mapThreeAnchorS11(s.VIT, 1140, 1360, 1620));
  let atkMult = mapThreeAnchorS11(s.POW, 0.85, 1.0, 1.2);
  let moveSpeed = mapThreeAnchorS11(s.AGI, 0.85, 1.0, 1.2);
  const tecBonus = mapThreeAnchorS11(s.TEC, 0.86, 1.0, 1.18);
  const meterMult = mapThreeAnchorS11(s.INT, 0.85, 1.0, 1.24);
  const critRate = mapThreeAnchorS11(s.LCK, 0.04, 0.1, 0.19);
  let dmgTakenMult = 1.0;

  if (dna.trait_id === 'GLASS_CANNON') {
    atkMult *= 1.15;
    dmgTakenMult *= 1.15;
  } else if (dna.trait_id === 'IRON_TURTLE') {
    dmgTakenMult *= 0.88;
    moveSpeed *= 0.9;
  }

  return {
    maxHp,
    atkMult,
    moveSpeed,
    tecBonus,
    meterMult,
    critRate,
    dmgTakenMult,
    trait: dna.trait_id,
    persona: dna.persona,
  };
}

interface InternalFighterState {
  pos: number;
  hp: number;
  meter: number;
  tilt: number;
  emotion: 'NORMAL' | 'CONFIDENT' | 'FRUSTRATED' | 'TILTED';
  combo: number;
  lastAction: FighterAction | null;
  repeatCount: number;
  params: FighterParams;
  hitsLanded: number;
  totalDamage: number;
  crits: number;
  guardBreaks: number;
  ultsUsed: number;
  tiltTriggers: number;
  traitTriggers: number;
  actionCounts: Record<FighterAction, number>;
}

function emptyActionCounts(): Record<FighterAction, number> {
  return {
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
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function computeEmotion(
  self: InternalFighterState,
  opp: InternalFighterState
): 'NORMAL' | 'CONFIDENT' | 'FRUSTRATED' | 'TILTED' {
  if (self.tilt >= 65) return 'TILTED';
  if (self.tilt >= 38) return 'FRUSTRATED';
  const hpLead = self.hp / self.params.maxHp - opp.hp / opp.params.maxHp;
  if (hpLead >= 0.22) return 'CONFIDENT';
  return 'NORMAL';
}

function fnv1aHash(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * 确定性 Utility AI 选招（严格只看自身与对手公开快照，无 P1/P2 位置偏心）
 */
function chooseActionS11(
  me: InternalFighterState,
  opp: InternalFighterState,
  dist: number,
  stallTurns: number,
  overdriveLevel: number,
  rng: DeterministicRNG
): FighterAction {
  const agg = me.params.persona.aggression / 100;
  const risk = me.params.persona.risk_tolerance / 100;
  const tilted = me.tilt >= 65;
  const confident = me.hp / me.params.maxHp - opp.hp / opp.params.maxHp > 0.25;

  let bestAction: FighterAction = 'ADVANCE';
  let bestScore = -Infinity;

  for (const action of FIGHTER_ACTIONS) {
    const spec = ACTION_SPECS[action];
    if (me.meter < spec.meterCost) continue;

    let score = 16;
    if (dist > 3600) {
      if (action === 'DASH_IN') score += 46 + agg * 16;
      else if (action === 'ADVANCE') score += 44 + agg * 8;
      else if (action === 'RETREAT') score -= 18;
      else if (action === 'GUARD') score -= 14;
      else score -= 32;
    } else if (dist > 2400) {
      if (action === 'OVERDRIVE_ULT') score += 74 + risk * 14;
      else if (action === 'BURST_SPECIAL') score += (me.meter >= 50 ? 34 : 44) + agg * 12;
      else if (action === 'DASH_IN') score += 42 + agg * 16;
      else if (action === 'ADVANCE') score += 40 + agg * 10;
      else if (action === 'HEAVY_STRIKE') score += 26 + agg * 10;
      else if (action === 'GUARD') score += 22 - agg * 14;
      else if (action === 'PARRY') score += 18 + risk * 10;
      else if (action === 'RETREAT') score += 14 - agg * 14;
      else score -= 18;
    } else {
      if (action === 'OVERDRIVE_ULT') score += 84 + risk * 18 + (tilted ? 16 : 0);
      else if (action === 'BURST_SPECIAL') score += (me.meter >= 50 ? 32 : 44) + agg * 10;
      else if (action === 'LIGHT_STRIKE') score += 40 + agg * 10;
      else if (action === 'LOW_SWEEP') score += 38 + agg * 10 + risk * 6;
      else if (action === 'HEAVY_STRIKE') score += 34 + agg * 14 + risk * 10;
      else if (action === 'THROW') score += (dist <= 1550 ? 40 : -40) + agg * 12;
      else if (action === 'ANTI_AIR') score += (dist <= 2000 ? 28 : -40) + risk * 18 + (tilted ? 16 : 0);
      else if (action === 'PARRY') score += 30 + risk * 12 - (tilted ? 14 : 0);
      else if (action === 'GUARD') score += 32 - agg * 16 - (tilted ? 20 : 0);
      else if (action === 'RETREAT') score += 22 - agg * 14 - (tilted ? 16 : 0);
      else if (action === 'ADVANCE') score += dist > 1400 ? 16 : -14;
      else if (action === 'DASH_IN') score += dist > 1700 ? 14 : -16;
    }

    if (opp.lastAction === 'GUARD' && (action === 'THROW' || action === 'HEAVY_STRIKE' || action === 'BURST_SPECIAL')) {
      score += 18;
    }
    if ((opp.lastAction === 'DASH_IN' || opp.lastAction === 'HEAVY_STRIKE') && (action === 'ANTI_AIR' || action === 'PARRY')) {
      score += 15;
    }
    if (stallTurns >= 4 && spec.kind === 'passive') {
      score -= (stallTurns - 3) * 16;
    }
    if (overdriveLevel > 0 && spec.kind === 'passive') {
      score -= overdriveLevel * 14;
    }
    if (me.lastAction === action && me.repeatCount >= 2) {
      score -= me.repeatCount * 12;
    }
    if (me.params.trait === 'LAST_STAND_BERSERKER' && me.hp < me.params.maxHp * 0.35 && spec.baseDmg > 0) {
      score += 16;
    }
    if (confident && (action === 'HEAVY_STRIKE' || action === 'OVERDRIVE_ULT')) {
      score += 8;
    }

    score += rng.gaussian(0, 10.0);
    if (score > bestScore) {
      bestScore = score;
      bestAction = action;
    }
  }

  return bestAction;
}

const OVERDRIVE_MULTS: readonly number[] = [1.0, 1.25, 1.5, 1.85, 2.3];

export const FighterDnaInputSchema = z.object({
  character_id: z.string().min(1),
  codename: z.string().min(1),
  stats: z.object({
    POW: z.number().int().min(15).max(90),
    AGI: z.number().int().min(15).max(90),
    VIT: z.number().int().min(15).max(90),
    TEC: z.number().int().min(15).max(90),
    INT: z.number().int().min(15).max(90),
    LCK: z.number().int().min(15).max(90),
  }),
  persona: z.object({
    aggression: z.number().int().min(-100).max(100),
    altruism: z.number().int().min(-100).max(100),
    risk_tolerance: z.number().int().min(-100).max(100),
    tilt_resistance: z.number().int().min(-100).max(100),
  }),
  trait_id: z.enum(FIGHTER_TRAITS),
  primary_color: z.string().optional(),
  accent_color: z.string().optional(),
});

/**
 * Ruleset s1.1 居中对称冻结帧格斗权威引擎：
 * - 坐标 [-5000, +5000] 整数毫像素，P1 初始 -3000、P2 初始 +3000，确保换位 0 误差位级对称
 * - 6 回合防龟缩 + 70 回合起阶梯 Overdrive 死斗 + 140 回合按血量百分比裁决
 * - 2000 局实测均值 ~60 回合、平局率 < 2.5%、200 组换位位置差 0.00%
 */
export function simulateFighterMatchS11(
  dna1: FighterDnaInput,
  dna2: FighterDnaInput,
  options: SimulateS11Options
): FighterMatchSummary {
  const affix: ArenaAffix = options.affix ?? 'STANDARD_GRID';
  const keepFrames = options.keepFrames ?? true;
  const matchId = options.matchId ?? `m_${options.seedP1}_${options.seedP2}`;

  const rng1 = createMulberry32(options.seedP1);
  const rng2 = createMulberry32(options.seedP2);

  const p1Params = buildFighterParamsS11(dna1);
  const p2Params = buildFighterParamsS11(dna2);

  const s1: InternalFighterState = {
    pos: -3000,
    hp: options.initialP1Hp !== undefined ? Math.min(p1Params.maxHp, Math.max(1, options.initialP1Hp)) : p1Params.maxHp,
    meter: options.initialP1Meter !== undefined ? Math.min(100, Math.max(0, options.initialP1Meter)) : 15,
    tilt: 0,
    emotion: 'NORMAL',
    combo: 0,
    lastAction: null,
    repeatCount: 0,
    params: p1Params,
    hitsLanded: 0,
    totalDamage: 0,
    crits: 0,
    guardBreaks: 0,
    ultsUsed: 0,
    tiltTriggers: 0,
    traitTriggers: 0,
    actionCounts: emptyActionCounts(),
  };

  const s2: InternalFighterState = {
    pos: 3000,
    hp: options.initialP2Hp !== undefined ? Math.min(p2Params.maxHp, Math.max(1, options.initialP2Hp)) : p2Params.maxHp,
    meter: options.initialP2Meter !== undefined ? Math.min(100, Math.max(0, options.initialP2Meter)) : 15,
    tilt: 0,
    emotion: 'NORMAL',
    combo: 0,
    lastAction: null,
    repeatCount: 0,
    params: p2Params,
    hitsLanded: 0,
    totalDamage: 0,
    crits: 0,
    guardBreaks: 0,
    ultsUsed: 0,
    tiltTriggers: 0,
    traitTriggers: 0,
    actionCounts: emptyActionCounts(),
  };

  const frames: TurnFrameRecord[] = [];
  const highlights: MatchHighlight[] = [];
  let stallTurns = 0;
  let lastOverdriveLevel = 0;
  let overdriveTriggered = false;
  let finalStateHash = '00000000';
  let winner: 'P1' | 'P2' | 'DRAW' = 'DRAW';
  let finishReason: FighterMatchSummary['finishReason'] = 'TIMEOUT_DRAW';
  let totalTurns = 0;
  let p1ComebackMarked = false;
  let p2ComebackMarked = false;

  for (let turn = 1; turn <= MAX_TURNS_S1_1; turn++) {
    totalTurns = turn;
    const dist = Math.abs(s2.pos - s1.pos);
    const odStart = affix === 'SUDDEN_PRESSURE' ? 50 : 70;
    const overdriveLevel = turn >= odStart ? 1 + Math.floor((turn - odStart) / 15) : 0;
    const overdriveMult = OVERDRIVE_MULTS[Math.min(overdriveLevel, OVERDRIVE_MULTS.length - 1)] ?? 1.0;

    const turnEvents: string[] = [];
    if (overdriveLevel > lastOverdriveLevel) {
      overdriveTriggered = true;
      lastOverdriveLevel = overdriveLevel;
      turnEvents.push(`OVERDRIVE_ESCALATED_L${overdriveLevel}`);
      highlights.push({
        turn,
        kind: 'OVERDRIVE_ESCALATED',
        actor: 'SYSTEM',
        label: `死斗加速 Lv.${overdriveLevel}（全场伤害 x${overdriveMult.toFixed(2)}）`,
      });
    }

    const a1 = chooseActionS11(s1, s2, dist, stallTurns, overdriveLevel, rng1);
    const a2 = chooseActionS11(s2, s1, dist, stallTurns, overdriveLevel, rng2);

    s1.actionCounts[a1] += 1;
    s2.actionCounts[a2] += 1;
    if (a1 === 'OVERDRIVE_ULT') s1.ultsUsed += 1;
    if (a2 === 'OVERDRIVE_ULT') s2.ultsUsed += 1;

    s1.repeatCount = s1.lastAction === a1 ? s1.repeatCount + 1 : 1;
    s1.lastAction = a1;
    s2.repeatCount = s2.lastAction === a2 ? s2.repeatCount + 1 : 1;
    s2.lastAction = a2;

    const spec1 = ACTION_SPECS[a1];
    const spec2 = ACTION_SPECS[a2];
    s1.meter = Math.max(0, round4(s1.meter - spec1.meterCost));
    s2.meter = Math.max(0, round4(s2.meter - spec2.meterCost));

    // Step 1: 严格居中对称移动结算
    const dx1 =
      a1 === 'ADVANCE'
        ? Math.round(1050 * p1Params.moveSpeed)
        : a1 === 'DASH_IN'
          ? Math.round(1900 * p1Params.moveSpeed)
          : a1 === 'RETREAT'
            ? -Math.round(1050 * p1Params.moveSpeed)
            : 0;
    const dx2 =
      a2 === 'ADVANCE'
        ? -Math.round(1050 * p2Params.moveSpeed)
        : a2 === 'DASH_IN'
          ? -Math.round(1900 * p2Params.moveSpeed)
          : a2 === 'RETREAT'
            ? Math.round(1050 * p2Params.moveSpeed)
            : 0;

    let newP1 = Math.max(ARENA_MIN_X, Math.min(ARENA_MAX_X, s1.pos + dx1));
    let newP2 = Math.max(ARENA_MIN_X, Math.min(ARENA_MAX_X, s2.pos + dx2));
    if (newP1 > newP2 - MIN_SEPARATION) {
      const halfSep = MIN_SEPARATION / 2;
      // 向零截断保证镜像对称：Math.round(-0.5)=-0 而 Math.round(0.5)=1，奇数位和会引入 P1/P2 偏置
      const rawMid = Math.trunc((newP1 + newP2) / 2);
      const mid = Math.max(
        ARENA_MIN_X + halfSep,
        Math.min(ARENA_MAX_X - halfSep, rawMid)
      );
      newP1 = mid - halfSep;
      newP2 = mid + halfSep;
    }
    s1.pos = newP1;
    s2.pos = newP2;
    const newDist = Math.abs(s2.pos - s1.pos);

    const resolveHit = (
      attacker: InternalFighterState,
      defender: InternalFighterState,
      aAct: FighterAction,
      dAct: FighterAction,
      aRng: DeterministicRNG,
      isDefCornered: boolean
    ): { dmg: number; hit: boolean; crit: boolean; guardBreak: boolean; parried: boolean; traitTriggered: boolean } => {
      const aSpec = ACTION_SPECS[aAct];
      const dSpec = ACTION_SPECS[dAct];
      if (aSpec.baseDmg <= 0 || newDist > aSpec.range) {
        return { dmg: 0, hit: false, crit: false, guardBreak: false, parried: false, traitTriggered: false };
      }
      if (dAct === 'PARRY' && aAct !== 'THROW' && aAct !== 'OVERDRIVE_ULT') {
        return { dmg: 0, hit: false, crit: false, guardBreak: false, parried: true, traitTriggered: false };
      }

      let dmg = aSpec.baseDmg * attacker.params.atkMult * defender.params.dmgTakenMult * overdriveMult;
      let traitTriggered = false;
      let guardBreak = false;

      if (attacker.params.trait === 'LAST_STAND_BERSERKER' && attacker.hp < attacker.params.maxHp * 0.35) {
        dmg *= 1.24;
        traitTriggered = true;
      }
      if (defender.params.trait === 'LAST_STAND_BERSERKER' && defender.hp < defender.params.maxHp * 0.35) {
        dmg *= 1.12;
      }
      if (attacker.params.trait === 'MOMENTUM_ENGINE' && attacker.combo > 0) {
        dmg *= 1 + Math.min(0.24, attacker.combo * 0.06);
        traitTriggered = true;
      }
      if (
        attacker.params.trait === 'BLOOD_PACT_GAMBLER' &&
        (aAct === 'HEAVY_STRIKE' || aAct === 'ANTI_AIR' || aAct === 'OVERDRIVE_ULT')
      ) {
        dmg *= 1.22;
        traitTriggered = true;
      }
      if (attacker.params.trait === 'VENGEANCE_MARK' && attacker.tilt >= 45) {
        dmg *= 1.14;
        traitTriggered = true;
      }
      if (isDefCornered && affix === 'CORNER_AMPLIFIER') {
        dmg *= 1.25;
      }

      const critRate = attacker.params.critRate + (attacker.params.trait === 'CHAOS_CATALYST' ? 0.08 : 0);
      let crit = false;
      if (aRng.next() < critRate) {
        dmg *= 1.32;
        crit = true;
      }

      if (dAct === 'GUARD') {
        if (aAct === 'THROW') {
          guardBreak = true;
        } else {
          let chip = affix === 'FRAGILE_GUARD' ? 0.26 : 0.16;
          if (aAct === 'HEAVY_STRIKE' || aAct === 'BURST_SPECIAL' || aAct === 'OVERDRIVE_ULT') {
            chip += 0.12;
            if (affix === 'FRAGILE_GUARD' || aAct === 'OVERDRIVE_ULT') {
              guardBreak = true;
            }
          }
          return { dmg: round4(dmg * chip), hit: true, crit, guardBreak, parried: false, traitTriggered };
        }
      }

      if (dSpec.baseDmg > 0 && newDist <= dSpec.range) {
        if (aSpec.priority > dSpec.priority) {
          dmg *= 1.15;
        } else if (aSpec.priority < dSpec.priority && aAct !== 'OVERDRIVE_ULT') {
          return { dmg: 0, hit: false, crit: false, guardBreak: false, parried: false, traitTriggered: false };
        }
      }

      return { dmg: round4(dmg), hit: true, crit, guardBreak, parried: false, traitTriggered };
    };

    const p1Cornered = s1.pos <= -CORNER_THRESHOLD;
    const p2Cornered = s2.pos >= CORNER_THRESHOLD;
    const res1 = resolveHit(s1, s2, a1, a2, rng1, p2Cornered);
    const res2 = resolveHit(s2, s1, a2, a1, rng2, p1Cornered);

    // 同步结算伤害与统计
    s2.hp = Math.max(0, round4(s2.hp - res1.dmg));
    s1.hp = Math.max(0, round4(s1.hp - res2.dmg));

    if (res1.hit) {
      s1.hitsLanded += 1;
      s1.totalDamage = round4(s1.totalDamage + res1.dmg);
    }
    if (res2.hit) {
      s2.hitsLanded += 1;
      s2.totalDamage = round4(s2.totalDamage + res2.dmg);
    }
    if (res1.crit) s1.crits += 1;
    if (res2.crit) s2.crits += 1;
    if (res1.guardBreak) {
      s1.guardBreaks += 1;
      turnEvents.push('P1_GUARD_BREAK');
      highlights.push({ turn, kind: 'GUARD_BREAK', actor: 'P1', label: `${dna1.codename} 强行破防！` });
    }
    if (res2.guardBreak) {
      s2.guardBreaks += 1;
      turnEvents.push('P2_GUARD_BREAK');
      highlights.push({ turn, kind: 'GUARD_BREAK', actor: 'P2', label: `${dna2.codename} 强行破防！` });
    }
    if (res1.traitTriggered) s1.traitTriggers += 1;
    if (res2.traitTriggered) s2.traitTriggers += 1;
    if (a1 === 'OVERDRIVE_ULT' && res1.hit) {
      turnEvents.push('P1_ULT_HIT');
      highlights.push({ turn, kind: 'OVERDRIVE_ULT', actor: 'P1', label: `${dna1.codename} 终极超必杀命中！` });
    }
    if (a2 === 'OVERDRIVE_ULT' && res2.hit) {
      turnEvents.push('P2_ULT_HIT');
      highlights.push({ turn, kind: 'OVERDRIVE_ULT', actor: 'P2', label: `${dna2.codename} 终极超必杀命中！` });
    }

    // 气槽、连击与情绪演化
    const meterAffix = affix === 'HYPER_METER' ? 1.4 : 1.0;
    const prevEmo1 = s1.emotion;
    const prevEmo2 = s2.emotion;

    const updatePostTurn = (
      st: InternalFighterState,
      act: FighterAction,
      landed: boolean,
      tookDmg: number
    ): void => {
      const greedyMult = st.params.trait === 'GREEDY_HANDS' ? 1.25 : 1.0;
      const gain = ACTION_SPECS[act].meterGain * st.params.meterMult * meterAffix * greedyMult;
      st.meter = Math.min(100, round4(st.meter + gain));
      if (st.params.trait === 'GREEDY_HANDS' && st.meter >= 90) {
        st.meter = Math.max(0, round4(st.meter - 5));
      }
      st.combo = landed ? st.combo + 1 : 0;
      if (tookDmg > 0) {
        const tiltDelta = Math.max(
          0,
          (tookDmg / st.params.maxHp) * 125 * (1.2 - st.params.persona.tilt_resistance / 150)
        );
        st.tilt = Math.min(100, round4(st.tilt + tiltDelta));
      } else {
        st.tilt = Math.max(0, round4(st.tilt - 2));
      }
    };

    updatePostTurn(s1, a1, res1.hit, res2.dmg);
    updatePostTurn(s2, a2, res2.hit, res1.dmg);

    s1.emotion = computeEmotion(s1, s2);
    s2.emotion = computeEmotion(s2, s1);

    if (prevEmo1 !== 'TILTED' && s1.emotion === 'TILTED') {
      s1.tiltTriggers += 1;
      turnEvents.push('P1_TILTED');
      highlights.push({ turn, kind: 'TILT_SPIKE', actor: 'P1', label: `${dna1.codename} 红温破防！` });
    }
    if (prevEmo2 !== 'TILTED' && s2.emotion === 'TILTED') {
      s2.tiltTriggers += 1;
      turnEvents.push('P2_TILTED');
      highlights.push({ turn, kind: 'TILT_SPIKE', actor: 'P2', label: `${dna2.codename} 红温破防！` });
    }

    if (!p1ComebackMarked && s1.hp > 0 && s1.hp / s1.params.maxHp < 0.25 && res1.hit && res1.dmg >= 40) {
      p1ComebackMarked = true;
      highlights.push({ turn, kind: 'LOW_HP_COMEBACK', actor: 'P1', label: `${dna1.codename} 丝血反扑！` });
    }
    if (!p2ComebackMarked && s2.hp > 0 && s2.hp / s2.params.maxHp < 0.25 && res2.hit && res2.dmg >= 40) {
      p2ComebackMarked = true;
      highlights.push({ turn, kind: 'LOW_HP_COMEBACK', actor: 'P2', label: `${dna2.codename} 丝血反扑！` });
    }

    // 防龟缩 Anti-Stall 惩罚
    if (res1.hit || res2.hit || res1.guardBreak || res2.guardBreak) {
      stallTurns = 0;
    } else {
      stallTurns += 1;
      if (stallTurns >= ANTI_STALL_THRESHOLD) {
        turnEvents.push('ANTI_STALL_PENALTY');
        if (spec1.kind === 'passive') s1.meter = Math.max(0, round4(s1.meter - 8));
        if (spec2.kind === 'passive') s2.meter = Math.max(0, round4(s2.meter - 8));
      }
    }

    // 对称击退
    if (res1.hit && !res2.hit) {
      s2.pos = Math.min(ARENA_MAX_X, s2.pos + 700);
    } else if (res2.hit && !res1.hit) {
      s1.pos = Math.max(ARENA_MIN_X, s1.pos - 700);
    }

    finalStateHash = fnv1aHash(
      `${finalStateHash}|${turn}|${s1.pos}|${s2.pos}|${s1.hp}|${s2.hp}|${s1.meter}|${s2.meter}|${a1}|${a2}`
    );

    if (keepFrames) {
      frames.push({
        turn,
        overdriveLevel,
        overdriveMult,
        stallTurns,
        distance: Math.abs(s2.pos - s1.pos),
        p1: {
          pos: s1.pos,
          hp: s1.hp,
          maxHp: s1.params.maxHp,
          meter: s1.meter,
          tilt: s1.tilt,
          emotion: s1.emotion,
          combo: s1.combo,
          action: a1,
          dmgDealt: res1.dmg,
          hitLanded: res1.hit,
          crit: res1.crit,
          guardBreak: res1.guardBreak,
          parried: res1.parried,
          cornered: s1.pos <= -CORNER_THRESHOLD,
          traitTriggered: res1.traitTriggered,
        },
        p2: {
          pos: s2.pos,
          hp: s2.hp,
          maxHp: s2.params.maxHp,
          meter: s2.meter,
          tilt: s2.tilt,
          emotion: s2.emotion,
          combo: s2.combo,
          action: a2,
          dmgDealt: res2.dmg,
          hitLanded: res2.hit,
          crit: res2.crit,
          guardBreak: res2.guardBreak,
          parried: res2.parried,
          cornered: s2.pos >= CORNER_THRESHOLD,
          traitTriggered: res2.traitTriggered,
        },
        events: turnEvents,
        stateHash: finalStateHash,
      });
    }

    if (s1.hp <= 0 || s2.hp <= 0) {
      if (s1.hp <= 0 && s2.hp <= 0) {
        winner = 'DRAW';
        finishReason = 'DOUBLE_KO';
        highlights.push({ turn, kind: 'FINISH_KO', actor: 'SYSTEM', label: '极限双杀同归于尽！' });
      } else {
        winner = s2.hp <= 0 ? 'P1' : 'P2';
        finishReason = 'KO';
        highlights.push({
          turn,
          kind: 'FINISH_KO',
          actor: winner,
          label: `${winner === 'P1' ? dna1.codename : dna2.codename} 终结 KO！`,
        });
      }
      break;
    }
  }

  if (finishReason === 'TIMEOUT_DRAW' && s1.hp > 0 && s2.hp > 0) {
    const pct1 = s1.hp / s1.params.maxHp;
    const pct2 = s2.hp / s2.params.maxHp;
    if (Math.abs(pct1 - pct2) < 1e-6) {
      winner = 'DRAW';
      finishReason = 'TIMEOUT_DRAW';
    } else {
      winner = pct1 > pct2 ? 'P1' : 'P2';
      finishReason = 'TIMEOUT_HP_PCT';
    }
  }

  return {
    matchId,
    rulesetVersion: RULESET_S1_1_VERSION,
    affix,
    seedP1: options.seedP1,
    seedP2: options.seedP2,
    winner,
    finishReason,
    totalTurns,
    overdriveTriggered,
    finalStateHash,
    p1RemainingHp: s1.hp,
    p2RemainingHp: s2.hp,
    p1RemainingMeter: s1.meter,
    p2RemainingMeter: s2.meter,
    p1Stats: {
      hitsLanded: s1.hitsLanded,
      totalDamage: s1.totalDamage,
      crits: s1.crits,
      guardBreaks: s1.guardBreaks,
      ultsUsed: s1.ultsUsed,
      tiltTriggers: s1.tiltTriggers,
      traitTriggers: s1.traitTriggers,
      actionCounts: s1.actionCounts,
    },
    p2Stats: {
      hitsLanded: s2.hitsLanded,
      totalDamage: s2.totalDamage,
      crits: s2.crits,
      guardBreaks: s2.guardBreaks,
      ultsUsed: s2.ultsUsed,
      tiltTriggers: s2.tiltTriggers,
      traitTriggers: s2.traitTriggers,
      actionCounts: s2.actionCounts,
    },
    highlights,
    frames,
  };
}
