export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Track3DSector {
  id: string;
  name: string;
  startS: number;
  endS: number;
  widthScale: number;
  recommendedDrift: boolean;
  isElevatedBridge: boolean;
}

export interface Kart3DSkeletonRigSpec {
  chassisLength: number;
  chassisWidth: number;
  frontWheelRadius: number;
  rearWheelRadius: number;
  wheelbase: number;
  maxSteerAngleRad: number;
  maxDriverLeanRad: number;
  helmetRadius: number;
}

export const DEFAULT_KART_3D_RIG: Kart3DSkeletonRigSpec = {
  chassisLength: 4.4,
  chassisWidth: 2.3,
  frontWheelRadius: 0.48,
  rearWheelRadius: 0.58,
  wheelbase: 2.7,
  maxSteerAngleRad: 0.45,
  maxDriverLeanRad: 0.34,
  helmetRadius: 0.62,
};

/**
 * 18 个 3D 立体赛道控制点（单位：米，Y 为海拔高度）：
 * 包含宽阔发车直道 -> 双发卡爬坡弯 -> 立交连续S弯 -> 高空风阻桥(Y=32m) ->
 * 飞跃下坡捷径 -> 深渊回头弯 -> 超导隧道直道 -> 冲刺弯
 */
export const CIRCUIT_3D_CONTROL_POINTS: readonly Vec3[] = [
  { x: 0,    y: 0,  z: 0 },
  { x: 135,  y: 0,  z: 0 },
  { x: 255,  y: 4,  z: -24 },
  { x: 315,  y: 12, z: -115 },
  { x: 235,  y: 18, z: -195 },
  { x: 150,  y: 14, z: -130 },
  { x: 75,   y: 20, z: -215 },
  { x: -18,  y: 26, z: -170 },
  { x: -102, y: 32, z: -245 },
  { x: -225, y: 34, z: -235 },
  { x: -310, y: 30, z: -140 },
  { x: -275, y: 18, z: -25 },
  { x: -185, y: 10, z: 28 },
  { x: -260, y: 4,  z: 128 },
  { x: -165, y: -4, z: 210 },
  { x: -36,  y: -6, z: 185 },
  { x: 54,   y: -2, z: 124 },
  { x: -45,  y: 0,  z: 48 },
];

export const CIRCUIT_3D_SECTORS: readonly Track3DSector[] = [
  { id: 'S1', name: '8车宽发车直道',   startS: 0.00, endS: 0.11, widthScale: 1.00, recommendedDrift: false, isElevatedBridge: false },
  { id: 'S2', name: '爬坡双发卡急弯', startS: 0.11, endS: 0.27, widthScale: 0.84, recommendedDrift: true,  isElevatedBridge: false },
  { id: 'S3', name: '立交连续 S 险弯', startS: 0.27, endS: 0.42, widthScale: 0.78, recommendedDrift: true,  isElevatedBridge: true  },
  { id: 'S4', name: '高空云端风阻桥', startS: 0.42, endS: 0.56, widthScale: 0.70, recommendedDrift: false, isElevatedBridge: true  },
  { id: 'S5', name: '下坡量子捷径弯', startS: 0.56, endS: 0.69, widthScale: 0.82, recommendedDrift: true,  isElevatedBridge: false },
  { id: 'S6', name: '深渊回头死亡弯', startS: 0.69, endS: 0.80, widthScale: 0.74, recommendedDrift: true,  isElevatedBridge: false },
  { id: 'S7', name: '地下超导加速道', startS: 0.80, endS: 0.91, widthScale: 0.92, recommendedDrift: false, isElevatedBridge: false },
  { id: 'S8', name: '终极冲刺减速弯', startS: 0.91, endS: 1.00, widthScale: 0.88, recommendedDrift: true,  isElevatedBridge: false },
];

export function compute3DDriverPose(steerInput: number, isBoosting: boolean, isStunned: boolean): {
  wheelSteerRad: number;
  driverLeanRad: number;
  helmetYawRad: number;
  torsoPitchRad: number;
} {
  const clamped = Math.max(-1, Math.min(1, steerInput));
  return {
    wheelSteerRad: clamped * DEFAULT_KART_3D_RIG.maxSteerAngleRad,
    driverLeanRad: -clamped * DEFAULT_KART_3D_RIG.maxDriverLeanRad,
    helmetYawRad: clamped * 0.32,
    torsoPitchRad: isStunned ? -0.25 : isBoosting ? 0.22 : 0.06,
  };
}
