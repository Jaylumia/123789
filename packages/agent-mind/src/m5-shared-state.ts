import { CanonicalCharacter } from './types.js';
import { DecisionSource, NonSpeechReason } from './m5-telemetry.js';
import { SocialCommitment, SocialMessage } from './m5-social-commitments.js';

export type DecisionMode = 'TURN_BASED' | 'REALTIME_LAYERED' | 'HYBRID_PHASED';

/**
 * CICERO 风格：Agent 对其他参与者的主观判断（允许出错，并随真实事件证据动态更新）
 */
export interface SubjectiveParticipantJudgment {
  subjectId: string;
  subjectName: string;
  reliability: number;      // -100 ~ +100（可靠性：履约/救援加分，背叛/搭便车扣分）
  cooperativeness: number;  // -100 ~ +100（合作意愿）
  threatLevel: number;      // 0 ~ 100（威胁度）
  summary: string;          // 自然语言主观印象
  evidenceIds: string[];    // 支撑该判断的真实事件/承诺 ID
  updatedAtTick: number;
}

export interface ActionOutcomeRecord {
  tick: number;
  action: string;
  target: string;
  succeeded: boolean;
  detail: string;
}

export interface ActivePlanSummary {
  decisionId: string;
  goal: string;
  target: string;
  approach: string;
  primarySkill: string;
  secondarySkill: string;
  resourcePolicy: string;
  riskLevel: number;
  validIf: string[];
  abortIf: string[];
  evidence: string[];
  source: DecisionSource;
  createdAtTick: number;
  latencyMs: number;
  status: 'ADOPTED' | 'EXECUTING' | 'EXECUTED' | 'ABORTED' | 'OVERRIDDEN' | 'STALE_REJECTED';
}

export interface BrainConfig {
  controllerType: 'LLM_MODEL' | 'EXTERNAL_AGENT' | 'LOCAL_CONTROLLER' | 'HUMAN';
  modelName?: string;
  providerUrl?: string;
}

export interface ExperienceLayer {
  enabled: boolean;
  crossMatchSummary: string[];
  priorEventCount: number;
}

/**
 * PIANO 共享认知状态（Mind State）：
 * 行动模块、语言模块、情绪表现模块并行运行，但统一读写这份共享状态，
 * 保证角色“知道自己刚说了什么，也知道自己正在做什么、承诺了什么”。
 */
export interface SharedCognitiveState {
  agentId: string;
  codename: string;
  currentGoal: string;
  currentTask: string;
  emotion: 'CALM' | 'FOCUSED' | 'GRATEFUL' | 'SUSPICIOUS' | 'ANGRY' | 'PANIC' | 'SMUG';
  emotionIntensity: number; // 0 ~ 100
  activePlan?: ActivePlanSummary;
  judgments: Record<string, SubjectiveParticipantJudgment>;
  activeCommitments: SocialCommitment[];
  recentMessages: SocialMessage[];
  recentActionResults: ActionOutcomeRecord[];
  lastSilenceReason?: NonSpeechReason;
  lastDecisionSource: DecisionSource;
  degradationCount: number;
}

/**
 * 明确的 5 层角色结构：Body / Personality / Brain / Experience / Mind State
 */
export interface FiveLayerAgent {
  characterId: string;
  body: CanonicalCharacter['genes'];
  personality: {
    mbti: string;
    axes: CanonicalCharacter['axes'];
    values: CanonicalCharacter['values'];
    speechStyle: string;
  };
  brain: BrainConfig;
  experience: ExperienceLayer;
  mindState: SharedCognitiveState;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createFiveLayerAgent(
  ch: CanonicalCharacter,
  brain: BrainConfig,
  enableCrossMatchExperience = true
): FiveLayerAgent {
  return {
    characterId: ch.characterId,
    body: { ...ch.genes },
    personality: {
      mbti: ch.mbti,
      axes: { ...ch.axes },
      values: { ...ch.values },
      speechStyle: ch.speechStyle,
    },
    brain,
    experience: {
      enabled: enableCrossMatchExperience,
      crossMatchSummary: [],
      priorEventCount: 0,
    },
    mindState: {
      agentId: ch.characterId,
      codename: ch.codename,
      currentGoal: 'SURVIVE_AND_ASSESS',
      currentTask: '观察局势与其他参与者',
      emotion: 'CALM',
      emotionIntensity: 20,
      judgments: {},
      activeCommitments: [],
      recentMessages: [],
      recentActionResults: [],
      lastDecisionSource: brain.controllerType === 'LLM_MODEL' ? 'LLM_MODEL' : 'LOCAL_CONTROLLER',
      degradationCount: 0,
    },
  };
}

/**
 * 基于真实世界事件/承诺结果更新 CICERO 主观判断表
 */
export function updateSubjectiveJudgment(
  state: SharedCognitiveState,
  params: {
    subjectId: string;
    subjectName: string;
    eventId: string;
    kind:
      | 'COMMITMENT_FULFILLED'
      | 'COMMITMENT_BETRAYED'
      | 'COMMITMENT_ABANDONED'
      | 'RESCUED_ME'
      | 'LEFT_ME_DOWNED'
      | 'SHARED_RESOURCE'
      | 'HOARDED_AIRDROP'
      | 'REPAIRED_PUBLIC_WALL';
    tick: number;
  }
): SubjectiveParticipantJudgment {
  const existing = state.judgments[params.subjectId] ?? {
    subjectId: params.subjectId,
    subjectName: params.subjectName,
    reliability: 0,
    cooperativeness: 0,
    threatLevel: 20,
    summary: '初次合作，尚在观察中',
    evidenceIds: [],
    updatedAtTick: params.tick,
  };

  if (params.kind === 'COMMITMENT_FULFILLED') {
    existing.reliability = clamp(existing.reliability + 22, -100, 100);
    existing.cooperativeness = clamp(existing.cooperativeness + 15, -100, 100);
    existing.summary = '说到做到，履约记录可靠';
  } else if (params.kind === 'COMMITMENT_BETRAYED') {
    existing.reliability = clamp(existing.reliability - 42, -100, 100);
    existing.cooperativeness = clamp(existing.cooperativeness - 30, -100, 100);
    existing.threatLevel = clamp(existing.threatLevel + 25, 0, 100);
    existing.summary = '曾公开违背承诺背刺团队，不可轻信';
  } else if (params.kind === 'COMMITMENT_ABANDONED') {
    existing.reliability = clamp(existing.reliability - 14, -100, 100);
    existing.summary = '中途放弃过约定，关键时刻可能掉链子';
  } else if (params.kind === 'RESCUED_ME') {
    existing.reliability = clamp(existing.reliability + 35, -100, 100);
    existing.cooperativeness = clamp(existing.cooperativeness + 32, -100, 100);
    existing.summary = '曾经冒死救过我，非常值得信赖';
  } else if (params.kind === 'LEFT_ME_DOWNED') {
    existing.reliability = clamp(existing.reliability - 36, -100, 100);
    existing.cooperativeness = clamp(existing.cooperativeness - 28, -100, 100);
    existing.summary = '见死不救，危难时刻只顾自己';
  } else if (params.kind === 'HOARDED_AIRDROP') {
    existing.cooperativeness = clamp(existing.cooperativeness - 24, -100, 100);
    existing.reliability = clamp(existing.reliability - 12, -100, 100);
    existing.summary = '爱独吞空投升自己装备，有搭便车倾向';
  } else if (params.kind === 'REPAIRED_PUBLIC_WALL' || params.kind === 'SHARED_RESOURCE') {
    existing.cooperativeness = clamp(existing.cooperativeness + 16, -100, 100);
    existing.reliability = clamp(existing.reliability + 10, -100, 100);
    existing.summary = '肯出物资修墙建设，偏团队合作型';
  }

  if (!existing.evidenceIds.includes(params.eventId)) {
    existing.evidenceIds.push(params.eventId);
    if (existing.evidenceIds.length > 10) existing.evidenceIds.shift();
  }
  existing.updatedAtTick = params.tick;
  state.judgments[params.subjectId] = existing;
  return existing;
}

export function recordActionOutcome(state: SharedCognitiveState, rec: ActionOutcomeRecord): void {
  state.recentActionResults.push(rec);
  if (state.recentActionResults.length > 12) state.recentActionResults.shift();
}

export function recordSharedMessage(state: SharedCognitiveState, msg: SocialMessage): void {
  state.recentMessages.push(msg);
  if (state.recentMessages.length > 16) state.recentMessages.shift();
}
