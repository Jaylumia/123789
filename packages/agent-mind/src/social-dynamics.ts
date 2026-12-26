import { CanonicalCharacter, MatchEvent } from './types.js';

export interface WhisperMessage {
  whisperId: string;
  matchId: string;
  fromId: string;
  toId: string;
  text: string;
  frame: number;
  ts: number;
}

export interface VerifiablePromise {
  promiseId: string;
  matchId: string;
  fromId: string;
  toId: string;
  terms: string;
  status: 'ACTIVE' | 'KEPT' | 'BROKEN';
  createdFrame: number;
  resolvedFrame?: number;
  evidenceEventId?: string;
}

export interface VoiceProfile {
  pitch: number; // 0.7..1.35
  rate: number;  // 0.85..1.35
  styleTag: string;
}

/**
 * Phase 15: 角色声音基因映射（根据 MBTI 与四轴人格生成差异化语音参数）
 */
export function deriveVoiceProfile(ch: CanonicalCharacter): VoiceProfile {
  const isE = ch.mbti.startsWith('E');
  const hot = ch.axes.composure < -20 || ch.axes.aggression > 35;
  const calm = ch.axes.composure > 30;
  const pitch = hot ? 1.12 : (calm ? 0.88 : 1.0);
  const rate = isE ? 1.14 : (calm ? 0.94 : 1.02);
  const styleTag = hot ? '激昂急促' : (calm ? '低沉克制' : (isE ? '轻快开黑' : '冷静语调'));
  return { pitch, rate, styleTag };
}

/**
 * Phase 15: 双频道社交与可验证承诺状态机
 * - 支持私聊耳语（仅双方可见）
 * - 支持公开发誓/结盟承诺，一旦背刺自动生成 PROMISE_BROKEN 全场证据广播与信誉崩塌
 */
export class SocialDynamicsEngine {
  private readonly whispers: WhisperMessage[] = [];
  private readonly promises = new Map<string, VerifiablePromise>();
  private readonly reputation = new Map<string, number>(); // entityId -> 0..100 (default 70)

  sendWhisper(params: {
    matchId: string;
    fromId: string;
    toId: string;
    text: string;
    frame: number;
  }): WhisperMessage {
    const msg: WhisperMessage = {
      whisperId: `wh_${Date.now().toString(36)}_${this.whispers.length}`,
      matchId: params.matchId,
      fromId: params.fromId,
      toId: params.toId,
      text: params.text.trim().slice(0, 120),
      frame: params.frame,
      ts: Date.now(),
    };
    this.whispers.push(msg);
    return msg;
  }

  getWhispersFor(entityId: string): WhisperMessage[] {
    return this.whispers.filter((w) => w.fromId === entityId || w.toId === entityId);
  }

  makePromise(params: {
    matchId: string;
    fromId: string;
    toId: string;
    terms: string;
    frame: number;
  }): { promise: VerifiablePromise; event: MatchEvent } {
    const promiseId = `pr_${Date.now().toString(36)}_${this.promises.size}`;
    const promise: VerifiablePromise = {
      promiseId,
      matchId: params.matchId,
      fromId: params.fromId,
      toId: params.toId,
      terms: params.terms.trim().slice(0, 80),
      status: 'ACTIVE',
      createdFrame: params.frame,
    };
    this.promises.set(promiseId, promise);
    if (!this.reputation.has(params.fromId)) this.reputation.set(params.fromId, 70);

    const event: MatchEvent = {
      eventId: `ev_${promiseId}`,
      matchId: params.matchId,
      frame: params.frame,
      type: 'PROMISE_MADE',
      actorId: params.fromId,
      targetId: params.toId,
      payload: { note: promise.terms },
    };
    return { promise, event };
  }

  /**
   * 依据可验证世界事件自动核验是否存在“背刺破誓”
   */
  verifyEventAgainstPromises(ev: MatchEvent): {
    brokenPromises: VerifiablePromise[];
    broadcastEvents: MatchEvent[];
  } {
    const brokenPromises: VerifiablePromise[] = [];
    const broadcastEvents: MatchEvent[] = [];

    const isHostile =
      ev.type === 'ATTACK_HIT' ||
      ev.type === 'ALLY_BETRAYED' ||
      ev.type === 'THROW_BREAK';

    if (!isHostile || !ev.targetId) return { brokenPromises, broadcastEvents };

    for (const pr of this.promises.values()) {
      if (pr.status === 'ACTIVE' && pr.fromId === ev.actorId && pr.toId === ev.targetId) {
        pr.status = 'BROKEN';
        pr.resolvedFrame = ev.frame;
        pr.evidenceEventId = ev.eventId;
        const prevRep = this.reputation.get(pr.fromId) ?? 70;
        this.reputation.set(pr.fromId, Math.max(0, prevRep - 35));
        brokenPromises.push(pr);

        broadcastEvents.push({
          eventId: `ev_broken_${pr.promiseId}`,
          matchId: ev.matchId,
          frame: ev.frame,
          type: 'PROMISE_BROKEN',
          actorId: pr.fromId,
          targetId: pr.toId,
          payload: { note: `背弃盟约(${pr.terms})，证据:${ev.eventId}` },
        });
      }
    }
    return { brokenPromises, broadcastEvents };
  }

  getReputation(entityId: string): number {
    return this.reputation.get(entityId) ?? 70;
  }

  listPromises(): VerifiablePromise[] {
    return [...this.promises.values()];
  }
}

export interface BlindEvalCase {
  caseId: string;
  seatLabel: string;
  actualController: 'HUMAN' | 'LLM_API' | 'SCRIPTED_BASELINE';
  actualModel: string;
  transcriptSnippet: string[];
}

export interface BlindEvalVote {
  caseId: string;
  guessedController: 'HUMAN' | 'LLM_API' | 'SCRIPTED_BASELINE';
  perceivedHumanLikeness: number; // 1..5
}

/**
 * Phase 15: 人类盲测评测台统计器（量化主观“活人感”得分与盲猜准确率）
 */
export function evaluateBlindTestResults(
  cases: BlindEvalCase[],
  votes: BlindEvalVote[]
): {
  totalVotes: number;
  exactAccuracy: number;
  llmMistakenAsHumanRate: number;
  avgHumanLikenessForLlm: number;
  avgHumanLikenessForScripted: number;
} {
  const byId = new Map(cases.map((c) => [c.caseId, c]));
  let correct = 0;
  let llmVotes = 0;
  let llmGuessedHuman = 0;
  let llmLikenessSum = 0;
  let scriptedVotes = 0;
  let scriptedLikenessSum = 0;

  for (const v of votes) {
    const c = byId.get(v.caseId);
    if (!c) continue;
    if (v.guessedController === c.actualController) correct++;
    if (c.actualController === 'LLM_API') {
      llmVotes++;
      llmLikenessSum += v.perceivedHumanLikeness;
      if (v.guessedController === 'HUMAN') llmGuessedHuman++;
    } else if (c.actualController === 'SCRIPTED_BASELINE') {
      scriptedVotes++;
      scriptedLikenessSum += v.perceivedHumanLikeness;
    }
  }

  const totalVotes = votes.length;
  return {
    totalVotes,
    exactAccuracy: totalVotes > 0 ? Number((correct / totalVotes).toFixed(4)) : 0,
    llmMistakenAsHumanRate: llmVotes > 0 ? Number((llmGuessedHuman / llmVotes).toFixed(4)) : 0,
    avgHumanLikenessForLlm: llmVotes > 0 ? Number((llmLikenessSum / llmVotes).toFixed(2)) : 0,
    avgHumanLikenessForScripted: scriptedVotes > 0 ? Number((scriptedLikenessSum / scriptedVotes).toFixed(2)) : 0,
  };
}
