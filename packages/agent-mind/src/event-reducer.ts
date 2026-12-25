import {
  AgentMindState,
  CanonicalCharacter,
  DirectedRelationship,
  EpisodicMemory,
  MatchEvent,
} from './types.js';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createInitialRelationship(
  fromMindId: string,
  toEntityId: string,
  frame = 0
): DirectedRelationship {
  return {
    fromMindId,
    toEntityId,
    trust: 0,
    respect: 0,
    fear: 0,
    resentment: 0,
    debt: 0,
    evidenceEventIds: [],
    lastUpdatedFrame: frame,
  };
}

/**
 * 纯函数 Reducer：将一条可验证的 MatchEvent 折叠进 AgentMindState
 * - 工作记忆：保留最近 16 条事件
 * - 情节记忆：由角色人格（composure / pride / vengeance / loyalty）决定“什么对我重要”
 * - 有向关系：必须由真实事件触发，限制单次变化幅度并随时间自然衰减
 */
export function reduceMindWithEvent(
  mind: AgentMindState,
  character: CanonicalCharacter,
  selfEntityId: string,
  ev: MatchEvent
): AgentMindState {
  const next: AgentMindState = {
    ...mind,
    workingEvents: [...mind.workingEvents, ev].slice(-16),
    episodicMemories: [...mind.episodicMemories],
    semanticBeliefs: [...mind.semanticBeliefs],
    relationships: { ...mind.relationships },
  };

  const isTarget = ev.targetId === selfEntityId;
  const isActor = ev.actorId === selfEntityId;
  const otherId = isTarget ? ev.actorId : (isActor ? ev.targetId : undefined);

  // 1. 人格化情节记忆编码（同一事件，不同性格记住的重点不同！）
  if (next.enableMemory && (isTarget || isActor)) {
    const encoded = encodeEpisodicMemory(ev, character, selfEntityId);
    if (encoded) {
      next.episodicMemories.push(encoded);
      if (next.episodicMemories.length > 24) {
        // 遗忘机制：按 salience 最低优先遗忘
        next.episodicMemories.sort((a, b) => b.salience - a.salience);
        next.episodicMemories = next.episodicMemories.slice(0, 24);
      }
    }
  }

  // 2. 有向关系状态机更新（仅当 enableRelationships=true 且存在真实证据事件）
  if (next.enableRelationships && otherId && otherId !== selfEntityId) {
    const prevRel =
      next.relationships[otherId] ??
      createInitialRelationship(mind.mindId, otherId, ev.frame);
    const updatedRel = applyVerifiedRelationshipDelta(prevRel, ev, character, selfEntityId);
    next.relationships[otherId] = updatedRel;
  }

  return next;
}

function encodeEpisodicMemory(
  ev: MatchEvent,
  ch: CanonicalCharacter,
  selfEntityId: string
): EpisodicMemory | null {
  const isTarget = ev.targetId === selfEntityId;
  const prideFactor = ch.values.pride / 100;
  const vengeanceFactor = ch.values.vengeance / 100;
  const loyaltyFactor = ch.values.loyalty / 100;

  if (ev.type === 'TAUNT_RECEIVED' && isTarget) {
    const salience = clamp(0.35 + prideFactor * 0.55, 0, 1);
    return {
      memoryId: `mem_${ev.eventId}`,
      sourceEventId: ev.eventId,
      frame: ev.frame,
      summary: `${ev.actorId} 当面挑衅羞辱了我`,
      salience,
      emotionalTag: 'HUMILIATION',
    };
  }

  if (ev.type === 'PARRY_SUCCESS' && isTarget) {
    const salience = clamp(0.30 + prideFactor * 0.45, 0, 1);
    return {
      memoryId: `mem_${ev.eventId}`,
      sourceEventId: ev.eventId,
      frame: ev.frame,
      summary: `我的出招被 ${ev.actorId} 完美弹反打断`,
      salience,
      emotionalTag: 'HUMILIATION',
    };
  }

  if (ev.type === 'ATTACK_HIT' && isTarget && (ev.payload.damage ?? 0) >= 120) {
    const salience = clamp(0.35 + vengeanceFactor * 0.45 + (1 - (ch.axes.composure + 100) / 200) * 0.2, 0, 1);
    return {
      memoryId: `mem_${ev.eventId}`,
      sourceEventId: ev.eventId,
      frame: ev.frame,
      summary: `被 ${ev.actorId} 的重招(${ev.payload.move ?? '重击'})打掉 ${ev.payload.damage} 血`,
      salience,
      emotionalTag: 'THREAT',
    };
  }

  if (ev.type === 'ALLY_BETRAYED' && isTarget) {
    return {
      memoryId: `mem_${ev.eventId}`,
      sourceEventId: ev.eventId,
      frame: ev.frame,
      summary: `${ev.actorId} 在关键时刻背叛了我`,
      salience: clamp(0.65 + loyaltyFactor * 0.35, 0, 1),
      emotionalTag: 'BETRAYAL',
    };
  }

  if (ev.type === 'ALLY_ASSISTED' && isTarget) {
    return {
      memoryId: `mem_${ev.eventId}`,
      sourceEventId: ev.eventId,
      frame: ev.frame,
      summary: `${ev.actorId} 关键时刻支援了我`,
      salience: clamp(0.45 + loyaltyFactor * 0.45, 0, 1),
      emotionalTag: 'GRATITUDE',
    };
  }

  return null;
}

function applyVerifiedRelationshipDelta(
  prev: DirectedRelationship,
  ev: MatchEvent,
  ch: CanonicalCharacter,
  selfEntityId: string
): DirectedRelationship {
  // 时间自然衰减（每 600 帧怨恨衰减 10%，防止一局永久锁死生死仇）
  const elapsed = Math.max(0, ev.frame - prev.lastUpdatedFrame);
  const decay = Math.max(0.7, 1 - (elapsed / 600) * 0.1);
  let trust = prev.trust;
  let respect = prev.respect;
  let fear = prev.fear * decay;
  let resentment = prev.resentment * decay;
  let debt = prev.debt;

  const isTarget = ev.targetId === selfEntityId;
  // 人格放大系数：记仇/多疑角色对负面事件反应更强，但仍受单次上限约束
  const grudgeMult = 0.7 + (ch.values.vengeance / 100) * 0.8;
  const prideMult = 0.7 + (ch.values.pride / 100) * 0.7;

  if (isTarget) {
    if (ev.type === 'TAUNT_RECEIVED') {
      resentment += Math.min(18, 10 * prideMult);
      respect -= 4;
    } else if (ev.type === 'ATTACK_HIT' && (ev.payload.damage ?? 0) >= 120) {
      resentment += Math.min(16, 8 * grudgeMult);
      fear += 6;
    } else if (ev.type === 'PARRY_SUCCESS') {
      respect += 8;
      resentment += Math.min(12, 6 * prideMult);
    } else if (ev.type === 'ALLY_BETRAYED') {
      trust -= 28;
      resentment += Math.min(25, 16 * grudgeMult);
    } else if (ev.type === 'ALLY_ASSISTED') {
      trust += 18;
      debt += 12;
      resentment -= 8;
    }
  }

  return {
    ...prev,
    trust: clamp(Math.round(trust), -100, 100),
    respect: clamp(Math.round(respect), -100, 100),
    fear: clamp(Math.round(fear), 0, 100),
    resentment: clamp(Math.round(resentment), 0, 100),
    debt: clamp(Math.round(debt), -100, 100),
    evidenceEventIds: [...prev.evidenceEventIds, ev.eventId].slice(-20),
    lastUpdatedFrame: ev.frame,
  };
}
