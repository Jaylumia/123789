import { AgentArenaGameSDK } from '@agent-arena/game-sdk';

export const KART_ITEMS = [
  'OVERLOAD_SEEKER', // 过载追踪弹：锁定前方领跑目标
  'EMP_WEB',         // 电磁脉冲网：减速周围/后方对手
  'QUANTUM_MAGNET',  // 量子磁铁：吸附前方车辆获得爆发加速
  'PHASE_SHIELD',    // 相位护盾：抵挡一次道具攻击
  'NITRO_SURGE',     // 超频氮气：短时间极速冲刺
] as const;

export type KartItemId = (typeof KART_ITEMS)[number];

export const TEAM_COMMANDS = [
  'PROTECT_ME',     // 快捷键 1：掩护我 / 留盾保我
  'TARGET_LEADER',  // 快捷键 2：集火第一名
  'FREE_ROAM',      // 快捷键 3：自由发挥
] as const;

export type TeamCommand = (typeof TEAM_COMMANDS)[number];

export interface KartDnaInput {
  character_id: string;
  codename: string;
  team_id: 'TEAM_ALPHA' | 'TEAM_BETA';
  controller_type: 'human' | 'ai_agent';
  stats: {
    POW: number;
    AGI: number;
    VIT: number;
    TEC: number;
    INT: number;
    LCK: number;
  };
  persona: {
    aggression: number;      // -100..100
    altruism: number;        // -100..100 (决定是否听从人类队友指令！)
    risk_tolerance: number;  // -100..100
    tilt_resistance: number; // -100..100
  };
}

export interface KartControlInput {
  throttle: number; // -1..1
  steer: number;    // -1..1
  drift: boolean;
  useItem: boolean;
}

export interface KartState {
  slotId: string;
  characterId: string;
  codename: string;
  teamId: 'TEAM_ALPHA' | 'TEAM_BETA';
  controllerType: 'human' | 'ai_agent';
  // 赛道进度模型：progress 为沿闭合赛道的归一化角度 [0, 2*PI)，lap 为圈数，laneOffset 为横向偏移 [-1, 1]
  progress: number;
  lap: number;
  laneOffset: number;
  speed: number;
  maxSpeed: number;
  accel: number;
  driftCharge: number;    // 0..100，满 100 触发小喷
  boostTimer: number;     // 剩余加速帧
  shieldTimer: number;    // 剩余护盾帧
  stunTimer: number;      // 挨炸减速帧
  heldItem: KartItemId | null;
  tilt: number;           // 0..100 红温槽
  finished: boolean;
  finishTick: number | null;
  rank: number;
  activeDirective: TeamCommand;
  // 派生参数
  luckFactor: number;
  recoveryFactor: number;
  driftEfficiency: number;
  persona: KartDnaInput['persona'];
}

export interface KartChatMessage {
  tick: number;
  slotId: string;
  codename: string;
  teamId: 'TEAM_ALPHA' | 'TEAM_BETA';
  visibility: 'public' | 'team';
  text: string;
  obeyed?: boolean | undefined;
}

export interface TeamCommandResponse {
  slotId: string;
  codename: string;
  command: TeamCommand;
  obeyed: boolean;
  replyText: string;
}

export interface KartRaceSnapshot {
  tick: number;
  totalLaps: number;
  finished: boolean;
  winnerTeam: 'TEAM_ALPHA' | 'TEAM_BETA' | 'DRAW' | null;
  karts: KartState[];
  recentChat: KartChatMessage[];
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TWO_PI = Math.PI * 2;
const ITEM_BOX_ANGLES: readonly number[] = [0.75, 2.35, 3.95, 5.45];

/**
 * 2 号官方游戏 `drift-kart` 60Hz 权威物理与人机同台引擎：
 * - 严格按 60Hz 统一物理帧结算，8 个 AI 各自异步思考绝不阻塞真人玩家
 * - 复用 @agent-arena/game-sdk 三锚点映射器，凸显 AGI/TEC/LCK 跨模式反差
 * - 内置人类快捷指令 -> AI 队友听话/叛逆判定（受 altruism 与红温槽驱动）
 */
export class DriftKartEngine {
  public readonly totalLaps: number;
  public readonly karts: KartState[];
  public readonly chatLog: KartChatMessage[] = [];
  public tick = 0;
  public finished = false;
  public winnerTeam: 'TEAM_ALPHA' | 'TEAM_BETA' | 'DRAW' | null = null;

  private readonly rng: () => number;
  private readonly pendingInputs = new Map<string, KartControlInput>();
  private readonly asyncItemIntents = new Map<string, boolean>();
  private readonly lastItemBoxIdx = new Map<string, number>();

  constructor(participants: readonly KartDnaInput[], seed = 20261224, totalLaps = 3) {
    if (participants.length < 2 || participants.length > 8) {
      throw new RangeError('drift-kart requires 2..8 participants');
    }
    this.totalLaps = totalLaps;
    this.rng = createMulberry32(seed);

    this.karts = participants.map((p, idx) => {
      const maxSpeed = AgentArenaGameSDK.mapStat(p.stats.AGI, 0.0175, 0.0205, 0.0238);
      const accel = AgentArenaGameSDK.mapStat(p.stats.AGI, 0.00042, 0.00055, 0.00070);
      const driftEfficiency = AgentArenaGameSDK.mapStat(p.stats.TEC, 0.85, 1.0, 1.35);
      const recoveryFactor = AgentArenaGameSDK.mapStat(p.stats.VIT, 0.82, 1.0, 1.25);
      const luckFactor = AgentArenaGameSDK.mapStat(p.stats.LCK, 0.7, 1.0, 1.45);

      return {
        slotId: `KART_${idx + 1}`,
        characterId: p.character_id,
        codename: p.codename,
        teamId: p.team_id,
        controllerType: p.controller_type,
        progress: -0.04 * idx, // 发车格错位
        lap: 1,
        laneOffset: (idx % 2 === 0 ? -0.35 : 0.35),
        speed: 0,
        maxSpeed,
        accel,
        driftCharge: 0,
        boostTimer: 0,
        shieldTimer: 0,
        stunTimer: 0,
        heldItem: null,
        tilt: 0,
        finished: false,
        finishTick: null,
        rank: idx + 1,
        activeDirective: 'FREE_ROAM',
        luckFactor,
        recoveryFactor,
        driftEfficiency,
        persona: p.persona,
      };
    });
  }

  /**
   * 统一 ControllerPort 输入提交（人类键盘每帧提交，AI 也可由外部异步缓冲注入）
   */
  public submitControl(slotId: string, input: KartControlInput): void {
    this.pendingInputs.set(slotId, input);
  }

  /**
   * 接收来自外部 BYO-Agent 异步缓冲区的道具释放意图（下一 16.6ms 帧统一结算）
   */
  public submitAsyncItemIntent(slotId: string, useItem: boolean): void {
    this.asyncItemIntents.set(slotId, useItem);
  }

  /**
   * 人类玩家向同队 AI 队友发送快捷战术指令：
   * AI 根据自身 `altruism`（利他轴）与 `tilt`（红温槽）决定听话执行还是叛逆怼人！
   */
  public issueHumanTeamCommand(
    humanSlotId: string,
    command: TeamCommand
  ): TeamCommandResponse[] {
    const human = this.karts.find((k) => k.slotId === humanSlotId);
    if (!human) return [];

    const cmdLabel =
      command === 'PROTECT_ME'
        ? '掩护我！留盾保驾！'
        : command === 'TARGET_LEADER'
          ? '全体集火第一名！'
          : '自由发挥，冲就完了！';

    this.chatLog.push({
      tick: this.tick,
      slotId: human.slotId,
      codename: human.codename,
      teamId: human.teamId,
      visibility: 'team',
      text: `[队长指令] ${cmdLabel}`,
    });

    const responses: TeamCommandResponse[] = [];
    for (const mate of this.karts) {
      if (mate.teamId !== human.teamId || mate.slotId === human.slotId || mate.controllerType !== 'ai_agent') {
        continue;
      }
      // 服从概率：基础 55% + 利他轴加成 - 红温惩罚
      const obeyProb = Math.min(
        0.96,
        Math.max(0.08, 0.55 + (mate.persona.altruism / 100) * 0.35 - (mate.tilt / 100) * 0.45)
      );
      const obeyed = command === 'FREE_ROAM' ? true : this.rng() < obeyProb;
      if (obeyed) {
        mate.activeDirective = command;
      }

      const replyText = obeyed
        ? command === 'PROTECT_ME'
          ? '收到队长！相位护盾和电磁网给你架好了！'
          : command === 'TARGET_LEADER'
            ? '明白！过载追踪弹已锁定领跑目标！'
            : '收到，看我弯道漂移超车！'
        : mate.tilt >= 55
          ? '别指挥我了！刚被人炸红温，我要去撞死前面那家伙！'
          : '你自己开吧队长，我这把要单刷第一名！';

      this.chatLog.push({
        tick: this.tick,
        slotId: mate.slotId,
        codename: mate.codename,
        teamId: mate.teamId,
        visibility: 'team',
        text: replyText,
        obeyed,
      });

      responses.push({
        slotId: mate.slotId,
        codename: mate.codename,
        command,
        obeyed,
        replyText,
      });
    }

    return responses;
  }

  private rollItemForKart(kart: KartState): KartItemId {
    // 落后且高 LCK 更容易抽到过载追踪弹和量子磁铁；领跑更容易抽到护盾和电磁网
    const r = this.rng() * kart.luckFactor;
    if (kart.rank <= 2) {
      if (r > 0.72) return 'PHASE_SHIELD';
      if (r > 0.35) return 'EMP_WEB';
      return 'NITRO_SURGE';
    }
    if (r > 0.95) return 'OVERLOAD_SEEKER';
    if (r > 0.65) return 'QUANTUM_MAGNET';
    if (r > 0.38) return 'NITRO_SURGE';
    if (r > 0.18) return 'EMP_WEB';
    return 'PHASE_SHIELD';
  }

  private computeLocalAiControl(kart: KartState): KartControlInput {
    // 60Hz 本地驾驶反射层：弯道自动漂移集气，永不卡顿
    const normAng = ((kart.progress % TWO_PI) + TWO_PI) % TWO_PI;
    const inCorner = (normAng > 0.9 && normAng < 1.9) || (normAng > 4.0 && normAng < 5.0);
    const targetLane = inCorner ? -0.45 : 0.15 * Math.sin(this.tick * 0.02 + kart.rank);
    const steer = Math.max(-1, Math.min(1, (targetLane - kart.laneOffset) * 2.5));

    // 决定是否使用道具（优先检查外部异步意图缓冲区）
    let useItem = false;
    const asyncIntent = this.asyncItemIntents.get(kart.slotId);
    if (asyncIntent !== undefined) {
      useItem = asyncIntent;
      this.asyncItemIntents.delete(kart.slotId);
    } else if (kart.heldItem) {
      if (kart.heldItem === 'PHASE_SHIELD') {
        useItem = kart.rank <= 3 || kart.activeDirective === 'PROTECT_ME';
      } else if (kart.heldItem === 'OVERLOAD_SEEKER') {
        useItem = kart.activeDirective === 'TARGET_LEADER' ? true : this.rng() < 0.08;
      } else {
        useItem = this.rng() < 0.06;
      }
    }

    return {
      throttle: 1,
      steer,
      drift: inCorner && kart.speed > kart.maxSpeed * 0.7,
      useItem,
    };
  }

  private resolveItemUse(user: KartState): void {
    const item = user.heldItem;
    if (!item) return;
    user.heldItem = null;

    if (item === 'NITRO_SURGE') {
      user.boostTimer = Math.max(user.boostTimer, 75);
      return;
    }
    if (item === 'PHASE_SHIELD') {
      user.shieldTimer = Math.max(user.shieldTimer, 180);
      return;
    }
    if (item === 'QUANTUM_MAGNET') {
      user.boostTimer = Math.max(user.boostTimer, 90);
      return;
    }

    // 攻击型道具：找非同队的领跑/临近目标
    const rivals = this.karts
      .filter((k) => k.teamId !== user.teamId && !k.finished)
      .sort((a, b) => a.rank - b.rank);
    const target = rivals[0];
    if (!target) return;

    if (target.shieldTimer > 0) {
      target.shieldTimer = 0;
      this.chatLog.push({
        tick: this.tick,
        slotId: target.slotId,
        codename: target.codename,
        teamId: target.teamId,
        visibility: 'public',
        text: `相位护盾完美挡下 ${user.codename} 的偷袭！`,
      });
      return;
    }

    const baseStun = item === 'OVERLOAD_SEEKER' ? 58 : 42;
    target.stunTimer = Math.max(target.stunTimer, Math.round(baseStun / target.recoveryFactor));
    target.tilt = Math.min(100, target.tilt + 24);
    this.chatLog.push({
      tick: this.tick,
      slotId: target.slotId,
      codename: target.codename,
      teamId: target.teamId,
      visibility: 'public',
      text: `${user.codename} 你敢用${item === 'OVERLOAD_SEEKER' ? '追踪弹' : '电磁网'}阴我？！`,
    });
  }

  /**
   * 推进 1 个 60Hz 权威物理帧（16.67ms），统一结算全部 8 辆车
   */
  public stepTick(): KartRaceSnapshot {
    if (this.finished) {
      return this.getSnapshot();
    }
    this.tick += 1;

    for (const kart of this.karts) {
      if (kart.finished) continue;

      const input =
        kart.controllerType === 'human'
          ? (this.pendingInputs.get(kart.slotId) ?? { throttle: 0, steer: 0, drift: false, useItem: false })
          : this.computeLocalAiControl(kart);

      if (input.useItem && kart.heldItem) {
        this.resolveItemUse(kart);
      }

      if (kart.boostTimer > 0) kart.boostTimer -= 1;
      if (kart.shieldTimer > 0) kart.shieldTimer -= 1;
      if (kart.stunTimer > 0) kart.stunTimer -= 1;

      // 漂移集气 -> 满 100 触发小喷
      if (input.drift && kart.speed > kart.maxSpeed * 0.55) {
        kart.driftCharge += 1.45 * kart.driftEfficiency;
        if (kart.driftCharge >= 100) {
          kart.driftCharge = 0;
          kart.boostTimer = Math.max(kart.boostTimer, 45);
        }
      } else {
        kart.driftCharge = Math.max(0, kart.driftCharge - 0.5);
      }

      const speedCap =
        kart.maxSpeed *
        (kart.boostTimer > 0 ? 1.32 : 1.0) *
        (kart.stunTimer > 0 ? 0.52 : 1.0);

      if (input.throttle > 0) {
        kart.speed = Math.min(speedCap, kart.speed + kart.accel * input.throttle);
      } else if (input.throttle < 0) {
        kart.speed = Math.max(0, kart.speed + kart.accel * 1.6 * input.throttle);
      } else {
        kart.speed = Math.max(0, kart.speed * 0.985);
      }
      if (kart.speed > speedCap) {
        kart.speed = kart.speed * 0.94 + speedCap * 0.06;
      }

      kart.laneOffset = Math.max(-0.9, Math.min(0.9, kart.laneOffset + input.steer * 0.045));
      const prevAngle = ((kart.progress % TWO_PI) + TWO_PI) % TWO_PI;
      kart.progress += kart.speed;

      // 圈数统计
      const completedLaps = Math.floor(kart.progress / TWO_PI);
      kart.lap = Math.min(this.totalLaps, completedLaps + 1);
      if (completedLaps >= this.totalLaps) {
        kart.finished = true;
        kart.finishTick = this.tick;
      }

      // 道具箱拾取检测
      const curAngle = ((kart.progress % TWO_PI) + TWO_PI) % TWO_PI;
      for (let b = 0; b < ITEM_BOX_ANGLES.length; b++) {
        const boxAng = ITEM_BOX_ANGLES[b] ?? 0;
        if (prevAngle < boxAng && curAngle >= boxAng && !kart.heldItem) {
          const boxKey = kart.lap * 10 + b;
          if (this.lastItemBoxIdx.get(kart.slotId) !== boxKey) {
            this.lastItemBoxIdx.set(kart.slotId, boxKey);
            kart.heldItem = this.rollItemForKart(kart);
          }
        }
      }

      // 红温自然缓慢衰减
      kart.tilt = Math.max(0, kart.tilt - 0.05);
    }

    // 统一排名结算
    const ranked = [...this.karts].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTick ?? 0) - (b.finishTick ?? 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    ranked.forEach((k, i) => {
      k.rank = i + 1;
    });

    // 当全部冲线或领跑冲线后超过 180 帧（3秒）结束比赛
    const firstFinish = this.karts.reduce<number | null>(
      (min, k) => (k.finishTick !== null ? (min === null ? k.finishTick : Math.min(min, k.finishTick)) : min),
      null
    );
    const allFinished = this.karts.every((k) => k.finished);
    if (allFinished || (firstFinish !== null && this.tick - firstFinish >= 180)) {
      this.finished = true;
      const pts = [10, 8, 6, 5, 4, 3, 2, 1];
      let alphaScore = 0;
      let betaScore = 0;
      for (const k of this.karts) {
        const p = pts[k.rank - 1] ?? 1;
        if (k.teamId === 'TEAM_ALPHA') alphaScore += p;
        else betaScore += p;
      }
      this.winnerTeam = alphaScore > betaScore ? 'TEAM_ALPHA' : betaScore > alphaScore ? 'TEAM_BETA' : 'DRAW';
    }

    return this.getSnapshot();
  }

  public getSnapshot(): KartRaceSnapshot {
    return {
      tick: this.tick,
      totalLaps: this.totalLaps,
      finished: this.finished,
      winnerTeam: this.winnerTeam,
      karts: this.karts.map((k) => ({ ...k })),
      recentChat: this.chatLog.slice(-12),
    };
  }
}
