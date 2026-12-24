import { describe, expect, it } from 'vitest';
import { WUXIA_WEAPON_IDS, WUXIA_WEAPONS } from '../src/wuxia-weapons.js';
import { isOutOfPlatform, SKY_PLATFORM_MAP } from '../src/sky-platform-map.js';

describe('Wuxia Sky Platform & 6-Weapon Martial Arts System', () => {
  it('defines 6 distinct martial arts weapons with full combo, guard-break, and rage ultimates', () => {
    expect(WUXIA_WEAPON_IDS).toHaveLength(6);
    for (const id of WUXIA_WEAPON_IDS) {
      const wp = WUXIA_WEAPONS[id];
      expect(wp.moves.COMBO_1.rageCost).toBe(0);
      expect(wp.moves.GUARD_BREAK.guardBreak).toBe(true);
      expect(wp.moves.MINOR_ULT.rageCost).toBe(60);
      expect(wp.moves.RAGE_ULT.rageCost).toBe(100);
      expect(wp.moves.RAGE_ULT.damage).toBeGreaterThan(wp.moves.MINOR_ULT.damage);
    }
    // 长枪射程大于匕首，匕首移速快于巨锤
    expect(WUXIA_WEAPONS.SPEAR.moves.COMBO_1.rangePx).toBeGreaterThan(
      WUXIA_WEAPONS.DAGGER.moves.COMBO_1.rangePx
    );
    expect(WUXIA_WEAPONS.DAGGER.moveSpeedMult).toBeGreaterThan(
      WUXIA_WEAPONS.WAR_HAMMER.moveSpeedMult
    );
  });

  it('builds quad-platform map with cliff ring-out detection, pillars, heal jars, and weapon racks', () => {
    expect(SKY_PLATFORM_MAP.pillars).toHaveLength(4);
    expect(SKY_PLATFORM_MAP.pickups.filter((p) => p.kind === 'HEAL_JAR')).toHaveLength(4);
    expect(SKY_PLATFORM_MAP.pickups.filter((p) => p.kind === 'WEAPON_RACK')).toHaveLength(6);

    expect(isOutOfPlatform(560, 380)).toBe(false);
    expect(isOutOfPlatform(50, 380)).toBe(true);
    expect(isOutOfPlatform(560, 720)).toBe(true);
  });
});
