import { WuxiaWeaponId } from './wuxia-weapons.js';

export interface PlatformPillar {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface PlatformPickup {
  id: string;
  x: number;
  y: number;
  kind: 'HEAL_JAR' | 'ATK_BUFF' | 'DEF_BUFF' | 'WEAPON_RACK';
  weaponId?: WuxiaWeaponId | undefined;
  respawnTicks: number;
}

export interface SkyPlatformMapSpec {
  id: string;
  name: string;
  width: number;
  height: number;
  /** 可立足大平台边界（超出即坠落悬崖 Ring-Out！） */
  platformBounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  /** 中央微隆起主擂台区 */
  centerStageBounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  pillars: readonly PlatformPillar[];
  pickups: readonly PlatformPickup[];
}

export const SKY_PLATFORM_MAP: SkyPlatformMapSpec = {
  id: 'xuantian_quad_platform',
  name: '玄天四方台',
  width: 1120,
  height: 760,
  platformBounds: {
    minX: 110,
    maxX: 1010,
    minY: 95,
    maxY: 665,
  },
  centerStageBounds: {
    minX: 350,
    maxX: 770,
    minY: 220,
    maxY: 540,
  },
  pillars: [
    { id: 'pillar_nw', x: 310, y: 195, radius: 26 },
    { id: 'pillar_ne', x: 810, y: 195, radius: 26 },
    { id: 'pillar_sw', x: 310, y: 565, radius: 26 },
    { id: 'pillar_se', x: 810, y: 565, radius: 26 },
  ],
  pickups: [
    // 4 处经典回血酒坛（打破/触碰恢复 220 HP）
    { id: 'jar_n', x: 560, y: 145, kind: 'HEAL_JAR', respawnTicks: 720 },
    { id: 'jar_s', x: 560, y: 615, kind: 'HEAL_JAR', respawnTicks: 720 },
    { id: 'jar_w', x: 175, y: 380, kind: 'HEAL_JAR', respawnTicks: 720 },
    { id: 'jar_e', x: 945, y: 380, kind: 'HEAL_JAR', respawnTicks: 720 },
    // 中央左右加攻符 / 金钟护体符
    { id: 'buff_atk', x: 430, y: 380, kind: 'ATK_BUFF', respawnTicks: 900 },
    { id: 'buff_def', x: 690, y: 380, kind: 'DEF_BUFF', respawnTicks: 900 },
    // 6 处兵器架（可随时切换兵器）
    { id: 'wp_sword',  x: 210, y: 160, kind: 'WEAPON_RACK', weaponId: 'LONG_SWORD',    respawnTicks: 300 },
    { id: 'wp_dagger', x: 910, y: 160, kind: 'WEAPON_RACK', weaponId: 'DAGGER',        respawnTicks: 300 },
    { id: 'wp_spear',  x: 210, y: 600, kind: 'WEAPON_RACK', weaponId: 'SPEAR',         respawnTicks: 300 },
    { id: 'wp_blade',  x: 910, y: 600, kind: 'WEAPON_RACK', weaponId: 'HEAVY_BLADE',   respawnTicks: 300 },
    { id: 'wp_hammer', x: 560, y: 270, kind: 'WEAPON_RACK', weaponId: 'WAR_HAMMER',    respawnTicks: 300 },
    { id: 'wp_dart',   x: 560, y: 490, kind: 'WEAPON_RACK', weaponId: 'THROWING_DART', respawnTicks: 300 },
  ],
};

export function isOutOfPlatform(x: number, y: number, map: SkyPlatformMapSpec = SKY_PLATFORM_MAP): boolean {
  const b = map.platformBounds;
  return x < b.minX || x > b.maxX || y < b.minY || y > b.maxY;
}
