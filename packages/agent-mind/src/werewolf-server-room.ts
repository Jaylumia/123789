import {
  AiWerewolfEngine,
  WerewolfFaction,
  WerewolfPhase,
  WerewolfPreset,
  WerewolfRole,
} from './werewolf-engine.js';

export interface MaskedWerewolfSeatView {
  seatIndex: number;
  playerId: string;
  codename: string;
  mbti: string;
  alive: boolean;
  isSheriff: boolean;
  deathCause?: string;
  diedOnDay?: number;
  /** 严格隔离：仅对本人、狼队友(仅狼身份)、上帝视角或终局可见，其余一律为 null */
  visibleRole: WerewolfRole | null;
  visibleFaction: WerewolfFaction | null;
  claimedByTenantId: string | null;
}

export interface MaskedWerewolfRoomView {
  roomId: string;
  inviteCode: string;
  day: number;
  phase: WerewolfPhase;
  winner: WerewolfFaction | null;
  viewerSeatIndex: number | null;
  viewerRole: WerewolfRole | null;
  viewerPrivateIntel: string[];
  wolfChatLog: Array<{ day: number; fromSeat: number; codename: string; text: string }>;
  alchemistPotions: { antidoteLeft: number; poisonLeft: number } | null;
  seats: MaskedWerewolfSeatView[];
  publicLog: Array<{ day: number; phase: string; text: string }>;
  pkCandidates: number[];
}

export class AuthoritativeWerewolfRoom {
  public readonly engine: AiWerewolfEngine;
  private readonly seatOwnerTenant = new Map<number, string>();
  private readonly wolfChat: Array<{ day: number; fromSeat: number; codename: string; text: string }> = [];
  private readonly pendingDayVotes: Record<number, number | null> = {};

  constructor(
    public readonly roomId: string,
    public readonly inviteCode: string,
    params: {
      preset: WerewolfPreset;
      roster: Array<{ playerId: string; codename: string; mbti: string }>;
      rolesOverride?: WerewolfRole[];
      seed?: number;
    }
  ) {
    this.engine = new AiWerewolfEngine({
      matchId: roomId,
      preset: params.preset,
      roster: params.roster,
      ...(params.rolesOverride !== undefined ? { rolesOverride: params.rolesOverride } : {}),
      ...(params.seed !== undefined ? { seed: params.seed } : {}),
    });
  }

  claimSeat(tenantId: string, preferredSeat?: number): number {
    for (const [seat, owner] of this.seatOwnerTenant.entries()) {
      if (owner === tenantId) return seat;
    }
    if (
      preferredSeat !== undefined &&
      preferredSeat >= 0 &&
      preferredSeat < this.engine.players.length &&
      !this.seatOwnerTenant.has(preferredSeat)
    ) {
      this.seatOwnerTenant.set(preferredSeat, tenantId);
      return preferredSeat;
    }
    for (let i = 0; i < this.engine.players.length; i++) {
      if (!this.seatOwnerTenant.has(i)) {
        this.seatOwnerTenant.set(i, tenantId);
        return i;
      }
    }
    throw new Error('WEREWOLF_ROOM_FULL');
  }

  getSeatForTenant(tenantId: string): number | null {
    for (const [seat, owner] of this.seatOwnerTenant.entries()) {
      if (owner === tenantId) return seat;
    }
    return null;
  }

  /**
   * 严格信息隔离视图生成器：
   * 好人客户端在网络层完全收不到狼人身份、狼队夜聊或其他神职私密情报，从协议层杜绝 F12 偷看作弊！
   */
  getMaskedView(viewer: { tenantId?: string; godMode?: boolean }): MaskedWerewolfRoomView {
    const isGameOver = this.engine.phase === 'GAME_OVER';
    const isGod = Boolean(viewer.godMode) || isGameOver;
    const viewerSeat = viewer.tenantId ? this.getSeatForTenant(viewer.tenantId) : null;
    const viewerPlayer = viewerSeat !== null ? this.engine.players[viewerSeat] ?? null : null;
    const viewerIsWolf = viewerPlayer?.role === 'SHADOW';
    const viewerIsAlchemist = viewerPlayer?.role === 'ALCHEMIST';

    const seats: MaskedWerewolfSeatView[] = this.engine.players.map((p) => {
      const canSeeRole =
        isGod ||
        p.seatIndex === viewerSeat ||
        (viewerIsWolf && p.role === 'SHADOW');
      return {
        seatIndex: p.seatIndex,
        playerId: p.playerId,
        codename: p.codename,
        mbti: p.mbti,
        alive: p.alive,
        isSheriff: p.isSheriff,
        ...(p.deathCause !== undefined ? { deathCause: p.deathCause } : {}),
        ...(p.diedOnDay !== undefined ? { diedOnDay: p.diedOnDay } : {}),
        visibleRole: canSeeRole ? p.role : null,
        visibleFaction: canSeeRole ? p.faction : null,
        claimedByTenantId: this.seatOwnerTenant.get(p.seatIndex) ?? null,
      };
    });

    return {
      roomId: this.roomId,
      inviteCode: this.inviteCode,
      day: this.engine.day,
      phase: this.engine.phase,
      winner: this.engine.winner,
      viewerSeatIndex: viewerSeat,
      viewerRole: viewerPlayer ? viewerPlayer.role : null,
      viewerPrivateIntel: viewerPlayer ? [...viewerPlayer.privateIntel] : [],
      wolfChatLog: isGod || viewerIsWolf ? [...this.wolfChat] : [],
      alchemistPotions:
        isGod || viewerIsAlchemist
          ? { antidoteLeft: this.engine.alchemistAntidoteLeft, poisonLeft: this.engine.alchemistPoisonLeft }
          : null,
      seats,
      publicLog: [...this.engine.publicLog],
      pkCandidates: [...this.engine.pkCandidates],
    };
  }

  /**
   * 服务端权威行动校验（按 tenantId 核验座位身份与阶段合法性）
   */
  submitTenantAction(params: {
    tenantId: string;
    actionType: 'WOLF_KILL' | 'WOLF_CHAT' | 'SEER_CHECK' | 'GUARD_PROTECT' | 'ALCHEMIST_ACT' | 'DAY_SPEAK' | 'DAY_VOTE' | 'HUNTER_SHOOT';
    targetSeat?: number | null;
    save?: boolean;
    text?: string;
  }): { ok: boolean; detail: string } {
    const seat = this.getSeatForTenant(params.tenantId);
    if (seat === null) throw new Error('TENANT_NOT_SEATED');
    const player = this.engine.players[seat]!;

    if (params.actionType === 'WOLF_CHAT') {
      if (player.role !== 'SHADOW' || !player.alive) throw new Error('FORBIDDEN_NOT_ALIVE_WOLF');
      this.wolfChat.push({
        day: this.engine.day,
        fromSeat: seat,
        codename: player.codename,
        text: String(params.text || '').trim().slice(0, 120),
      });
      return { ok: true, detail: 'WOLF_CHAT_RECORDED' };
    }

    if (params.actionType === 'WOLF_KILL') {
      if (this.engine.phase !== 'NIGHT_WOLF' || player.role !== 'SHADOW' || !player.alive) {
        throw new Error('INVALID_WOLF_PHASE_OR_ROLE');
      }
      this.engine.submitNightWolf(params.targetSeat ?? null);
      return { ok: true, detail: 'WOLF_TARGET_LOCKED' };
    }

    if (params.actionType === 'SEER_CHECK') {
      if (this.engine.phase !== 'NIGHT_SEER' || player.role !== 'SEER' || !player.alive) {
        throw new Error('INVALID_SEER_PHASE_OR_ROLE');
      }
      this.engine.submitNightSeer(params.targetSeat ?? null);
      return { ok: true, detail: 'SEER_CHECK_DONE' };
    }

    if (params.actionType === 'GUARD_PROTECT') {
      if (this.engine.phase !== 'NIGHT_GUARD' || player.role !== 'GUARD' || !player.alive) {
        throw new Error('INVALID_GUARD_PHASE_OR_ROLE');
      }
      this.engine.submitNightGuard(params.targetSeat ?? null);
      return { ok: true, detail: 'GUARD_PROTECT_DONE' };
    }

    if (params.actionType === 'ALCHEMIST_ACT') {
      if (this.engine.phase !== 'NIGHT_ALCHEMIST' || player.role !== 'ALCHEMIST' || !player.alive) {
        throw new Error('INVALID_ALCHEMIST_PHASE_OR_ROLE');
      }
      this.engine.submitNightAlchemist({ save: Boolean(params.save), poisonSeat: params.targetSeat ?? null });
      return { ok: true, detail: 'ALCHEMIST_ACTION_DONE' };
    }

    if (params.actionType === 'DAY_SPEAK') {
      if (this.engine.phase !== 'DAY_SPEECH' || !player.alive) {
        throw new Error('INVALID_SPEECH_PHASE');
      }
      const clean = String(params.text || '').trim().slice(0, 140);
      this.engine.publicLog.push({ day: this.engine.day, phase: 'DAY_SPEECH', text: `${seat + 1}号${player.codename}：${clean}` });
      return { ok: true, detail: 'SPEECH_PUBLISHED' };
    }

    if (params.actionType === 'DAY_VOTE') {
      if ((this.engine.phase !== 'DAY_VOTE' && this.engine.phase !== 'DAY_PK_VOTE') || !player.alive) {
        throw new Error('INVALID_VOTE_PHASE');
      }
      this.pendingDayVotes[seat] = params.targetSeat ?? null;
      return { ok: true, detail: 'VOTE_RECORDED' };
    }

    if (params.actionType === 'HUNTER_SHOOT') {
      if (this.engine.phase !== 'HUNTER_SHOOT' || this.engine.pendingHunterSeat !== seat) {
        throw new Error('INVALID_HUNTER_SHOOT');
      }
      this.engine.resolveHunterShot(params.targetSeat ?? null);
      return { ok: true, detail: 'HUNTER_SHOT_RESOLVED' };
    }

    throw new Error('UNSUPPORTED_ACTION');
  }

  flushDayVotes(): { exiledSeat: number | null; tiedSeats: number[] } {
    const isPk = this.engine.phase === 'DAY_PK_VOTE';
    const rec = this.engine.resolveDayVote({ ...this.pendingDayVotes }, isPk);
    for (const k of Object.keys(this.pendingDayVotes)) delete this.pendingDayVotes[Number(k)];
    return { exiledSeat: rec.exiledSeat, tiedSeats: rec.tiedSeats };
  }
}
