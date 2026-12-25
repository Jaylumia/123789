export interface KartPhysicalSpec {
  massKg: number;       // 280..420 kg
  agility: number;      // 0.75..1.25 转向灵敏度
  maxSpeed: number;     // 基准最高速
  baseAccel: number;    // 基准加速度
  baseGrip: number;     // 0.70..1.00 轮胎抓地力
}

export interface KartDynamicState {
  speed: number;
  latVel: number;
  slipAngle: number;
  spinAngVel: number;
  airY: number;
  airVy: number;
  suspY: number;
  suspVel: number;
}

export interface MomentumCollisionResult {
  aLatVelDelta: number;
  bLatVelDelta: number;
  aSpeedDelta: number;
  bSpeedDelta: number;
  aSpinImpulse: number;
  bSpinImpulse: number;
}

/**
 * 基于质量比与相对速度的动量守恒碰撞 + PIT 侧撞角动量结算
 */
export function resolveKartMomentumCollision(params: {
  massA: number;
  massB: number;
  speedA: number;
  speedB: number;
  laneA: number;
  laneB: number;
  distA: number;
  distB: number;
  bullyMultA?: number;
  bullyMultB?: number;
}): MomentumCollisionResult {
  const { massA, massB, speedA, speedB, laneA, laneB, distA, distB } = params;
  const bullyA = params.bullyMultA ?? 1.0;
  const bullyB = params.bullyMultB ?? 1.0;
  const totalM = Math.max(1, massA + massB);

  const dir = laneA < laneB ? -1 : 1;
  const baseLatImpulse = 0.042;

  // 重车撞轻车时，轻车获得更大的横向击退速度
  const aLatVelDelta = dir * baseLatImpulse * (massB / totalM) * 2.0 * bullyB;
  const bLatVelDelta = -dir * baseLatImpulse * (massA / totalM) * 2.0 * bullyA;

  // 追尾纵向动量传递（后车更快时把前车往前顶、自身减速）
  let aSpeedDelta = 0;
  let bSpeedDelta = 0;
  const relSpeed = speedA - speedB;
  if (distA < distB && relSpeed > 0) {
    const transfer = relSpeed * 0.55;
    aSpeedDelta = -transfer * (massB / totalM) * 1.4;
    bSpeedDelta = transfer * (massA / totalM) * 1.1;
  } else if (distB < distA && relSpeed < 0) {
    const transfer = -relSpeed * 0.55;
    bSpeedDelta = -transfer * (massA / totalM) * 1.4;
    aSpeedDelta = transfer * (massB / totalM) * 1.1;
  }

  // 偏心侧撞产生角动量（PIT 动作导致车身短暂甩尾打横）
  const offsetSign = distA < distB ? 1 : -1;
  const aSpinImpulse = offsetSign * dir * 0.14 * (massB / totalM) * bullyB;
  const bSpinImpulse = -offsetSign * dir * 0.14 * (massA / totalM) * bullyA;

  return {
    aLatVelDelta,
    bLatVelDelta,
    aSpeedDelta,
    bSpeedDelta,
    aSpinImpulse,
    bSpinImpulse,
  };
}

/**
 * 计算弯道离心力、坡度重力分量与非线性空气阻力
 */
export function computeTrackForces(params: {
  speed: number;
  maxSpeed: number;
  massKg: number;
  curvature: number;
  slope: number;
  inSlipstream: boolean;
}): {
  centrifugalLatAccel: number;
  slopeLongAccel: number;
  aeroDragDecel: number;
} {
  const { speed, maxSpeed, massKg, curvature, slope, inSlipstream } = params;
  const vRatio = maxSpeed > 0 ? speed / maxSpeed : 0;
  const massFactor = massKg / 340;

  // 离心力与 v^2 * 曲率 * 质量成正比，将车向外推
  const centrifugalLatAccel = -curvature * (vRatio * vRatio) * 0.042 * massFactor;
  // 上坡减速、下坡加速，重车上坡更吃力
  const slopeLongAccel = -slope * 0.000018 * massFactor;
  // 空气阻力与 v^2 成正比，吸尾流时风阻降低 35%
  const dragScale = inSlipstream ? 0.65 : 1.0;
  const aeroDragDecel = (speed * speed) * 0.42 * dragScale;

  return { centrifugalLatAccel, slopeLongAccel, aeroDragDecel };
}
