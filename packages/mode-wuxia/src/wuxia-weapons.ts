export const WUXIA_WEAPON_IDS = [
  'LONG_SWORD',    // 长剑：攻守兼备，连招流畅，满气远程剑气破防
  'DAGGER',        // 匕首：极致攻速，贴身连击与高速破防
  'SPEAR',         // 长枪：超长攻击距离，横扫千军控场
  'HEAVY_BLADE',   // 重刀：大开大合，高爆发劈砍与狂风必杀
  'WAR_HAMMER',    // 巨锤：重型破防压制，砸地冲击波击飞
  'THROWING_DART', // 飞镖：远程暗器拉扯，满气天女散花破防
] as const;

export type WuxiaWeaponId = (typeof WUXIA_WEAPON_IDS)[number];

export type WuxiaMoveSlot =
  | 'COMBO_1'      // A：起手轻击
  | 'COMBO_2'      // AA：二段连击
  | 'COMBO_3'      // AAA：三段收尾
  | 'GUARD_BREAK'  // 破防重击（无视格挡）
  | 'MINOR_ULT'    // 60% 怒气小绝招
  | 'RAGE_ULT';    // 100% 怒气大必杀

export interface WuxiaMoveSpec {
  slot: WuxiaMoveSlot;
  name: string;
  inputHint: string;
  damage: number;
  rangePx: number;
  arcRad: number;
  startupFrames: number;
  activeFrames: number;
  recoveryFrames: number;
  knockbackPx: number;
  rageCost: number;
  rageGain: number;
  guardBreak: boolean;
  isProjectile?: boolean | undefined;
}

export interface WuxiaWeaponProfile {
  id: WuxiaWeaponId;
  name: string;
  archetype: string;
  moveSpeedMult: number;
  color: string;
  moves: Record<WuxiaMoveSlot, WuxiaMoveSpec>;
}

export const WUXIA_WEAPONS: Record<WuxiaWeaponId, WuxiaWeaponProfile> = {
  LONG_SWORD: {
    id: 'LONG_SWORD',
    name: '青冥长剑',
    archetype: '攻守均衡 · 连招流畅',
    moveSpeedMult: 1.0,
    color: '#38bdf8',
    moves: {
      COMBO_1:     { slot: 'COMBO_1',     name: '惊鸿一瞥', inputHint: 'J',     damage: 55,  rangePx: 74,  arcRad: 1.4, startupFrames: 5,  activeFrames: 5,  recoveryFrames: 9,  knockbackPx: 22,  rageCost: 0,   rageGain: 10, guardBreak: false },
      COMBO_2:     { slot: 'COMBO_2',     name: '流云叠影', inputHint: 'JJ',    damage: 68,  rangePx: 78,  arcRad: 1.6, startupFrames: 5,  activeFrames: 5,  recoveryFrames: 10, knockbackPx: 28,  rageCost: 0,   rageGain: 12, guardBreak: false },
      COMBO_3:     { slot: 'COMBO_3',     name: '断水收锋', inputHint: 'JJJ',   damage: 92,  rangePx: 86,  arcRad: 1.8, startupFrames: 7,  activeFrames: 6,  recoveryFrames: 14, knockbackPx: 62,  rageCost: 0,   rageGain: 15, guardBreak: false },
      GUARD_BREAK: { slot: 'GUARD_BREAK', name: '孤鹤破云', inputHint: 'K',     damage: 105, rangePx: 88,  arcRad: 1.2, startupFrames: 10, activeFrames: 6,  recoveryFrames: 16, knockbackPx: 72,  rageCost: 0,   rageGain: 14, guardBreak: true },
      MINOR_ULT:   { slot: 'MINOR_ULT',   name: '青莲剑舞', inputHint: 'L(60%)',damage: 165, rangePx: 102, arcRad: 2.6, startupFrames: 8,  activeFrames: 10, recoveryFrames: 16, knockbackPx: 95,  rageCost: 60,  rageGain: 0,  guardBreak: false },
      RAGE_ULT:    { slot: 'RAGE_ULT',    name: '凤鸣九霄', inputHint: 'O(100%)',damage: 265, rangePx: 260, arcRad: 0.9, startupFrames: 12, activeFrames: 12, recoveryFrames: 20, knockbackPx: 150, rageCost: 100, rageGain: 0,  guardBreak: true, isProjectile: true },
    },
  },
  DAGGER: {
    id: 'DAGGER',
    name: '寒影匕首',
    archetype: '极致攻速 · 贴身连杀',
    moveSpeedMult: 1.16,
    color: '#a78bfa',
    moves: {
      COMBO_1:     { slot: 'COMBO_1',     name: '瞬影刺',   inputHint: 'J',     damage: 42,  rangePx: 54,  arcRad: 1.2, startupFrames: 3,  activeFrames: 4,  recoveryFrames: 6,  knockbackPx: 14,  rageCost: 0,   rageGain: 9,  guardBreak: false },
      COMBO_2:     { slot: 'COMBO_2',     name: '双蛇吐信', inputHint: 'JJ',    damage: 54,  rangePx: 58,  arcRad: 1.3, startupFrames: 3,  activeFrames: 4,  recoveryFrames: 7,  knockbackPx: 18,  rageCost: 0,   rageGain: 10, guardBreak: false },
      COMBO_3:     { slot: 'COMBO_3',     name: '掠影回旋', inputHint: 'JJJ',   damage: 78,  rangePx: 64,  arcRad: 2.2, startupFrames: 5,  activeFrames: 5,  recoveryFrames: 11, knockbackPx: 46,  rageCost: 0,   rageGain: 14, guardBreak: false },
      GUARD_BREAK: { slot: 'GUARD_BREAK', name: '鱼肠穿心', inputHint: 'K',     damage: 96,  rangePx: 66,  arcRad: 1.0, startupFrames: 7,  activeFrames: 5,  recoveryFrames: 13, knockbackPx: 58,  rageCost: 0,   rageGain: 14, guardBreak: true },
      MINOR_ULT:   { slot: 'MINOR_ULT',   name: '暗夜突袭', inputHint: 'L(60%)',damage: 155, rangePx: 88,  arcRad: 1.6, startupFrames: 6,  activeFrames: 8,  recoveryFrames: 14, knockbackPx: 80,  rageCost: 60,  rageGain: 0,  guardBreak: true },
      RAGE_ULT:    { slot: 'RAGE_ULT',    name: '幽冥绝杀', inputHint: 'O(100%)',damage: 275, rangePx: 96,  arcRad: 2.8, startupFrames: 9,  activeFrames: 14, recoveryFrames: 18, knockbackPx: 135, rageCost: 100, rageGain: 0,  guardBreak: true },
    },
  },
  SPEAR: {
    id: 'SPEAR',
    name: '龙胆长枪',
    archetype: '超长距离 · 横扫控场',
    moveSpeedMult: 0.96,
    color: '#34d399',
    moves: {
      COMBO_1:     { slot: 'COMBO_1',     name: '平沙直刺', inputHint: 'J',     damage: 58,  rangePx: 108, arcRad: 0.9, startupFrames: 6,  activeFrames: 5,  recoveryFrames: 10, knockbackPx: 30,  rageCost: 0,   rageGain: 10, guardBreak: false },
      COMBO_2:     { slot: 'COMBO_2',     name: '回马挑枪', inputHint: 'JJ',    damage: 72,  rangePx: 114, arcRad: 1.2, startupFrames: 6,  activeFrames: 6,  recoveryFrames: 11, knockbackPx: 38,  rageCost: 0,   rageGain: 12, guardBreak: false },
      COMBO_3:     { slot: 'COMBO_3',     name: '横扫千军', inputHint: 'JJJ',   damage: 98,  rangePx: 122, arcRad: 2.5, startupFrames: 8,  activeFrames: 7,  recoveryFrames: 15, knockbackPx: 78,  rageCost: 0,   rageGain: 16, guardBreak: false },
      GUARD_BREAK: { slot: 'GUARD_BREAK', name: '破甲钻心', inputHint: 'K',     damage: 112, rangePx: 126, arcRad: 0.8, startupFrames: 11, activeFrames: 6,  recoveryFrames: 17, knockbackPx: 86,  rageCost: 0,   rageGain: 15, guardBreak: true },
      MINOR_ULT:   { slot: 'MINOR_ULT',   name: '狂龙穿心', inputHint: 'L(60%)',damage: 172, rangePx: 138, arcRad: 1.4, startupFrames: 9,  activeFrames: 10, recoveryFrames: 17, knockbackPx: 110, rageCost: 60,  rageGain: 0,  guardBreak: true },
      RAGE_ULT:    { slot: 'RAGE_ULT',    name: '伏龙翔天', inputHint: 'O(100%)',damage: 270, rangePx: 150, arcRad: 3.1, startupFrames: 12, activeFrames: 14, recoveryFrames: 22, knockbackPx: 165, rageCost: 100, rageGain: 0,  guardBreak: true },
    },
  },
  HEAVY_BLADE: {
    id: 'HEAVY_BLADE',
    name: '斩岳重刀',
    archetype: '大开大合 · 狂风压制',
    moveSpeedMult: 0.90,
    color: '#ff4560',
    moves: {
      COMBO_1:     { slot: 'COMBO_1',     name: '劈山断石', inputHint: 'J',     damage: 74,  rangePx: 88,  arcRad: 1.7, startupFrames: 8,  activeFrames: 6,  recoveryFrames: 12, knockbackPx: 38,  rageCost: 0,   rageGain: 12, guardBreak: false },
      COMBO_2:     { slot: 'COMBO_2',     name: '斜月横斩', inputHint: 'JJ',    damage: 88,  rangePx: 94,  arcRad: 2.0, startupFrames: 8,  activeFrames: 6,  recoveryFrames: 13, knockbackPx: 46,  rageCost: 0,   rageGain: 14, guardBreak: false },
      COMBO_3:     { slot: 'COMBO_3',     name: '裂地重劈', inputHint: 'JJJ',   damage: 118, rangePx: 98,  arcRad: 1.6, startupFrames: 10, activeFrames: 7,  recoveryFrames: 17, knockbackPx: 88,  rageCost: 0,   rageGain: 18, guardBreak: true },
      GUARD_BREAK: { slot: 'GUARD_BREAK', name: '单刀劈马', inputHint: 'K',     damage: 128, rangePx: 96,  arcRad: 1.5, startupFrames: 12, activeFrames: 7,  recoveryFrames: 18, knockbackPx: 98,  rageCost: 0,   rageGain: 16, guardBreak: true },
      MINOR_ULT:   { slot: 'MINOR_ULT',   name: '惊雷旋斩', inputHint: 'L(60%)',damage: 185, rangePx: 112, arcRad: 3.1, startupFrames: 10, activeFrames: 11, recoveryFrames: 18, knockbackPx: 120, rageCost: 60,  rageGain: 0,  guardBreak: false },
      RAGE_ULT:    { slot: 'RAGE_ULT',    name: '血风乱舞', inputHint: 'O(100%)',damage: 295, rangePx: 128, arcRad: 3.1, startupFrames: 13, activeFrames: 15, recoveryFrames: 24, knockbackPx: 180, rageCost: 100, rageGain: 0,  guardBreak: true },
    },
  },
  WAR_HAMMER: {
    id: 'WAR_HAMMER',
    name: '震天巨锤',
    archetype: '极致重击 · 砸地击飞',
    moveSpeedMult: 0.84,
    color: '#fbbf24',
    moves: {
      COMBO_1:     { slot: 'COMBO_1',     name: '金刚横砸', inputHint: 'J',     damage: 85,  rangePx: 76,  arcRad: 1.8, startupFrames: 10, activeFrames: 6,  recoveryFrames: 15, knockbackPx: 52,  rageCost: 0,   rageGain: 14, guardBreak: false },
      COMBO_2:     { slot: 'COMBO_2',     name: '铜鼓重撞', inputHint: 'JJ',    damage: 102, rangePx: 82,  arcRad: 2.0, startupFrames: 11, activeFrames: 7,  recoveryFrames: 16, knockbackPx: 68,  rageCost: 0,   rageGain: 15, guardBreak: true },
      COMBO_3:     { slot: 'COMBO_3',     name: '泰山压顶', inputHint: 'JJJ',   damage: 138, rangePx: 94,  arcRad: 3.1, startupFrames: 13, activeFrames: 8,  recoveryFrames: 20, knockbackPx: 115, rageCost: 0,   rageGain: 18, guardBreak: true },
      GUARD_BREAK: { slot: 'GUARD_BREAK', name: '金钟震裂', inputHint: 'K',     damage: 145, rangePx: 92,  arcRad: 2.4, startupFrames: 14, activeFrames: 8,  recoveryFrames: 20, knockbackPx: 130, rageCost: 0,   rageGain: 18, guardBreak: true },
      MINOR_ULT:   { slot: 'MINOR_ULT',   name: '焚雷震八方', inputHint: 'L(60%)',damage: 198, rangePx: 124, arcRad: 3.1, startupFrames: 12, activeFrames: 10, recoveryFrames: 20, knockbackPx: 150, rageCost: 60,  rageGain: 0,  guardBreak: true },
      RAGE_ULT:    { slot: 'RAGE_ULT',    name: '天崩地裂', inputHint: 'O(100%)',damage: 320, rangePx: 152, arcRad: 3.1, startupFrames: 15, activeFrames: 14, recoveryFrames: 25, knockbackPx: 210, rageCost: 100, rageGain: 0,  guardBreak: true },
    },
  },
  THROWING_DART: {
    id: 'THROWING_DART',
    name: '玄铁飞镖',
    archetype: '远程暗器 · 游走风筝',
    moveSpeedMult: 1.12,
    color: '#f472b6',
    moves: {
      COMBO_1:     { slot: 'COMBO_1',     name: '疾风镖',   inputHint: 'J',     damage: 38,  rangePx: 260, arcRad: 0.4, startupFrames: 5,  activeFrames: 4,  recoveryFrames: 10, knockbackPx: 16,  rageCost: 0,   rageGain: 8,  guardBreak: false, isProjectile: true },
      COMBO_2:     { slot: 'COMBO_2',     name: '双星连镖', inputHint: 'JJ',    damage: 48,  rangePx: 270, arcRad: 0.5, startupFrames: 5,  activeFrames: 4,  recoveryFrames: 11, knockbackPx: 20,  rageCost: 0,   rageGain: 10, guardBreak: false, isProjectile: true },
      COMBO_3:     { slot: 'COMBO_3',     name: '三星追魂', inputHint: 'JJJ',   damage: 66,  rangePx: 280, arcRad: 0.7, startupFrames: 7,  activeFrames: 5,  recoveryFrames: 14, knockbackPx: 34,  rageCost: 0,   rageGain: 12, guardBreak: false, isProjectile: true },
      GUARD_BREAK: { slot: 'GUARD_BREAK', name: '雷神透骨锥', inputHint: 'K',   damage: 88,  rangePx: 290, arcRad: 0.4, startupFrames: 9,  activeFrames: 5,  recoveryFrames: 16, knockbackPx: 55,  rageCost: 0,   rageGain: 14, guardBreak: true,  isProjectile: true },
      MINOR_ULT:   { slot: 'MINOR_ULT',   name: '八方飞蝗', inputHint: 'L(60%)',damage: 145, rangePx: 280, arcRad: 3.1, startupFrames: 8,  activeFrames: 8,  recoveryFrames: 16, knockbackPx: 72,  rageCost: 60,  rageGain: 0,  guardBreak: false, isProjectile: true },
      RAGE_ULT:    { slot: 'RAGE_ULT',    name: '落樱漫天', inputHint: 'O(100%)',damage: 245, rangePx: 320, arcRad: 1.4, startupFrames: 11, activeFrames: 12, recoveryFrames: 20, knockbackPx: 125, rageCost: 100, rageGain: 0,  guardBreak: true,  isProjectile: true },
    },
  },
};
