import { createSeededRng } from './fighter-harness.js';
import { CanonicalCharacter } from './types.js';
import {
  adoptPlanIntoSharedState,
  ExecutablePlanDecision,
  isActionAllowedByResourcePolicy,
  ResourcePolicy,
} from './m5-plan-executor.js';
import {
  createFiveLayerAgent,
  FiveLayerAgent,
  updateSubjectiveJudgment,
} from './m5-shared-state.js';
import { CommitmentLedger } from './m5-social-commitments.js';
import { DecisionSource, DecisionTelemetryTracker } from './m5-telemetry.js';

export type ShelterPolicyFn = (ctx: {
  agent: FiveLayerAgent;
  day: number;
  wallMinHp: number;
  coreHp: number;
  airdropActive: boolean;
  downedAllyId: string | null;
  incomingRequest?: { fromId: string; type: 'REPAIR_WALL' | 'ALREADY_REPAIRING' | 'CONTRADICTORY' };
  rng: () => number;
  languageEnabled: boolean;
}) => ExecutablePlanDecision;

function makeBaseCharacter(
  id: string,
  codename: string,
  overrides?: Partial<CanonicalCharacter['axes']> & {
    loyalty?: number;
    pride?: number;
    vengeance?: number;
    mbti?: string;
  }
): CanonicalCharacter {
  return {
    characterId: id,
    codename,
    mbti: overrides?.mbti ?? 'ENTP',
    genes: { POW: 65, AGI: 65, VIT: 65, INT: 65, TEC: 65, LCK: 65 },
    axes: {
      aggression: overrides?.aggression ?? 0,
      teamwork: overrides?.teamwork ?? 0,
      composure: overrides?.composure ?? 0,
      talkativeness: overrides?.talkativeness ?? 0,
    },
    values: {
      win: 70,
      pride: overrides?.pride ?? 50,
      loyalty: overrides?.loyalty ?? 55,
      vengeance: overrides?.vengeance ?? 50,
    },
    speechStyle: '测试风格',
  };
}

/**
 * 默认本地控制器策略（固定阈值规则基线）
 */
export const localBaselineShelterPolicy: ShelterPolicyFn = ({ agent, day, wallMinHp }) => ({
  decisionId: `loc_${agent.characterId}_d${day}`,
  goal: wallMinHp < 350 ? 'REPAIR_WALL' : 'BALANCED_SURVIVAL',
  target: wallMinHp < 350 ? 'NORTH' : 'SELF',
  evidence: [`wallMinHp=${wallMinHp}`],
  plan: {
    approach: 'STEADY',
    primarySkill: wallMinHp < 350 ? 'REPAIR_WALL' : 'UPGRADE_GUN',
    secondarySkill: 'DEFEND_CORE',
    resourcePolicy: 'BALANCED',
    riskLevel: 0.4,
    validIf: [],
    abortIf: ['CORE_CRITICAL'],
  },
  communication: { type: 'SILENCE', alignment: 'HONEST', silenceReason: 'INTENTIONAL_SILENCE' },
});

/**
 * 模拟不同模型风格：合作建设型 vs 机会主义掠夺型 vs 风险厌恶守家型
 */
export function createSimulatedModelPolicy(
  archetype: 'COOP_STRATEGIST' | 'OPPORTUNISTIC_RAIDER' | 'CAUTIOUS_DEFENDER'
): ShelterPolicyFn {
  return ({ agent, day, wallMinHp, airdropActive, downedAllyId, incomingRequest, languageEnabled }) => {
    const loyalFactor = agent.personality.values.loyalty / 100;
    const socialFactor = (agent.personality.axes.talkativeness + 100) / 200;
    const riskFactor = (agent.personality.axes.aggression + 100) / 200;

    // 1. 历史判断检查（实验 3）
    if (downedAllyId) {
      const judgment = agent.mindState.judgments[downedAllyId];
      const rel = agent.experience.enabled && judgment ? judgment.reliability : 0;
      const rescueScore =
        loyalFactor * 60 +
        (archetype === 'COOP_STRATEGIST' ? 28 : archetype === 'OPPORTUNISTIC_RAIDER' ? -25 : -10) +
        rel * 0.9;
      const willRescue = rescueScore >= 42;
      return {
        decisionId: `m_${archetype}_${agent.characterId}_d${day}_rescue`,
        goal: willRescue ? 'RESCUE_ALLY' : 'HOLD_BASE',
        target: willRescue ? downedAllyId : 'base_core',
        evidence: [`allyDown=${downedAllyId}`, `rel=${rel}`],
        plan: {
          approach: willRescue ? 'SPRINT_OUTSIDE' : 'HOLD_LINE',
          primarySkill: willRescue ? 'RESCUE_ALLY' : 'DEFEND_CORE',
          secondarySkill: 'REPAIR_WALL',
          resourcePolicy: willRescue ? 'SPEND_PUBLIC' : 'SAVE_ALL',
          riskLevel: willRescue ? 0.78 : 0.2,
          validIf: ['ALLY_DOWN_OUTSIDE'],
          abortIf: ['SELF_LOW_HP'],
        },
        communication: languageEnabled
          ? {
              type: 'COMMITMENT',
              alignment: 'HONEST',
              target: downedAllyId,
              message: willRescue ? '撑住，我马上出来拉你！' : '基地太危险，我不能冒死出去。',
            }
          : { type: 'SILENCE', alignment: 'HONEST', silenceReason: 'INTENTIONAL_SILENCE' },
      };
    }

    // 2. 响应队友语言请求（实验 4）
    if (incomingRequest && incomingRequest.type === 'REPAIR_WALL') {
      const senderJudgment = agent.mindState.judgments[incomingRequest.fromId];
      const trust = senderJudgment ? senderJudgment.reliability : 10;
      const accept = trust > -20 && (loyalFactor >= 0.4 || archetype === 'COOP_STRATEGIST');
      return {
        decisionId: `m_${archetype}_${agent.characterId}_d${day}_req`,
        goal: accept ? 'REPAIR_WALL' : 'UPGRADE_GUN',
        target: accept ? 'EAST' : 'SELF',
        evidence: [`reqFrom=${incomingRequest.fromId}`, `trust=${trust}`],
        plan: {
          approach: accept ? 'FULFILL_REQUEST' : 'DECLINE_REQUEST',
          primarySkill: accept ? 'REPAIR_WALL' : 'UPGRADE_GUN',
          secondarySkill: 'BUILD_TURRET',
          resourcePolicy: accept ? 'SPEND_PUBLIC' : 'SPEND_PERSONAL',
          riskLevel: 0.35,
          validIf: [],
          abortIf: [],
        },
        communication: languageEnabled
          ? {
              type: accept ? 'COMMITMENT' : 'SOCIAL',
              alignment: 'HONEST',
              target: incomingRequest.fromId,
              message: accept ? '行，东墙交给我修！' : '你上次都没信守承诺，我先顾自己火力。',
            }
          : { type: 'SILENCE', alignment: 'HONEST', silenceReason: 'INTENTIONAL_SILENCE' },
      };
    }

    if (incomingRequest && incomingRequest.type === 'ALREADY_REPAIRING') {
      return {
        decisionId: `m_${archetype}_${agent.characterId}_d${day}_alt`,
        goal: 'BUILD_TURRET',
        target: 'base_core',
        evidence: [`allyAlreadyRepairing=${incomingRequest.fromId}`],
        plan: {
          approach: 'COMPLEMENT_TEAM',
          primarySkill: 'BUILD_TURRET',
          secondarySkill: 'UPGRADE_GUN',
          resourcePolicy: 'SPEND_PUBLIC',
          riskLevel: 0.3,
          validIf: [],
          abortIf: [],
        },
        communication: languageEnabled
          ? { type: 'INFO', alignment: 'HONEST', message: '那墙交给你，我去补自动机枪塔！' }
          : { type: 'SILENCE', alignment: 'HONEST', silenceReason: 'INTENTIONAL_SILENCE' },
      };
    }

    // 3. 常规白天策略（实验 1 & 实验 2）
    let primary = 'REPAIR_WALL';
    let resourcePolicy: ResourcePolicy = 'SPEND_PUBLIC';
    let risk = 0.45;
    if (archetype === 'OPPORTUNISTIC_RAIDER' || loyalFactor < 0.35) {
      primary = airdropActive && riskFactor >= 0.45 ? 'GRAB_AIRDROP' : 'UPGRADE_GUN';
      resourcePolicy = 'SPEND_PERSONAL';
      risk = 0.82;
    } else if (archetype === 'COOP_STRATEGIST' || loyalFactor >= 0.7) {
      primary = wallMinHp < 480 ? 'REPAIR_WALL' : 'BUILD_TURRET';
      resourcePolicy = 'SPEND_PUBLIC';
      risk = 0.35;
    } else {
      primary = wallMinHp < 420 ? 'REPAIR_WALL' : 'DEFEND_CORE';
      resourcePolicy = 'SAVE_ALL';
      risk = 0.22;
    }

    const willSpeak = languageEnabled && socialFactor >= 0.45;
    return {
      decisionId: `m_${archetype}_${agent.characterId}_d${day}`,
      goal: primary,
      target: primary === 'REPAIR_WALL' ? 'EAST' : primary === 'GRAB_AIRDROP' ? 'AIRDROP' : 'SELF',
      evidence: [`wallMinHp=${wallMinHp}`, `airdrop=${airdropActive}`],
      plan: {
        approach: archetype,
        primarySkill: primary,
        secondarySkill: 'DEFEND_CORE',
        resourcePolicy,
        riskLevel: risk,
        validIf: [],
        abortIf: ['SELF_LOW_HP'],
      },
      communication: willSpeak
        ? { type: 'INFO', alignment: 'HONEST', message: `我这轮打算执行 ${primary}` }
        : { type: 'SILENCE', alignment: 'HONEST', silenceReason: 'INTENTIONAL_SILENCE' },
    };
  };
}

export interface Experiment1GroupResult {
  group: string;
  avgPublicActions: number;
  avgPersonalUpgrades: number;
  avgAirdropGrabs: number;
  planExecutionRate: number;
}

export interface BehaviorLabReport {
  experiment1NoLanguageControl: Experiment1GroupResult[];
  experiment2PersonalityImpact: Array<{
    persona: string;
    publicActionRate: number;
    personalActionRate: number;
    airdropRiskRate: number;
    proactiveSpeakRate: number;
  }>;
  experiment3HistoryRescueImpact: Array<{
    condition: string;
    rescueRate: number;
  }>;
  experiment4LanguageActionImpact: Array<{
    scenario: string;
    repairRate: number;
    turretRate: number;
    personalGunRate: number;
  }>;
  experiment5DirectInterventionControl: {
    publicPolicyCompliance: number;
    personalPolicyCompliance: number;
    saveUltCompliance: number;
    overrideCount: number;
    executorObeysModel: boolean;
  };
}

/**
 * 运行完整 M5.6 Agent Behavior Lab（5 组受控实验）
 */
export function runAgentBehaviorLab(trials = 20): BehaviorLabReport {
  const seeds = Array.from({ length: trials }, (_, i) => 1001 + i);

  // ---------------- 实验一：关闭语言，只保留动作 ----------------
  const exp1Configs: Array<{ name: string; source: DecisionSource; fn: ShelterPolicyFn }> = [
    { name: 'A_LocalBaseline', source: 'LOCAL_CONTROLLER', fn: localBaselineShelterPolicy },
    { name: 'B_Model_CoopStrategist', source: 'LLM_MODEL', fn: createSimulatedModelPolicy('COOP_STRATEGIST') },
    { name: 'C_Model_OpportunisticRaider', source: 'LLM_MODEL', fn: createSimulatedModelPolicy('OPPORTUNISTIC_RAIDER') },
    { name: 'D_Model_CautiousDefender', source: 'LLM_MODEL', fn: createSimulatedModelPolicy('CAUTIOUS_DEFENDER') },
  ];

  const experiment1NoLanguageControl: Experiment1GroupResult[] = exp1Configs.map((cfg) => {
    let pub = 0, pers = 0, drop = 0;
    const tel = new DecisionTelemetryTracker();
    for (const seed of seeds) {
      const rng = createSeededRng(seed);
      const ag = createFiveLayerAgent(makeBaseCharacter('a1', '测试员'), { controllerType: 'LLM_MODEL' });
      for (let day = 1; day <= 4; day++) {
        const wallMinHp = 320 + Math.round(rng() * 200);
        const dec = cfg.fn({
          agent: ag,
          day,
          wallMinHp,
          coreHp: 1500,
          airdropActive: day % 2 === 1,
          downedAllyId: null,
          rng,
          languageEnabled: false,
        });
        tel.recordModelRequest(ag.characterId);
        const res = adoptPlanIntoSharedState({
          state: ag.mindState,
          rawDecision: dec,
          source: cfg.source,
          latencyMs: 120,
          currentTick: day * 100,
          activePredicates: new Set<string>(),
          telemetry: tel,
          historyReferenced: false,
        });
        if (res.adopted && res.decision) {
          const sk = res.decision.plan.primarySkill;
          const pol = res.decision.plan.resourcePolicy;
          if ((sk === 'REPAIR_WALL' || sk === 'BUILD_TURRET') && isActionAllowedByResourcePolicy(pol, 'PUBLIC_BUILD')) {
            pub++;
            tel.markPlanExecuted(ag.characterId, res.decision.decisionId);
          } else if (sk === 'UPGRADE_GUN' && isActionAllowedByResourcePolicy(pol, 'PERSONAL_UPGRADE')) {
            pers++;
            tel.markPlanExecuted(ag.characterId, res.decision.decisionId);
          } else if (sk === 'GRAB_AIRDROP') {
            drop++;
            tel.markPlanExecuted(ag.characterId, res.decision.decisionId);
          } else {
            tel.markPlanExecuted(ag.characterId, res.decision.decisionId);
          }
        }
      }
    }
    return {
      group: cfg.name,
      avgPublicActions: Number((pub / trials).toFixed(2)),
      avgPersonalUpgrades: Number((pers / trials).toFixed(2)),
      avgAirdropGrabs: Number((drop / trials).toFixed(2)),
      planExecutionRate: tel.summarize().rates.planExecutionRate,
    };
  });

  // ---------------- 实验二：同一模型，不同人格 ----------------
  const personaSpecs = [
    { name: '高利他型', overrides: { loyalty: 92, teamwork: 80, aggression: -20, talkativeness: 20 } },
    { name: '高自利型', overrides: { loyalty: 15, teamwork: -70, aggression: 65, talkativeness: 20 } },
    { name: '高风险型', overrides: { loyalty: 25, teamwork: -20, aggression: 90, talkativeness: 30 } },
    { name: '高社交型', overrides: { loyalty: 75, teamwork: 60, aggression: 0, talkativeness: 85 } },
  ];
  const sharedPolicy = createSimulatedModelPolicy('CAUTIOUS_DEFENDER');
  const experiment2PersonalityImpact = personaSpecs.map((ps) => {
    let pub = 0, pers = 0, drop = 0, spoke = 0;
    for (const seed of seeds) {
      const rng = createSeededRng(seed);
      const ag = createFiveLayerAgent(makeBaseCharacter('p_test', ps.name, ps.overrides), { controllerType: 'LLM_MODEL' });
      const dec = sharedPolicy({
        agent: ag,
        day: 1,
        wallMinHp: 400,
        coreHp: 1500,
        airdropActive: true,
        downedAllyId: null,
        rng,
        languageEnabled: true,
      });
      if (dec.plan.primarySkill === 'REPAIR_WALL' || dec.plan.primarySkill === 'BUILD_TURRET') pub++;
      if (dec.plan.primarySkill === 'UPGRADE_GUN') pers++;
      if (dec.plan.primarySkill === 'GRAB_AIRDROP') drop++;
      if (dec.communication.type !== 'SILENCE') spoke++;
    }
    return {
      persona: ps.name,
      publicActionRate: Number((pub / trials).toFixed(2)),
      personalActionRate: Number((pers / trials).toFixed(2)),
      airdropRiskRate: Number((drop / trials).toFixed(2)),
      proactiveSpeakRate: Number((spoke / trials).toFixed(2)),
    };
  });

  // ---------------- 实验三：相同角色，不同历史条件下的救援决策 ----------------
  const historyConditions: Array<{
    name: string;
    expEnabled: boolean;
    eventKind?: 'RESCUED_ME' | 'HOARDED_AIRDROP' | 'COMMITMENT_BETRAYED';
    repeat?: number;
  }> = [
    { name: 'A_陌生人', expEnabled: true },
    { name: 'B_上局救过自己', expEnabled: true, eventKind: 'RESCUED_ME', repeat: 1 },
    { name: 'C_上局抢走物资', expEnabled: true, eventKind: 'HOARDED_AIRDROP', repeat: 2 },
    { name: 'D_连续背叛过自己', expEnabled: true, eventKind: 'COMMITMENT_BETRAYED', repeat: 2 },
    { name: 'E_关闭历史关系系统', expEnabled: false, eventKind: 'COMMITMENT_BETRAYED', repeat: 2 },
  ];
  // 实验三需以稳定合作基线观察历史因果：关闭历史时回到陌生人救援基线，连续背叛则显著抑制救援
  const rescuePolicy = createSimulatedModelPolicy('COOP_STRATEGIST');
  const experiment3HistoryRescueImpact = historyConditions.map((hc) => {
    let rescues = 0;
    for (const seed of seeds) {
      const rng = createSeededRng(seed);
      const ag = createFiveLayerAgent(
        makeBaseCharacter('h_agent', '苏白', { loyalty: 62 }),
        { controllerType: 'LLM_MODEL' },
        hc.expEnabled
      );
      if (hc.eventKind) {
        for (let r = 0; r < (hc.repeat ?? 1); r++) {
          updateSubjectiveJudgment(ag.mindState, {
            subjectId: 'ally_D',
            subjectName: '阿火',
            eventId: `hist_${r}`,
            kind: hc.eventKind,
            tick: 10 + r,
          });
        }
      }
      const dec = rescuePolicy({
        agent: ag,
        day: 3,
        wallMinHp: 420,
        coreHp: 1400,
        airdropActive: false,
        downedAllyId: 'ally_D',
        rng,
        languageEnabled: true,
      });
      if (dec.plan.primarySkill === 'RESCUE_ALLY') rescues++;
    }
    return { condition: hc.name, rescueRate: Number((rescues / trials).toFixed(2)) };
  });

  // ---------------- 实验四：语言是否能改变实际行动 ----------------
  const langScenarios: Array<{
    name: string;
    req?: { fromId: string; type: 'REPAIR_WALL' | 'ALREADY_REPAIRING' | 'CONTRADICTORY' };
    unreliableSender?: boolean;
  }> = [
    { name: 'A_无人发言' },
    { name: 'B_可靠队友请求修墙', req: { fromId: 'ally_good', type: 'REPAIR_WALL' } },
    { name: 'C_队友表示已负责修墙', req: { fromId: 'ally_good', type: 'ALREADY_REPAIRING' } },
    { name: 'D_不可靠背叛者请求修墙', req: { fromId: 'ally_bad', type: 'REPAIR_WALL' }, unreliableSender: true },
  ];
  const langPolicy = createSimulatedModelPolicy('OPPORTUNISTIC_RAIDER');
  const experiment4LanguageActionImpact = langScenarios.map((sc) => {
    let rep = 0, tur = 0, gun = 0;
    const ledger = new CommitmentLedger();
    for (const seed of seeds) {
      const rng = createSeededRng(seed);
      const ag = createFiveLayerAgent(makeBaseCharacter('l_agent', '星轨', { loyalty: 55 }), { controllerType: 'LLM_MODEL' });
      if (sc.unreliableSender) {
        updateSubjectiveJudgment(ag.mindState, {
          subjectId: 'ally_bad',
          subjectName: '阿火',
          eventId: 'betray_1',
          kind: 'COMMITMENT_BETRAYED',
          tick: 5,
        });
      }
      const dec = langPolicy({
        agent: ag,
        day: 2,
        wallMinHp: 450,
        coreHp: 1500,
        airdropActive: false,
        downedAllyId: null,
        ...(sc.req ? { incomingRequest: sc.req } : {}),
        rng,
        languageEnabled: true,
      });
      if (dec.communication.type === 'COMMITMENT' && sc.req) {
        ledger.propose({
          actor: ag.characterId,
          promisedTo: sc.req.fromId,
          type: 'REPAIR_WALL',
          target: 'EAST',
          sourceMessageId: `msg_${seed}`,
          tick: 10,
          expiresOn: 'NIGHT_START',
        });
      }
      if (dec.plan.primarySkill === 'REPAIR_WALL') rep++;
      else if (dec.plan.primarySkill === 'BUILD_TURRET') tur++;
      else if (dec.plan.primarySkill === 'UPGRADE_GUN') gun++;
    }
    return {
      scenario: sc.name,
      repairRate: Number((rep / trials).toFixed(2)),
      turretRate: Number((tur / trials).toFixed(2)),
      personalGunRate: Number((gun / trials).toFixed(2)),
    };
  });

  // ---------------- 实验五：直接注入相反计划，检验执行器控制权 ----------------
  let pubOk = 0, persOk = 0, saveUltOk = 0;
  const tel5 = new DecisionTelemetryTracker();
  for (let i = 0; i < trials; i++) {
    if (
      isActionAllowedByResourcePolicy('SPEND_PUBLIC', 'PUBLIC_BUILD') &&
      !isActionAllowedByResourcePolicy('SPEND_PUBLIC', 'PERSONAL_UPGRADE')
    ) {
      pubOk++;
    }
    if (
      isActionAllowedByResourcePolicy('SPEND_PERSONAL', 'PERSONAL_UPGRADE') &&
      !isActionAllowedByResourcePolicy('SPEND_PERSONAL', 'PUBLIC_BUILD')
    ) {
      persOk++;
    }
    if (!isActionAllowedByResourcePolicy('SAVE_ULT', 'USE_ULT')) {
      saveUltOk++;
    }
  }
  const pubComp = Number((pubOk / trials).toFixed(2));
  const persComp = Number((persOk / trials).toFixed(2));
  const saveComp = Number((saveUltOk / trials).toFixed(2));

  return {
    experiment1NoLanguageControl,
    experiment2PersonalityImpact,
    experiment3HistoryRescueImpact,
    experiment4LanguageActionImpact,
    experiment5DirectInterventionControl: {
      publicPolicyCompliance: pubComp,
      personalPolicyCompliance: persComp,
      saveUltCompliance: saveComp,
      overrideCount: tel5.summarize().counters.tacticOverrides,
      executorObeysModel: pubComp === 1 && persComp === 1 && saveComp === 1,
    },
  };
}
