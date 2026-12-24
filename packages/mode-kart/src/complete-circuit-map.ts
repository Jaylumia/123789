export interface CircuitVec2 {
  x: number;
  y: number;
}

export interface CircuitSector {
  id: string;
  name: string;
  startS: number; // [0, 1)
  endS: number;   // (0, 1]
  recommendedDrift: boolean;
  /** 路面宽度倍率：1.0 为 8 车宽直道，0.56 为极窄高危险桥 */
  widthScale: number;
  isChokepoint: boolean;
  hasCrosswind: boolean;
}

export type CircuitFeatureKind =
  | 'ITEM_BOX'
  | 'BOOST_PAD'
  | 'JUMP_RAMP'
  | 'SHORTCUT_ENTRY'
  | 'OIL_SLICK'
  | 'LASER_GATE'
  | 'GRAVEL_TRAP';

export interface CircuitFeature {
  id: string;
  s: number;
  lane: number; // [-0.88, 0.88]
  kind: CircuitFeatureKind;
  phase?: number | undefined;
  rowIndex?: number | undefined;
}

// ============================================================================
// 10 种全原创高互动道具（支持双道具槽连招）
// ============================================================================
export const COMPLETE_KART_ITEMS = [
  'OVERLOAD_SEEKER', // 1. 过载追踪弹：锁定前方最近的敌方车手
  'ORBITAL_STRIKE',  // 2. 天基雷暴：精准制裁敌方领跑第一名（高空雷击）
  'EMP_BOMB',        // 3. 范围脉冲弹：向前抛射范围减速爆炸，波及多辆车
  'STATIC_MINE',     // 4. 后置能量地雷：在当前车道部署实体地雷，后车踩中打转
  'QUANTUM_MAGNET',  // 5. 量子磁铁：吸附前方车辆获得强力牵引加速
  'PHASE_SHIELD',    // 6. 相位护盾：抵挡下一次任何攻击或陷阱
  'TEAM_AEGIS',      // 7. 全队圣盾：给己方所有队友同时套上相位护盾
  'NITRO_SURGE',     // 8. 超频氮气：高爆发极速冲刺
  'GLITCH_VIRUS',    // 9. 反向干扰病毒：干扰周围敌车转向并轻微减速
  'WARP_SLIPSTREAM', // 10. 时空跃迁翼：落后专属翻盘神技（超长加速 + 临时霸体无敌）
] as const;

export type CompleteKartItemId = (typeof COMPLETE_KART_ITEMS)[number];

export interface ItemMetadata {
  id: CompleteKartItemId;
  name: string;
  category: 'attack' | 'trap' | 'defense' | 'boost';
  description: string;
}

export const COMPLETE_ITEM_CATALOG: Record<CompleteKartItemId, ItemMetadata> = {
  OVERLOAD_SEEKER: { id: 'OVERLOAD_SEEKER', name: '过载追踪弹', category: 'attack', description: '锁定前方敌方车手造成强力减速' },
  ORBITAL_STRIKE:  { id: 'ORBITAL_STRIKE',  name: '天基雷暴',   category: 'attack', description: '高空定点制裁敌方最靠前的领跑者' },
  EMP_BOMB:        { id: 'EMP_BOMB',        name: '脉冲水雷',   category: 'attack', description: '前方范围电磁爆炸，波及多名对手' },
  STATIC_MINE:     { id: 'STATIC_MINE',     name: '后置地雷',   category: 'trap',   description: '在车尾留下实体地雷，后车触碰即打滑' },
  QUANTUM_MAGNET:  { id: 'QUANTUM_MAGNET',  name: '量子磁铁',   category: 'boost',  description: '锁定前车牵引加速并拉近身位' },
  PHASE_SHIELD:    { id: 'PHASE_SHIELD',    name: '相位护盾',   category: 'defense', description: '抵挡下一次道具攻击或赛道陷阱' },
  TEAM_AEGIS:      { id: 'TEAM_AEGIS',      name: '全队圣盾',   category: 'defense', description: '为全队成员同时展开相位护盾' },
  NITRO_SURGE:     { id: 'NITRO_SURGE',     name: '超频氮气',   category: 'boost',  description: '瞬间释放超频推力大幅提速' },
  GLITCH_VIRUS:    { id: 'GLITCH_VIRUS',    name: '干扰病毒',   category: 'attack', description: '令周围敌方车手短暂转向失灵' },
  WARP_SLIPSTREAM: { id: 'WARP_SLIPSTREAM', name: '时空跃迁',   category: 'boost',  description: '落后翻盘神技：超长极速且免疫干扰' },
};

/**
 * 18 个高难度几何控制点：
 * 包含 8 车宽发车直道 -> 1号高速大弯 -> 连续双发卡弯 -> 极限 S 减速弯 ->
 * 极窄高空险桥（侧风）-> 量子飞跃捷径段 -> 地下隧道加速带 -> 终极回头弯 -> 冲刺直道
 */
export const GRAND_CIRCUIT_CONTROL_POINTS: readonly CircuitVec2[] = [
  { x: 0, y: 0 },          // 0: 起终点 8 车宽大直道
  { x: 1200, y: 0 },       // 1: 发车直道尾
  { x: 2250, y: -180 },    // 2: 1号高速右切弯
  { x: 2780, y: -960 },    // 3: 1号发卡弯顶
  { x: 2050, y: -1680 },   // 4: 1号发卡弯出弯
  { x: 1320, y: -1120 },   // 5: 反向 2 号发卡弯顶（连续回头弯！）
  { x: 640, y: -1880 },    // 6: 连续 S 减速弯入弯
  { x: -160, y: -1460 },   // 7: S 减速弯中段
  { x: -880, y: -2150 },   // 8: S 减速弯出弯
  { x: -1950, y: -2060 },  // 9: 高空极窄险桥入口
  { x: -2720, y: -1240 },  // 10: 险桥中段（强侧风 + 激光门）
  { x: -2420, y: -220 },   // 11: 险桥出口
  { x: -1620, y: 240 },    // 12: 量子捷径分叉弯
  { x: -2280, y: 1120 },   // 13: 霓虹深渊发卡弯
  { x: -1460, y: 1840 },   // 14: 地下超导加速隧道入口
  { x: -320, y: 1620 },    // 15: 加速隧道中段
  { x: 480, y: 1080 },     // 16: 终极减速弯
  { x: -380, y: 420 },     // 17: 回正冲刺弯
];

export const GRAND_CIRCUIT_SECTORS: readonly CircuitSector[] = [
  { id: 'S1', name: '8车宽发车直道',   startS: 0.00, endS: 0.11, recommendedDrift: false, widthScale: 1.00, isChokepoint: false, hasCrosswind: false },
  { id: 'S2', name: '双发卡连环急弯', startS: 0.11, endS: 0.27, recommendedDrift: true,  widthScale: 0.78, isChokepoint: true,  hasCrosswind: false },
  { id: 'S3', name: '立交连续 S 险弯', startS: 0.27, endS: 0.42, recommendedDrift: true,  widthScale: 0.70, isChokepoint: true,  hasCrosswind: false },
  { id: 'S4', name: '高空极窄风阻桥', startS: 0.42, endS: 0.56, recommendedDrift: false, widthScale: 0.58, isChokepoint: true,  hasCrosswind: true  },
  { id: 'S5', name: '量子飞跃捷径弯', startS: 0.56, endS: 0.69, recommendedDrift: true,  widthScale: 0.76, isChokepoint: false, hasCrosswind: false },
  { id: 'S6', name: '深渊回头死亡弯', startS: 0.69, endS: 0.80, recommendedDrift: true,  widthScale: 0.66, isChokepoint: true,  hasCrosswind: false },
  { id: 'S7', name: '超导连环加速道', startS: 0.80, endS: 0.91, recommendedDrift: false, widthScale: 0.88, isChokepoint: false, hasCrosswind: false },
  { id: 'S8', name: '终极冲刺减速弯', startS: 0.91, endS: 1.00, recommendedDrift: true,  widthScale: 0.82, isChokepoint: true,  hasCrosswind: false },
];

/**
 * 9 排超密集道具箱排布（每排 6~8 个横跨全车道，一圈共 62 个道具箱！）
 */
export const ITEM_ROW_SPECS: ReadonlyArray<{ s: number; count: number }> = [
  { s: 0.075, count: 8 }, // 发车直道满排 8 个，8 车并排人手一个！
  { s: 0.175, count: 7 },
  { s: 0.285, count: 7 },
  { s: 0.395, count: 6 },
  { s: 0.505, count: 6 }, // 极窄险桥 6 连排
  { s: 0.615, count: 7 },
  { s: 0.735, count: 7 },
  { s: 0.845, count: 7 },
  { s: 0.945, count: 7 }, // 冲线前最后搏命排
];

export function buildCompleteCircuitFeatures(): CircuitFeature[] {
  const list: CircuitFeature[] = [];
  let seq = 0;

  // 1. 生成 9 排 × 6~8 个横向道具箱（共 62 个）
  ITEM_ROW_SPECS.forEach((row, rowIdx) => {
    for (let i = 0; i < row.count; i++) {
      const lane = row.count === 1 ? 0 : -0.82 + (i * 1.64) / (row.count - 1);
      list.push({
        id: `box_${rowIdx}_${i}`,
        s: row.s,
        lane: Number(lane.toFixed(3)),
        kind: 'ITEM_BOX',
        rowIndex: rowIdx,
      });
    }
  });

  // 2. 连环加速带 & 飞跃跳台 & 量子捷径
  const boosts: Array<{ s: number; lane: number; kind: CircuitFeatureKind }> = [
    { s: 0.04, lane: 0.0, kind: 'BOOST_PAD' },
    { s: 0.04, lane: -0.55, kind: 'BOOST_PAD' },
    { s: 0.04, lane: 0.55, kind: 'BOOST_PAD' },
    { s: 0.59, lane: -0.76, kind: 'SHORTCUT_ENTRY' },
    { s: 0.65, lane: 0.0, kind: 'JUMP_RAMP' },
    { s: 0.82, lane: -0.35, kind: 'BOOST_PAD' },
    { s: 0.82, lane: 0.35, kind: 'BOOST_PAD' },
    { s: 0.88, lane: 0.0, kind: 'JUMP_RAMP' },
    { s: 0.97, lane: 0.0, kind: 'BOOST_PAD' },
  ];
  for (const b of boosts) {
    list.push({ id: `ft_${++seq}`, ...b });
  }

  // 3. 高难度障碍：油污区 + 动态激光门 + 外弯砂石减速带
  const hazards: Array<{ s: number; lane: number; kind: CircuitFeatureKind; phase?: number }> = [
    { s: 0.145, lane: -0.35, kind: 'OIL_SLICK' },
    { s: 0.235, lane: 0.40, kind: 'OIL_SLICK' },
    { s: 0.335, lane: -0.45, kind: 'LASER_GATE', phase: 0 },
    { s: 0.365, lane: 0.45, kind: 'LASER_GATE', phase: 110 },
    { s: 0.465, lane: 0.0, kind: 'LASER_GATE', phase: 45 },
    { s: 0.535, lane: -0.42, kind: 'OIL_SLICK' },
    { s: 0.715, lane: 0.52, kind: 'GRAVEL_TRAP' },
    { s: 0.775, lane: -0.30, kind: 'LASER_GATE', phase: 90 },
    { s: 0.865, lane: 0.48, kind: 'OIL_SLICK' },
    { s: 0.925, lane: -0.48, kind: 'GRAVEL_TRAP' },
  ];
  for (const h of hazards) {
    list.push({
      id: `hz_${++seq}`,
      s: h.s,
      lane: h.lane,
      kind: h.kind,
      ...(h.phase !== undefined ? { phase: h.phase } : {}),
    });
  }

  return list;
}

/**
 * 按排名 + LCK 气运抽取 10 种道具（落后高概率出天基雷暴/时空跃迁/量子磁铁，领跑多出地雷/护盾/圣盾）
 */
export function rollCompleteCircuitItem(
  rank: number,
  luckFactor: number,
  rng: () => number
): CompleteKartItemId {
  const r = Math.min(0.999, rng() * (0.85 + luckFactor * 0.25));
  if (rank <= 2) {
    if (r < 0.28) return 'STATIC_MINE';
    if (r < 0.52) return 'PHASE_SHIELD';
    if (r < 0.70) return 'TEAM_AEGIS';
    if (r < 0.85) return 'EMP_BOMB';
    return 'NITRO_SURGE';
  }
  if (rank <= 5) {
    if (r < 0.20) return 'OVERLOAD_SEEKER';
    if (r < 0.36) return 'EMP_BOMB';
    if (r < 0.50) return 'QUANTUM_MAGNET';
    if (r < 0.64) return 'NITRO_SURGE';
    if (r < 0.76) return 'GLITCH_VIRUS';
    if (r < 0.88) return 'PHASE_SHIELD';
    return 'ORBITAL_STRIKE';
  }
  // 6~8 名落后反击池
  if (r < 0.24) return 'WARP_SLIPSTREAM';
  if (r < 0.48) return 'ORBITAL_STRIKE';
  if (r < 0.68) return 'QUANTUM_MAGNET';
  if (r < 0.84) return 'OVERLOAD_SEEKER';
  return 'TEAM_AEGIS';
}

export interface SampledCircuitPoint {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  halfWidth: number;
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

export class CompleteGrandCircuitMap {
  public readonly baseHalfWidth = 176; // 宽 352px，轻松容纳 8 车并排 + 8 连道具排
  public readonly totalLaps = 3;
  public readonly totalLength: number;
  public readonly samples: SampledCircuitPoint[];
  public readonly features: CircuitFeature[];

  constructor(samplesPerSegment = 42) {
    const pts = GRAND_CIRCUIT_CONTROL_POINTS;
    const n = pts.length;
    const raw: CircuitVec2[] = [];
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

    const m = raw.length;
    const sampled: SampledCircuitPoint[] = [];
    let cumLen = 0;
    for (let i = 0; i < m; i++) {
      const cur = raw[i]!;
      const prev = raw[(i - 1 + m) % m]!;
      const next = raw[(i + 1) % m]!;
      if (i > 0) cumLen += Math.hypot(cur.x - prev.x, cur.y - prev.y);
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const sNorm = i / m;
      const sec =
        GRAND_CIRCUIT_SECTORS.find((x) => sNorm >= x.startS && sNorm < x.endS) ??
        GRAND_CIRCUIT_SECTORS[0]!;
      sampled.push({
        x: cur.x,
        y: cur.y,
        tx: dx / len,
        ty: dy / len,
        nx: -dy / len,
        ny: dx / len,
        halfWidth: this.baseHalfWidth * sec.widthScale,
      });
    }

    this.totalLength = cumLen + Math.hypot(raw[0]!.x - raw[m - 1]!.x, raw[0]!.y - raw[m - 1]!.y);
    this.samples = sampled;
    this.features = buildCompleteCircuitFeatures();
  }

  public sampleAt(sNorm: number, lane = 0): {
    x: number;
    y: number;
    heading: number;
    halfWidth: number;
    sector: CircuitSector;
  } {
    const s = ((sNorm % 1) + 1) % 1;
    const f = s * this.samples.length;
    const i0 = Math.floor(f) % this.samples.length;
    const i1 = (i0 + 1) % this.samples.length;
    const frac = f - Math.floor(f);
    const a = this.samples[i0]!;
    const b = this.samples[i1]!;
    const cx = a.x + (b.x - a.x) * frac;
    const cy = a.y + (b.y - a.y) * frac;
    const nx = a.nx + (b.nx - a.nx) * frac;
    const ny = a.ny + (b.ny - a.ny) * frac;
    const tx = a.tx + (b.tx - a.tx) * frac;
    const ty = a.ty + (b.ty - a.ty) * frac;
    const hw = a.halfWidth + (b.halfWidth - a.halfWidth) * frac;
    const sector =
      GRAND_CIRCUIT_SECTORS.find((sec) => s >= sec.startS && s < sec.endS) ??
      GRAND_CIRCUIT_SECTORS[0]!;
    return {
      x: cx + nx * (lane * (hw - 16)),
      y: cy + ny * (lane * (hw - 16)),
      heading: Math.atan2(ty, tx),
      halfWidth: hw,
      sector,
    };
  }
}
