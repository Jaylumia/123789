import { reduceMindWithEvent } from './event-reducer.js';
import { AdaptedGameCommand, GameAdapterId, getGameAdapter } from './game-adapters.js';
import { MindModelProvider, ObservationSummary, stepMindTacticalDecision } from './mind-runtime.js';
import { AgentMindState, CanonicalCharacter, MatchEvent } from './types.js';

export interface RegisteredMindEntry {
  character: CanonicalCharacter;
  mind: AgentMindState;
  selfEntityId: string;
}

/**
 * 后端权威 Mind 状态中心（Event Sourcing 主干）：
 * - 统一管理房间内所有 Agent 的 MindState 与 append-only MatchEvent 日志
 * - 同一份 MindState 可无缝切换驱动 fighter-2d / drift-kart-3d / wuxia-3d 三个 Adapter
 */
export class MindHubStore {
  private readonly entries = new Map<string, RegisteredMindEntry>();
  private readonly eventLog: MatchEvent[] = [];

  registerMind(params: {
    mindId: string;
    selfEntityId: string;
    character: CanonicalCharacter;
    modelProvider: string;
    modelName: string;
    enableMemory: boolean;
    enableRelationships: boolean;
  }): AgentMindState {
    const existing = this.entries.get(params.mindId);
    if (existing) {
      existing.selfEntityId = params.selfEntityId;
      existing.mind.enableMemory = params.enableMemory;
      existing.mind.enableRelationships = params.enableRelationships;
      return existing.mind;
    }

    const mind: AgentMindState = {
      mindId: params.mindId,
      characterId: params.character.characterId,
      modelProvider: params.modelProvider,
      modelName: params.modelName,
      resolvedModelVersion: params.modelName,
      promptHash: '',
      enableMemory: params.enableMemory,
      enableRelationships: params.enableRelationships,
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

    this.entries.set(params.mindId, {
      character: params.character,
      mind,
      selfEntityId: params.selfEntityId,
    });
    return mind;
  }

  /**
   * 写入一条可验证的世界事件，并自动广播折叠到所有已注册的 Mind 中
   */
  ingestEvent(ev: MatchEvent): void {
    this.eventLog.push(ev);
    if (this.eventLog.length > 2000) this.eventLog.shift();

    for (const entry of this.entries.values()) {
      entry.mind = reduceMindWithEvent(entry.mind, entry.character, entry.selfEntityId, ev);
    }
  }

  /**
   * 触发指定 Mind 的战术层决策，并通过目标 GameAdapter 翻译成合法游戏指令
   */
  async stepAndAdapt(params: {
    mindId: string;
    gameId: GameAdapterId;
    obs: ObservationSummary;
    provider: MindModelProvider;
    timeoutMs?: number;
  }): Promise<{
    command: AdaptedGameCommand;
    degraded: boolean;
    utterance?: string;
    mind: AgentMindState;
  }> {
    const entry = this.entries.get(params.mindId);
    if (!entry) {
      throw new Error(`Mind not registered: ${params.mindId}`);
    }

    const { nextMind, decision, degraded } = await stepMindTacticalDecision({
      mind: entry.mind,
      character: entry.character,
      obs: params.obs,
      provider: params.provider,
      ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
    });
    entry.mind = nextMind;

    const adapter = getGameAdapter(params.gameId);
    const plan = nextMind.currentPlan!;
    const command = adapter.translatePlan(plan);

    return {
      command,
      degraded,
      ...(decision?.speak && decision.utterance ? { utterance: decision.utterance } : {}),
      mind: nextMind,
    };
  }

  getMind(mindId: string): AgentMindState | undefined {
    return this.entries.get(mindId)?.mind;
  }

  listMinds(): AgentMindState[] {
    return [...this.entries.values()].map((e) => e.mind);
  }

  getEventLog(): MatchEvent[] {
    return [...this.eventLog];
  }
}
