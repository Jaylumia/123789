import { describe, expect, it } from 'vitest';
import {
  adoptPlanIntoSharedState,
  CommitmentLedger,
  createFiveLayerAgent,
  DecisionTelemetryTracker,
  evaluatePlanPredicates,
  isActionAllowedByResourcePolicy,
  runAgentBehaviorLab,
  updateSubjectiveJudgment,
} from '../src/index.js';

describe('Milestone 5: Shared Agent State, Commitments, Plan Executor & Behavior Lab', () => {
  it('M5.0 & M5.2: rejects stale plans on arrival, distinguishes silence reasons, and enforces resource policies', () => {
    const telemetry = new DecisionTelemetryTracker();
    const agent = createFiveLayerAgent(
      {
        characterId: 'c_laoliu',
        codename: '烈火老六',
        mbti: 'ESTP',
        genes: { POW: 70, AGI: 72, VIT: 65, INT: 55, TEC: 68, LCK: 74 },
        axes: { aggression: 60, teamwork: -20, composure: -30, talkativeness: 50 },
        values: { win: 75, pride: 85, loyalty: 35, vengeance: 80 },
        speechStyle: '嘴硬爱开玩笑',
      },
      { controllerType: 'LLM_MODEL', modelName: 'test-model' }
    );

    // 1. Stale decision check (validIf requires OPP_LOW_HP, but current predicates do not have it)
    telemetry.recordModelRequest(agent.characterId);
    const staleRes = adoptPlanIntoSharedState({
      state: agent.mindState,
      rawDecision: {
        decisionId: 'dec_stale_1',
        goal: 'PRESSURE_KILL',
        target: 'P2',
        evidence: ['old_evt_1'],
        plan: {
          approach: 'CLOSE_PRESSURE',
          primarySkill: 'THROW',
          secondarySkill: 'LOW_SWEEP',
          resourcePolicy: 'SAVE_ULT',
          riskLevel: 0.8,
          validIf: ['OPP_LOW_HP'],
          abortIf: ['SELF_LOW_HP'],
        },
        communication: { type: 'SILENCE', alignment: 'HONEST', silenceReason: 'INTENTIONAL_SILENCE' },
      },
      source: 'LLM_MODEL',
      latencyMs: 3200,
      currentTick: 240,
      activePredicates: new Set(['SELF_LOW_HP']),
      telemetry,
      historyReferenced: false,
    });
    expect(staleRes.adopted).toBe(false);
    expect(staleRes.status).toBe('STALE_REJECTED');

    // 2. Valid plan with SAVE_ULT + intentional silence
    telemetry.recordModelRequest(agent.characterId);
    const okRes = adoptPlanIntoSharedState({
      state: agent.mindState,
      rawDecision: {
        decisionId: 'dec_ok_2',
        goal: 'DEFEND_EAST_WALL',
        target: 'EAST',
        evidence: ['wall_east_18pct'],
        plan: {
          approach: 'HOLD_AND_REPAIR',
          primarySkill: 'REPAIR_WALL',
          secondarySkill: 'DEFEND_CORE',
          resourcePolicy: 'SAVE_ULT',
          riskLevel: 0.3,
          validIf: ['EAST_WALL_DAMAGED'],
          abortIf: ['CORE_CRITICAL'],
        },
        communication: { type: 'SILENCE', alignment: 'HONEST', silenceReason: 'INTENTIONAL_SILENCE' },
      },
      source: 'LLM_MODEL',
      latencyMs: 680,
      currentTick: 260,
      activePredicates: new Set(['EAST_WALL_DAMAGED']),
      telemetry,
      historyReferenced: true,
    });
    expect(okRes.adopted).toBe(true);
    expect(isActionAllowedByResourcePolicy('SAVE_ULT', 'USE_ULT')).toBe(false);

    // Mid-execution abort check
    const abortCheck = evaluatePlanPredicates(
      okRes.decision!.plan,
      new Set(['EAST_WALL_DAMAGED', 'CORE_CRITICAL']),
      'WHILE_EXECUTING'
    );
    expect(abortCheck.valid).toBe(false);
    expect(abortCheck.reason).toContain('ABORT_TRIGGERED:CORE_CRITICAL');

    // Non-speech distinction
    telemetry.recordSpeechOpportunity(agent.characterId, false, 'REQUEST_TIMEOUT');
    const summary = telemetry.summarize(agent.characterId);
    expect(summary.counters.staleDecisions).toBe(1);
    expect(summary.counters.intentionalSilences).toBe(1);
    expect(summary.counters.nonSpeechByReason.REQUEST_TIMEOUT).toBe(1);
    expect(summary.counters.historyInfluencedDecisions).toBe(1);
  });

  it('M5.3 & M5.4: tracks commitment lifecycle and updates CICERO subjective judgments', () => {
    const ledger = new CommitmentLedger();
    const c1 = ledger.propose({
      actor: 'agent_D',
      promisedTo: 'player_1',
      type: 'SHARE_AIRDROP',
      target: 'AIRDROP',
      sourceMessageId: 'msg_101',
      tick: 120,
      expiresOn: 'NIGHT_START',
    });
    expect(c1.status).toBe('ACCEPTED');
    ledger.transition(c1.commitmentId, 'IN_PROGRESS', 150);
    const betrayed = ledger.transition(c1.commitmentId, 'BETRAYED', 220, '独吞空投升了自己满级枪');
    expect(betrayed.status).toBe('BETRAYED');

    const observer = createFiveLayerAgent(
      {
        characterId: 'agent_A',
        codename: '林岚',
        mbti: 'ISFJ',
        genes: { POW: 60, AGI: 60, VIT: 70, INT: 70, TEC: 70, LCK: 60 },
        axes: { aggression: -20, teamwork: 80, composure: 40, talkativeness: 10 },
        values: { win: 65, pride: 30, loyalty: 90, vengeance: 30 },
        speechStyle: '护短靠谱',
      },
      { controllerType: 'LLM_MODEL' }
    );
    const j = updateSubjectiveJudgment(observer.mindState, {
      subjectId: 'agent_D',
      subjectName: '阿火',
      eventId: c1.commitmentId,
      kind: 'COMMITMENT_BETRAYED',
      tick: 225,
    });
    expect(j.reliability).toBeLessThan(0);
    expect(j.evidenceIds).toContain(c1.commitmentId);
  });

  it('M5.6: Agent Behavior Lab validates causal impact of model, personality, history, language & direct plan control', () => {
    const report = runAgentBehaviorLab(15);

    // Exp 1: Different models diverge even with language completely disabled
    const coop = report.experiment1NoLanguageControl.find((g) => g.group === 'B_Model_CoopStrategist')!;
    const raider = report.experiment1NoLanguageControl.find((g) => g.group === 'C_Model_OpportunisticRaider')!;
    expect(coop.avgPublicActions).toBeGreaterThan(raider.avgPublicActions);
    expect(raider.avgPersonalUpgrades + raider.avgAirdropGrabs).toBeGreaterThan(coop.avgPersonalUpgrades);

    // Exp 2: Same model, different personalities diverge
    const altruistic = report.experiment2PersonalityImpact.find((p) => p.persona === '高利他型')!;
    const selfish = report.experiment2PersonalityImpact.find((p) => p.persona === '高自利型')!;
    expect(altruistic.publicActionRate).toBeGreaterThan(selfish.publicActionRate);

    // Exp 3: History changes rescue decision; turning off history resets behavior
    const savedBefore = report.experiment3HistoryRescueImpact.find((h) => h.condition === 'B_上局救过自己')!;
    const betrayer = report.experiment3HistoryRescueImpact.find((h) => h.condition === 'D_连续背叛过自己')!;
    const histOff = report.experiment3HistoryRescueImpact.find((h) => h.condition === 'E_关闭历史关系系统')!;
    expect(savedBefore.rescueRate).toBeGreaterThan(betrayer.rescueRate);
    expect(histOff.rescueRate).toBeGreaterThan(betrayer.rescueRate);

    // Exp 4: Incoming language measurably shifts actions & respects sender reliability
    const reliableReq = report.experiment4LanguageActionImpact.find((s) => s.scenario === 'B_可靠队友请求修墙')!;
    const alreadyHandling = report.experiment4LanguageActionImpact.find((s) => s.scenario === 'C_队友表示已负责修墙')!;
    const betrayerReq = report.experiment4LanguageActionImpact.find((s) => s.scenario === 'D_不可靠背叛者请求修墙')!;
    expect(reliableReq.repairRate).toBeGreaterThan(betrayerReq.repairRate);
    expect(alreadyHandling.turretRate).toBeGreaterThan(reliableReq.turretRate);

    // Exp 5: Executor obeys directly injected policies
    expect(report.experiment5DirectInterventionControl.executorObeysModel).toBe(true);
    expect(report.experiment5DirectInterventionControl.overrideCount).toBe(0);
  });
});
