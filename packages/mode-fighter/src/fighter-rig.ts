export const FIGHTER_ANIM_STATES = [
  'IDLE',
  'WALK_FWD',
  'WALK_BACK',
  'DASH',
  'LIGHT_STRIKE',
  'HEAVY_STRIKE',
  'LOW_SWEEP',
  'ANTI_AIR',
  'THROW',
  'GUARD',
  'PARRY',
  'HITSTUN',
  'OVERDRIVE_ULT',
  'KO',
  'VICTORY',
] as const;

export type FighterAnimState = (typeof FIGHTER_ANIM_STATES)[number];

export interface JointAngles {
  torsoLean: number;     // 躯干前倾/后仰（弧度）
  hipOffsetY: number;    // 重心上下起伏（px）
  headTilt: number;
  frontShoulder: number; // 前臂大臂角度
  frontElbow: number;    // 前臂小臂角度
  backShoulder: number;  // 后臂大臂角度
  backElbow: number;     // 后臂小臂角度
  frontHip: number;      // 前腿大腿角度
  frontKnee: number;     // 前腿小腿角度
  backHip: number;       // 后腿大腿角度
  backKnee: number;      // 后腿小腿角度
}

export interface FighterBodyProportions {
  heightScale: number;
  shoulderWidth: number;
  limbThickness: number;
  headRadius: number;
  scarfLength: number;
}

export interface MoveFrameData {
  state: FighterAnimState;
  startupFrames: number;
  activeFrames: number;
  recoveryFrames: number;
  damage: number;
  meterGain: number;
  rangePx: number;
  hitstopFrames: number;
  knockbackPx: number;
  isUnblockable?: boolean | undefined;
  isSuper?: boolean | undefined;
}

export const ARCADE_MOVE_TABLE: Record<
  'LIGHT_STRIKE' | 'HEAVY_STRIKE' | 'LOW_SWEEP' | 'ANTI_AIR' | 'THROW' | 'OVERDRIVE_ULT',
  MoveFrameData
> = {
  LIGHT_STRIKE: {
    state: 'LIGHT_STRIKE',
    startupFrames: 5,
    activeFrames: 4,
    recoveryFrames: 9,
    damage: 68,
    meterGain: 10,
    rangePx: 112,
    hitstopFrames: 4,
    knockbackPx: 32,
  },
  HEAVY_STRIKE: {
    state: 'HEAVY_STRIKE',
    startupFrames: 11,
    activeFrames: 6,
    recoveryFrames: 16,
    damage: 138,
    meterGain: 16,
    rangePx: 142,
    hitstopFrames: 8,
    knockbackPx: 74,
  },
  LOW_SWEEP: {
    state: 'LOW_SWEEP',
    startupFrames: 9,
    activeFrames: 6,
    recoveryFrames: 15,
    damage: 105,
    meterGain: 13,
    rangePx: 132,
    hitstopFrames: 7,
    knockbackPx: 55,
  },
  ANTI_AIR: {
    state: 'ANTI_AIR',
    startupFrames: 6,
    activeFrames: 8,
    recoveryFrames: 18,
    damage: 145,
    meterGain: 15,
    rangePx: 108,
    hitstopFrames: 9,
    knockbackPx: 85,
  },
  THROW: {
    state: 'THROW',
    startupFrames: 6,
    activeFrames: 4,
    recoveryFrames: 18,
    damage: 125,
    meterGain: 12,
    rangePx: 86,
    hitstopFrames: 10,
    knockbackPx: 110,
    isUnblockable: true,
  },
  OVERDRIVE_ULT: {
    state: 'OVERDRIVE_ULT',
    startupFrames: 14,
    activeFrames: 14,
    recoveryFrames: 22,
    damage: 285,
    meterGain: 0,
    rangePx: 175,
    hitstopFrames: 14,
    knockbackPx: 145,
    isSuper: true,
  },
};

/**
 * 15 种街机动作标准骨架关键帧姿势
 */
export const BASE_FIGHTER_POSES: Record<FighterAnimState, JointAngles> = {
  IDLE: {
    torsoLean: 0.12, hipOffsetY: 0, headTilt: -0.05,
    frontShoulder: -0.65, frontElbow: -1.45, backShoulder: -0.25, backElbow: -1.65,
    frontHip: -0.35, frontKnee: 0.45, backHip: 0.35, backKnee: 0.25,
  },
  WALK_FWD: {
    torsoLean: 0.22, hipOffsetY: -3, headTilt: -0.08,
    frontShoulder: -0.55, frontElbow: -1.35, backShoulder: -0.15, backElbow: -1.55,
    frontHip: -0.62, frontKnee: 0.55, backHip: 0.48, backKnee: 0.35,
  },
  WALK_BACK: {
    torsoLean: -0.05, hipOffsetY: -2, headTilt: 0.05,
    frontShoulder: -0.75, frontElbow: -1.55, backShoulder: -0.35, backElbow: -1.65,
    frontHip: -0.22, frontKnee: 0.35, backHip: 0.55, backKnee: 0.42,
  },
  DASH: {
    torsoLean: 0.45, hipOffsetY: 8, headTilt: -0.25,
    frontShoulder: 0.35, frontElbow: -0.85, backShoulder: 0.65, backElbow: -0.65,
    frontHip: -0.85, frontKnee: 0.75, backHip: 0.85, backKnee: 0.45,
  },
  LIGHT_STRIKE: {
    torsoLean: 0.28, hipOffsetY: 2, headTilt: -0.10,
    frontShoulder: -1.52, frontElbow: -0.08, backShoulder: 0.45, backElbow: -1.65,
    frontHip: -0.55, frontKnee: 0.50, backHip: 0.45, backKnee: 0.25,
  },
  HEAVY_STRIKE: {
    torsoLean: -0.22, hipOffsetY: -6, headTilt: 0.12,
    frontShoulder: 0.45, frontElbow: -1.10, backShoulder: -0.65, backElbow: -1.20,
    frontHip: -1.68, frontKnee: 0.08, backHip: 0.30, backKnee: 0.20,
  },
  LOW_SWEEP: {
    torsoLean: -0.45, hipOffsetY: 28, headTilt: 0.22,
    frontShoulder: 0.65, frontElbow: -0.25, backShoulder: -0.55, backElbow: -0.95,
    frontHip: -1.35, frontKnee: 0.05, backHip: 0.95, backKnee: 1.35,
  },
  ANTI_AIR: {
    torsoLean: -0.18, hipOffsetY: -36, headTilt: -0.35,
    frontShoulder: -2.65, frontElbow: -0.12, backShoulder: 0.55, backElbow: -1.25,
    frontHip: -1.10, frontKnee: 1.45, backHip: 0.25, backKnee: 0.15,
  },
  THROW: {
    torsoLean: 0.38, hipOffsetY: 6, headTilt: -0.15,
    frontShoulder: -1.35, frontElbow: -0.45, backShoulder: -1.15, backElbow: -0.55,
    frontHip: -0.65, frontKnee: 0.65, backHip: 0.55, backKnee: 0.35,
  },
  GUARD: {
    torsoLean: -0.10, hipOffsetY: 8, headTilt: 0.08,
    frontShoulder: -0.95, frontElbow: -1.95, backShoulder: -0.85, backElbow: -1.85,
    frontHip: -0.45, frontKnee: 0.68, backHip: 0.48, backKnee: 0.45,
  },
  PARRY: {
    torsoLean: 0.18, hipOffsetY: 2, headTilt: -0.05,
    frontShoulder: -1.75, frontElbow: -0.35, backShoulder: 0.35, backElbow: -1.45,
    frontHip: -0.52, frontKnee: 0.55, backHip: 0.45, backKnee: 0.28,
  },
  HITSTUN: {
    torsoLean: -0.42, hipOffsetY: 5, headTilt: -0.38,
    frontShoulder: -0.25, frontElbow: -0.45, backShoulder: 0.45, backElbow: -0.35,
    frontHip: -0.15, frontKnee: 0.35, backHip: 0.55, backKnee: 0.45,
  },
  OVERDRIVE_ULT: {
    torsoLean: 0.42, hipOffsetY: -10, headTilt: -0.18,
    frontShoulder: -1.60, frontElbow: -0.05, backShoulder: -1.45, backElbow: -0.15,
    frontHip: -0.92, frontKnee: 0.85, backHip: 0.78, backKnee: 0.30,
  },
  KO: {
    torsoLean: -1.45, hipOffsetY: 52, headTilt: -0.20,
    frontShoulder: -0.85, frontElbow: -0.20, backShoulder: 0.65, backElbow: -0.25,
    frontHip: -0.25, frontKnee: 0.25, backHip: 0.15, backKnee: 0.35,
  },
  VICTORY: {
    torsoLean: -0.08, hipOffsetY: -4, headTilt: -0.15,
    frontShoulder: -2.45, frontElbow: -0.25, backShoulder: 0.35, backElbow: -1.15,
    frontHip: -0.28, frontKnee: 0.22, backHip: 0.28, backKnee: 0.18,
  },
};

/**
 * 根据六维 DNA 派生角色视觉体型骨架（POW 壮硕、AGI 修长、VIT 宽肩厚重）
 */
export function deriveBodyProportions(stats: {
  POW: number;
  AGI: number;
  VIT: number;
}): FighterBodyProportions {
  const powNorm = (stats.POW - 50) / 40; // ~[-0.87, 1.0]
  const agiNorm = (stats.AGI - 50) / 40;
  const vitNorm = (stats.VIT - 50) / 40;

  return {
    heightScale: Number((1.0 + agiNorm * 0.05 + vitNorm * 0.04).toFixed(3)),
    shoulderWidth: Number((22 + powNorm * 5 + vitNorm * 4).toFixed(2)),
    limbThickness: Number((9.5 + powNorm * 2.2 + vitNorm * 1.8 - agiNorm * 1.0).toFixed(2)),
    headRadius: Number((13.5 + vitNorm * 1.0).toFixed(2)),
    scarfLength: Number((34 + agiNorm * 14).toFixed(1)),
  };
}

/**
 * 关节角度平滑插值（供 60FPS 骨架渲染器实现流畅出招与收招过渡）
 */
export function interpolatePose(a: JointAngles, b: JointAngles, t: number): JointAngles {
  const clamped = Math.max(0, Math.min(1, t));
  const lerp = (x: number, y: number) => x + (y - x) * clamped;
  return {
    torsoLean: lerp(a.torsoLean, b.torsoLean),
    hipOffsetY: lerp(a.hipOffsetY, b.hipOffsetY),
    headTilt: lerp(a.headTilt, b.headTilt),
    frontShoulder: lerp(a.frontShoulder, b.frontShoulder),
    frontElbow: lerp(a.frontElbow, b.frontElbow),
    backShoulder: lerp(a.backShoulder, b.backShoulder),
    backElbow: lerp(a.backElbow, b.backElbow),
    frontHip: lerp(a.frontHip, b.frontHip),
    frontKnee: lerp(a.frontKnee, b.frontKnee),
    backHip: lerp(a.backHip, b.backHip),
    backKnee: lerp(a.backKnee, b.backKnee),
  };
}
