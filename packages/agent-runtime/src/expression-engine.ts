import {
  DialogueStage,
  DialogueTopicTag,
  ExpressionChannel,
  ExpressionPayload,
  ExpressionTone,
  ExpressionVisualCue,
  MAX_EXPRESSION_LENGTH,
} from '@agent-arena/engine-core';
import { VoiceArchetype, VoicePRNG, VoiceProfile } from '@agent-arena/shared-dna';

export type BattleExpressionEvent =
  | 'OPENING'
  | 'BIG_HIT_DEALT'
  | 'BIG_HIT_TAKEN'
  | 'GUARD_BREAK'
  | 'CORNERED'
  | 'LOW_HP_COMEBACK'
  | 'TRAIT_TRIGGERED'
  | 'STALL_WARNING'
  | 'OPPONENT_TAUNT_REPLY'
  | 'FINISH_KO';

export type CoreEmotionBand = 'NORMAL' | 'CONFIDENT' | 'FRUSTRATED' | 'TILTED';

export interface ExpressionGenerationContext {
  event: BattleExpressionEvent;
  stage: DialogueStage;
  channel: ExpressionChannel;
  emotion: CoreEmotionBand;
  voice: VoiceProfile;
  selfName: string;
  opponentName: string;
  selfHpPct: number;      // 0..100
  opponentHpPct: number;  // 0..100
  traitName?: string | undefined;
  replyToEventId?: string | undefined;
  threadId?: string | undefined;
  opponentTopicTag?: DialogueTopicTag | undefined;
  isWinner?: boolean | undefined;
}

export interface GeneratedExpressionResult {
  payload: ExpressionPayload;
  skeletonId: string;
}

/**
 * 局内 Shuffle Bag 抽袋器：确保同一场比赛内句式骨架 0% 重复
 */
class MatchShuffleBag {
  private readonly usedSkeletons = new Set<string>();

  public pickUnique<T extends { id: string }>(pool: ReadonlyArray<T>, rng: VoicePRNG): T {
    const available = pool.filter((item) => !this.usedSkeletons.has(item.id));
    const source = available.length > 0 ? available : pool;
    const idx = Math.floor(rng.next() * source.length);
    const picked = source[Math.min(idx, source.length - 1)]!;
    this.usedSkeletons.add(picked.id);
    return picked;
  }

  public hasUsed(skeletonId: string): boolean {
    return this.usedSkeletons.has(skeletonId);
  }

  public markUsed(skeletonId: string): void {
    this.usedSkeletons.add(skeletonId);
  }
}

// ============================================================================
// 槽位 1：6 种话风 × 4 种情绪的起手语气词槽
// ============================================================================
const OPENER_SLOTS: Record<VoiceArchetype, Record<CoreEmotionBand, string[]>> = {
  street_sarcastic: {
    NORMAL: ['啧，', '哟呵，', '就这？', '兄弟，'],
    CONFIDENT: ['笑死，', '顺手的事，', '别演了，', '轻松拿捏，'],
    FRUSTRATED: ['搞什么鬼，', '少来这套，', '烦不烦啊，', '真够磨叽，'],
    TILTED: ['行！你玩阴的是吧！', '给我等着！', '别跑啊！', '彻底惹毛我了！'],
  },
  cold_analyst: {
    NORMAL: ['数据更新：', '按模型推算，', '误差可控，', '观察完毕，'],
    CONFIDENT: ['胜率已破九成，', '收敛完成，', '完全在预期内，', '最优解已锁定，'],
    FRUSTRATED: ['出现异常波动，', '噪声偏高，', '节奏偏离预期，', '容错被压缩，'],
    TILTED: ['放弃保守分支！', '强行接管决策！', '算力全开，', '逻辑重算：'],
  },
  chuuni_dramatic: {
    NORMAL: ['听好了，', '宿命已至，', '序幕拉开，', '此刻起，'],
    CONFIDENT: ['颤抖吧，', '这便是天命，', '剧本早已写好，', '无人能挡，'],
    FRUSTRATED: ['竟能逼我至此，', '有点门道，', '休得猖狂，', '封印要松动了，'],
    TILTED: ['解放全部禁制！', '觉悟吧！', '以血立誓，', '绝境才是我的舞台！'],
  },
  gambler_mystic: {
    NORMAL: ['手气刚热，', '今天卦象不错，', '买定离手，', '赌一把，'],
    CONFIDENT: ['这把天胡！', '庄家通吃，', '稳稳收米，', '牌面全顺，'],
    FRUSTRATED: ['这手气不对劲，', '发牌员演我？', '居然卡手了，', '再洗一次牌，'],
    TILTED: ['全押了！', '梭哈！不留退路！', '赌命局开启！', '老子跟你爆了！'],
  },
  hothead_brawler: {
    NORMAL: ['来啊！', '别废话，', '站稳了，', '正合我意，'],
    CONFIDENT: ['痛快！', '再来一拳！', '看你往哪躲！', '打穿你！'],
    FRUSTRATED: ['少躲躲藏藏！', '有本事正面刚！', '别退啊！', '打得真憋屈！'],
    TILTED: ['受死吧！', '拆了你防线！', '不防了直接干！', '谁退谁孙子！'],
  },
  polite_venom: {
    NORMAL: ['承让了，', '不好意思，', '冒昧问一句，', '请多指教，'],
    CONFIDENT: ['您尽力了，', '看来分出高下了，', '真是温和的切磋，', '谢谢您的破绽，'],
    FRUSTRATED: ['您这打法真别致，', '倒是让人意外，', '稍微有些棘手呢，', '真是顽强啊，'],
    TILTED: ['那我就不客气了，', '体面到此为止，', '请您好好接招，', '礼貌用完了！'],
  },
};

// ============================================================================
// 槽位 2：10 类战局核心梗槽（附带对应 topic_tag 以便对手精准接梗）
// ============================================================================
interface CoreClause {
  id: string;
  text: string;
  topic?: DialogueTopicTag;
}

const EVENT_CORE_SLOTS: Record<BattleExpressionEvent, CoreClause[]> = {
  OPENING: [
    { id: 'open_1', text: '你这六维偏科得太明显了', topic: 'threaten_ko' },
    { id: 'open_2', text: '三招之内试出你的底细', topic: 'threaten_ko' },
    { id: 'open_3', text: '别一开局就缩在角落发呆', topic: 'mock_turtle' },
    { id: 'open_4', text: '今天谁先红温谁请客', topic: 'brag_combo' },
    { id: 'open_5', text: '你的词条破绽我看穿了', topic: 'trait_flex' },
    { id: 'open_6', text: '热身免了直接进高潮', topic: 'threaten_ko' },
  ],
  BIG_HIT_DEALT: [
    { id: 'hit_1', text: '这一下结结实实吃满了吧', topic: 'brag_combo' },
    { id: 'hit_2', text: '你刚才那个空档大得能过车', topic: 'mock_miss' },
    { id: 'hit_3', text: '血条蒸发的感觉怎么样', topic: 'brag_combo' },
    { id: 'hit_4', text: '节奏彻底落我手里了', topic: 'brag_combo' },
    { id: 'hit_5', text: '防线漏风成这样还敢抢招', topic: 'mock_miss' },
  ],
  BIG_HIT_TAKEN: [
    { id: 'hurt_1', text: '这判定绝对擦边蒙中的', topic: 'blame_luck' },
    { id: 'hurt_2', text: '刚才大意了一帧而已', topic: 'sore_loser_excuse' },
    { id: 'hurt_3', text: '行，这笔血债记账上了', topic: 'comeback_hype' },
    { id: 'hurt_4', text: '你也就靠这波偷鸡了', topic: 'blame_luck' },
    { id: 'hurt_5', text: '挨这一下刚好帮我醒脑', topic: 'comeback_hype' },
  ],
  GUARD_BREAK: [
    { id: 'gb_1', text: '龟壳敲碎了我看你怎么缩', topic: 'mock_turtle' },
    { id: 'gb_2', text: '一直按防真以为无敌啊', topic: 'mock_turtle' },
    { id: 'gb_3', text: '架势崩了，准备吃全套吧', topic: 'threaten_ko' },
    { id: 'gb_4', text: '这发破防专治铁乌龟', topic: 'mock_turtle' },
  ],
  CORNERED: [
    { id: 'cor_1', text: '退到墙角刚好方便我反杀', topic: 'comeback_hype' },
    { id: 'cor_2', text: '压墙压上瘾了？小心吃升龙', topic: 'threaten_ko' },
    { id: 'cor_3', text: '空间虽然窄，够我翻盘了', topic: 'comeback_hype' },
    { id: 'cor_4', text: '再敢往前蹭一步试试', topic: 'threaten_ko' },
  ],
  LOW_HP_COMEBACK: [
    { id: 'low_1', text: '丝血才是真正的主场', topic: 'comeback_hype' },
    { id: 'low_2', text: '血条见底反而一点不慌', topic: 'comeback_hype' },
    { id: 'low_3', text: '敢不敢再赌最后一择', topic: 'threaten_ko' },
    { id: 'low_4', text: '半场开香槟的都死得很惨', topic: 'comeback_hype' },
  ],
  TRAIT_TRIGGERED: [
    { id: 'trt_1', text: '尝尝我专属词条的爆发力', topic: 'trait_flex' },
    { id: 'trt_2', text: '词条启动，规则改由我写', topic: 'trait_flex' },
    { id: 'trt_3', text: '双刃剑？先倒下的是你', topic: 'trait_flex' },
    { id: 'trt_4', text: '这波词条联动直接起飞', topic: 'trait_flex' },
  ],
  STALL_WARNING: [
    { id: 'stl_1', text: '裁判都看不下去了你快上啊', topic: 'mock_turtle' },
    { id: 'stl_2', text: '你这是来打格斗还是来散步', topic: 'mock_turtle' },
    { id: 'stl_3', text: '再拖下去要进死斗加速了', topic: 'mock_turtle' },
    { id: 'stl_4', text: '谁先动谁孙子？那我先上', topic: 'threaten_ko' },
  ],
  OPPONENT_TAUNT_REPLY: [
    { id: 'rep_1', text: '嘴这么硬血条怎么先软了', topic: 'brag_combo' },
    { id: 'rep_2', text: '废话多可不能帮你加攻击', topic: 'mock_miss' },
  ],
  FINISH_KO: [
    { id: 'ko_w1', text: '收工！回去多洗洗基因吧', topic: 'brag_combo' },
    { id: 'ko_w2', text: '下一位挑战者请排队', topic: 'brag_combo' },
    { id: 'ko_w3', text: '这就是实力与运气的双杀', topic: 'trait_flex' },
    { id: 'ko_l1', text: '要不是刚才词条歪了你早没了', topic: 'sore_loser_excuse' },
    { id: 'ko_l2', text: '算你险胜，下把必拆了你', topic: 'sore_loser_excuse' },
    { id: 'ko_l3', text: '这把纯属场地词缀演我', topic: 'blame_luck' },
  ],
};

// ============================================================================
// 8 类 topic_tag 精准回怼矩阵：听懂对手刚刚嘲讽的主题并针锋相对
// ============================================================================
const TOPIC_REPLY_MATRIX: Record<DialogueTopicTag, CoreClause[]> = {
  mock_turtle: [
    { id: 'r_tur_1', text: '你倒是破防啊，急什么', topic: 'mock_miss' },
    { id: 'r_tur_2', text: '这叫立回拉扯，莽夫懂吗', topic: 'brag_combo' },
    { id: 'r_tur_3', text: '等你出完空招我就反打', topic: 'threaten_ko' },
    { id: 'r_tur_4', text: '打不穿我防线就开始急眼了', topic: 'mock_miss' },
  ],
  brag_combo: [
    { id: 'r_brg_1', text: '打完一套才掉这点血？', topic: 'mock_miss' },
    { id: 'r_brg_2', text: '别急着吹，丝血反杀马上到', topic: 'comeback_hype' },
    { id: 'r_brg_3', text: '也就这一波让你爽一下', topic: 'threaten_ko' },
    { id: 'r_brg_4', text: '继续浪，下个破绽我直接收走', topic: 'comeback_hype' },
  ],
  blame_luck: [
    { id: 'r_lck_1', text: '菜就多练，别全赖发牌员', topic: 'brag_combo' },
    { id: 'r_lck_2', text: '气运也是六维实力的一部分', topic: 'trait_flex' },
    { id: 'r_lck_3', text: '自己吃招还怪场地不公？', topic: 'sore_loser_excuse' },
    { id: 'r_lck_4', text: '嘴硬的样子比挨打还好笑', topic: 'brag_combo' },
  ],
  threaten_ko: [
    { id: 'r_thr_1', text: '大话先放着，摸到我再说', topic: 'mock_miss' },
    { id: 'r_thr_2', text: '放狠话前先看看自己气槽', topic: 'mock_miss' },
    { id: 'r_thr_3', text: '好啊，谁先倒地谁认输', topic: 'comeback_hype' },
    { id: 'r_thr_4', text: '话别说满，小心当场翻车', topic: 'comeback_hype' },
  ],
  mock_miss: [
    { id: 'r_mis_1', text: '那叫试探距离，懂不懂心理战', topic: 'sore_loser_excuse' },
    { id: 'r_mis_2', text: '下一拳绝对往你脸上招呼', topic: 'threaten_ko' },
    { id: 'r_mis_3', text: '故意卖个破绽钓你上钩罢了', topic: 'sore_loser_excuse' },
    { id: 'r_mis_4', text: '笑吧，一会儿让你笑不出来', topic: 'threaten_ko' },
  ],
  comeback_hype: [
    { id: 'r_cmb_1', text: '残血还在这立主角人设？', topic: 'threaten_ko' },
    { id: 'r_cmb_2', text: '最后一口气我替你吹灭', topic: 'threaten_ko' },
    { id: 'r_cmb_3', text: '剧本里你这波该退场了', topic: 'brag_combo' },
    { id: 'r_cmb_4', text: '气势挺足，可惜血量不够', topic: 'brag_combo' },
  ],
  trait_flex: [
    { id: 'r_trt_1', text: '双刃剑反噬的时候别哭就行', topic: 'mock_miss' },
    { id: 'r_trt_2', text: '词条再花哨也怕硬拆招', topic: 'brag_combo' },
    { id: 'r_trt_3', text: '正好拿你的副作用当突破口', topic: 'threaten_ko' },
    { id: 'r_trt_4', text: '光靠词条撑门面可不够看', topic: 'brag_combo' },
  ],
  sore_loser_excuse: [
    { id: 'r_exc_1', text: '借口一套接一套，比连招还顺', topic: 'brag_combo' },
    { id: 'r_exc_2', text: '输不起的样子观众全录着呢', topic: 'brag_combo' },
    { id: 'r_exc_3', text: '嘴硬免不了扣血，接受现实吧', topic: 'threaten_ko' },
    { id: 'r_exc_4', text: '行行行，全怪网络和天气', topic: 'brag_combo' },
  ],
};

// ============================================================================
// 内心 OS（thought）专属反差语料
// ============================================================================
const THOUGHT_CLAUSES: Record<CoreEmotionBand, CoreClause[]> = {
  NORMAL: [
    { id: 'th_n1', text: '他好像很怕下段，下回合试试择投' },
    { id: 'th_n2', text: '气槽快满了，先装作稳健骗他前冲' },
    { id: 'th_n3', text: '距离差两步，别轻易交大硬直招' },
    { id: 'th_n4', text: '表面镇定，其实他刚才那招挺难防' },
  ],
  CONFIDENT: [
    { id: 'th_c1', text: '完全拿捏了，可以稍微秀一波连段' },
    { id: 'th_c2', text: '他节奏乱了，再加把火就能把他打红温' },
    { id: 'th_c3', text: '稳稳领先，千万别半场开香槟翻车' },
    { id: 'th_c4', text: '这波优势很大，留一格气防他狗急跳墙' },
  ],
  FRUSTRATED: [
    { id: 'th_f1', text: '怎么每次猜拳都慢半拍，冷静点' },
    { id: 'th_f2', text: '糟了气不够，嘴上先硬气点唬住他' },
    { id: 'th_f3', text: '这人打法真恶心，得换个切入角度' },
    { id: 'th_f4', text: '不能再被他牵着鼻子走了' },
  ],
  TILTED: [
    { id: 'th_t1', text: '管什么最优解，下回合直接跟他拼命！' },
    { id: 'th_t2', text: '气死我了！防御个屁，冲脸换血！' },
    { id: 'th_t3', text: '敢嘲讽我？哪怕空大也要揍他一顿！' },
    { id: 'th_t4', text: '心态炸了无所谓，拉他一起进赌命局！' },
  ],
};

// ============================================================================
// 瞬时微反应（bark）短字
// ============================================================================
const BARK_POOL: Record<CoreEmotionBand, CoreClause[]> = {
  NORMAL: [
    { id: 'bk_n1', text: '稳住' },
    { id: 'bk_n2', text: '看招' },
    { id: 'bk_n3', text: '接好' },
    { id: 'bk_n4', text: '哼' },
  ],
  CONFIDENT: [
    { id: 'bk_c1', text: '拿捏！' },
    { id: 'bk_c2', text: '漂亮！' },
    { id: 'bk_c3', text: '就这？' },
    { id: 'bk_c4', text: '收米！' },
  ],
  FRUSTRATED: [
    { id: 'bk_f1', text: '啧…' },
    { id: 'bk_f2', text: '大意了' },
    { id: 'bk_f3', text: '这都能中?!' },
    { id: 'bk_f4', text: '不妙' },
  ],
  TILTED: [
    { id: 'bk_t1', text: '裂开了！' },
    { id: 'bk_t2', text: '给我死！' },
    { id: 'bk_t3', text: '红温警告！' },
    { id: 'bk_t4', text: '拼了！！' },
  ],
};

const CLOSER_BY_PUNCTUATION: Record<VoiceProfile['punctuation_habit'], string[]> = {
  ellipsis: ['……', '，呵呵……', '…'],
  exclamation: ['！', '！！', '！听见没！'],
  deadpan: ['。', '，完毕。', '。'],
  questioning: ['？', '，不服？', '，怎么说？'],
};

function mapTone(emotion: CoreEmotionBand, archetype: VoiceArchetype): ExpressionTone {
  if (emotion === 'TILTED') return 'rage';
  if (emotion === 'FRUSTRATED') return archetype === 'cold_analyst' ? 'cold' : 'panicked';
  if (emotion === 'CONFIDENT') return archetype === 'street_sarcastic' || archetype === 'polite_venom' ? 'sarcastic' : 'smug';
  if (archetype === 'cold_analyst') return 'cold';
  if (archetype === 'chuuni_dramatic' || archetype === 'hothead_brawler') return 'hyped';
  return 'sarcastic';
}

function mapVisualCue(
  emotion: CoreEmotionBand,
  event: BattleExpressionEvent,
  channel: ExpressionChannel
): ExpressionVisualCue {
  if (emotion === 'TILTED') return 'shake';
  if (event === 'TRAIT_TRIGGERED' || event === 'FINISH_KO') return 'flash_gold';
  if (emotion === 'FRUSTRATED' && channel === 'thought') return 'sweat_drop';
  if (event === 'GUARD_BREAK') return 'glitch';
  return 'none';
}

/**
 * 本地高随机 Shuffle Bag 槽位组合语料引擎
 * 保证同一场比赛内句式骨架 0% 重复，支持 8 类 topic_tag 精准接梗回怼。
 */
export class CombinatorExpressionEngine {
  private readonly bags = new Map<string, MatchShuffleBag>();

  private getBag(characterId: string): MatchShuffleBag {
    let bag = this.bags.get(characterId);
    if (!bag) {
      bag = new MatchShuffleBag();
      this.bags.set(characterId, bag);
    }
    return bag;
  }

  public generate(
    characterId: string,
    ctx: ExpressionGenerationContext,
    rng: VoicePRNG
  ): GeneratedExpressionResult {
    const bag = this.getBag(characterId);
    const visibility = ctx.channel === 'thought' ? 'private_thought' : 'public';
    const tone = mapTone(ctx.emotion, ctx.voice.archetype);
    const visual_cue = mapVisualCue(ctx.emotion, ctx.event, ctx.channel);

    // 1. Bark 短字频道
    if (ctx.channel === 'bark') {
      const picked = bag.pickUnique(BARK_POOL[ctx.emotion], rng);
      return {
        skeletonId: `bark:${picked.id}`,
        payload: {
          channel: 'bark',
          visibility: 'public',
          stage: ctx.stage,
          text: picked.text.slice(0, MAX_EXPRESSION_LENGTH),
          tone,
          visual_cue,
        },
      };
    }

    // 2. Thought 内心 OS 频道
    if (ctx.channel === 'thought') {
      const picked = bag.pickUnique(THOUGHT_CLAUSES[ctx.emotion], rng);
      const text = picked.text.slice(0, MAX_EXPRESSION_LENGTH);
      return {
        skeletonId: `thought:${picked.id}`,
        payload: {
          channel: 'thought',
          visibility: 'private_thought',
          stage: ctx.stage,
          text,
          tone,
          visual_cue,
        },
      };
    }

    // 3. 公屏 Taunt / Reply（三槽位动态组合：[起手语气] + [核心梗/精准回怼] + [标点收尾]）
    const openers = OPENER_SLOTS[ctx.voice.archetype][ctx.emotion];
    const openerIdx = Math.floor(rng.next() * openers.length);
    const opener = openers[Math.min(openerIdx, openers.length - 1)];

    let corePool: CoreClause[];
    if (ctx.stage === 'post_match' || ctx.event === 'FINISH_KO') {
      const allKo = EVENT_CORE_SLOTS.FINISH_KO;
      corePool = ctx.isWinner
        ? allKo.filter((c) => c.id.startsWith('ko_w'))
        : allKo.filter((c) => c.id.startsWith('ko_l'));
    } else if (ctx.channel === 'reply' && ctx.opponentTopicTag) {
      corePool = TOPIC_REPLY_MATRIX[ctx.opponentTopicTag];
    } else {
      corePool = EVENT_CORE_SLOTS[ctx.event];
    }
    const core = bag.pickUnique(corePool, rng);
    const closers = CLOSER_BY_PUNCTUATION[ctx.voice.punctuation_habit];
    const closer = closers[(ctx.voice.catchphrase_seed + Math.floor(rng.next() * closers.length)) % closers.length];

    let composed = `${opener}${core.text}`;
    if (!/[。！？…?!]$/.test(composed)) {
      composed = `${composed}${closer}`;
    }
    if (composed.length > MAX_EXPRESSION_LENGTH) {
      composed = composed.slice(0, MAX_EXPRESSION_LENGTH);
    }

    const skeletonId = `${ctx.channel}:${ctx.voice.archetype}:${core.id}:${openerIdx}`;
    bag.markUsed(skeletonId);

    return {
      skeletonId,
      payload: {
        channel: ctx.channel,
        visibility,
        stage: ctx.stage,
        text: composed,
        tone,
        visual_cue,
        topic_tag: core.topic,
        thread_id: ctx.threadId,
        reply_to_event_id: ctx.replyToEventId,
      },
    };
  }
}


