import { MatchEvent } from './types.js';

export type WerewolfRole = 'SHADOW' | 'SEER' | 'ALCHEMIST' | 'HUNTER' | 'GUARD' | 'CITIZEN';
export type WerewolfFaction = 'WOLF' | 'VILLAGE';
export type WerewolfPreset = '6P_FAST' | '8P_STANDARD' | '9P_ADVANCED';
export type WinRule = 'SIDE_KILL' | 'FULL_KILL';

export type WerewolfPhase =
  | 'NIGHT_WOLF'
  | 'NIGHT_SEER'
  | 'NIGHT_GUARD'
  | 'NIGHT_ALCHEMIST'
  | 'DAWN_SETTLE'
  | 'SHERIFF_ELECT'
  | 'DAY_SPEECH'
  | 'DAY_VOTE'
  | 'DAY_PK_VOTE'
  | 'HUNTER_SHOOT'
  | 'GAME_OVER';

export interface WerewolfPlayer {
  seatIndex: number;
  playerId: string;
  codename: string;
  mbti: string;
  role: WerewolfRole;
  faction: WerewolfFaction;
  alive: boolean;
  deathCause?: 'WOLF_KILL' | 'POISON' | 'EXILE' | 'HUNTER_SHOT' | 'GUARD_SAVE_CONFLICT';
  diedOnDay?: number;
  isSheriff: boolean;
  /** 仅本人可见的私密情报记录 */
  privateIntel: string[];
}

export interface NightActions {
  wolfTargetSeat: number | null;
  seerCheckSeat: number | null;
  guardTargetSeat: number | null;
  alchemistSave: boolean;
  alchemistPoisonSeat: number | null;
}

export interface DayVoteRecord {
  day: number;
  isPk: boolean;
  votes: Record<number, number | null>; // voterSeat -> targetSeat (null = abstain)
  exiledSeat: number | null;
  tiedSeats: number[];
}

export const ROLE_PRESETS: Record<WerewolfPreset, WerewolfRole[]> = {
  '6P_FAST':     ['SHADOW', 'SHADOW', 'SEER', 'ALCHEMIST', 'CITIZEN', 'CITIZEN'],
  '8P_STANDARD': ['SHADOW', 'SHADOW', 'SEER', 'ALCHEMIST', 'HUNTER', 'CITIZEN', 'CITIZEN', 'CITIZEN'],
  '9P_ADVANCED': ['SHADOW', 'SHADOW', 'SHADOW', 'SEER', 'ALCHEMIST', 'HUNTER', 'GUARD', 'CITIZEN', 'CITIZEN'],
};

export function roleFaction(role: WerewolfRole): WerewolfFaction {
  return role === 'SHADOW' ? 'WOLF' : 'VILLAGE';
}

export function isGodRole(role: WerewolfRole): boolean {
  return role === 'SEER' || role === 'ALCHEMIST' || role === 'HUNTER' || role === 'GUARD';
}

/**
 * 「AI杀」权威规则引擎（完整支持 6/8/9 人局、守卫同守同救、女巫解药毒药、警长1.5票、平票PK、猎人开枪、屠边/屠城）
 */
export class AiWerewolfEngine {
  public readonly matchId: string;
  public readonly preset: WerewolfPreset;
  public readonly winRule: WinRule;
  public readonly allowSelfSaveNight1: boolean;
  public day = 1;
  public phase: WerewolfPhase = 'NIGHT_WOLF';
  public winner: WerewolfFaction | null = null;
  public players: WerewolfPlayer[] = [];

  public alchemistAntidoteLeft = 1;
  public alchemistPoisonLeft = 1;
  public lastGuardTargetSeat: number | null = null;
  public nightActions: NightActions = {
    wolfTargetSeat: null,
    seerCheckSeat: null,
    guardTargetSeat: null,
    alchemistSave: false,
    alchemistPoisonSeat: null,
  };
  public pendingHunterSeat: number | null = null;
  public pkCandidates: number[] = [];
  public voteHistory: DayVoteRecord[] = [];
  public publicLog: Array<{ day: number; phase: string; text: string }> = [];
  public emittedEvents: MatchEvent[] = [];

  constructor(params: {
    matchId: string;
    preset: WerewolfPreset;
    roster: Array<{ playerId: string; codename: string; mbti: string }>;
    rolesOverride?: WerewolfRole[];
    winRule?: WinRule;
    allowSelfSaveNight1?: boolean;
    seed?: number;
  }) {
    this.matchId = params.matchId;
    this.preset = params.preset;
    this.winRule = params.winRule ?? 'SIDE_KILL';
    this.allowSelfSaveNight1 = params.allowSelfSaveNight1 ?? true;

    const baseRoles = [...(params.rolesOverride ?? ROLE_PRESETS[params.preset])];
    if (!params.rolesOverride) {
      // Deterministic Fisher-Yates shuffle
      let s = (params.seed ?? 42) >>> 0;
      const rng = () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      for (let i = baseRoles.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [baseRoles[i], baseRoles[j]] = [baseRoles[j]!, baseRoles[i]!];
      }
    }

    if (params.roster.length < baseRoles.length) {
      throw new Error(`Preset ${params.preset} requires ${baseRoles.length} players`);
    }

    this.players = baseRoles.map((role, idx) => {
      const info = params.roster[idx]!;
      return {
        seatIndex: idx,
        playerId: info.playerId,
        codename: info.codename,
        mbti: info.mbti,
        role,
        faction: roleFaction(role),
        alive: true,
        isSheriff: false,
        privateIntel: [],
      };
    });

    // 狼队互认
    const wolves = this.players.filter((p) => p.role === 'SHADOW').map((p) => `${p.seatIndex + 1}号${p.codename}`);
    for (const p of this.players) {
      if (p.role === 'SHADOW') {
        p.privateIntel.push(`狼队同伴：${wolves.join('、')}`);
      }
    }
  }

  getAlivePlayers(): WerewolfPlayer[] {
    return this.players.filter((p) => p.alive);
  }

  submitNightWolf(targetSeat: number | null): void {
    if (targetSeat !== null) {
      const t = this.players[targetSeat];
      if (!t || !t.alive) throw new Error('INVALID_WOLF_TARGET');
    }
    this.nightActions.wolfTargetSeat = targetSeat;
    this.phase = 'NIGHT_SEER';
  }

  submitNightSeer(targetSeat: number | null): { targetSeat: number; faction: WerewolfFaction } | null {
    const seer = this.players.find((p) => p.role === 'SEER' && p.alive);
    let result: { targetSeat: number; faction: WerewolfFaction } | null = null;
    if (seer && targetSeat !== null) {
      const t = this.players[targetSeat];
      if (!t || !t.alive || t.seatIndex === seer.seatIndex) throw new Error('INVALID_SEER_TARGET');
      result = { targetSeat, faction: t.faction };
      seer.privateIntel.push(
        `第${this.day}夜查验 ${targetSeat + 1}号${t.codename} => ${t.faction === 'WOLF' ? '暗影潜伏者(狼)' : '好人阵营'}`
      );
    }
    this.nightActions.seerCheckSeat = targetSeat;
    this.phase = this.players.some((p) => p.role === 'GUARD') ? 'NIGHT_GUARD' : 'NIGHT_ALCHEMIST';
    return result;
  }

  submitNightGuard(targetSeat: number | null): void {
    const guard = this.players.find((p) => p.role === 'GUARD' && p.alive);
    if (guard && targetSeat !== null) {
      const t = this.players[targetSeat];
      if (!t || !t.alive) throw new Error('INVALID_GUARD_TARGET');
      if (this.lastGuardTargetSeat === targetSeat) {
        throw new Error('GUARD_CANNOT_REPEAT_CONSECUTIVE_NIGHT');
      }
      this.nightActions.guardTargetSeat = targetSeat;
      guard.privateIntel.push(`第${this.day}夜守护了 ${targetSeat + 1}号${t.codename}`);
    } else {
      this.nightActions.guardTargetSeat = null;
    }
    this.phase = 'NIGHT_ALCHEMIST';
  }

  submitNightAlchemist(params: { save?: boolean; poisonSeat?: number | null }): void {
    const alch = this.players.find((p) => p.role === 'ALCHEMIST' && p.alive);
    const wantSave = Boolean(params.save);
    const wantPoison = params.poisonSeat !== undefined && params.poisonSeat !== null ? params.poisonSeat : null;

    if (wantSave && wantPoison !== null) {
      throw new Error('ALCHEMIST_MAX_ONE_POTION_PER_NIGHT');
    }

    if (alch) {
      if (wantSave) {
        if (this.alchemistAntidoteLeft <= 0) throw new Error('NO_ANTIDOTE_LEFT');
        const attacked = this.nightActions.wolfTargetSeat;
        if (attacked === null) throw new Error('NO_ONE_ATTACKED_TO_SAVE');
        if (attacked === alch.seatIndex && !(this.day === 1 && this.allowSelfSaveNight1)) {
          throw new Error('ALCHEMIST_SELF_SAVE_DISALLOWED');
        }
        this.nightActions.alchemistSave = true;
        this.alchemistAntidoteLeft = 0;
        alch.privateIntel.push(`第${this.day}夜使用解药救了 ${attacked + 1}号`);
      } else if (wantPoison !== null) {
        if (this.alchemistPoisonLeft <= 0) throw new Error('NO_POISON_LEFT');
        const t = this.players[wantPoison];
        if (!t || !t.alive) throw new Error('INVALID_POISON_TARGET');
        this.nightActions.alchemistPoisonSeat = wantPoison;
        this.alchemistPoisonLeft = 0;
        alch.privateIntel.push(`第${this.day}夜使用毒药毒杀 ${wantPoison + 1}号${t.codename}`);
      }
    }
    this.phase = 'DAWN_SETTLE';
  }

  /**
   * 黎明结算（严格处理守卫同守同救“奶穿”规则、猎人开枪判定与 MatchEvent 生成）
   */
  settleDawn(enableSheriffDay1 = true): { deaths: number[]; peacefulNight: boolean; hunterTriggeredSeat: number | null } {
    const { wolfTargetSeat, guardTargetSeat, alchemistSave, alchemistPoisonSeat } = this.nightActions;
    const deaths = new Set<number>();

    if (wolfTargetSeat !== null) {
      const guarded = guardTargetSeat === wolfTargetSeat;
      if (guarded && alchemistSave) {
        // 经典规则：同守同救导致奶穿出局
        this.killPlayer(wolfTargetSeat, 'GUARD_SAVE_CONFLICT');
        deaths.add(wolfTargetSeat);
      } else if (!guarded && !alchemistSave) {
        this.killPlayer(wolfTargetSeat, 'WOLF_KILL');
        deaths.add(wolfTargetSeat);
      } else if (alchemistSave) {
        const alch = this.players.find((p) => p.role === 'ALCHEMIST');
        const saved = this.players[wolfTargetSeat];
        if (alch && saved) {
          this.pushEvent('ALLY_ASSISTED', alch.codename, saved.codename, '炼金师解药救人');
        }
      }
    }

    if (alchemistPoisonSeat !== null) {
      this.killPlayer(alchemistPoisonSeat, 'POISON');
      deaths.add(alchemistPoisonSeat);
    }

    this.lastGuardTargetSeat = guardTargetSeat;
    this.nightActions = {
      wolfTargetSeat: null,
      seerCheckSeat: null,
      guardTargetSeat: null,
      alchemistSave: false,
      alchemistPoisonSeat: null,
    };

    const deathList = [...deaths].sort((a, b) => a - b);
    const peacefulNight = deathList.length === 0;
    this.publicLog.push({
      day: this.day,
      phase: 'DAWN_SETTLE',
      text: peacefulNight
        ? `第${this.day}天黎明：昨夜是平安夜，无人出局。`
        : `第${this.day}天黎明：昨夜出局的是 ${deathList.map((s) => `${s + 1}号${this.players[s]!.codename}`).join('、')}。`,
    });

    // 猎手判定：被刀死可以开枪，被毒死不可开枪
    let hunterTriggeredSeat: number | null = null;
    for (const s of deathList) {
      const p = this.players[s]!;
      if (p.role === 'HUNTER' && p.deathCause !== 'POISON') {
        hunterTriggeredSeat = s;
        this.pendingHunterSeat = s;
      }
    }

    if (this.checkVictory()) {
      return { deaths: deathList, peacefulNight, hunterTriggeredSeat: null };
    }

    if (hunterTriggeredSeat !== null) {
      this.phase = 'HUNTER_SHOOT';
    } else if (this.day === 1 && enableSheriffDay1 && !this.players.some((p) => p.isSheriff)) {
      this.phase = 'SHERIFF_ELECT';
    } else {
      this.phase = 'DAY_SPEECH';
    }

    return { deaths: deathList, peacefulNight, hunterTriggeredSeat };
  }

  electSheriff(targetSeat: number | null): void {
    for (const p of this.players) p.isSheriff = false;
    if (targetSeat !== null && this.players[targetSeat]?.alive) {
      this.players[targetSeat]!.isSheriff = true;
      this.publicLog.push({
        day: this.day,
        phase: 'SHERIFF_ELECT',
        text: `${targetSeat + 1}号${this.players[targetSeat]!.codename} 当选警长（拥有 1.5 票与归票权）。`,
      });
    }
    this.phase = 'DAY_SPEECH';
  }

  resolveDayVote(votes: Record<number, number | null>, isPk = false): DayVoteRecord {
    const tally = new Map<number, number>();
    for (const [voterStr, targetSeat] of Object.entries(votes)) {
      const voterSeat = Number(voterStr);
      const voter = this.players[voterSeat];
      if (!voter || !voter.alive || targetSeat === null) continue;
      if (!this.players[targetSeat]?.alive) continue;
      if (isPk && !this.pkCandidates.includes(targetSeat)) continue;

      const weight = voter.isSheriff ? 1.5 : 1.0;
      tally.set(targetSeat, (tally.get(targetSeat) ?? 0) + weight);
    }

    let maxVotes = 0;
    let topSeats: number[] = [];
    for (const [seat, count] of tally.entries()) {
      if (count > maxVotes) {
        maxVotes = count;
        topSeats = [seat];
      } else if (count === maxVotes) {
        topSeats.push(seat);
      }
    }

    let exiledSeat: number | null = null;
    if (topSeats.length === 1 && maxVotes > 0) {
      exiledSeat = topSeats[0]!;
      this.killPlayer(exiledSeat, 'EXILE');
      const vic = this.players[exiledSeat]!;
      this.publicLog.push({
        day: this.day,
        phase: isPk ? 'DAY_PK_VOTE' : 'DAY_VOTE',
        text: `${exiledSeat + 1}号${vic.codename} 以 ${maxVotes} 票被放逐出局！`,
      });

      // 若同阵营互相投票放逐，记为背叛事件喂给后端 Mind 关系账本！
      for (const [voterStr, tSeat] of Object.entries(votes)) {
        const voter = this.players[Number(voterStr)];
        if (voter && tSeat === exiledSeat && voter.faction === vic.faction && voter.seatIndex !== vic.seatIndex) {
          this.pushEvent('ALLY_BETRAYED', voter.codename, vic.codename, '白天公投把同阵营投出局');
        }
      }

      if (vic.role === 'HUNTER') {
        this.pendingHunterSeat = exiledSeat;
      }
    } else if (!isPk && topSeats.length > 1) {
      this.pkCandidates = topSeats.sort((a, b) => a - b);
      this.phase = 'DAY_PK_VOTE';
      const rec: DayVoteRecord = { day: this.day, isPk, votes, exiledSeat: null, tiedSeats: this.pkCandidates };
      this.voteHistory.push(rec);
      return rec;
    } else {
      this.publicLog.push({ day: this.day, phase: 'DAY_VOTE', text: '本轮平票/弃票过多，无人被放逐。' });
    }

    const rec: DayVoteRecord = {
      day: this.day,
      isPk,
      votes,
      exiledSeat,
      tiedSeats: topSeats.length > 1 ? topSeats : [],
    };
    this.voteHistory.push(rec);
    this.pkCandidates = [];

    if (!this.checkVictory()) {
      if (this.pendingHunterSeat !== null) {
        this.phase = 'HUNTER_SHOOT';
      } else {
        this.advanceToNextNight();
      }
    }
    return rec;
  }

  resolveHunterShot(targetSeat: number | null): void {
    const hunterSeat = this.pendingHunterSeat;
    this.pendingHunterSeat = null;
    if (hunterSeat !== null && targetSeat !== null && this.players[targetSeat]?.alive) {
      this.killPlayer(targetSeat, 'HUNTER_SHOT');
      const hunter = this.players[hunterSeat]!;
      const vic = this.players[targetSeat]!;
      this.pushEvent('ATTACK_HIT', hunter.codename, vic.codename, '猎手临终开枪带走');
      this.publicLog.push({
        day: this.day,
        phase: 'HUNTER_SHOOT',
        text: `猎手 ${hunterSeat + 1}号${hunter.codename} 翻牌开枪，带走了 ${targetSeat + 1}号${vic.codename}！`,
      });
    }
    if (!this.checkVictory()) {
      this.advanceToNextNight();
    }
  }

  advanceToNextNight(): void {
    this.day++;
    this.phase = 'NIGHT_WOLF';
  }

  checkVictory(): WerewolfFaction | null {
    const alive = this.getAlivePlayers();
    const wolves = alive.filter((p) => p.faction === 'WOLF');
    const gods = alive.filter((p) => isGodRole(p.role));
    const citizens = alive.filter((p) => p.role === 'CITIZEN');
    const villageAll = alive.filter((p) => p.faction === 'VILLAGE');

    if (wolves.length === 0) {
      this.winner = 'VILLAGE';
      this.phase = 'GAME_OVER';
      return 'VILLAGE';
    }
    if (this.winRule === 'SIDE_KILL') {
      if (gods.length === 0 || citizens.length === 0) {
        this.winner = 'WOLF';
        this.phase = 'GAME_OVER';
        return 'WOLF';
      }
    } else if (villageAll.length === 0 || wolves.length >= villageAll.length) {
      this.winner = 'WOLF';
      this.phase = 'GAME_OVER';
      return 'WOLF';
    }
    return null;
  }

  private killPlayer(seat: number, cause: NonNullable<WerewolfPlayer['deathCause']>): void {
    const p = this.players[seat];
    if (!p || !p.alive) return;
    p.alive = false;
    p.deathCause = cause;
    p.diedOnDay = this.day;
    if (p.isSheriff) p.isSheriff = false;
  }

  private pushEvent(type: MatchEvent['type'], actorId: string, targetId: string, note: string): void {
    this.emittedEvents.push({
      eventId: `ww_${this.matchId}_${this.day}_${this.emittedEvents.length}`,
      matchId: this.matchId,
      frame: this.day * 100,
      type,
      actorId,
      targetId,
      payload: { note },
    });
  }
}
