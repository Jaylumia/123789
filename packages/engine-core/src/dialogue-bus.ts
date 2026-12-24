import {
  DialogueEvent,
  DialogueEventSchema,
  DialogueStage,
  DialogueThrottledEvent,
  DialogueVisibility,
  ExpressionPayload,
  ExpressionPayloadSchema,
  ExpressionThrottler,
} from './expression.js';

export interface ConversationThread {
  thread_id: string;
  stage: DialogueStage;
  visibility: DialogueVisibility;
  started_frame: number;
  last_frame: number;
  turn_count: number;
  max_turns: number;
  closed: boolean;
  last_event_id: string;
  last_actor_slot: string;
  events: DialogueEvent[];
}

export interface PublishDialogueInput {
  frame: number;
  actor_slot: string;
  character_id: string;
  character_name: string;
  team_id?: string;
  agent_badge: string;
  source: 'local_combinator' | 'llm' | 'external';
  verbosity?: 'laconic' | 'balanced' | 'chatterbox';
  skeleton_id?: string | undefined;
  payload: ExpressionPayload;
}

export interface PublishDialogueResult {
  accepted: boolean;
  event?: DialogueEvent;
  throttled?: DialogueThrottledEvent;
  thread?: ConversationThread;
}

export interface DialogueBusOptions {
  maxTurnsPerThread?: number; // 默认 3 轮自动收口
  visibleWindowSize?: number; // 默认滑动保留 6 句
}

/**
 * 跨模式通用多轮对话总线（DialogueBus）
 * - 支持 public / team / private_thought 三种频道可见性（天然兼容格斗、合作、多人赛车）
 * - 维护多轮对话线程（单线程默认最多 3 轮：挑衅 -> 回怼 -> 补刀，满轮自动收口）
 * - 维护最近 4~6 句滑动历史，供己方 Agent 与对手 Agent 读取上下文
 */
export class DialogueBus {
  private readonly maxTurnsPerThread: number;
  private readonly visibleWindowSize: number;
  private readonly throttler = new ExpressionThrottler();
  private readonly allEvents: DialogueEvent[] = [];
  private readonly throttledEvents: DialogueThrottledEvent[] = [];
  private readonly threads = new Map<string, ConversationThread>();
  private eventSeq = 0;
  private threadSeq = 0;

  constructor(options: DialogueBusOptions = {}) {
    this.maxTurnsPerThread = options.maxTurnsPerThread ?? 3;
    this.visibleWindowSize = options.visibleWindowSize ?? 6;
  }

  public publish(input: PublishDialogueInput): PublishDialogueResult {
    const parsedPayload = ExpressionPayloadSchema.parse(input.payload);
    const { channel, visibility, stage } = parsedPayload;

    // 规则校验：thought 必须为 private_thought；taunt/reply 不能为 private_thought
    if (channel === 'thought' && visibility !== 'private_thought') {
      const throttled: DialogueThrottledEvent = {
        type: 'DIALOGUE_THROTTLED',
        frame: input.frame,
        actor_slot: input.actor_slot,
        channel,
        reason: 'INVALID_VISIBILITY',
      };
      this.throttledEvents.push(throttled);
      return { accepted: false, throttled };
    }
    if ((channel === 'taunt' || channel === 'reply') && visibility === 'private_thought') {
      const throttled: DialogueThrottledEvent = {
        type: 'DIALOGUE_THROTTLED',
        frame: input.frame,
        actor_slot: input.actor_slot,
        channel,
        reason: 'INVALID_VISIBILITY',
      };
      this.throttledEvents.push(throttled);
      return { accepted: false, throttled };
    }

    // 1. 检查线程上限（若绑定到已有线程）
    let activeThread: ConversationThread | undefined;
    let resolvedThreadId = parsedPayload.thread_id;

    if (channel === 'reply' && resolvedThreadId) {
      activeThread = this.threads.get(resolvedThreadId);
      if (activeThread && (activeThread.closed || activeThread.turn_count >= activeThread.max_turns)) {
        const throttled: DialogueThrottledEvent = {
          type: 'DIALOGUE_THROTTLED',
          frame: input.frame,
          actor_slot: input.actor_slot,
          channel,
          reason: 'THREAD_LIMIT_REACHED',
        };
        this.throttledEvents.push(throttled);
        return { accepted: false, throttled };
      }
    }

    // 2. 局内防刷屏冷却检查
    const throttleCheck = this.throttler.canEmit(
      input.actor_slot,
      channel,
      input.frame,
      stage,
      input.verbosity ?? 'balanced'
    );
    if (!throttleCheck.allowed) {
      const throttled: DialogueThrottledEvent = {
        type: 'DIALOGUE_THROTTLED',
        frame: input.frame,
        actor_slot: input.actor_slot,
        channel,
        reason: 'COOLDOWN_ACTIVE',
      };
      this.throttledEvents.push(throttled);
      return { accepted: false, throttled };
    }

    // 3. 创建或推进多轮线程
    const event_id = `dlg_${++this.eventSeq}`;
    if (channel === 'taunt' || (channel === 'reply' && !activeThread)) {
      resolvedThreadId = resolvedThreadId ?? `thr_${++this.threadSeq}`;
      activeThread = {
        thread_id: resolvedThreadId,
        stage,
        visibility,
        started_frame: input.frame,
        last_frame: input.frame,
        turn_count: 0,
        max_turns: stage === 'pre_match' ? 4 : this.maxTurnsPerThread,
        closed: false,
        last_event_id: event_id,
        last_actor_slot: input.actor_slot,
        events: [],
      };
      this.threads.set(resolvedThreadId, activeThread);
    }

    const event: DialogueEvent = DialogueEventSchema.parse({
      type: 'DIALOGUE_EMITTED',
      event_id,
      frame: input.frame,
      actor_slot: input.actor_slot,
      character_id: input.character_id,
      character_name: input.character_name,
      team_id: input.team_id,
      channel,
      visibility,
      stage,
      text: parsedPayload.text,
      tone: parsedPayload.tone,
      visual_cue: parsedPayload.visual_cue,
      topic_tag: parsedPayload.topic_tag,
      thread_id: resolvedThreadId,
      reply_to_event_id: parsedPayload.reply_to_event_id,
      agent_badge: input.agent_badge,
      source: input.source,
      skeleton_id: input.skeleton_id,
    });

    this.allEvents.push(event);
    this.throttler.markEmitted(input.actor_slot, channel, input.frame, stage);

    if (activeThread) {
      activeThread.events.push(event);
      activeThread.turn_count += 1;
      activeThread.last_frame = input.frame;
      activeThread.last_event_id = event.event_id;
      activeThread.last_actor_slot = event.actor_slot;
      if (activeThread.turn_count >= activeThread.max_turns) {
        activeThread.closed = true;
      }
    }

    return { accepted: true, event, ...(activeThread ? { thread: activeThread } : {}) };
  }

  /**
   * 获取对指定观察者可见的最近滑动窗口对话历史（默认 6 条）
   * - public：所有人可见
   * - team：仅同 team_id 可见（预留给双人合作与赛车组队）
   * - private_thought：仅发言者本人可见（前端上帝视角直接读 getAllEvents()）
   */
  public getVisibleWindow(viewerSlot: string, viewerTeamId?: string): DialogueEvent[] {
    const visible = this.allEvents.filter((evt) => {
      if (evt.visibility === 'public') return true;
      if (evt.visibility === 'private_thought') return evt.actor_slot === viewerSlot;
      if (evt.visibility === 'team') {
        return Boolean(viewerTeamId && evt.team_id && evt.team_id === viewerTeamId);
      }
      return false;
    });
    return visible.slice(-this.visibleWindowSize);
  }

  /**
   * 查找当前等待指定角色接梗回应的开放线程（对手刚发言且线程未满 3 轮）
   */
  public findPendingThreadFor(
    actorSlot: string,
    currentFrame: number,
    maxAgeFrames = 4,
    stage: DialogueStage = 'in_match'
  ): ConversationThread | undefined {
    let candidate: ConversationThread | undefined;
    for (const thread of this.threads.values()) {
      if (thread.closed || thread.stage !== stage) continue;
      if (thread.visibility !== 'public') continue;
      if (thread.last_actor_slot === actorSlot) continue;
      if (stage === 'in_match' && currentFrame - thread.last_frame > maxAgeFrames) continue;
      if (!candidate || thread.last_frame >= candidate.last_frame) {
        candidate = thread;
      }
    }
    return candidate;
  }

  public getAllEvents(): DialogueEvent[] {
    return [...this.allEvents];
  }

  public getThrottledEvents(): DialogueThrottledEvent[] {
    return [...this.throttledEvents];
  }

  public getThreads(): ConversationThread[] {
    return Array.from(this.threads.values());
  }

  /**
   * 统计本局台词多样性指标（写入回放汇总）
   */
  public getDiversityStats(): {
    total_utterances: number;
    banter_threads: number;
    multi_turn_threads: number;
    reply_count: number;
    unique_skeleton_ratio: number;
    throttled_count: number;
  } {
    const skeletons = this.allEvents.map((e) => e.skeleton_id).filter((s): s is string => Boolean(s));
    const uniqueSkeletons = new Set(skeletons).size;
    const threads = this.getThreads();
    return {
      total_utterances: this.allEvents.length,
      banter_threads: threads.length,
      multi_turn_threads: threads.filter((t) => t.turn_count >= 2).length,
      reply_count: this.allEvents.filter((e) => e.channel === 'reply').length,
      unique_skeleton_ratio:
        skeletons.length === 0 ? 1 : Number((uniqueSkeletons / skeletons.length).toFixed(4)),
      throttled_count: this.throttledEvents.length,
    };
  }
}
