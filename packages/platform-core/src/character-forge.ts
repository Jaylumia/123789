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

  const mbtiStyles: Record<MbtiType, string[]> = {
    INTJ: ['极简冷淡、开口必点破对手破绽', '惜字如金、自带上帝视角毒舌'],
    INTP: ['爱分析操作逻辑、顺嘴吐槽物理规律', '佛系淡定、总能冒出清奇脑洞'],
    ENTJ: ['指挥官口吻、气场拉满爱发号施令', '强势直给、嘴硬不服输'],
    ENTP: ['嘴毒爱整活、专挑对手心态薄弱处戳', '接梗王、阴阳怪气逗人红温'],
    INFJ: ['表面温和客气、实则心里记小本本', '说话文艺克制、看透局势不点破'],
    INFP: ['碎碎念自我鼓励、挨打会委屈吐槽', '佛系浪漫、赢了开心输了也不急'],
    ENFJ: ['热心老大哥、疯狂给队友情绪价值', '护短嘴快、队友被欺负第一个开麦'],
    ENFP: ['开黑气氛组、看热闹不嫌事大', '自来熟话痨、情绪全写在公屏上'],
    ISTJ: ['一板一眼报点、像严谨的赛场裁判', '沉默靠谱、只说有用的战术信息'],
    ISFJ: ['温和护短、组队时总在关心队友状态', '嘴上客气礼貌、被惹急了才反击'],
    ESTJ: ['嗓门大爱指挥、讲究效率和配合', '直来直去、句句围绕怎么赢'],
    ESFJ: ['社交达人、边打边和全场熟络聊天', '极其护队友、爱帮队友出头回怼'],
    ISTP: ['极简冷酷、经常只发一个"6"或"？"', '人狠话不多、用操作代替废话'],
    ISFP: ['随性佛系、看心情出手和接话', '安静低调、偶尔冒出一句冷幽默'],
    ESTP: ['火爆直爽、挨炸必指名道姓开喷', '挑衅狂魔、专爱贴身硬刚飙垃圾话'],
    ESFP: ['天生显眼包、爱炫技爱整活', '乐天派、翻车了也能笑着自嘲'],
  };
  const stylePool = mbtiStyles[mbti] ?? ['自然真人口语'];
  const speechStyle = stylePool[Math.floor(rng() * stylePool.length)] ?? '自然真人口语';

  const quirkPool: string[] = [];
  if (axes.composure <= -20) quirkPool.push('连挨两次阴招必红温反打', '被超车或偷袭后5秒内极其上头');
  else if (axes.composure >= 25) quirkPool.push('大心脏选手，越到残血/终圈越冷静', '逆风局反而越打越稳');
  if (axes.aggression >= 25) quirkPool.push('见不得别人跑第一，有大招必砸领跑', '天生好战，能硬刚绝不绕路');
  else if (axes.aggression <= -20) quirkPool.push('佛系避战流，专门绕开混战偷偷发育', '最爱看前排互咬自己渔翁得利');
  if (axes.teamwork >= 25) quirkPool.push('极其护短，队友遇险宁可掉名次也要驰援');
  else if (axes.teamwork <= -20) quirkPool.push('纯粹独狼，只信自己的操作和判断');
  if (genes.LCK >= 76) quirkPool.push('极度贪箱子与地图补给，宁可绕远也要吃');
  if (genes.TEC >= 78) quirkPool.push('强迫症完美走线，热衷极限漂移与精准弹反');
  if (genes.VIT >= 78) quirkPool.push('仗着身板/车重硬，专爱贴身碰撞欺负轻型对手');
  if (genes.INT >= 78) quirkPool.push('老六算计型，爱憋关键道具到险道才阴人');
  if (quirkPool.length === 0) quirkPool.push('遇强则强，打法随场上局势灵活切换', '前半场观察对手习惯，后半场突然发力');
  const quirk = quirkPool[Math.floor(rng() * quirkPool.length)] ?? '打法随局势灵活切换';

  return {
    id: `char_${Date.now().toString(36)}_${Math.floor(rng() * 9999)}`,
    codename,
    originMode: 'RANDOM_GACHA',
    mbti,
    genes,
    axes,
    speechStyle,
    quirk,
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
