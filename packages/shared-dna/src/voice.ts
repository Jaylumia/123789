import { z } from 'zod';

/**
 * 确定性随机流接口（与 shared-dna/src/prng.ts 兼容）
 * 严禁在声音基因派生中使用 Math.random()
 */
export interface VoicePRNG {
  next(): number; // [0, 1)
}

export const VOICE_ARCHETYPES = [
  'street_sarcastic', // 毒舌街头：嘴硬、嘲讽拉满
  'cold_analyst',     // 冷血数据流：报胜率、理性压迫感
  'chuuni_dramatic',  // 中二戏精：宿命感、招式念白
  'gambler_mystic',   // 玄学赌狗：信命、爱梭哈、看手气
  'hothead_brawler',  // 暴躁老哥：一点就着、直球硬刚
  'polite_venom',     // 阴阳礼貌怪：表面客气、句句扎心
] as const;

export type VoiceArchetype = (typeof VOICE_ARCHETYPES)[number];

export const VERBOSITY_LEVELS = ['laconic', 'balanced', 'chatterbox'] as const;
export type VerbosityLevel = (typeof VERBOSITY_LEVELS)[number];

export const PUNCTUATION_HABITS = [
  'ellipsis',    // 省略号停顿
  'exclamation', // 感叹号连击
  'deadpan',     // 句号冷场
  'questioning', // 反问句挑衅
] as const;
export type PunctuationHabit = (typeof PUNCTUATION_HABITS)[number];

export const VoiceProfileSchema = z
  .object({
    archetype: z.enum(VOICE_ARCHETYPES),
    verbosity: z.enum(VERBOSITY_LEVELS),
    punctuation_habit: z.enum(PUNCTUATION_HABITS),
    catchphrase_seed: z.number().int().min(0).max(0x7fffffff),
    taunt_affinity: z.number().min(0).max(1), // 公屏挑衅倾向 [0, 1]
  })
  .strict();

export type VoiceProfile = z.infer<typeof VoiceProfileSchema>;

export interface VoiceDerivationInput {
  persona: {
    aggression: number;      // -100..100
    altruism: number;        // -100..100
    risk_tolerance: number;  // -100..100
    tilt_resistance: number; // -100..100
  };
  speechStyle?: string;
}

function pickWeighted<T>(items: ReadonlyArray<{ item: T; weight: number }>, rng: VoicePRNG): T {
  const total = items.reduce((acc, cur) => acc + Math.max(0, cur.weight), 0);
  if (total <= 0) return items[0]!.item;
  let roll = rng.next() * total;
  for (const entry of items) {
    roll -= Math.max(0, entry.weight);
    if (roll <= 0) return entry.item;
  }
  return items[items.length - 1]!.item;
}

/**
 * 由独立派生流 `voice_stream` 确定性生成声音基因。
 * 架构红线：不修改既有 5 条随机流（variance/stats/persona/trait/appearance），
 * 也不消耗 300 点六维预算。
 */
export function deriveVoiceProfile(
  input: VoiceDerivationInput,
  rng: VoicePRNG
): VoiceProfile {
  const { aggression, altruism, risk_tolerance, tilt_resistance } = input.persona;
  const style = (input.speechStyle ?? '').toLowerCase();

  // 1. 按人格光谱 + speechStyle 给 6 种话风赋权，既贴合人设又保留随机惊喜
  const weights: Array<{ item: VoiceArchetype; weight: number }> = [
    {
      item: 'street_sarcastic',
      weight: 1.0 + (altruism < -20 ? 1.4 : 0) + (style.includes('street') || style.includes('sarcastic') ? 2.0 : 0),
    },
    {
      item: 'cold_analyst',
      weight: 1.0 + (tilt_resistance > 30 ? 1.5 : 0) + (style.includes('tactician') || style.includes('cold') ? 2.0 : 0),
    },
    {
      item: 'chuuni_dramatic',
      weight: 0.9 + (style.includes('boaster') || style.includes('chuuni') ? 2.4 : 0),
    },
    {
      item: 'gambler_mystic',
      weight: 1.0 + (risk_tolerance > 35 ? 1.8 : 0) + (style.includes('gambl') ? 2.0 : 0),
    },
    {
      item: 'hothead_brawler',
      weight: 1.0 + (aggression > 35 ? 1.4 : 0) + (tilt_resistance < -25 ? 1.3 : 0),
    },
    {
      item: 'polite_venom',
      weight: 0.9 + (aggression < -15 && altruism < 0 ? 1.6 : 0) + (style.includes('polite') ? 2.0 : 0),
    },
  ];

  const archetype = pickWeighted(weights, rng);

  // 2. 话痨度（laconic / balanced / chatterbox）
  const chatterBias = (aggression > 20 ? 0.5 : 0) + (tilt_resistance < -20 ? 0.6 : 0);
  const laconicBias = tilt_resistance > 45 && aggression < 10 ? 1.2 : 0;
  const verbosity = pickWeighted<VerbosityLevel>(
    [
      { item: 'laconic', weight: 0.8 + laconicBias },
      { item: 'balanced', weight: 1.4 },
      { item: 'chatterbox', weight: 0.9 + chatterBias },
    ],
    rng
  );

  // 3. 标点习惯
  const punctuation_habit = pickWeighted<PunctuationHabit>(
    [
      { item: 'ellipsis', weight: archetype === 'cold_analyst' || archetype === 'polite_venom' ? 2.0 : 0.7 },
      { item: 'exclamation', weight: archetype === 'hothead_brawler' || archetype === 'chuuni_dramatic' ? 2.2 : 0.8 },
      { item: 'deadpan', weight: archetype === 'cold_analyst' ? 2.2 : 0.8 },
      { item: 'questioning', weight: archetype === 'street_sarcastic' || archetype === 'polite_venom' ? 2.1 : 0.7 },
    ],
    rng
  );

  // 4. 专属口癖种子
  const catchphrase_seed = Math.floor(rng.next() * 0x7fffffff);

  // 5. 公屏挑衅倾向 [0.15, 0.95]
  const baseTaunt =
    0.45 +
    (aggression / 100) * 0.18 +
    (-altruism / 100) * 0.18 +
    (rng.next() - 0.5) * 0.24;
  const taunt_affinity = Number(Math.min(0.95, Math.max(0.15, baseTaunt)).toFixed(3));

  return VoiceProfileSchema.parse({
    archetype,
    verbosity,
    punctuation_habit,
    catchphrase_seed,
    taunt_affinity,
  });
}

export const VOICE_ARCHETYPE_LABELS: Record<VoiceArchetype, string> = {
  street_sarcastic: '毒舌街头',
  cold_analyst: '冷血数据流',
  chuuni_dramatic: '中二戏精',
  gambler_mystic: '玄学赌狗',
  hothead_brawler: '暴躁老哥',
  polite_venom: '阴阳礼貌怪',
};
