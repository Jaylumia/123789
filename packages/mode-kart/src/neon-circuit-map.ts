/**
 * 霓虹超导环线 (Neon Hyper-Circuit) — 3~4 分钟完整大地图定义
 * - 6 大赛段（发车直道 / 赛博发卡弯 / 立交 S 弯 / 超导加速隧道 / 量子捷径分叉 / 终极减速弯）
 * - 总长度约 13,600 世界单位，3 圈完赛耗时约 3 分 10 秒 ~ 3 分 45 秒（60Hz）
 * - 采用 Catmull-Rom 闭合样条插值，提供确定性坐标、切线与赛段查询
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface TrackSector {
  id: string;
  name: string;
  startS: number; // [0, 1)
  endS: number;   // (0, 1]
  recommendedDrift: boolean;
}

export interface TrackFeature {
  s: number;       // 归一化赛道进度 [0, 1)
  lane: number;    // 横向偏移 [-0.85, 0.85]
  kind: 'ITEM_BOX' | 'BOOST_PAD' | 'SHORTCUT_ENTRY';
}

export const NEON_CIRCUIT_CONTROL_POINTS: readonly Vec2[] = [
  { x: 0, y: 0 },         // 0: 起终点大直道
  { x: 1100, y: 0 },      // 1: 1号高速直道尾
  { x: 1950, y: -220 },   // 2: 外弯入弯
  { x: 2450, y: -920 },   // 3: 赛博发卡弯顶
  { x: 1750, y: -1580 },  // 4: 发卡弯出弯
  { x: 850, y: -1280 },   // 5: 立交 S 弯 1
  { x: 120, y: -1820 },   // 6: 立交 S 弯 2
  { x: -860, y: -1920 },  // 7: 超导加速隧道入口
  { x: -1880, y: -1560 }, // 8: 隧道极速段
  { x: -2320, y: -680 },  // 9: 量子分叉急弯
  { x: -1680, y: 260 },   // 10: 霓虹港区弯道
  { x: -1950, y: 1120 },  // 11: 终极减速弯入口
  { x: -1020, y: 1420 },  // 12: 减速弯出弯
  { x: -420, y: 520 },    // 13: 冲刺弯回正
];

export const NEON_CIRCUIT_SECTORS: readonly TrackSector[] = [
  { id: 'S1', name: '霓虹发车直道', startS: 0.0, endS: 0.16, recommendedDrift: false },
  { id: 'S2', name: '赛博发卡弯', startS: 0.16, endS: 0.34, recommendedDrift: true },
  { id: 'S3', name: '立交连续 S 弯', startS: 0.34, endS: 0.52, recommendedDrift: true },
  { id: 'S4', name: '超导加速隧道', startS: 0.52, endS: 0.68, recommendedDrift: false },
  { id: 'S5', name: '量子分叉弯道', startS: 0.68, endS: 0.84, recommendedDrift: true },
  { id: 'S6', name: '终极冲刺减速弯', startS: 0.84, endS: 1.0, recommendedDrift: true },
];

export const NEON_CIRCUIT_FEATURES: readonly TrackFeature[] = [
  // 道具箱组（每圈 6 组，高频道具互轰）
  { s: 0.10, lane: -0.45, kind: 'ITEM_BOX' },
  { s: 0.10, lane: 0.45, kind: 'ITEM_BOX' },
  { s: 0.27, lane: 0.0, kind: 'ITEM_BOX' },
  { s: 0.27, lane: 0.55, kind: 'ITEM_BOX' },
  { s: 0.44, lane: -0.5, kind: 'ITEM_BOX' },
  { s: 0.44, lane: 0.5, kind: 'ITEM_BOX' },
  { s: 0.61, lane: -0.35, kind: 'ITEM_BOX' },
  { s: 0.61, lane: 0.35, kind: 'ITEM_BOX' },
  { s: 0.77, lane: 0.0, kind: 'ITEM_BOX' },
  { s: 0.77, lane: -0.55, kind: 'ITEM_BOX' },
  { s: 0.91, lane: -0.4, kind: 'ITEM_BOX' },
  { s: 0.91, lane: 0.4, kind: 'ITEM_BOX' },
  // 赛道加速带
  { s: 0.05, lane: 0.0, kind: 'BOOST_PAD' },
  { s: 0.56, lane: 0.0, kind: 'BOOST_PAD' },
  { s: 0.64, lane: -0.25, kind: 'BOOST_PAD' },
  { s: 0.96, lane: 0.0, kind: 'BOOST_PAD' },
  // 高风险量子捷径入口（贴内弯触发额外冲刺）
  { s: 0.73, lane: -0.78, kind: 'SHORTCUT_ENTRY' },
];

export interface SampledTrackPoint {
  x: number;
  y: number;
  tx: number; // 单位切线 X
  ty: number; // 单位切线 Y
  nx: number; // 单位法线 X（指向外侧）
  ny: number; // 单位法线 Y
  cumLen: number;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * 预采样闭合赛道查找表（600 段高精度采样），支持 O(1) 按弧长比例 s ∈ [0, 1) 查询
 */
export class NeonHyperCircuitMap {
  public readonly trackHalfWidth = 115;
  public readonly totalLaps = 3;
  public readonly totalLength: number;
  public readonly samples: SampledTrackPoint[];

  constructor(samplesPerSegment = 42) {
    const pts = NEON_CIRCUIT_CONTROL_POINTS;
    const n = pts.length;
    const raw: Vec2[] = [];

    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n]!;
      const p1 = pts[i]!;
      const p2 = pts[(i + 1) % n]!;
      const p3 = pts[(i + 2) % n]!;
      for (let j = 0; j < samplesPerSegment; j++) {
        const t = j / samplesPerSegment;
        raw.push({
          x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
          y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
        });
      }
    }

    const sampled: SampledTrackPoint[] = [];
    let cumLen = 0;
    const m = raw.length;
    for (let i = 0; i < m; i++) {
      const cur = raw[i]!;
      const prev = raw[(i - 1 + m) % m]!;
      const next = raw[(i + 1) % m]!;
      if (i > 0) {
        cumLen += Math.hypot(cur.x - prev.x, cur.y - prev.y);
      }
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const tx = dx / len;
      const ty = dy / len;
      sampled.push({
        x: cur.x,
        y: cur.y,
        tx,
        ty,
        nx: -ty,
        ny: tx,
        cumLen,
      });
    }

    const last = raw[m - 1]!;
    const first = raw[0]!;
    this.totalLength = cumLen + Math.hypot(first.x - last.x, first.y - last.y);
    this.samples = sampled;
  }

  public sampleAtNormalized(sNorm: number, laneOffset = 0): {
    x: number;
    y: number;
    heading: number;
    sector: TrackSector;
  } {
    const s = ((sNorm % 1) + 1) % 1;
    const idxFloat = s * this.samples.length;
    const i0 = Math.floor(idxFloat) % this.samples.length;
    const i1 = (i0 + 1) % this.samples.length;
    const frac = idxFloat - Math.floor(idxFloat);

    const a = this.samples[i0]!;
    const b = this.samples[i1]!;
    const cx = a.x + (b.x - a.x) * frac;
    const cy = a.y + (b.y - a.y) * frac;
    const nx = a.nx + (b.nx - a.nx) * frac;
    const ny = a.ny + (b.ny - a.ny) * frac;
    const tx = a.tx + (b.tx - a.tx) * frac;
    const ty = a.ty + (b.ty - a.ty) * frac;

    const offsetPx = laneOffset * (this.trackHalfWidth - 18);
    const sector =
      NEON_CIRCUIT_SECTORS.find((sec) => s >= sec.startS && s < sec.endS) ??
      NEON_CIRCUIT_SECTORS[0]!;

    return {
      x: cx + nx * offsetPx,
      y: cy + ny * offsetPx,
      heading: Math.atan2(ty, tx),
      sector,
    };
  }
}
