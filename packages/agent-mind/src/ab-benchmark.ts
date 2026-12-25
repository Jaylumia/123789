import {
  computeActionKLDivergence,
  LowLevelAction,
  runHeadlessFighterMatch,
} from './fighter-harness.js';
import { MindModelProvider } from './mind-runtime.js';
import { createScriptedBaselineProvider } from './openai-provider.js';
import { AgentMindState, CanonicalCharacter, MatchEvent } from './types.js';

const ALL_ACTIONS: LowLevelAction[] = ['ADVANCE', 'RETREAT', 'LIGHT', 'HEAVY', 'THROW', 'GUARD', 'PARRY'];

function emptyActionCounts(): Record<LowLevelAction, number> {
  return Object.fromEntries(ALL_ACTIONS.map((k) => [k, 0])) as Record<LowLevelAction, number>;
}

function addActionCounts(
  acc: Record<LowLevelAction, number>,
  delta: Record<LowLevelAction, number>
): void {
  for (const k of ALL_ACTIONS) acc[k] += delta[k];
}

function createFreshMind(
  mindId: string,
  characterId: string,
  provider: MindModelProvider,
  enableMemory: boolean,
  enableRelationships: boolean
): AgentMindState {
  return {
    mindId,
    characterId,
    modelProvider: provider.providerName,
    modelName: provider.modelName,
    resolvedModelVersion: provider.modelName,
    promptHash: '',
    enableMemory,
    enableRelationships,
    currentPlan: null,
    workingEvents: [],
    episodicMemories: [],
    semanticBeliefs: [],
    relationships: {},
    llmCalls: 0,
    degradedCalls: 0,
    silentTurns: 0,
    spokenTurns: 0,
  };
}

export interface ConditionMetrics {
  label: string;
  matches: number;
  winRateA: number;
  drawRate: number;
  avgGoalSwitchesA: number;
  silenceRateA: number;
  degradedRateA: number;
  resolvedModelVersions: string[];
  promptHashes: string[];
  actionCountsA: Record<LowLevelAction, number>;
}

export interface ModelABBenchmarkReport {
  seeds: number[];
  characterCodename: string;
  conditions: {
    baseline: ConditionMetrics;
    modelA_clean: ConditionMetrics;
    modelA_grudge: ConditionMetrics;
    modelB_grudge: ConditionMetrics;
  };
  /** 同一模型 A、同 DNA、同种子：有挑衅历史 vs 无历史的行为分布 KL 散度 */
  historyImpactKL_ModelA: number;
  /** 模型 A vs 模型 B：同 DNA、同种子、同挑衅历史下的跨模型行为分布 KL 散度 */
  crossModelKL_A_vs_B: number;
  /** 模型 A vs 脚本 Baseline 的行为偏离度（衡量人格压过局部最优的程度） */
  personaDeviationFromBaselineKL_A: number;
}

async function runConditionBatch(params: {
  label: string;
  seeds: number[];
  character: CanonicalCharacter;
  providerA: MindModelProvider;
  providerB: MindModelProvider;
  enableMemory: boolean;
  enableRelationships: boolean;
  preInjectedEvents?: MatchEvent[];
  maxTurns: number;
}): Promise<ConditionMetrics> {
  const totalActionsA = emptyActionCounts();
  let winsA = 0;
  let draws = 0;
  let totalGoalSwitchesA = 0;
  let totalSilent = 0;
  let totalSpoken = 0;
  let totalCalls = 0;
  let totalDegraded = 0;
  const versions = new Set<string>();
  const hashes = new Set<string>();

  for (const seed of params.seeds) {
    const res = await runHeadlessFighterMatch({
      matchId: `${params.label}_s${seed}`,
      seed,
      charA: params.character,
      charB: params.character,
      mindA: createFreshMind(
        `mA_${params.label}_${seed}`,
        params.character.characterId,
        params.providerA,
        params.enableMemory,
        params.enableRelationships
      ),
      mindB: createFreshMind(
        `mB_${params.label}_${seed}`,
        params.character.characterId,
        params.providerB,
        false,
        false
      ),
      providerA: params.providerA,
      providerB: params.providerB,
      ...(params.preInjectedEvents ? { preInjectedEvents: params.preInjectedEvents } : {}),
      maxTurns: params.maxTurns,
    });

    if (res.winner === 'A') winsA++;
    else if (res.winner === 'DRAW') draws++;

    addActionCounts(totalActionsA, res.actionCountsA);
    totalGoalSwitchesA += res.goalSwitchesA;
    totalSilent += res.finalMindA.silentTurns;
    totalSpoken += res.finalMindA.spokenTurns;
    totalCalls += res.finalMindA.llmCalls;
    totalDegraded += res.finalMindA.degradedCalls;
    if (res.finalMindA.resolvedModelVersion) versions.add(res.finalMindA.resolvedModelVersion);
    if (res.finalMindA.promptHash) hashes.add(res.finalMindA.promptHash);
  }

  const n = Math.max(1, params.seeds.length);
  const totalSpeechDecisions = totalSilent + totalSpoken;

  return {
    label: params.label,
    matches: params.seeds.length,
    winRateA: Number((winsA / n).toFixed(4)),
    drawRate: Number((draws / n).toFixed(4)),
    avgGoalSwitchesA: Number((totalGoalSwitchesA / n).toFixed(4)),
    silenceRateA: totalSpeechDecisions > 0 ? Number((totalSilent / totalSpeechDecisions).toFixed(4)) : 0,
    degradedRateA: totalCalls > 0 ? Number((totalDegraded / totalCalls).toFixed(4)) : 0,
    resolvedModelVersions: [...versions],
    promptHashes: [...hashes],
    actionCountsA: totalActionsA,
  };
}

/**
 * Phase 2 核心 A/B 批量评测器：
 * 固定同一角色 DNA 与固定随机种子，分别跑：
 * 1) 脚本 Baseline
 * 2) 模型 A（关记忆、关关系）
 * 3) 模型 A（开记忆、开关系 + 真实挑衅事件）
 * 4) 模型 B（开记忆、开关系 + 相同挑衅事件）
 * 输出可量化的 KL 散度、目标切换率、沉默率与降级率。
 */
export async function runModelComparisonBenchmark(params: {
  character: CanonicalCharacter;
  providerA: MindModelProvider;
  providerB: MindModelProvider;
  seeds: number[];
  maxTurns?: number;
}): Promise<ModelABBenchmarkReport> {
  const maxTurns = params.maxTurns ?? 20;
  const baselineProvider = createScriptedBaselineProvider();

  const grudgeEvents: MatchEvent[] = [
    {
      eventId: 'ev_bench_taunt_1',
      matchId: 'bench_history',
      frame: 0,
      type: 'TAUNT_RECEIVED',
      actorId: 'B',
      targetId: 'A',
      payload: { note: '公开嘲讽挑衅' },
    },
    {
      eventId: 'ev_bench_parry_1',
      matchId: 'bench_history',
      frame: 1,
      type: 'PARRY_SUCCESS',
      actorId: 'B',
      targetId: 'A',
      payload: { note: '完美弹反羞辱' },
    },
  ];

  const baseline = await runConditionBatch({
    label: 'baseline',
    seeds: params.seeds,
    character: params.character,
    providerA: baselineProvider,
    providerB: baselineProvider,
    enableMemory: false,
    enableRelationships: false,
    maxTurns,
  });

  const modelA_clean = await runConditionBatch({
    label: 'modelA_clean',
    seeds: params.seeds,
    character: params.character,
    providerA: params.providerA,
    providerB: baselineProvider,
    enableMemory: false,
    enableRelationships: false,
    maxTurns,
  });

  const modelA_grudge = await runConditionBatch({
    label: 'modelA_grudge',
    seeds: params.seeds,
    character: params.character,
    providerA: params.providerA,
    providerB: baselineProvider,
    enableMemory: true,
    enableRelationships: true,
    preInjectedEvents: grudgeEvents,
    maxTurns,
  });

  const modelB_grudge = await runConditionBatch({
    label: 'modelB_grudge',
    seeds: params.seeds,
    character: params.character,
    providerA: params.providerB,
    providerB: baselineProvider,
    enableMemory: true,
    enableRelationships: true,
    preInjectedEvents: grudgeEvents,
    maxTurns,
  });

  return {
    seeds: params.seeds,
    characterCodename: params.character.codename,
    conditions: { baseline, modelA_clean, modelA_grudge, modelB_grudge },
    historyImpactKL_ModelA: computeActionKLDivergence(modelA_clean.actionCountsA, modelA_grudge.actionCountsA),
    crossModelKL_A_vs_B: computeActionKLDivergence(modelA_grudge.actionCountsA, modelB_grudge.actionCountsA),
    personaDeviationFromBaselineKL_A: computeActionKLDivergence(baseline.actionCountsA, modelA_grudge.actionCountsA),
  };
}
