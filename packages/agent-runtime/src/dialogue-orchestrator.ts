import {
  AgentPresentationMeta,
  DialogueBus,
  DialogueEvent,
  DialogueStage,
  DialogueTopicTag,
} from '@agent-arena/engine-core';
import { VoicePRNG, VoiceProfile } from '@agent-arena/shared-dna';
import {
  AgentPresetId,
  createExpressionAdapter,
  ExpressionAgentAdapter,
  OpenAICompatConfig,
} from './agent-registry.js';
import {
  BattleExpressionEvent,
  CombinatorExpressionEngine,
  CoreEmotionBand,
} from './expression-engine.js';

export interface FighterDialogueParticipant {
  slot: 'P1' | 'P2';
  characterId: string;
  name: string;
  voice: VoiceProfile;
  traitName?: string;
  preset: AgentPresetId;
}

export interface InMatchTriggerInput {
  frame: number;
  actorSlot: 'P1' | 'P2';
  event: BattleExpressionEvent;
  actorEmotion: CoreEmotionBand;
  opponentEmotion: CoreEmotionBand;
  actorHpPct: number;
  opponentHpPct: number;
  rng: VoicePRNG;
}

/**
 * 三段式双 AI 对话编排器：
 * 1. pre_match（赛前 2 轮共 4 句有来有回放狠话）
 * 2. in_match（局内 thought / bark + 最多 3 轮公屏接梗互怼）
 * 3. post_match（赛后 1 轮赢家补刀 + 败者甩锅）
 */
export class MatchDialogueOrchestrator {
  public readonly bus: DialogueBus;
  private readonly combinator = new CombinatorExpressionEngine();
  private readonly adapters: Record<'P1' | 'P2', ExpressionAgentAdapter>;
  private readonly participants: Record<'P1' | 'P2', FighterDialogueParticipant>;

  constructor(
    p1: FighterDialogueParticipant,
    p2: FighterDialogueParticipant,
    llmConfig?: OpenAICompatConfig
  ) {
    this.bus = new DialogueBus({ maxTurnsPerThread: 3, visibleWindowSize: 6 });
    this.participants = { P1: p1, P2: p2 };
    this.adapters = {
      P1: createExpressionAdapter(p1.preset, this.combinator, llmConfig),
      P2: createExpressionAdapter(p2.preset, this.combinator, llmConfig),
    };
  }

  public getPresentations(): Record<'P1' | 'P2', AgentPresentationMeta> {
    return {
      P1: this.adapters.P1.presentation,
      P2: this.adapters.P2.presentation,
    };
  }

  private opponentOf(slot: 'P1' | 'P2'): 'P1' | 'P2' {
    return slot === 'P1' ? 'P2' : 'P1';
  }

  /**
   * 阶段 1：赛前对峙（默认 2 轮共 4 句：P1 开呛 -> P2 回怼 -> P1 补刀 -> P2 反呛）
   */
  public async runPreMatchBanter(rng: VoicePRNG): Promise<DialogueEvent[]> {
    const emitted: DialogueEvent[] = [];
    const sequence: Array<{ slot: 'P1' | 'P2'; channel: 'taunt' | 'reply' }> = [
      { slot: 'P1', channel: 'taunt' },
      { slot: 'P2', channel: 'reply' },
      { slot: 'P1', channel: 'reply' },
      { slot: 'P2', channel: 'reply' },
    ];

    let activeThreadId: string | undefined;
    let lastEventId: string | undefined;
    let lastTopic: DialogueTopicTag | undefined;

    for (const step of sequence) {
      const actor = this.participants[step.slot];
      const opp = this.participants[this.opponentOf(step.slot)];
      const adapter = this.adapters[step.slot];

      const res = await adapter.produceExpression({
        characterId: actor.characterId,
        slot: step.slot,
        visibleHistory: this.bus.getVisibleWindow(step.slot),
        rng,
        context: {
          event: step.channel === 'taunt' ? 'OPENING' : 'OPPONENT_TAUNT_REPLY',
          stage: 'pre_match',
          channel: step.channel,
          emotion: 'NORMAL',
          voice: actor.voice,
          selfName: actor.name,
          opponentName: opp.name,
          selfHpPct: 100,
          opponentHpPct: 100,
          traitName: actor.traitName,
          threadId: activeThreadId,
          replyToEventId: lastEventId,
          opponentTopicTag: lastTopic,
        },
      });

      const published = this.bus.publish({
        frame: 0,
        actor_slot: step.slot,
        character_id: actor.characterId,
        character_name: actor.name,
        agent_badge: adapter.presentation.display_badge,
        source: res.source,
        verbosity: actor.voice.verbosity,
        skeleton_id: res.skeletonId,
        payload: res.payload,
      });

      if (published.accepted && published.event) {
        emitted.push(published.event);
        activeThreadId = published.event.thread_id;
        lastEventId = published.event.event_id;
        lastTopic = published.event.topic_tag;
      }
    }

    return emitted;
  }

  /**
   * 阶段 2：局内事件触发发言（自动决定 thought / taunt / bark，并触发对手接梗回怼）
   */
  public async handleInMatchEvent(input: InMatchTriggerInput): Promise<DialogueEvent[]> {
    const emitted: DialogueEvent[] = [];
    const actor = this.participants[input.actorSlot];
    const oppSlot = this.opponentOf(input.actorSlot);
    const opp = this.participants[oppSlot];
    const adapter = this.adapters[input.actorSlot];

    // 先检查是否有对手未闭环的公屏挑衅线程需要接梗
    const pendingThread = this.bus.findPendingThreadFor(input.actorSlot, input.frame, 4, 'in_match');
    const lastThreadEvent = pendingThread?.events[pendingThread.events.length - 1];

    let chosenChannel: 'thought' | 'taunt' | 'reply' | 'bark';
    if (pendingThread && lastThreadEvent) {
      chosenChannel = 'reply';
    } else if (input.event === 'BIG_HIT_TAKEN' && input.rng.next() < 0.45) {
      chosenChannel = 'bark';
    } else if (input.rng.next() < actor.voice.taunt_affinity) {
      chosenChannel = 'taunt';
    } else {
      chosenChannel = 'thought';
    }

    const res = await adapter.produceExpression({
      characterId: actor.characterId,
      slot: input.actorSlot,
      visibleHistory: this.bus.getVisibleWindow(input.actorSlot),
      rng: input.rng,
      context: {
        event: chosenChannel === 'reply' ? 'OPPONENT_TAUNT_REPLY' : input.event,
        stage: 'in_match',
        channel: chosenChannel,
        emotion: input.actorEmotion,
        voice: actor.voice,
        selfName: actor.name,
        opponentName: opp.name,
        selfHpPct: input.actorHpPct,
        opponentHpPct: input.opponentHpPct,
        traitName: actor.traitName,
        threadId: pendingThread?.thread_id,
        replyToEventId: lastThreadEvent?.event_id,
        opponentTopicTag: lastThreadEvent?.topic_tag,
      },
    });

    const pub = this.bus.publish({
      frame: input.frame,
      actor_slot: input.actorSlot,
      character_id: actor.characterId,
      character_name: actor.name,
      agent_badge: adapter.presentation.display_badge,
      source: res.source,
      verbosity: actor.voice.verbosity,
      skeleton_id: res.skeletonId,
      payload: res.payload,
    });

    if (pub.accepted && pub.event) {
      emitted.push(pub.event);

      // 若本次发出公屏 taunt 且对手处于可接话状态，触发对手在下一帧顺势回怼（形成多轮交锋）
      if (pub.event.channel === 'taunt' && pub.thread && !pub.thread.closed) {
        const oppAdapter = this.adapters[oppSlot];
        const replyRes = await oppAdapter.produceExpression({
          characterId: opp.characterId,
          slot: oppSlot,
          visibleHistory: this.bus.getVisibleWindow(oppSlot),
          rng: input.rng,
          context: {
            event: 'OPPONENT_TAUNT_REPLY',
            stage: 'in_match',
            channel: 'reply',
            emotion: input.opponentEmotion,
            voice: opp.voice,
            selfName: opp.name,
            opponentName: actor.name,
            selfHpPct: input.opponentHpPct,
            opponentHpPct: input.actorHpPct,
            traitName: opp.traitName,
            threadId: pub.event.thread_id,
            replyToEventId: pub.event.event_id,
            opponentTopicTag: pub.event.topic_tag,
          },
        });

        const oppPub = this.bus.publish({
          frame: input.frame + 1,
          actor_slot: oppSlot,
          character_id: opp.characterId,
          character_name: opp.name,
          agent_badge: oppAdapter.presentation.display_badge,
          source: replyRes.source,
          verbosity: opp.voice.verbosity,
          skeleton_id: replyRes.skeletonId,
          payload: replyRes.payload,
        });

        if (oppPub.accepted && oppPub.event) {
          emitted.push(oppPub.event);
        }
      }
    }

    return emitted;
  }

  /**
   * 阶段 3：赛后结算互喷（胜者补刀 -> 败者甩锅/致意）
   */
  public async runPostMatchBanter(
    finalFrame: number,
    winnerSlot: 'P1' | 'P2' | 'DRAW',
    rng: VoicePRNG
  ): Promise<DialogueEvent[]> {
    const emitted: DialogueEvent[] = [];
    const firstSlot: 'P1' | 'P2' = winnerSlot === 'P2' ? 'P2' : 'P1';
    const secondSlot = this.opponentOf(firstSlot);
    const order: Array<{ slot: 'P1' | 'P2'; channel: 'taunt' | 'reply'; isWinner: boolean }> = [
      { slot: firstSlot, channel: 'taunt', isWinner: winnerSlot !== 'DRAW' },
      { slot: secondSlot, channel: 'reply', isWinner: false },
    ];

    let threadId: string | undefined;
    let lastEventId: string | undefined;
    let lastTopic: DialogueTopicTag | undefined;

    for (const step of order) {
      const actor = this.participants[step.slot];
      const opp = this.participants[this.opponentOf(step.slot)];
      const adapter = this.adapters[step.slot];
      const stage: DialogueStage = 'post_match';

      const res = await adapter.produceExpression({
        characterId: actor.characterId,
        slot: step.slot,
        visibleHistory: this.bus.getVisibleWindow(step.slot),
        rng,
        context: {
          event: 'FINISH_KO',
          stage,
          channel: step.channel,
          emotion: step.isWinner ? 'CONFIDENT' : 'TILTED',
          voice: actor.voice,
          selfName: actor.name,
          opponentName: opp.name,
          selfHpPct: step.isWinner ? 35 : 0,
          opponentHpPct: step.isWinner ? 0 : 35,
          traitName: actor.traitName,
          threadId,
          replyToEventId: lastEventId,
          opponentTopicTag: lastTopic,
          isWinner: step.isWinner,
        },
      });

      const pub = this.bus.publish({
        frame: finalFrame,
        actor_slot: step.slot,
        character_id: actor.characterId,
        character_name: actor.name,
        agent_badge: adapter.presentation.display_badge,
        source: res.source,
        verbosity: actor.voice.verbosity,
        skeleton_id: res.skeletonId,
        payload: res.payload,
      });

      if (pub.accepted && pub.event) {
        emitted.push(pub.event);
        threadId = pub.event.thread_id;
        lastEventId = pub.event.event_id;
        lastTopic = pub.event.topic_tag;
      }
    }

    return emitted;
  }
}
