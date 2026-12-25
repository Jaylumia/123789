import { z } from 'zod';

export const MBTI_TYPES = [
  'INTJ', 'INTP', 'ENTJ', 'ENTP',
  'INFJ', 'INFP', 'ENFJ', 'ENFP',
  'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ',
  'ISTP', 'ISFP', 'ESTP', 'ESFP',
] as const;

export type MbtiType = (typeof MBTI_TYPES)[number];

export interface SixDimGenes {
  POW: number; // 力量/对抗压制 15..95
  AGI: number; // 敏捷/极速移速 15..95
  VIT: number; // 体质/车重抗撞 15..95
  INT: number; // 智谋/局势算计 15..95
  TEC: number; // 技巧/微操精准 15..95
  LCK: number; // 气运/道具暴击 15..95
}

export interface NaturalPersonaAxes {
  /** 竞争侵略性 (-100 佛系 .. +100 好斗，钟形分布 75%+ 在 -45..+45) */
  aggression: number;
  /** 团队利他度 (-100 独狼 .. +100 护短) */
  teamwork: number;
  /** 情绪稳定性 (-100 易红温 .. +100 大心脏) */
  composure: number;
  /** 社交健谈度 (-100 惜字如金 .. +100 话痨整活) */
  talkativeness: number;
}

export interface PlatformCharacter {
  id: string;
  codename: string;
  originMode: 'RANDOM_GACHA' | 'PROMPT_FORGED';
  sourcePrompt?: string;
  mbti: MbtiType;
  genes: SixDimGenes;
  axes: NaturalPersonaAxes;
  speechStyle: string;
  quirk: string;
  colorHex: string;
  createdAt: string;
}

export const PromptForgedCharacterSchema = z
  .object({
    codename: z.string().min(1).max(16),
    mbti: z.enum(MBTI_TYPES),
    genes: z.object({
      POW: z.number().int().min(15).max(95),
      AGI: z.number().int().min(15).max(95),
      VIT: z.number().int().min(15).max(95),
      INT: z.number().int().min(15).max(95),
      TEC: z.number().int().min(15).max(95),
      LCK: z.number().int().min(15).max(95),
    }),
    axes: z.object({
      aggression: z.number().int().min(-100).max(100),
      teamwork: z.number().int().min(-100).max(100),
      composure: z.number().int().min(-100).max(100),
      talkativeness: z.number().int().min(-100).max(100),
    }),
    speechStyle: z.string().min(2).max(40),
    quirk: z.string().min(2).max(50),
  })
  .strict();

function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * 钟形分布采样（3 次均匀随机平均，自然让 75%+ 落在正常人区间，避免全员极端魔怔）
 */
export function sampleBellAxis(rng: () => number, center = 0, spread = 95): number {
  const u = (rng() + rng() + rng()) / 3; // [0, 1], peak at 0.5
  return clampInt(center + (u - 0.5) * 2 * spread, -100, 100);
}

export function sampleBellGene(rng: () => number, center = 62, spread = 34): number {
  const u = (rng() + rng() + rng()) / 3;
  return clampInt(center + (u - 0.5) * 2 * spread, 15, 95);
}

const RANDOM_NAMES = [
  '林彻', '沈念', '江野', '许燃', '唐霜', '周牧', '叶知秋', '顾凛',
  '程风', '温梨', '秦墨', '宋野', '陆昭', '谢尘', '苏砚', '裴青',
];
const PALETTE = ['#00d2ff', '#ff4560', '#34d399', '#fbbf24', '#a78bfa', '#f472b6', '#fb923c', '#2dd4bf'];

export function generateRandomCharacter(rng: () => number = Math.random): PlatformCharacter {
  const mbti = MBTI_TYPES[Math.floor(rng() * MBTI_TYPES.length)] ?? 'INTP';
  const isE = mbti[0] === 'E';
  const isF = mbti[2] === 'F';

  const axes: NaturalPersonaAxes = {
    aggression: sampleBellAxis(rng, 0, 92),
    teamwork: sampleBellAxis(rng, isF ? 18 : -6, 85),
    composure: sampleBellAxis(rng, 4, 90),
    talkativeness: sampleBellAxis(rng, isE ? 28 : -26, 78),
  };

  const genes: SixDimGenes = {
    POW: sampleBellGene(rng, 60, 35),
    AGI: sampleBellGene(rng, 62, 35),
    VIT: sampleBellGene(rng, 60, 35),
    INT: sampleBellGene(rng, 62, 35),
    TEC: sampleBellGene(rng, 62, 35),
    LCK: sampleBellGene(rng, 58, 38),
  };

  const codename = RANDOM_NAMES[Math.floor(rng() * RANDOM_NAMES.length)] ?? '无名客';
  const colorHex = PALETTE[Math.floor(rng() * PALETTE.length)] ?? '#00d2ff';

  return {
    id: `char_${Date.now().toString(36)}_${Math.floor(rng() * 9999)}`,
    codename,
    originMode: 'RANDOM_GACHA',
    mbti,
    genes,
    axes,
    speechStyle: isE ? '直爽爱接梗、偶尔嘴瓢' : '简短克制、关键时刻毒舌',
    quirk: axes.composure < -25 ? '连挨两次阴招必红温反打' : '逆风局反而越打越稳',
    colorHex,
    createdAt: new Date().toISOString(),
  };
}

/**
 * 提示词引导生成角色（无 LLM 时的本地语义解析兜底，有 LLM 时由 PromptForgedCharacterSchema 校验）
 */
export function forgeCharacterFromPromptLocal(
  prompt: string,
  rng: () => number = Math.random
): PlatformCharacter {
  const base = generateRandomCharacter(rng);
  const p = prompt.trim();
  const isHot = /红温|暴躁|莽|路怒|硬刚|冲动|火爆/.test(p);
  const isCalm = /冷静|稳健|老六|算计|沉稳|高手|沉默/.test(p);
  const isFunny = /整活|话痨|搞笑|老哥|毒舌|嘴碎|开黑/.test(p);
  const isTeam = /护短|队友|辅助|大哥|奶妈|保护/.test(p);
  const isHeavy = /重装|肉|坦克|大汉|巨锤|撞/.test(p);
  const isLight = /刺客|轻功|灵巧|敏捷|飘移|飞速/.test(p);

  if (isHot) {
    base.axes.aggression = clampInt(base.axes.aggression + 42, -100, 100);
    base.axes.composure = clampInt(base.axes.composure - 45, -100, 100);
    base.mbti = 'ESTP';
  } else if (isCalm) {
    base.axes.composure = clampInt(base.axes.composure + 38, -100, 100);
    base.axes.talkativeness = clampInt(base.axes.talkativeness - 30, -100, 100);
    base.genes.INT = clampInt(base.genes.INT + 16, 15, 95);
    base.genes.TEC = clampInt(base.genes.TEC + 14, 15, 95);
    base.mbti = 'INTJ';
  }
  if (isFunny) {
    base.axes.talkativeness = clampInt(base.axes.talkativeness + 48, -100, 100);
    base.mbti = isHot ? 'ESTP' : 'ENTP';
  }
  if (isTeam) {
    base.axes.teamwork = clampInt(base.axes.teamwork + 45, -100, 100);
  }
  if (isHeavy) {
    base.genes.VIT = clampInt(base.genes.VIT + 22, 15, 95);
    base.genes.POW = clampInt(base.genes.POW + 18, 15, 95);
  }
  if (isLight) {
    base.genes.AGI = clampInt(base.genes.AGI + 22, 15, 95);
    base.genes.TEC = clampInt(base.genes.TEC + 15, 15, 95);
  }

  return {
    ...base,
    originMode: 'PROMPT_FORGED',
    sourcePrompt: p,
    speechStyle: isFunny ? '嘴毒爱接梗、真人开黑感拉满' : (isCalm ? '极简冷静、字字扎心' : base.speechStyle),
    quirk: p.slice(0, 38) || base.quirk,
  };
}
