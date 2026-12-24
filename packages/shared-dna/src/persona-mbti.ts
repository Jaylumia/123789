import { z } from 'zod';

export const MBTI_TYPES = [
  'INTJ', 'INTP', 'ENTJ', 'ENTP',
  'INFJ', 'INFP', 'ENFJ', 'ENFP',
  'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ',
  'ISTP', 'ISFP', 'ESTP', 'ESFP',
] as const;

export type MbtiType = (typeof MBTI_TYPES)[number];

export interface FourAxisPersona {
  aggression: number;      // -100..100（正态分布，大多数人在 -35..+35）
  altruism: number;        // -100..100
  risk_tolerance: number;  // -100..100
  tilt_resistance: number; // -100..100
}

export interface NaturalPersonaProfile extends FourAxisPersona {
  mbti: MbtiType;
  /** 说话活跃度 [0.25, 0.95]：E 人更爱搭话，I 人平时话少、关键时刻一针见血 */
  talkativeness: number;
  /** 自然性格摘要（供 UI 展示与大模型轻量提示，不做脸谱化标签） */
  temperament_note: string;
}

export const NaturalPersonaSchema = z
  .object({
    aggression: z.number().int().min(-100).max(100),
    altruism: z.number().int().min(-100).max(100),
    risk_tolerance: z.number().int().min(-100).max(100),
    tilt_resistance: z.number().int().min(-100).max(100),
    mbti: z.enum(MBTI_TYPES),
    talkativeness: z.number().min(0.2).max(1.0),
    temperament_note: z.string().min(2).max(80),
  })
  .strict();

export interface MbtiTraitDescriptor {
  mbti: MbtiType;
  energy: 'E' | 'I';
  perception: 'N' | 'S';
  judgment: 'T' | 'F';
  lifestyle: 'J' | 'P';
  speakingStyle: string;
  baseTalkativeness: number;
}

const MBTI_STYLE_HINTS: Record<MbtiType, { style: string; talk: number }> = {
  INTJ: { style: '冷静克制、看重全局节奏，平时话不多，开口往往直指对手漏洞', talk: 0.36 },
  INTP: { style: '爱琢磨机制和走线细节，吐槽带点冷幽默，顺风逆风都比较淡定', talk: 0.42 },
  ENTJ: { style: '胜负欲强、习惯主导节奏，喜欢直接点出局势或指挥队友', talk: 0.78 },
  ENTP: { style: '思维跳脱、爱接梗和试探对手，顺风容易整花活，嘴炮带点调侃', talk: 0.86 },
  INFJ: { style: '观察细腻、平时温和有礼，但记仇很深，反杀时语气平静却扎心', talk: 0.38 },
  INFP: { style: '平时佛系安静、不太主动挑事，真被惹毛了情绪反差很大', talk: 0.34 },
  ENFJ: { style: '热心照顾队友情绪，团战爱鼓劲，对阴人行为会直接表达不满', talk: 0.80 },
  ENFP: { style: '气氛组选手、话密且有感染力，赢了开心、失误了也能自嘲', talk: 0.90 },
  ISTJ: { style: '稳健务实、按部就班，不爱放空话，用稳定发挥回应挑衅', talk: 0.32 },
  ISFJ: { style: '默默护航型，记性好、护短，谁欺负队友会记在心里', talk: 0.36 },
  ESTJ: { style: '直来直去、讲究效率，看不惯队友乱跑或对手拖节奏', talk: 0.74 },
  ESFJ: { style: '爱互动、重团队配合，公屏聊天自然接地气', talk: 0.82 },
  ISTP: { style: '话少手狠、临场反应快，不爱嘴炮，更喜欢用极限操作说话', talk: 0.30 },
  ISFP: { style: '随性凭手感开，不爱被指挥，偶尔冒出一句很真实的小吐槽', talk: 0.40 },
  ESTP: { style: '爱正面硬刚和赌机会，反应直接、情绪外放，打嗨了话会变多', talk: 0.84 },
  ESFP: { style: '爱热闹、享受赛场节目效果，不管领先落后都能聊得很开心', talk: 0.88 },
};

export function describeMbti(mbti: MbtiType): MbtiTraitDescriptor {
  const hint = MBTI_STYLE_HINTS[mbti];
  return {
    mbti,
    energy: mbti[0] as 'E' | 'I',
    perception: mbti[1] as 'N' | 'S',
    judgment: mbti[2] as 'T' | 'F',
    lifestyle: mbti[3] as 'J' | 'P',
    speakingStyle: hint.style,
    baseTalkativeness: hint.talk,
  };
}

/**
 * 钟形分布采样（4 组均匀随机均值近似正态分布，标准差约 ~28）：
 * - ~75% 落在 [-35, +35]（正常人区间：有小脾气、会变通，不极端）
 * - ~18% 落在 ±35..65（性格鲜明）
 * - ~7%  落在 ±65..100（稀有极端个性）
 */
export function sampleBellCurveAxis(rng: () => number): number {
  const u = (rng() + rng() + rng() + rng()) / 4; // [0, 1], mean 0.5, std ~0.144
  const centered = (u - 0.5) * 200;              // [-100, 100], std ~28.8
  return Math.max(-100, Math.min(100, Math.round(centered)));
}

/**
 * 生成自然人格档案：
 * - 四轴走钟形正态分布，告别全员极端脸谱
 * - MBTI 与四轴弱关联（允许反差感，比如稳重的 ENTP 或上头的 INFP）
 */
export function generateNaturalPersona(rng: () => number): NaturalPersonaProfile {
  const aggression = sampleBellCurveAxis(rng);
  const altruism = sampleBellCurveAxis(rng);
  const risk_tolerance = sampleBellCurveAxis(rng);
  const tilt_resistance = sampleBellCurveAxis(rng);

  // 弱关联偏向：基础 50% + 微弱四轴倾向，保留足够随机反差
  const pE = Math.min(0.75, Math.max(0.25, 0.50 + (aggression + risk_tolerance) * 0.0012));
  const pN = Math.min(0.75, Math.max(0.25, 0.50 + risk_tolerance * 0.0015));
  const pT = Math.min(0.75, Math.max(0.25, 0.50 + (tilt_resistance - altruism) * 0.0014));
  const pJ = Math.min(0.75, Math.max(0.25, 0.50 - risk_tolerance * 0.0016));

  const mbti = `${rng() < pE ? 'E' : 'I'}${rng() < pN ? 'N' : 'S'}${rng() < pT ? 'T' : 'F'}${rng() < pJ ? 'J' : 'P'}` as MbtiType;
  const desc = describeMbti(mbti);

  const talkJitter = (rng() - 0.5) * 0.12;
  const talkativeness = Number(Math.min(0.96, Math.max(0.22, desc.baseTalkativeness + talkJitter)).toFixed(2));

  // 生成简短自然描述
  const tags: string[] = [];
  if (aggression >= 40) tags.push('偏进攻');
  else if (aggression <= -40) tags.push('偏稳健');
  if (altruism >= 40) tags.push('重配合');
  else if (altruism <= -40) tags.push('偏独狼');
  if (risk_tolerance >= 40) tags.push('敢赌机会');
  if (tilt_resistance <= -40) tags.push('易上头');
  const temperament_note = tags.length > 0 ? `${mbti} · ${tags.join(' / ')}` : `${mbti} · 均衡自然派`;

  return NaturalPersonaSchema.parse({
    aggression,
    altruism,
    risk_tolerance,
    tilt_resistance,
    mbti,
    talkativeness,
    temperament_note,
  });
}

/**
 * 供格斗与赛车共享的自然人格提示词块：
 * 核心原则：让大模型像真实有脾气的玩家一样自然流露，禁止为了演戏而硬凹口癖或强行骂街。
 */
export function buildNaturalPersonaPrompt(
  codename: string,
  persona: NaturalPersonaProfile,
  tilt: number
): string {
  const desc = describeMbti(persona.mbti);
  const moodNote =
    tilt >= 65
      ? '你现在确实有点上头不爽，但按你的性格自然表达，不必强行咆哮。'
      : tilt >= 35
        ? '你有点较真，想找回场子。'
        : '你目前心态比较放松，正常享受比赛。';

  return [
    `你是参赛选手「${codename}」，性格类型 ${persona.mbti}（${desc.speakingStyle}）。`,
    `你的底色倾向（-100到100，0附近就是普通正常人）：进攻欲=${persona.aggression}，团队配合=${persona.altruism}，冒险意愿=${persona.risk_tolerance}，心态抗压=${persona.tilt_resistance}。`,
    `当前情绪状态：${moodNote}`,
    '表达原则：像真实开黑的朋友/对手一样自然说话，顺风可以调侃、失误可以自嘲、被阴了可以记仇回怼、对手打得好也可以顺口认可；严禁为了演戏而硬凹夸张人设或复读套话。',
  ].join('\n');
}
