import { z } from 'zod';

export const ALIVE_DRIVING_ARCHETYPES = [
  'APEX_CUTTER',      // 极限切弯：死贴内弯路肩早漂移，快但高风险
  'ITEM_GREED',       // 道具狂魔：为了抢箱子不惜横穿赛道放弃走线
  'RIVAL_BULLY',      // 路怒别车：锁定仇家主动变道挤撞，道具只炸宿敌
  'SLIPSTREAM_SHARK', // 尾流老六：贴前车吸尾流，憋攻击道具到险道再阴人
  'CHAOS_GAMBLER',    // 赌狗激进：狂踩加速带、晚刹车易甩尾，爱公屏整活
  'STEADY_PRO',       // 稳健控场：平滑走线、提前避障、留盾防偷袭
] as const;

export type AliveDrivingArchetype = (typeof ALIVE_DRIVING_ARCHETYPES)[number];

export interface AliveDriverState {
  slotId: string;
  codename: string;
  mbti: string;
  baseArchetype: AliveDrivingArchetype;
  currentArchetype: AliveDrivingArchetype;
  tilt: number; // 0..100
  tiltThreshold: number; // 个性化红温阈值
  grudgeBook: Record<string, number>; // codename -> 累计被阴/被撞次数
  targetRival: string | null;
  rank: number;
  lap: number;
  totalLaps: number;
  slotsCount: number;
}

export interface AlivePhysicalSteeringOutput {
  desiredLane: number;
  wantDrift: boolean;
  wantRamTarget: boolean;
  hazardAvoidDist: number;
  steerResponsiveness: number;
  oversteerChance: number;
  intentLabel: string;
}

export const LlmAliveDecisionSchema = z
  .object({
    driving_style: z.enum(ALIVE_DRIVING_ARCHETYPES),
    target_rival: z.string().max(24).nullable().optional(),
    speak: z.boolean(),
    text: z.string().max(32).nullable().optional(),
  })
  .strict();

export type LlmAliveDecision = z.infer<typeof LlmAliveDecisionSchema>;

/**
 * 动态性格状态机：
 * 平时各按本色开，但挨炸红温会切入 RIVAL_BULLY 找仇家算账，
 * 最后一圈落后会切入 CHAOS_GAMBLER 搏命反超。
 */
export function evaluateAliveArchetype(state: AliveDriverState): {
  archetype: AliveDrivingArchetype;
  targetRival: string | null;
} {
  let topRival: string | null = null;
  let topGrudge = 0;
  for (const [name, cnt] of Object.entries(state.grudgeBook)) {
    if (cnt > topGrudge) {
      topGrudge = cnt;
      topRival = name;
    }
  }

  // 1. 超过个人红温阈值且有明确仇家 -> 立刻切入路怒别车模式
  if (topRival && (state.tilt >= state.tiltThreshold || topGrudge >= 2)) {
    return { archetype: 'RIVAL_BULLY', targetRival: topRival };
  }

  // 2. 最后一圈落后 -> 哪怕稳健派也会搏命
  if (state.lap >= state.totalLaps && state.rank >= 4) {
    return {
      archetype: state.baseArchetype === 'ITEM_GREED' ? 'ITEM_GREED' : 'CHAOS_GAMBLER',
      targetRival: topRival,
    };
  }

  // 3. 回归本色流派
  return { archetype: state.baseArchetype, targetRival: topRival };
}

/**
 * 将 6 大流派翻译为肉眼完全不同的 60Hz 物理操控参数
 */
export function computeAlivePhysicalPlan(params: {
  archetype: AliveDrivingArchetype;
  isCorner: boolean;
  nearbyItemBoxLane: number | null;
  nearbyBoostLane: number | null;
  frontCarLane: number | null;
  rivalLane: number | null;
  slotsCount: number;
  tilt: number;
}): AlivePhysicalSteeringOutput {
  const { archetype, isCorner, nearbyItemBoxLane, nearbyBoostLane, frontCarLane, rivalLane, slotsCount, tilt } = params;

  switch (archetype) {
    case 'APEX_CUTTER':
      return {
        desiredLane: isCorner ? -0.84 : -0.30,
        wantDrift: isCorner,
        wantRamTarget: false,
        hazardAvoidDist: 0.032,
        steerResponsiveness: 0.22,
        oversteerChance: 0.004 + (tilt / 100) * 0.008,
        intentLabel: '🔪 死贴内弯漂移',
      };
    case 'ITEM_GREED':
      return {
        desiredLane: slotsCount < 2 && nearbyItemBoxLane !== null ? nearbyItemBoxLane : (isCorner ? -0.30 : 0.15),
        wantDrift: isCorner && nearbyItemBoxLane === null,
        wantRamTarget: false,
        hazardAvoidDist: 0.024, // 贪箱子时避障变差，容易踩油污！
        steerResponsiveness: 0.28,
        oversteerChance: 0.005,
        intentLabel: slotsCount < 2 && nearbyItemBoxLane !== null ? '📦 横穿抢道具箱' : '📦 寻找道具排',
      };
    case 'RIVAL_BULLY':
      return {
        desiredLane: rivalLane !== null ? rivalLane : (isCorner ? -0.50 : 0.0),
        wantDrift: isCorner && rivalLane === null,
        wantRamTarget: rivalLane !== null,
        hazardAvoidDist: 0.020, // 上头了不管陷阱只管撞人
        steerResponsiveness: 0.26,
        oversteerChance: 0.010,
        intentLabel: rivalLane !== null ? '💢 贴身别车撞宿敌' : '💢 追杀宿敌中',
      };
    case 'SLIPSTREAM_SHARK':
      return {
        desiredLane: frontCarLane !== null ? frontCarLane : (isCorner ? -0.52 : 0.0),
        wantDrift: isCorner,
        wantRamTarget: false,
        hazardAvoidDist: 0.046,
        steerResponsiveness: 0.18,
        oversteerChance: 0.001,
        intentLabel: frontCarLane !== null ? '🦈 吸尾流伺机阴人' : '🦈 控节奏憋道具',
      };
    case 'CHAOS_GAMBLER':
      return {
        desiredLane: nearbyBoostLane !== null ? nearbyBoostLane : (isCorner ? -0.76 : 0.35),
        wantDrift: isCorner,
        wantRamTarget: false,
        hazardAvoidDist: 0.026,
        steerResponsiveness: 0.24,
        oversteerChance: 0.012, // 晚刹车爱甩尾
        intentLabel: nearbyBoostLane !== null ? '🎲 狂冲加速带' : '🎲 赌命晚刹车',
      };
    case 'STEADY_PRO':
    default:
      return {
        desiredLane: isCorner ? -0.44 : 0.0,
        wantDrift: isCorner,
        wantRamTarget: false,
        hazardAvoidDist: 0.055,
        steerResponsiveness: 0.16,
        oversteerChance: 0.001,
        intentLabel: '📐 稳健零失误',
      };
  }
}
