export type KartBanterTrigger =
  | 'PRE_RACE'
  | 'OVERTAKE'
  | 'ITEM_HIT_ATTACKER'
  | 'ITEM_HIT_VICTIM'
  | 'SHIELD_BLOCK'
  | 'BOOST_FLEX'
  | 'SHORTCUT_FLEX'
  | 'FINAL_LAP'
  | 'FINISH_WIN'
  | 'FINISH_LOSS';

export interface KartBanterEvent {
  tick: number;
  slotId: string;
  codename: string;
  teamId: 'TEAM_ALPHA' | 'TEAM_BETA';
  trigger: KartBanterTrigger;
  visibility: 'public' | 'team';
  text: string;
  targetCodename?: string | undefined;
  isReply?: boolean | undefined;
}

const BANTER_POOLS: Record<KartBanterTrigger, readonly string[]> = {
  PRE_RACE: [
    '发车格站稳了，三圈后让你们吃我尾气！',
    '这破车也敢来跑霓虹环线？建议直接退赛！',
    '别一进发卡弯就撞墙，观众都录着呢！',
    '今天我的气运拉满，道具箱全是我的！',
    '前面几个先让你们跑五秒，省得说我欺负人！',
    '热身免了，一会儿谁先红温谁请客！',
  ],
  OVERTAKE: [
    '借过借过！{target} 你是在赛道上散步吗？',
    '尾灯看清楚了没 {target}？这叫弯道教学！',
    '{target} 方向盘不会打就换自动驾驶吧！',
    '轻松超车！{target} 你的车速表是不是坏了？',
    '内弯贴边超车，{target} 学着点！',
  ],
  ITEM_HIT_ATTACKER: [
    '吃我一发精准制导！{target} 空中转体漂亮吗？',
    '{target} 别跑那么快，送你一份电磁大礼包！',
    '哈哈哈哈 {target} 被我阴到了吧！爽！',
    '专门留着道具等你 {target}，减速慢慢开吧！',
    '瞄准第一名！{target} 给我下来吧！',
  ],
  ITEM_HIT_VICTIM: [
    '{target} 你个老六敢背后放冷枪？！给我等着！',
    '行！{target} 这笔账记下了，下个道具箱必炸你！',
    '有本事拼漂移啊 {target}，光靠道具算什么本事！',
    '心态炸了！{target} 你今天别想安稳冲线！',
    '啧！又被 {target} 阴了，这破护盾怎么不早来！',
  ],
  SHIELD_BLOCK: [
    '就这？相位护盾稳稳吃下 {target} 的偷袭！',
    '想阴我 {target}？提前开盾预判到你了！',
    '叮！{target} 你的追踪弹挠痒痒呢？',
    '谢谢 {target} 帮我测试护盾强度，拜拜咯！',
  ],
  BOOST_FLEX: [
    '超导氮气全开！后面全变成后视镜里的小黑点了！',
    '完美漂移小喷！这推背感太爽了！',
    '加速带连喷！谁能追上我这波极速？',
  ],
  SHORTCUT_FLEX: [
    '量子捷径切弯成功！笨蛋才走外圈！',
    '极限贴内弯进捷径，瞬间甩开两个身位！',
  ],
  FINAL_LAP: [
    '最后一圈了！所有人把压箱底的道具全交出来！',
    '决胜圈开启！谁敢拦我我撞谁！',
    '还剩最后一圈，准备见证极限反杀吧！',
  ],
  FINISH_WIN: [
    '冲线夺冠！回去多练练漂移和洗洗基因吧！',
    '三分多钟全程压制，第一名毫无悬念！',
    '收工！谢谢各位的道具烟花欢送！',
  ],
  FINISH_LOSS: [
    '要不是最后一圈被集火，第一名绝对是我的！',
    '这把纯属道具箱演我，下把必拆了你们！',
    '行，算你们运气好，马上开二番战！',
  ],
};

/**
 * 赛车全流程 Shuffle Bag 语言攻击引擎（零复读 + 冷却防刷屏）
 */
export class KartBanterEngine {
  private readonly usedIndices = new Map<KartBanterTrigger, Set<number>>();
  private readonly lastEmitTick = new Map<string, number>();

  public emit(input: {
    tick: number;
    slotId: string;
    codename: string;
    teamId: 'TEAM_ALPHA' | 'TEAM_BETA';
    trigger: KartBanterTrigger;
    targetCodename?: string | undefined;
    isReply?: boolean | undefined;
    rng: () => number;
    cooldownTicks?: number | undefined;
  }): KartBanterEvent | null {
    const cd = input.cooldownTicks ?? (input.trigger === 'PRE_RACE' || input.trigger === 'FINISH_WIN' || input.trigger === 'FINISH_LOSS' ? 0 : 150);
    const prevTick = this.lastEmitTick.get(input.slotId);
    if (cd > 0 && prevTick !== undefined && input.tick - prevTick < cd) {
      return null;
    }

    const pool = BANTER_POOLS[input.trigger];
    let used = this.usedIndices.get(input.trigger);
    if (!used) {
      used = new Set<number>();
      this.usedIndices.set(input.trigger, used);
    }
    if (used.size >= pool.length) {
      used.clear();
    }

    const avail: number[] = [];
    for (let i = 0; i < pool.length; i++) {
      if (!used.has(i)) avail.push(i);
    }
    const chosenIdx = avail[Math.floor(input.rng() * avail.length)] ?? 0;
    used.add(chosenIdx);

    const raw = pool[chosenIdx] ?? pool[0]!;
    const text = raw.replaceAll('{target}', input.targetCodename ?? '对手');
    this.lastEmitTick.set(input.slotId, input.tick);

    return {
      tick: input.tick,
      slotId: input.slotId,
      codename: input.codename,
      teamId: input.teamId,
      trigger: input.trigger,
      visibility: 'public',
      text,
      targetCodename: input.targetCodename,
      isReply: input.isReply,
    };
  }
}
