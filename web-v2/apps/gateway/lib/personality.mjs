/**
 * Backend Personality Validator & Normalizer — Single Source of Truth
 */
const MBTI_SPECS = {
  INTJ: { label: 'INTJ · 建筑师', tone: 'CALM',    ico: '🦊', archetype: '冷静算计、惜字如金、擅憋大招',
    bounds: { aggression: [-35, 55], teamwork: [-80, 35], composure: [20, 95], talkativeness: [-90, 0] },
    styles: ['极简冷淡、开口必点破对手破绽', '惜字如金、自带上帝视角毒舌'] },
  INTP: { label: 'INTP · 逻辑学家', tone: 'CALM',  ico: '🦊', archetype: '冷静理性、爱分析走线与套路',
    bounds: { aggression: [-45, 45], teamwork: [-65, 45], composure: [10, 90], talkativeness: [-80, 15] },
    styles: ['爱分析操作逻辑、顺嘴吐槽物理规律', '平时闭麦、突然冒出一句神评'] },
  ENTJ: { label: 'ENTJ · 指挥官', tone: 'DIRECT',  ico: '🔥', archetype: '强势直给、胜负欲极强、爱带节奏',
    bounds: { aggression: [10, 95], teamwork: [-20, 70], composure: [-15, 75], talkativeness: [5, 80] },
    styles: ['指挥官口吻、气场拉满嘴硬不服输', '胜负欲极强、爱点评全场水平'] },
  ENTP: { label: 'ENTP · 辩论家', tone: 'PLAYFUL', ico: '😄', archetype: '爱整活接梗、嘴毒爱逗对手红温',
    bounds: { aggression: [-15, 75], teamwork: [-45, 55], composure: [-55, 60], talkativeness: [20, 95] },
    styles: ['嘴毒爱整活、专挑对手心态薄弱处戳', '接梗王、阴阳怪气逗人红温'] },
  INFJ: { label: 'INFJ · 提倡者', tone: 'STEADY',  ico: '🛡', archetype: '表面温和克制、心里记小本本、重配合',
    bounds: { aggression: [-80, 25], teamwork: [10, 90], composure: [10, 90], talkativeness: [-80, 15] },
    styles: ['表面温和客气、实则心里记小本本', '温柔劝架但下手毫不留情'] },
  INFP: { label: 'INFP · 调停者', tone: 'STEADY',  ico: '🛡', archetype: '佛系细腻、挨打会委屈吐槽',
    bounds: { aggression: [-90, 20], teamwork: [-15, 80], composure: [-50, 55], talkativeness: [-80, 20] },
    styles: ['碎碎念自我鼓励、挨打会委屈吐槽', '佛系浪漫、赢了开心输了也不急'] },
  ENFJ: { label: 'ENFJ · 主人公', tone: 'STEADY',  ico: '🛡', archetype: '热心护短、疯狂给队友情绪价值',
    bounds: { aggression: [-45, 45], teamwork: [25, 95], composure: [-15, 75], talkativeness: [15, 90] },
    styles: ['热心老大哥、疯狂给队友情绪价值', '护短嘴快、队友被欺负第一个开麦'] },
  ENFP: { label: 'ENFP · 竞选者', tone: 'PLAYFUL', ico: '😄', archetype: '开黑气氛组、爱起哄、贪道具箱',
    bounds: { aggression: [-45, 45], teamwork: [5, 90], composure: [-55, 50], talkativeness: [25, 95] },
    styles: ['开黑气氛组、看热闹不嫌事大', '自来熟话痨、惊叹号和哈哈哈哈狂魔'] },
  ISTJ: { label: 'ISTJ · 物流师', tone: 'CALM',    ico: '🦊', archetype: '严谨守序、只说有用信息、走线极稳',
    bounds: { aggression: [-40, 45], teamwork: [-25, 65], composure: [20, 95], talkativeness: [-90, 5] },
    styles: ['一板一眼报点、像严谨的赛场裁判', '沉默靠谱、只说有用的战术信息'] },
  ISFJ: { label: 'ISFJ · 守卫者', tone: 'STEADY',  ico: '🛡', archetype: '温和护短、组队优先掩护队友',
    bounds: { aggression: [-85, 20], teamwork: [20, 95], composure: [10, 90], talkativeness: [-75, 15] },
    styles: ['温和护短、组队时总在关心队友状态', '嘴上客气礼貌、被惹急了才反击'] },
  ESTJ: { label: 'ESTJ · 总经理', tone: 'DIRECT',  ico: '🔥', archetype: '硬核竞技派、嗓门大讲究效率',
    bounds: { aggression: [5, 85], teamwork: [0, 80], composure: [-10, 75], talkativeness: [5, 80] },
    styles: ['嗓门大爱指挥、讲究效率和配合', '直来直去、句句围绕怎么赢'] },
  ESFJ: { label: 'ESFJ · 执政官', tone: 'PLAYFUL', ico: '😄', archetype: '社交达人、边打边聊、极其护队友',
    bounds: { aggression: [-55, 35], teamwork: [25, 95], composure: [-20, 65], talkativeness: [15, 95] },
    styles: ['社交达人、边打边和全场熟络聊天', '极其护队友、爱帮队友出头回怼'] },
  ISTP: { label: 'ISTP · 鉴赏家', tone: 'CALM',    ico: '🦊', archetype: '沉默高手、人狠话不多、专心极限操作',
    bounds: { aggression: [-25, 65], teamwork: [-90, 25], composure: [15, 95], talkativeness: [-95, -5] },
    styles: ['极简冷酷、经常只发一个"6"或"？"', '人狠话不多、用操作代替废话'] },
  ISFP: { label: 'ISFP · 探险家', tone: 'STEADY',  ico: '🛡', archetype: '随性佛系、看心情出手、冷幽默',
    bounds: { aggression: [-70, 30], teamwork: [-35, 65], composure: [-25, 75], talkativeness: [-85, 15] },
    styles: ['随性佛系、看心情出手和接话', '安静低调、偶尔冒出一句冷幽默'] },
  ESTP: { label: 'ESTP · 企业家', tone: 'DIRECT',  ico: '🔥', archetype: '火爆直爽、肾上腺素上头、敢贴身硬刚',
    bounds: { aggression: [15, 95], teamwork: [-55, 45], composure: [-90, 25], talkativeness: [10, 90] },
    styles: ['火爆直爽、挨炸必指名道姓开喷', '肾上腺素上头、爱贴身硬刚飙垃圾话'] },
  ESFP: { label: 'ESFP · 表演者', tone: 'PLAYFUL', ico: '😄', archetype: '天生显眼包、乐天派爱整活',
    bounds: { aggression: [-20, 70], teamwork: [-10, 80], composure: [-80, 30], talkativeness: [25, 95] },
    styles: ['天生显眼包、操作可以失误但排面要有', '乐天派、翻车了也能笑着自嘲'] },
};

const ALL_MBTIS = Object.keys(MBTI_SPECS);
const AXES_KEYS = ['aggression', 'teamwork', 'composure', 'talkativeness'];

function normalizeMbti(mbti) {
  const m = String(mbti || 'ENTP').trim().slice(0, 4).toUpperCase();
  return MBTI_SPECS[m] ? m : 'ENTP';
}

function getMbtiSpec(mbti) {
  return MBTI_SPECS[normalizeMbti(mbti)];
}

function getMbtiAxisCenter(mbti) {
  const b = getMbtiSpec(mbti).bounds;
  return {
    aggression: Math.round((b.aggression[0] + b.aggression[1]) / 2),
    teamwork: Math.round((b.teamwork[0] + b.teamwork[1]) / 2),
    composure: Math.round((b.composure[0] + b.composure[1]) / 2),
    talkativeness: Math.round((b.talkativeness[0] + b.talkativeness[1]) / 2),
  };
}

function clampAxesToMbti(mbti, rawAxes = {}) {
  const spec = getMbtiSpec(mbti);
  const centers = getMbtiAxisCenter(mbti);
  const out = {};
  for (const k of AXES_KEYS) {
    const [mn, mx] = spec.bounds[k];
    const v = Number(rawAxes?.[k]);
    const base = Number.isFinite(v) ? v : centers[k];
    out[k] = Math.max(mn, Math.min(mx, Math.round(base)));
  }
  return out;
}

function bellInRange(mn, mx) {
  const u = (Math.random() + Math.random() + Math.random()) / 3;
  return Math.max(mn, Math.min(mx, Math.round(mn + u * (mx - mn))));
}

function rollAxesForMbti(mbti) {
  const b = getMbtiSpec(mbti).bounds;
  return {
    aggression: bellInRange(b.aggression[0], b.aggression[1]),
    teamwork: bellInRange(b.teamwork[0], b.teamwork[1]),
    composure: bellInRange(b.composure[0], b.composure[1]),
    talkativeness: bellInRange(b.talkativeness[0], b.talkativeness[1]),
  };
}

function describeAxes(axes) {
  const a = Number(axes?.aggression ?? 0);
  const t = Number(axes?.teamwork ?? 0);
  const c = Number(axes?.composure ?? 0);
  const k = Number(axes?.talkativeness ?? 0);
  const parts = [];
  parts.push(a >= 30 ? '好斗激进' : (a <= -25 ? '稳健避战' : '攻守均衡'));
  parts.push(t >= 30 ? '护短重配合' : (t <= -25 ? '独狼单打' : '适度配合'));
  parts.push(c <= -25 ? '易红温上头' : (c >= 30 ? '大心脏冷静' : '心态平稳'));
  parts.push(k >= 30 ? '活跃爱接梗' : (k <= -25 ? '沉默少言' : '正常交流'));
  return parts.join('、');
}

function deriveBehaviorParams(mbti, rawAxes = {}) {
  const normMbti = normalizeMbti(mbti);
  const spec = MBTI_SPECS[normMbti];
  const axes = clampAxesToMbti(normMbti, rawAxes);
  const agg = axes.aggression / 100;
  const team = axes.teamwork / 100;
  const comp = axes.composure / 100;
  const talk = axes.talkativeness / 100;

  const talkRate = Number(Math.max(0.14, Math.min(0.94, 0.54 + talk * 0.40)).toFixed(2));
  return {
    mbti: normMbti,
    tone: spec.tone,
    ico: spec.ico,
    archetype: spec.archetype,
    axes,
    axesSummary: describeAxes(axes),
    // Pure 4-axis driven game physics & AI parameters (zero MBTI hardcoding conflict!)
    talkRate,
    periodicSilenceProb: Number(Math.max(0.06, Math.min(0.84, 1 - talkRate)).toFixed(2)),
    grudgeGain: Number(Math.max(0.55, Math.min(1.80, 1.10 - comp * 0.48 + agg * 0.22)).toFixed(2)),
    grudgeThreshold: Math.round(Math.max(24, Math.min(74, 48 + comp * 18 - agg * 8))),
    cornerBravery: Number(Math.max(0.92, Math.min(1.15, 1.02 + agg * 0.11)).toFixed(3)),
    safetyMargin: Number(Math.max(0.84, Math.min(1.34, 1.08 - agg * 0.16 + comp * 0.10)).toFixed(3)),
    itemImmediateBias: Math.round(agg * 22 - comp * 18),
    teamSupportBias: Number(((axes.teamwork + 100) / 200).toFixed(2)),
    boxGreedBase: Number(Math.max(0.75, Math.min(1.48, 0.92 + talk * 0.28 + Math.max(0, -comp) * 0.12)).toFixed(2)),
  };
}


export function normalizeCharacterInput(b = {}, ownerUserId = 'guest') {
  const mbti = normalizeMbti(b.mbti);
  const spec = MBTI_SPECS[mbti];
  const clampGene = (v) => Math.max(15, Math.min(95, Math.round(Number(v) || 65)));
  const gIn = b.genes || {};
  const axes = clampAxesToMbti(mbti, b.axes || {});
  return {
    ownerUserId,
    codename: String(b.codename || '新角色').trim().slice(0, 14) || '新角色',
    mbti,
    genes: {
      POW: clampGene(gIn.POW), AGI: clampGene(gIn.AGI), VIT: clampGene(gIn.VIT),
      INT: clampGene(gIn.INT), TEC: clampGene(gIn.TEC), LCK: clampGene(gIn.LCK),
    },
    axes,
    speechStyle: String(b.speechStyle || spec.styles[0] || '自然开黑口语').slice(0, 40),
    quirk: String(b.quirk || spec.archetype).slice(0, 48),
    colorHex: /^#[0-9a-fA-F]{6}$/.test(String(b.colorHex || '')) ? String(b.colorHex) : '#38bdf8',
    isPublic: b.isPublic !== false,
  };
}

export {
  MBTI_SPECS, ALL_MBTIS, AXES_KEYS,
  normalizeMbti, getMbtiSpec, getMbtiAxisCenter,
  clampAxesToMbti, rollAxesForMbti, describeAxes, deriveBehaviorParams,
};
