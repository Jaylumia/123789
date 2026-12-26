import { MatchEvent } from './types.js';

export interface DirectorHighlight {
  highlightId: string;
  sourceEventId: string;
  matchId: string;
  frame: number;
  hypeScore: number; // 0..100
  focusEntityId: string;
  headline: string;
  cameraCue: 'CLOSEUP_CLASH' | 'PAN_BETRAYAL' | 'WIDE_CHAOS' | 'FOLLOW_LEADER';
}

/**
 * Phase 19: 自动导播与高光解说引擎
 * 监听唯一主干 MatchEvent 流，自动评定戏剧张力 (hypeScore) 并给出推荐跟拍镜头与解说词
 */
export function evaluateDirectorHighlight(ev: MatchEvent): DirectorHighlight | null {
  const actor = ev.actorId;
  const target = ev.targetId || '全场';
  const note = ev.payload.note || ev.payload.move || '';

  if (ev.type === 'PROMISE_BROKEN') {
    return {
      highlightId: `hl_${ev.eventId}`,
      sourceEventId: ev.eventId,
      matchId: ev.matchId,
      frame: ev.frame,
      hypeScore: 96,
      focusEntityId: actor,
      headline: `🔥 史诗背刺！${actor} 当众撕毁对 ${target} 的盟约（${note}），全场信誉瞬间崩盘！`,
      cameraCue: 'PAN_BETRAYAL',
    };
  }

  if (ev.type === 'ALLY_BETRAYED') {
    return {
      highlightId: `hl_${ev.eventId}`,
      sourceEventId: ev.eventId,
      matchId: ev.matchId,
      frame: ev.frame,
      hypeScore: 90,
      focusEntityId: actor,
      headline: `💀 塑料队友实锤！${actor} 反手把 ${target} 卖了（${note || '关键背刺'}）！`,
      cameraCue: 'PAN_BETRAYAL',
    };
  }

  if (ev.type === 'PARRY_SUCCESS') {
    return {
      highlightId: `hl_${ev.eventId}`,
      sourceEventId: ev.eventId,
      matchId: ev.matchId,
      frame: ev.frame,
      hypeScore: 84,
      focusEntityId: actor,
      headline: `⚡ 极限弹反！${actor} 精准读穿了 ${target} 的进攻，镜头立刻切给反打！`,
      cameraCue: 'CLOSEUP_CLASH',
    };
  }

  if (ev.type === 'ATTACK_HIT' && (ev.payload.damage ?? 0) >= 130) {
    return {
      highlightId: `hl_${ev.eventId}`,
      sourceEventId: ev.eventId,
      matchId: ev.matchId,
      frame: ev.frame,
      hypeScore: 80,
      focusEntityId: actor,
      headline: `💥 重击爆发！${actor} 以 ${note || '重招'} 轰出 ${ev.payload.damage} 点高额伤害重创 ${target}！`,
      cameraCue: 'CLOSEUP_CLASH',
    };
  }

  if (ev.type === 'ALLY_ASSISTED') {
    return {
      highlightId: `hl_${ev.eventId}`,
      sourceEventId: ev.eventId,
      matchId: ev.matchId,
      frame: ev.frame,
      hypeScore: 76,
      focusEntityId: actor,
      headline: `🤝 绝境驰援！${actor} 关键时刻救下 ${target}（${note || '援护'}），羁绊拉满！`,
      cameraCue: 'FOLLOW_LEADER',
    };
  }

  if (ev.type === 'TAUNT_RECEIVED') {
    return {
      highlightId: `hl_${ev.eventId}`,
      sourceEventId: ev.eventId,
      matchId: ev.matchId,
      frame: ev.frame,
      hypeScore: 72,
      focusEntityId: target,
      headline: `🌶 火药味拉满！${actor} 贴脸挑衅 ${target}，看对面会不会直接红温！`,
      cameraCue: 'WIDE_CHAOS',
    };
  }

  return null;
}

export function buildMatchHighlightsReel(events: MatchEvent[], topK = 8): DirectorHighlight[] {
  const all = events
    .map((ev) => evaluateDirectorHighlight(ev))
    .filter((x): x is DirectorHighlight => Boolean(x));
  return all.sort((a, b) => b.hypeScore - a.hypeScore).slice(0, topK);
}
