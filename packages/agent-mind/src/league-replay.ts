import { reduceMindWithEvent } from './event-reducer.js';
import { AgentMindState, CanonicalCharacter, MatchEvent } from './types.js';

export interface EloRatingRecord {
  entityId: string;
  modelName: string;
  rating: number;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
}

/**
 * 标准 Elo 排位更新（K=32）
 */
export function computeEloUpdate(
  ratingA: number,
  ratingB: number,
  scoreA: 1 | 0.5 | 0,
  kFactor = 32
): { nextA: number; nextB: number } {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  const expectedB = 1 - expectedA;
  const scoreB = 1 - scoreA;
  return {
    nextA: Math.round(ratingA + kFactor * (scoreA - expectedA)),
    nextB: Math.round(ratingB + kFactor * (scoreB - expectedB)),
  };
}

export class AgentLeagueLadder {
  private readonly ratings = new Map<string, EloRatingRecord>();

  ensurePlayer(entityId: string, modelName: string): EloRatingRecord {
    const existing = this.ratings.get(entityId);
    if (existing) return existing;
    const rec: EloRatingRecord = {
      entityId,
      modelName,
      rating: 1200,
      matches: 0,
      wins: 0,
      losses: 0,
      draws: 0,
    };
    this.ratings.set(entityId, rec);
    return rec;
  }

  recordMatchResult(params: {
    idA: string;
    modelA: string;
    idB: string;
    modelB: string;
    winner: 'A' | 'B' | 'DRAW';
  }): { a: EloRatingRecord; b: EloRatingRecord } {
    const a = this.ensurePlayer(params.idA, params.modelA);
    const b = this.ensurePlayer(params.idB, params.modelB);
    const scoreA: 1 | 0.5 | 0 = params.winner === 'A' ? 1 : (params.winner === 'B' ? 0 : 0.5);
    const { nextA, nextB } = computeEloUpdate(a.rating, b.rating, scoreA);

    a.rating = nextA;
    b.rating = nextB;
    a.matches++;
    b.matches++;
    if (params.winner === 'A') { a.wins++; b.losses++; }
    else if (params.winner === 'B') { b.wins++; a.losses++; }
    else { a.draws++; b.draws++; }

    return { a, b };
  }

  getLeaderboard(): EloRatingRecord[] {
    return [...this.ratings.values()].sort((x, y) => y.rating - x.rating);
  }
}

export interface ReplayFrameSnapshot {
  stepIndex: number;
  frame: number;
  event: MatchEvent;
  mindSnapshot: AgentMindState;
}

/**
 * Event Sourcing 确定性回放器：
 * 给定初始 MindState 与一条 append-only MatchEvent[]，支持任意拖拽到第 N 步重算当时的关系与记忆状态
 */
export function buildMatchReplayTimeline(params: {
  initialMind: AgentMindState;
  character: CanonicalCharacter;
  selfEntityId: string;
  events: MatchEvent[];
}): ReplayFrameSnapshot[] {
  const timeline: ReplayFrameSnapshot[] = [];
  let cur = params.initialMind;
  params.events.forEach((ev, idx) => {
    cur = reduceMindWithEvent(cur, params.character, params.selfEntityId, ev);
    timeline.push({
      stepIndex: idx,
      frame: ev.frame,
      event: ev,
      mindSnapshot: cur,
    });
  });
  return timeline;
}
