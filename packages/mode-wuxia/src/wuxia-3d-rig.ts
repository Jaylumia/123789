export interface Human3DProportions {
  totalHeightM: number;
  headHeightM: number;
  neckHeightM: number;
  torsoHeightM: number;
  shoulderWidthM: number;
  hipWidthM: number;
  upperArmLenM: number;
  forearmLenM: number;
  thighLenM: number;
  shinLenM: number;
  footHeightM: number;
}

/**
 * 真实人体 7.5 头身武侠骨架比例（总高 1.80 米）
 */
export const REALISTIC_WUXIA_PROPORTIONS: Human3DProportions = {
  totalHeightM: 1.80,
  headHeightM: 0.23,
  neckHeightM: 0.08,
  torsoHeightM: 0.52,
  shoulderWidthM: 0.44,
  hipWidthM: 0.31,
  upperArmLenM: 0.31,
  forearmLenM: 0.28,
  thighLenM: 0.46,
  shinLenM: 0.45,
  footHeightM: 0.06,
};

export type Wuxia3DAnimState =
  | 'IDLE'
  | 'RUN'
  | 'COMBO_1'
  | 'COMBO_2'
  | 'COMBO_3'
  | 'GUARD_BREAK'
  | 'MINOR_ULT'
  | 'RAGE_ULT'
  | 'BLOCK'
  | 'DASH'
  | 'HITSTUN'
  | 'FALLING';

export interface Wuxia3DJointPose {
  hipYOffset: number;
  torsoPitch: number;
  torsoYaw: number;
  rightShoulderX: number;
  rightShoulderZ: number;
  rightElbowX: number;
  leftShoulderX: number;
  leftShoulderZ: number;
  leftElbowX: number;
  rightHipX: number;
  rightKneeX: number;
  leftHipX: number;
  leftKneeX: number;
}

export const WUXIA_3D_POSES: Record<Wuxia3DAnimState, Wuxia3DJointPose> = {
  IDLE: {
    hipYOffset: 0, torsoPitch: 0.08, torsoYaw: -0.18,
    rightShoulderX: -0.45, rightShoulderZ: -0.25, rightElbowX: -0.65,
    leftShoulderX: -0.35, leftShoulderZ: 0.28, leftElbowX: -0.75,
    rightHipX: -0.15, rightKneeX: 0.22, leftHipX: 0.18, leftKneeX: 0.18,
  },
  RUN: {
    hipYOffset: -0.05, torsoPitch: 0.28, torsoYaw: 0,
    rightShoulderX: 0.35, rightShoulderZ: -0.18, rightElbowX: -0.85,
    leftShoulderX: -0.45, leftShoulderZ: 0.18, leftElbowX: -0.85,
    rightHipX: -0.55, rightKneeX: 0.65, leftHipX: 0.48, leftKneeX: 0.35,
  },
  COMBO_1: {
    hipYOffset: -0.04, torsoPitch: 0.18, torsoYaw: 0.72,
    rightShoulderX: -1.35, rightShoulderZ: -0.55, rightElbowX: -0.18,
    leftShoulderX: 0.35, leftShoulderZ: 0.45, leftElbowX: -0.85,
    rightHipX: -0.38, rightKneeX: 0.42, leftHipX: 0.36, leftKneeX: 0.22,
  },
  COMBO_2: {
    hipYOffset: -0.05, torsoPitch: 0.16, torsoYaw: -0.78,
    rightShoulderX: -1.25, rightShoulderZ: 0.55, rightElbowX: -0.22,
    leftShoulderX: -0.25, leftShoulderZ: 0.55, leftElbowX: -0.65,
    rightHipX: 0.32, rightKneeX: 0.25, leftHipX: -0.42, leftKneeX: 0.45,
  },
  COMBO_3: {
    hipYOffset: -0.10, torsoPitch: 0.38, torsoYaw: 0.45,
    rightShoulderX: -1.85, rightShoulderZ: -0.20, rightElbowX: -0.10,
    leftShoulderX: 0.55, leftShoulderZ: 0.40, leftElbowX: -0.95,
    rightHipX: -0.62, rightKneeX: 0.68, leftHipX: 0.55, leftKneeX: 0.25,
  },
  GUARD_BREAK: {
    hipYOffset: -0.12, torsoPitch: 0.48, torsoYaw: 0.15,
    rightShoulderX: -2.25, rightShoulderZ: -0.12, rightElbowX: -0.12,
    leftShoulderX: -1.95, leftShoulderZ: 0.15, leftElbowX: -0.25,
    rightHipX: -0.58, rightKneeX: 0.65, leftHipX: 0.52, leftKneeX: 0.28,
  },
  MINOR_ULT: {
    hipYOffset: 0.12, torsoPitch: 0.22, torsoYaw: 1.45,
    rightShoulderX: -1.55, rightShoulderZ: -1.10, rightElbowX: -0.10,
    leftShoulderX: -1.20, leftShoulderZ: 1.10, leftElbowX: -0.35,
    rightHipX: -0.45, rightKneeX: 0.75, leftHipX: 0.45, leftKneeX: 0.75,
  },
  RAGE_ULT: {
    hipYOffset: 0.28, torsoPitch: 0.42, torsoYaw: 0.85,
    rightShoulderX: -2.55, rightShoulderZ: -0.35, rightElbowX: -0.05,
    leftShoulderX: -1.80, leftShoulderZ: 0.55, leftElbowX: -0.20,
    rightHipX: -0.65, rightKneeX: 0.85, leftHipX: 0.55, leftKneeX: 0.55,
  },
  BLOCK: {
    hipYOffset: -0.08, torsoPitch: -0.05, torsoYaw: -0.35,
    rightShoulderX: -1.15, rightShoulderZ: 0.48, rightElbowX: -1.25,
    leftShoulderX: -0.95, leftShoulderZ: -0.25, leftElbowX: -1.15,
    rightHipX: -0.35, rightKneeX: 0.48, leftHipX: 0.38, leftKneeX: 0.35,
  },
  DASH: {
    hipYOffset: -0.14, torsoPitch: 0.62, torsoYaw: 0,
    rightShoulderX: 0.85, rightShoulderZ: -0.25, rightElbowX: -0.35,
    leftShoulderX: 0.85, leftShoulderZ: 0.25, leftElbowX: -0.35,
    rightHipX: -0.75, rightKneeX: 0.85, leftHipX: 0.72, leftKneeX: 0.35,
  },
  HITSTUN: {
    hipYOffset: -0.04, torsoPitch: -0.38, torsoYaw: 0.25,
    rightShoulderX: -0.25, rightShoulderZ: -0.65, rightElbowX: -0.45,
    leftShoulderX: -0.25, leftShoulderZ: 0.65, leftElbowX: -0.45,
    rightHipX: 0.15, rightKneeX: 0.25, leftHipX: -0.15, leftKneeX: 0.35,
  },
  FALLING: {
    hipYOffset: 0, torsoPitch: -0.75, torsoYaw: 0.5,
    rightShoulderX: -2.4, rightShoulderZ: -0.9, rightElbowX: -0.2,
    leftShoulderX: -2.4, leftShoulderZ: 0.9, leftElbowX: -0.2,
    rightHipX: -0.5, rightKneeX: 0.9, leftHipX: 0.3, leftKneeX: 0.8,
  },
};

export interface QuadPlatform3DConfig {
  /** 大平台半边长（96m × 96m 宏大石台） */
  outerHalfSizeM: number;
  /** 中央高台半边长（36m × 36m） */
  centerHalfSizeM: number;
  /** 中央高台相对外台高差（1.4m） */
  centerElevationM: number;
  /** 四向石阶宽度 */
  stairHalfWidthM: number;
  /** 石阶坡道长度 */
  stairLengthM: number;
}

export const GRAND_QUAD_PLATFORM_3D: QuadPlatform3DConfig = {
  outerHalfSizeM: 48,
  centerHalfSizeM: 18,
  centerElevationM: 1.4,
  stairHalfWidthM: 4.5,
  stairLengthM: 4.5,
};

/**
 * 计算 3D 四方台任意 (x, z) 位置的地面高度；若超出悬崖边界返回 null（触发 Ring-Out 坠崖）
 */
export function sampleQuadPlatformElevation(
  x: number,
  z: number,
  cfg: QuadPlatform3DConfig = GRAND_QUAD_PLATFORM_3D
): number | null {
  if (Math.abs(x) > cfg.outerHalfSizeM || Math.abs(z) > cfg.outerHalfSizeM) {
    return null; // 坠落万丈悬崖！
  }
  const ax = Math.abs(x);
  const az = Math.abs(z);
  if (ax <= cfg.centerHalfSizeM && az <= cfg.centerHalfSizeM) {
    return cfg.centerElevationM;
  }
  // 四向石阶平滑过渡（东/西/南/北）
  const stairOuter = cfg.centerHalfSizeM + cfg.stairLengthM;
  if (ax <= cfg.stairHalfWidthM && az > cfg.centerHalfSizeM && az <= stairOuter) {
    const t = 1 - (az - cfg.centerHalfSizeM) / cfg.stairLengthM;
    return Number((t * cfg.centerElevationM).toFixed(3));
  }
  if (az <= cfg.stairHalfWidthM && ax > cfg.centerHalfSizeM && ax <= stairOuter) {
    const t = 1 - (ax - cfg.centerHalfSizeM) / cfg.stairLengthM;
    return Number((t * cfg.centerElevationM).toFixed(3));
  }
  return 0;
}

export function interpolateWuxia3DPose(
  a: Wuxia3DJointPose,
  b: Wuxia3DJointPose,
  t: number
): Wuxia3DJointPose {
  const c = Math.max(0, Math.min(1, t));
  const lerp = (u: number, v: number) => u + (v - u) * c;
  return {
    hipYOffset: lerp(a.hipYOffset, b.hipYOffset),
    torsoPitch: lerp(a.torsoPitch, b.torsoPitch),
    torsoYaw: lerp(a.torsoYaw, b.torsoYaw),
    rightShoulderX: lerp(a.rightShoulderX, b.rightShoulderX),
    rightShoulderZ: lerp(a.rightShoulderZ, b.rightShoulderZ),
    rightElbowX: lerp(a.rightElbowX, b.rightElbowX),
    leftShoulderX: lerp(a.leftShoulderX, b.leftShoulderX),
    leftShoulderZ: lerp(a.leftShoulderZ, b.leftShoulderZ),
    leftElbowX: lerp(a.leftElbowX, b.leftElbowX),
    rightHipX: lerp(a.rightHipX, b.rightHipX),
    rightKneeX: lerp(a.rightKneeX, b.rightKneeX),
    leftHipX: lerp(a.leftHipX, b.leftHipX),
    leftKneeX: lerp(a.leftKneeX, b.leftKneeX),
  };
}
