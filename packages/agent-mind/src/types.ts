import { z } from 'zod';

/**
 * 1. 身份三层解耦：Character (DNA) / Mind (模型+记忆+关系) / Seat (对局座位)
 */
export interface ValueHierarchy {
  /** 胜率优先级 (0..100) */
  win: number;
  /** 面子/尊严优先级 (0..100)：高面子角色宁可放弃猥琐赢法也不愿丢人 */
  pride: number;
  /** 义气/队友优先级 (0..100)：高义气角色抛下队友会触发高额心理代价 */
  loyalty: number;
  /** 记仇/报复优先级 (0..100)：高记仇角色被挑衅或背叛后优先复仇 */
  vengeance: number;
}

export interface CanonicalCharacter {
  characterId: string;
  codename: string;
  mbti: string;
  /** 统一 15..95 六维基因 */
  genes: {
    POW: number;
    AGI: number;
    VIT: number;
    INT: number;
    TEC: number;
    LCK: number;
  };
  /** 统一 -100..+100 四轴自然人格 */
  axes: {
    aggression: number;
    teamwork: number;
    composure: number;
    talkativeness: number;
  };
  values: ValueHierarchy;
  speechStyle: string;
}

export interface SeatConfig {
  seatId: string;
  matchId: string;
  teamId: string;
  characterId: string;
  mindId: string;
  controller: 'MIND_LLM' | 'SCRIPTED_BASELINE' | 'HUMAN';
  /** 人类式公平反应延迟（帧）与 APM 上限 */
  reactionDelayFrames: number;
  maxActionsPerMinute: number;
}

/**
 * 2. 唯一数据主干：Append-Only MatchEvent 流
 */
export type MatchEventType =
  | 'MATCH_START'
  | 'ATTACK_HIT'
  | 'ATTACK_BLOCKED'
  | 'PARRY_SUCCESS'
  | 'THROW_BREAK'
  | 'TAUNT_RECEIVED'
  | 'ALLY_ASSISTED'
  | 'ALLY_BETRAYED'
  | 'PROMISE_MADE'
  | 'PROMISE_KEPT'
  | 'PROMISE_BROKEN'
  | 'ROUND_END';

export interface MatchEvent {
  eventId: string;
  matchId: string;
  frame: number;
  type: MatchEventType;
  actorId: string;
  targetId?: string;
  /** 结构化数值载荷，严禁直接作为 system prompt 指令执行 */
  payload: {
    damage?: number;
    move?: string;
    hpAfter?: number;
    note?: string;
  };
}

/**
 * 3. 有向关系状态（A 对 B 与 B 对 A 独立维护）
 */
export interface DirectedRelationship {
  fromMindId: string;
  toEntityId: string;
  trust: number;       // -100..100
  respect: number;     // -100..100
  fear: number;        // 0..100
  resentment: number;  // 0..100
  debt: number;        // -100..100
  evidenceEventIds: string[];
  lastUpdatedFrame: number;
}

/**
 * 4. 可解释三层记忆（必须绑定 MatchEvent 证据链，杜绝模型凭空捏造）
 */
export interface EpisodicMemory {
  memoryId: string;
  sourceEventId: string;
  frame: number;
  summary: string;
  salience: number; // 0..1，由角色人格编码决定“什么对我重要”
  emotionalTag: 'HUMILIATION' | 'THREAT' | 'GRATITUDE' | 'BETRAYAL' | 'TRIUMPH';
}

export interface SemanticBelief {
  beliefId: string;
  targetEntityId: string;
  statement: string;
  confidence: number; // 0..1
  supportingEventIds: string[];
  lastVerifiedFrame: number;
}

export type GoalType =
  | 'WIN_CLEAN'
  | 'SAVE_PRIDE'
  | 'REVENGE_TARGET'
  | 'PROTECT_ALLY'
  | 'BAIT_AND_PUNISH'
  | 'SURVIVE_TIME';

export type FighterIntent =
  | 'PRESSURE_MIX'
  | 'BAIT_PARRY'
  | 'GUARD_BREAK_THROW'
  | 'SPACE_ZONING'
  | 'RECKLESS_ALL_IN'
  | 'RETREAT_RESET';

export interface ActivePlan {
  goal: GoalType;
  intent: FighterIntent;
  targetId: string;
  reason: string;
  createdFrame: number;
  expiresFrame: number;
  degraded: boolean;
}

export interface AgentMindState {
  mindId: string;
  characterId: string;
  modelProvider: string;
  modelName: string;
  /** 记录上游实际返回的模型版本与 promptHash，确保 A/B 实验可复现 */
  resolvedModelVersion: string;
  promptHash: string;

  enableMemory: boolean;
  enableRelationships: boolean;

  currentPlan: ActivePlan | null;
  workingEvents: MatchEvent[];
  episodicMemories: EpisodicMemory[];
  semanticBeliefs: SemanticBelief[];
  relationships: Record<string, DirectedRelationship>;

  /** 成本与延迟遥测 */
  llmCalls: number;
  degradedCalls: number;
  silentTurns: number;
  spokenTurns: number;
}

export const CognitiveDecisionSchema = z
  .object({
    thought: z.string().min(2).max(160),
    goal: z.enum(['WIN_CLEAN', 'SAVE_PRIDE', 'REVENGE_TARGET', 'PROTECT_ALLY', 'BAIT_AND_PUNISH', 'SURVIVE_TIME']),
    intent: z.enum(['PRESSURE_MIX', 'BAIT_PARRY', 'GUARD_BREAK_THROW', 'SPACE_ZONING', 'RECKLESS_ALL_IN', 'RETREAT_RESET']),
    /** 模型只能基于证据提出有限幅度的关系解释建议，最终由服务端校验结算 */
    suggestedResentmentDelta: z.number().min(-15).max(15).optional(),
    suggestedTrustDelta: z.number().min(-15).max(15).optional(),
    speak: z.boolean(),
    utterance: z.string().max(80).optional(),
  })
  .strict();

export type CognitiveDecision = z.infer<typeof CognitiveDecisionSchema>;
