import { z } from 'zod';
import { CommunicationTypeSchema, SpeechAlignmentSchema } from './m5-social-commitments.js';
import { ActivePlanSummary, SharedCognitiveState } from './m5-shared-state.js';
import { DecisionSource, DecisionTelemetryTracker, NonSpeechReason } from './m5-telemetry.js';

export const ResourcePolicySchema = z.enum([
  'SAVE_ALL',
  'SPEND_PUBLIC',
  'SPEND_PERSONAL',
  'BALANCED',
  'SAVE_ULT',
  'SPEND_ULT',
]);
export type ResourcePolicy = z.infer<typeof ResourcePolicySchema>;

export const ExecutablePlanDecisionSchema = z.object({
  decisionId: z.string().min(1),
  goal: z.string().min(1).max(64),
  target: z.string().min(1).max(64),
  evidence: z.array(z.string().min(1).max(80)).max(8).default([]),
  plan: z.object({
    approach: z.string().min(1).max(64),
    primarySkill: z.string().min(1).max(64),
    secondarySkill: z.string().min(1).max(64).default('HOLD'),
    resourcePolicy: ResourcePolicySchema,
    riskLevel: z.number().min(0).max(1),
    validIf: z.array(z.string().min(1)).max(8).default([]),
    abortIf: z.array(z.string().min(1)).max(8).default([]),
  }),
  communication: z.object({
    type: CommunicationTypeSchema,
    alignment: SpeechAlignmentSchema.default('HONEST'),
    target: z.string().optional(),
    message: z.string().max(120).optional(),
    silenceReason: z
      .enum([
        'INTENTIONAL_SILENCE',
        'REQUEST_FAILED',
        'REQUEST_TIMEOUT',
        'BUDGET_EXCEEDED',
        'SCHEDULER_SUPPRESSED',
      ])
      .optional(),
  }),
});

export type ExecutablePlanDecision = z.infer<typeof ExecutablePlanDecisionSchema>;

export interface PlanValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * 在异步模型返回后或执行器每帧 tick 前，校验 validIf / abortIf 前提是否依然成立
 */
export function evaluatePlanPredicates(
  plan: { validIf: string[]; abortIf: string[] },
  activePredicates: Set<string>,
  mode: 'ON_ARRIVAL' | 'WHILE_EXECUTING'
): PlanValidationResult {
  if (mode === 'ON_ARRIVAL') {
    for (const cond of plan.validIf) {
      if (!activePredicates.has(cond)) {
        return { valid: false, reason: `PRECONDITION_MISSING:${cond}` };
      }
    }
  }
  for (const abortCond of plan.abortIf) {
    if (activePredicates.has(abortCond)) {
      return { valid: false, reason: `ABORT_TRIGGERED:${abortCond}` };
    }
  }
  return { valid: true };
}

/**
 * M5.2: 计划采纳与约束执行网关
 * - 校验过期前提（防止 3 秒前发出的旧请求把角色带入死局）
 * - 将采纳的计划写入 SharedCognitiveState（让行动与语言共享同一决定）
 * - 提供严格资源门控（如 SAVE_ULT / SPEND_PUBLIC 时禁止本地随机覆盖）
 */
export function adoptPlanIntoSharedState(params: {
  state: SharedCognitiveState;
  rawDecision: unknown;
  source: DecisionSource;
  latencyMs: number;
  currentTick: number;
  activePredicates: Set<string>;
  telemetry: DecisionTelemetryTracker;
  historyReferenced: boolean;
}): {
  adopted: boolean;
  status: 'ADOPTED' | 'STALE_REJECTED' | 'DEGRADED';
  decision?: ExecutablePlanDecision;
  reason?: string;
} {
  const parsed = ExecutablePlanDecisionSchema.safeParse(params.rawDecision);
  if (!parsed.success) {
    params.state.degradationCount++;
    params.telemetry.recordDecision({
      decisionId: `deg_${params.currentTick}`,
      agentId: params.state.agentId,
      timestampMs: Date.now(),
      source: params.source,
      goal: 'INVALID_SCHEMA_FALLBACK',
      target: 'SELF',
      latencyMs: params.latencyMs,
      status: 'DEGRADED',
      evidence: ['SCHEMA_VALIDATION_FAILED'],
      historyReferenced: false,
      nonSpeechReason: 'REQUEST_FAILED',
    });
    return { adopted: false, status: 'DEGRADED', reason: 'INVALID_PLAN_SCHEMA' };
  }

  const dec = parsed.data;
  const check = evaluatePlanPredicates(dec.plan, params.activePredicates, 'ON_ARRIVAL');
  if (!check.valid) {
    params.telemetry.recordDecision({
      decisionId: dec.decisionId,
      agentId: params.state.agentId,
      timestampMs: Date.now(),
      source: params.source,
      goal: dec.goal,
      target: dec.target,
      latencyMs: params.latencyMs,
      status: 'STALE_REJECTED',
      evidence: dec.evidence,
      historyReferenced: params.historyReferenced,
      staleReason: check.reason ?? 'STALE_PRECONDITIONS',
    });
    return { adopted: false, status: 'STALE_REJECTED', decision: dec, reason: check.reason ?? 'STALE_PRECONDITIONS' };
  }

  const summary: ActivePlanSummary = {
    decisionId: dec.decisionId,
    goal: dec.goal,
    target: dec.target,
    approach: dec.plan.approach,
    primarySkill: dec.plan.primarySkill,
    secondarySkill: dec.plan.secondarySkill,
    resourcePolicy: dec.plan.resourcePolicy,
    riskLevel: dec.plan.riskLevel,
    validIf: [...dec.plan.validIf],
    abortIf: [...dec.plan.abortIf],
    evidence: [...dec.evidence],
    source: params.source,
    createdAtTick: params.currentTick,
    latencyMs: params.latencyMs,
    status: 'ADOPTED',
  };

  params.state.currentGoal = dec.goal;
  params.state.currentTask = `${dec.plan.primarySkill} -> ${dec.target}`;
  params.state.activePlan = summary;
  params.state.lastDecisionSource = params.source;

  const spoke = dec.communication.type !== 'SILENCE' && Boolean(dec.communication.message?.trim());
  const nonSpeech: NonSpeechReason | undefined = spoke
    ? undefined
    : dec.communication.silenceReason ?? 'INTENTIONAL_SILENCE';
  if (nonSpeech) {
    params.state.lastSilenceReason = nonSpeech;
  }
  params.telemetry.recordSpeechOpportunity(params.state.agentId, spoke, nonSpeech);

  params.telemetry.recordDecision({
    decisionId: dec.decisionId,
    agentId: params.state.agentId,
    timestampMs: Date.now(),
    source: params.source,
    goal: dec.goal,
    target: dec.target,
    latencyMs: params.latencyMs,
    status: 'ADOPTED',
    evidence: dec.evidence,
    historyReferenced: params.historyReferenced,
  });

  return { adopted: true, status: 'ADOPTED', decision: dec };
}

/**
 * 执行器资源合规检查：当模型明确下达 resourcePolicy 时，防止本地逻辑违背模型决定
 */
export function isActionAllowedByResourcePolicy(
  policy: ResourcePolicy,
  actionKind: 'PUBLIC_BUILD' | 'PERSONAL_UPGRADE' | 'USE_ULT' | 'BASIC_COMBAT'
): boolean {
  if (actionKind === 'BASIC_COMBAT') return true;
  if (policy === 'SAVE_ALL') return false;
  if (policy === 'SAVE_ULT' && actionKind === 'USE_ULT') return false;
  if (policy === 'SPEND_PUBLIC' && actionKind === 'PERSONAL_UPGRADE') return false;
  if (policy === 'SPEND_PERSONAL' && actionKind === 'PUBLIC_BUILD') return false;
  return true;
}
