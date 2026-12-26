export type DecisionSource =
  | 'LLM_MODEL'
  | 'EXTERNAL_AGENT'
  | 'LOCAL_CONTROLLER'
  | 'DIRECT_INTERVENTION';

export type DecisionExecutionStatus =
  | 'ADOPTED'
  | 'EXECUTING'
  | 'EXECUTED'
  | 'STALE_REJECTED'
  | 'ABORTED'
  | 'OVERRIDDEN'
  | 'DEGRADED';

export type NonSpeechReason =
  | 'INTENTIONAL_SILENCE'
  | 'REQUEST_FAILED'
  | 'REQUEST_TIMEOUT'
  | 'BUDGET_EXCEEDED'
  | 'SCHEDULER_SUPPRESSED';

export interface DecisionTraceRecord {
  decisionId: string;
  agentId: string;
  timestampMs: number;
  source: DecisionSource;
  goal: string;
  target: string;
  latencyMs: number;
  status: DecisionExecutionStatus;
  evidence: string[];
  historyReferenced: boolean;
  overrideReason?: string;
  staleReason?: string;
  nonSpeechReason?: NonSpeechReason;
}

export interface AgentTelemetryCounters {
  modelRequests: number;
  validDecisions: number;
  plansAdopted: number;
  plansExecuted: number;
  tacticOverrides: number;
  staleDecisions: number;
  modelDegradations: number;
  proposalsReceived: number;
  proposalsAccepted: number;
  proposalsRejected: number;
  proposalsCountered: number;
  commitmentsCreated: number;
  commitmentsFulfilled: number;
  commitmentsFailed: number;
  commitmentsAbandoned: number;
  commitmentsBetrayed: number;
  speechOpportunities: number;
  intentionalSilences: number;
  nonSpeechByReason: Record<NonSpeechReason, number>;
  historyInfluencedDecisions: number;
}

export interface TelemetrySummaryRates {
  planAdoptionRate: number;
  planExecutionRate: number;
  staleDecisionRate: number;
  modelDegradationRate: number;
  proposalAcceptanceRate: number;
  commitmentFulfillmentRate: number;
  intentionalSilenceRate: number;
  historyInfluenceRate: number;
  avgLatencyMs: number;
}

function createEmptyCounters(): AgentTelemetryCounters {
  return {
    modelRequests: 0,
    validDecisions: 0,
    plansAdopted: 0,
    plansExecuted: 0,
    tacticOverrides: 0,
    staleDecisions: 0,
    modelDegradations: 0,
    proposalsReceived: 0,
    proposalsAccepted: 0,
    proposalsRejected: 0,
    proposalsCountered: 0,
    commitmentsCreated: 0,
    commitmentsFulfilled: 0,
    commitmentsFailed: 0,
    commitmentsAbandoned: 0,
    commitmentsBetrayed: 0,
    speechOpportunities: 0,
    intentionalSilences: 0,
    nonSpeechByReason: {
      INTENTIONAL_SILENCE: 0,
      REQUEST_FAILED: 0,
      REQUEST_TIMEOUT: 0,
      BUDGET_EXCEEDED: 0,
      SCHEDULER_SUPPRESSED: 0,
    },
    historyInfluencedDecisions: 0,
  };
}

function safeRate(num: number, den: number): number {
  if (den <= 0) return 0;
  return Number((num / den).toFixed(4));
}

/**
 * M5.0: Agent 决策控制权与社会行为遥测记录器
 * 用于区分「模型真正在做决策」「执行器覆盖」「过期失效」「主动沉默 vs 故障未说话」
 */
export class DecisionTelemetryTracker {
  private readonly countersByAgent = new Map<string, AgentTelemetryCounters>();
  private readonly traces: DecisionTraceRecord[] = [];
  private readonly maxTraces: number;

  constructor(maxTraces = 500) {
    this.maxTraces = maxTraces;
  }

  private ensure(agentId: string): AgentTelemetryCounters {
    let c = this.countersByAgent.get(agentId);
    if (!c) {
      c = createEmptyCounters();
      this.countersByAgent.set(agentId, c);
    }
    return c;
  }

  recordModelRequest(agentId: string): void {
    this.ensure(agentId).modelRequests++;
  }

  recordDecision(rec: DecisionTraceRecord): void {
    const c = this.ensure(rec.agentId);
    if (rec.status !== 'DEGRADED') {
      c.validDecisions++;
    }
    if (rec.status === 'ADOPTED' || rec.status === 'EXECUTING' || rec.status === 'EXECUTED') {
      c.plansAdopted++;
    }
    if (rec.status === 'EXECUTED') {
      c.plansExecuted++;
    }
    if (rec.status === 'STALE_REJECTED') {
      c.staleDecisions++;
    }
    if (rec.status === 'OVERRIDDEN') {
      c.tacticOverrides++;
    }
    if (rec.status === 'DEGRADED') {
      c.modelDegradations++;
    }
    if (rec.historyReferenced) {
      c.historyInfluencedDecisions++;
    }
    this.traces.push(rec);
    if (this.traces.length > this.maxTraces) {
      this.traces.shift();
    }
  }

  markPlanExecuted(agentId: string, decisionId: string): void {
    const c = this.ensure(agentId);
    c.plansExecuted++;
    const found = this.traces.find((t) => t.decisionId === decisionId && t.agentId === agentId);
    if (found) {
      found.status = 'EXECUTED';
    }
  }

  recordOverride(agentId: string, decisionId: string, reason: string): void {
    const c = this.ensure(agentId);
    c.tacticOverrides++;
    const found = this.traces.find((t) => t.decisionId === decisionId && t.agentId === agentId);
    if (found) {
      found.status = 'OVERRIDDEN';
      found.overrideReason = reason;
    }
  }

  recordSpeechOpportunity(agentId: string, spoke: boolean, nonSpeechReason?: NonSpeechReason): void {
    const c = this.ensure(agentId);
    c.speechOpportunities++;
    if (!spoke && nonSpeechReason) {
      c.nonSpeechByReason[nonSpeechReason]++;
      if (nonSpeechReason === 'INTENTIONAL_SILENCE') {
        c.intentionalSilences++;
      }
    }
  }

  recordProposalResponse(agentId: string, outcome: 'ACCEPTED' | 'REJECTED' | 'COUNTERED'): void {
    const c = this.ensure(agentId);
    c.proposalsReceived++;
    if (outcome === 'ACCEPTED') c.proposalsAccepted++;
    else if (outcome === 'REJECTED') c.proposalsRejected++;
    else c.proposalsCountered++;
  }

  recordCommitmentCreated(agentId: string): void {
    this.ensure(agentId).commitmentsCreated++;
  }

  recordCommitmentOutcome(agentId: string, outcome: 'FULFILLED' | 'FAILED' | 'ABANDONED' | 'BETRAYED'): void {
    const c = this.ensure(agentId);
    if (outcome === 'FULFILLED') c.commitmentsFulfilled++;
    else if (outcome === 'FAILED') c.commitmentsFailed++;
    else if (outcome === 'ABANDONED') c.commitmentsAbandoned++;
    else c.commitmentsBetrayed++;
  }

  getAgentCounters(agentId: string): AgentTelemetryCounters {
    return structuredClone(this.ensure(agentId));
  }

  getRecentTraces(agentId?: string, limit = 30): DecisionTraceRecord[] {
    const list = agentId ? this.traces.filter((t) => t.agentId === agentId) : this.traces;
    return list.slice(-limit);
  }

  summarize(agentId?: string): { counters: AgentTelemetryCounters; rates: TelemetrySummaryRates } {
    const agg = createEmptyCounters();
    const targetIds = agentId ? [agentId] : [...this.countersByAgent.keys()];
    for (const id of targetIds) {
      const c = this.ensure(id);
      agg.modelRequests += c.modelRequests;
      agg.validDecisions += c.validDecisions;
      agg.plansAdopted += c.plansAdopted;
      agg.plansExecuted += c.plansExecuted;
      agg.tacticOverrides += c.tacticOverrides;
      agg.staleDecisions += c.staleDecisions;
      agg.modelDegradations += c.modelDegradations;
      agg.proposalsReceived += c.proposalsReceived;
      agg.proposalsAccepted += c.proposalsAccepted;
      agg.proposalsRejected += c.proposalsRejected;
      agg.proposalsCountered += c.proposalsCountered;
      agg.commitmentsCreated += c.commitmentsCreated;
      agg.commitmentsFulfilled += c.commitmentsFulfilled;
      agg.commitmentsFailed += c.commitmentsFailed;
      agg.commitmentsAbandoned += c.commitmentsAbandoned;
      agg.commitmentsBetrayed += c.commitmentsBetrayed;
      agg.speechOpportunities += c.speechOpportunities;
      agg.intentionalSilences += c.intentionalSilences;
      agg.historyInfluencedDecisions += c.historyInfluencedDecisions;
      for (const k of Object.keys(agg.nonSpeechByReason) as NonSpeechReason[]) {
        agg.nonSpeechByReason[k] += c.nonSpeechByReason[k];
      }
    }

    const relevantTraces = agentId ? this.traces.filter((t) => t.agentId === agentId) : this.traces;
    const avgLatencyMs = relevantTraces.length
      ? Math.round(relevantTraces.reduce((s, t) => s + t.latencyMs, 0) / relevantTraces.length)
      : 0;

    const totalCommitResolved =
      agg.commitmentsFulfilled + agg.commitmentsFailed + agg.commitmentsAbandoned + agg.commitmentsBetrayed;

    return {
      counters: agg,
      rates: {
        planAdoptionRate: safeRate(agg.plansAdopted, agg.validDecisions),
        planExecutionRate: safeRate(agg.plansExecuted, agg.plansAdopted),
        staleDecisionRate: safeRate(agg.staleDecisions, Math.max(1, agg.modelRequests || agg.validDecisions)),
        modelDegradationRate: safeRate(agg.modelDegradations, Math.max(1, agg.modelRequests || relevantTraces.length)),
        proposalAcceptanceRate: safeRate(agg.proposalsAccepted, agg.proposalsReceived),
        commitmentFulfillmentRate: safeRate(agg.commitmentsFulfilled, totalCommitResolved),
        intentionalSilenceRate: safeRate(agg.intentionalSilences, agg.speechOpportunities),
        historyInfluenceRate: safeRate(agg.historyInfluencedDecisions, agg.validDecisions),
        avgLatencyMs,
      },
    };
  }
}
