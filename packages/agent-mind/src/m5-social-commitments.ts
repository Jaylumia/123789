import { z } from 'zod';
import { NonSpeechReason } from './m5-telemetry.js';

export const CommunicationTypeSchema = z.enum([
  'INFO',
  'REQUEST',
  'COMMITMENT',
  'SOCIAL',
  'EMOTION',
  'SILENCE',
]);
export type CommunicationType = z.infer<typeof CommunicationTypeSchema>;

/**
 * 区分「无意识的系统分裂(禁止)」与「角色自主选择的言行差异(允许)」
 */
export const SpeechAlignmentSchema = z.enum([
  'HONEST',          // 言行一致
  'BLUFF',           // 虚张声势 / 威慑
  'DECEPTIVE',       // 有意欺骗（如假装答应分空投）
  'STUBBORN_DENIAL', // 嘴硬 / 口是心非
  'CHANGED_MIND',    // 局势突变临时改主意
]);
export type SpeechAlignment = z.infer<typeof SpeechAlignmentSchema>;

export type CommitmentStatus =
  | 'PROPOSED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'COUNTERED'
  | 'IN_PROGRESS'
  | 'FULFILLED'
  | 'FAILED'
  | 'ABANDONED'
  | 'BETRAYED';

export interface SocialCommitment {
  commitmentId: string;
  actor: string;
  promisedTo: string;
  type: string;          // e.g. REPAIR_WALL | DEFEND_POSITION | SHARE_AIRDROP | RESCUE_ALLY | BUILD_TURRET
  target: string;        // e.g. NORTH | EAST | base_core | agent_04
  status: CommitmentStatus;
  sourceMessageId: string;
  createdAtTick: number;
  expiresOn: string;
  outcomeNote?: string;
  resolvedAtTick?: number;
}

export interface SocialMessage {
  messageId: string;
  senderId: string;
  targetId?: string;
  type: CommunicationType;
  alignment: SpeechAlignment;
  text: string;
  tick: number;
  linkedDecisionId?: string;
  linkedCommitmentId?: string;
  silenceReason?: NonSpeechReason;
}

const VALID_TRANSITIONS: Record<CommitmentStatus, CommitmentStatus[]> = {
  PROPOSED: ['ACCEPTED', 'REJECTED', 'COUNTERED'],
  ACCEPTED: ['IN_PROGRESS', 'FULFILLED', 'FAILED', 'ABANDONED', 'BETRAYED'],
  IN_PROGRESS: ['FULFILLED', 'FAILED', 'ABANDONED', 'BETRAYED'],
  REJECTED: [],
  COUNTERED: [],
  FULFILLED: [],
  FAILED: [],
  ABANDONED: [],
  BETRAYED: [],
};

/**
 * M5.3: 可追踪承诺账本（完整支持：收到请求 -> 接受/拒绝/反提议 -> 执行中 -> 履约/客观失败/主动放弃/故意背叛）
 */
export class CommitmentLedger {
  private readonly items = new Map<string, SocialCommitment>();
  private seq = 0;

  propose(params: {
    actor: string;
    promisedTo: string;
    type: string;
    target: string;
    sourceMessageId: string;
    tick: number;
    expiresOn: string;
    initialStatus?: 'PROPOSED' | 'ACCEPTED';
  }): SocialCommitment {
    this.seq++;
    const rec: SocialCommitment = {
      commitmentId: `commit_${String(this.seq).padStart(3, '0')}`,
      actor: params.actor,
      promisedTo: params.promisedTo,
      type: params.type,
      target: params.target,
      status: params.initialStatus ?? 'ACCEPTED',
      sourceMessageId: params.sourceMessageId,
      createdAtTick: params.tick,
      expiresOn: params.expiresOn,
    };
    this.items.set(rec.commitmentId, rec);
    return rec;
  }

  transition(
    commitmentId: string,
    nextStatus: CommitmentStatus,
    tick: number,
    outcomeNote?: string
  ): SocialCommitment {
    const rec = this.items.get(commitmentId);
    if (!rec) {
      throw new Error(`COMMITMENT_NOT_FOUND:${commitmentId}`);
    }
    const allowed = VALID_TRANSITIONS[rec.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new Error(`INVALID_COMMITMENT_TRANSITION:${rec.status}->${nextStatus}`);
    }
    rec.status = nextStatus;
    if (outcomeNote) {
      rec.outcomeNote = outcomeNote;
    }
    if (['FULFILLED', 'FAILED', 'ABANDONED', 'BETRAYED', 'REJECTED', 'COUNTERED'].includes(nextStatus)) {
      rec.resolvedAtTick = tick;
    }
    return rec;
  }

  getActiveForActor(actor: string): SocialCommitment[] {
    return [...this.items.values()].filter(
      (c) => c.actor === actor && (c.status === 'ACCEPTED' || c.status === 'IN_PROGRESS')
    );
  }

  getAll(): SocialCommitment[] {
    return [...this.items.values()];
  }

  getBetween(actorA: string, actorB: string): SocialCommitment[] {
    return [...this.items.values()].filter(
      (c) => (c.actor === actorA && c.promisedTo === actorB) || (c.actor === actorB && c.promisedTo === actorA)
    );
  }
}
