import { z } from 'zod';

export const EXPRESSION_CHANNELS = ['thought', 'taunt', 'reply', 'bark'] as const;
export type ExpressionChannel = (typeof EXPRESSION_CHANNELS)[number];

export const DIALOGUE_VISIBILITIES = ['public', 'team', 'private_thought'] as const;
export type DialogueVisibility = (typeof DIALOGUE_VISIBILITIES)[number];

export const DIALOGUE_STAGES = ['pre_match', 'in_match', 'post_match'] as const;
export type DialogueStage = (typeof DIALOGUE_STAGES)[number];

export const EXPRESSION_TONES = [
  'cold',
  'smug',
  'panicked',
  'rage',
  'sarcastic',
  'hyped',
] as const;
export type ExpressionTone = (typeof EXPRESSION_TONES)[number];

export const EXPRESSION_VISUAL_CUES = [
  'none',
  'shake',
  'glitch',
  'flash_gold',
  'sweat_drop',
] as const;
export type ExpressionVisualCue = (typeof EXPRESSION_VISUAL_CUES)[number];

/**
 * 8 类语义主题标签：让零 LLM 的本地 AI 也能精准接梗回怼，告别答非所问
 */
export const DIALOGUE_TOPIC_TAGS = [
  'mock_turtle',        // 嘲笑对手龟缩防御
  'brag_combo',         // 炫耀连击/压制
  'blame_luck',         // 骂对面狗屎运/词条赖皮
  'threaten_ko',        // 放话斩杀
  'mock_miss',          // 嘲笑对手空挥/破绽
  'comeback_hype',      // 残血反扑气势
  'trait_flex',         // 炫耀自身词条触发
  'sore_loser_excuse',  // 嘴硬甩锅
] as const;
export type DialogueTopicTag = (typeof DIALOGUE_TOPIC_TAGS)[number];

export const MAX_EXPRESSION_LENGTH = 36;

export const ExpressionPayloadSchema = z
  .object({
    channel: z.enum(EXPRESSION_CHANNELS),
    visibility: z.enum(DIALOGUE_VISIBILITIES),
    stage: z.enum(DIALOGUE_STAGES),
    text: z
      .string()
      .min(1)
      .max(MAX_EXPRESSION_LENGTH)
      .refine((v) => !/[\r\n\x00-\x1f\x7f]/.test(v), {
        message: 'Expression text must be single-line without control characters',
      }),
    tone: z.enum(EXPRESSION_TONES),
    visual_cue: z.enum(EXPRESSION_VISUAL_CUES).default('none'),
    topic_tag: z.enum(DIALOGUE_TOPIC_TAGS).optional(),
    thread_id: z.string().min(1).max(64).optional(),
    reply_to_event_id: z.string().min(1).max(64).optional(),
  })
  .strict();

export type ExpressionPayload = z.infer<typeof ExpressionPayloadSchema>;

export const AgentPresentationMetaSchema = z
  .object({
    adapter_id: z.string().min(1).max(64),
    display_badge: z.string().min(1).max(32),
    provider_kind: z.enum(['local_utility', 'llm_model', 'external_agent']),
    style_tag: z.string().min(1).max(32),
    accent_color: z.string().min(4).max(16).optional(),
  })
  .strict();

export type AgentPresentationMeta = z.infer<typeof AgentPresentationMetaSchema>;

export const DialogueEventSchema = z
  .object({
    type: z.literal('DIALOGUE_EMITTED'),
    event_id: z.string().min(1),
    frame: z.number().int().min(0),
    actor_slot: z.string().min(1), // 如 'P1' | 'P2'，兼容未来多人模式 'P1'..'P8'
    character_id: z.string().min(1),
    character_name: z.string().min(1),
    team_id: z.string().min(1).optional(),
    channel: z.enum(EXPRESSION_CHANNELS),
    visibility: z.enum(DIALOGUE_VISIBILITIES),
    stage: z.enum(DIALOGUE_STAGES),
    text: z.string().min(1).max(MAX_EXPRESSION_LENGTH),
    tone: z.enum(EXPRESSION_TONES),
    visual_cue: z.enum(EXPRESSION_VISUAL_CUES),
    topic_tag: z.enum(DIALOGUE_TOPIC_TAGS).optional(),
    thread_id: z.string().optional(),
    reply_to_event_id: z.string().optional(),
    agent_badge: z.string().min(1),
    source: z.enum(['local_combinator', 'llm', 'external']),
    skeleton_id: z.string().optional(), // 用于多样性统计，不暴露给玩家
  })
  .strict();

export type DialogueEvent = z.infer<typeof DialogueEventSchema>;

export interface DialogueThrottledEvent {
  type: 'DIALOGUE_THROTTLED';
  frame: number;
  actor_slot: string;
  channel: ExpressionChannel;
  reason: 'COOLDOWN_ACTIVE' | 'THREAD_LIMIT_REACHED' | 'INVALID_VISIBILITY';
}

export interface ChannelCooldownConfig {
  barkMinInterval: number;
  thoughtMinInterval: number;
  tauntNewThreadMinInterval: number;
  replyMinInterval: number;
}

export const HARD_COOLDOWN_FLOOR: Readonly<ChannelCooldownConfig> = {
  barkMinInterval: 3,
  thoughtMinInterval: 5,
  tauntNewThreadMinInterval: 8,
  replyMinInterval: 1,
};

/**
 * 发言防刷屏节流器：
 * - 按角色话痨度轻度调制冷却，但绝不能低于硬底线（bark >= 3, thought >= 5, 新 taunt 线程 >= 8）
 * - 赛前/赛后阶段不走局内帧冷却，由编排器按固定轮数控制
 */
export class ExpressionThrottler {
  private readonly lastEmitFrame = new Map<string, number>();

  private getCooldown(
    channel: ExpressionChannel,
    verbosity: 'laconic' | 'balanced' | 'chatterbox'
  ): number {
    const mult = verbosity === 'laconic' ? 1.5 : verbosity === 'chatterbox' ? 1.0 : 1.2;
    switch (channel) {
      case 'bark':
        return Math.max(HARD_COOLDOWN_FLOOR.barkMinInterval, Math.round(HARD_COOLDOWN_FLOOR.barkMinInterval * mult));
      case 'thought':
        return Math.max(HARD_COOLDOWN_FLOOR.thoughtMinInterval, Math.round(HARD_COOLDOWN_FLOOR.thoughtMinInterval * mult));
      case 'taunt':
        return Math.max(
          HARD_COOLDOWN_FLOOR.tauntNewThreadMinInterval,
          Math.round(HARD_COOLDOWN_FLOOR.tauntNewThreadMinInterval * mult)
        );
      case 'reply':
        return HARD_COOLDOWN_FLOOR.replyMinInterval;
    }
  }

  public canEmit(
    actorSlot: string,
    channel: ExpressionChannel,
    frame: number,
    stage: DialogueStage,
    verbosity: 'laconic' | 'balanced' | 'chatterbox' = 'balanced'
  ): { allowed: boolean; remainingFrames: number } {
    if (stage !== 'in_match') {
      return { allowed: true, remainingFrames: 0 };
    }
    const key = `${actorSlot}:${channel}`;
    const prev = this.lastEmitFrame.get(key);
    if (prev === undefined) {
      return { allowed: true, remainingFrames: 0 };
    }
    const required = this.getCooldown(channel, verbosity);
    const elapsed = frame - prev;
    if (elapsed < required) {
      return { allowed: false, remainingFrames: required - elapsed };
    }
    return { allowed: true, remainingFrames: 0 };
  }

  public markEmitted(actorSlot: string, channel: ExpressionChannel, frame: number, stage: DialogueStage): void {
    if (stage !== 'in_match') return;
    this.lastEmitFrame.set(`${actorSlot}:${channel}`, frame);
  }
}

/**
 * 可选软联动：嘴遁情绪扰动（绝不修改血量、伤害、帧数或合法动作！）
 * 仅在公屏有效优势嘲讽后触发，严格遵守 12 回合全局冷却。
 */
export interface TauntPerturbationInput {
  targetTiltMeter: number;      // 目标当前烦躁/红温累积槽 [0, 100]
  targetTiltResistance: number; // 目标人格心态轴 [-100, 100]
  currentFrame: number;
  lastTauntPerturbFrame: number | null;
  hadAdvantageEvent: boolean;   // 是否伴随真实优势事件（破防/重击/反杀等）
}

export interface TauntPerturbationResult {
  applied: boolean;
  delta: number;
  nextTiltMeter: number;
  nextLastPerturbFrame: number | null;
  reason: 'APPLIED' | 'NO_ADVANTAGE_EVENT' | 'COOLDOWN_ACTIVE' | 'IMMUNE_HIGH_RESISTANCE';
}

export const TAUNT_PERTURBATION_COOLDOWN_FRAMES = 12;

export function applyTauntPerturbation(input: TauntPerturbationInput): TauntPerturbationResult {
  const {
    targetTiltMeter,
    targetTiltResistance,
    currentFrame,
    lastTauntPerturbFrame,
    hadAdvantageEvent,
  } = input;

  if (!Number.isInteger(currentFrame) || currentFrame < 0) {
    throw new RangeError(`Invalid frame for taunt perturbation: ${currentFrame}`);
  }

  if (!hadAdvantageEvent) {
    return {
      applied: false,
      delta: 0,
      nextTiltMeter: targetTiltMeter,
      nextLastPerturbFrame: lastTauntPerturbFrame,
      reason: 'NO_ADVANTAGE_EVENT',
    };
  }

  if (
    lastTauntPerturbFrame !== null &&
    currentFrame - lastTauntPerturbFrame < TAUNT_PERTURBATION_COOLDOWN_FRAMES
  ) {
    return {
      applied: false,
      delta: 0,
      nextTiltMeter: targetTiltMeter,
      nextLastPerturbFrame: lastTauntPerturbFrame,
      reason: 'COOLDOWN_ACTIVE',
    };
  }

  // 心态轴 >= 70 的冷血角色几乎免疫嘴遁
  if (targetTiltResistance >= 70) {
    return {
      applied: false,
      delta: 0,
      nextTiltMeter: targetTiltMeter,
      nextLastPerturbFrame: lastTauntPerturbFrame,
      reason: 'IMMUNE_HIGH_RESISTANCE',
    };
  }

  // 最大扰动控制在极小幅度 [2, 8]，只撬动心理状态机，不改变基础数值
  const normalizedVulnerability = (70 - targetTiltResistance) / 170; // [0, 1]
  const delta = Number((2 + normalizedVulnerability * 6).toFixed(2));
  const nextTiltMeter = Math.min(100, Number((targetTiltMeter + delta).toFixed(2)));

  return {
    applied: true,
    delta,
    nextTiltMeter,
    nextLastPerturbFrame: currentFrame,
    reason: 'APPLIED',
  };
}
