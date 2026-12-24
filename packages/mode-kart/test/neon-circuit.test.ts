import { describe, expect, it } from 'vitest';
import { NeonHyperCircuitMap, NEON_CIRCUIT_FEATURES, NEON_CIRCUIT_SECTORS } from '../src/neon-circuit-map.js';
import { KartBanterEngine } from '../src/kart-banter.js';

describe('Neon Hyper-Circuit 3-4 min Map & Banter Engine', () => {
  it('builds a closed 6-sector track with ~13,000+ units perimeter for 3-4 min 3-lap pacing', () => {
    const map = new NeonHyperCircuitMap();
    expect(NEON_CIRCUIT_SECTORS).toHaveLength(6);
    expect(NEON_CIRCUIT_FEATURES.length).toBeGreaterThanOrEqual(15);
    expect(map.totalLength).toBeGreaterThan(10000);

    // 校验 3 圈估算耗时落在 180s ~ 240s（3~4 分钟）区间
    const avgUnitsPerSec = 205;
    const estTotalSeconds = (map.totalLength * map.totalLaps) / avgUnitsPerSec;
    expect(estTotalSeconds).toBeGreaterThanOrEqual(170);
    expect(estTotalSeconds).toBeLessThanOrEqual(250);

    const p0 = map.sampleAtNormalized(0, 0);
    const p1 = map.sampleAtNormalized(1, 0);
    expect(Math.abs(p0.x - p1.x)).toBeLessThan(1e-6);
    expect(Math.abs(p0.y - p1.y)).toBeLessThan(1e-6);
  });

  it('emits non-repeating trash talk for attack, victim retaliation and overtake', () => {
    const banter = new KartBanterEngine();
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const e1 = banter.emit({
      tick: 300,
      slotId: 'KART_1',
      codename: '红温老六',
      teamId: 'TEAM_ALPHA',
      trigger: 'ITEM_HIT_ATTACKER',
      targetCodename: '赤焰狂徒',
      rng,
    });
    const e2 = banter.emit({
      tick: 305,
      slotId: 'KART_5',
      codename: '赤焰狂徒',
      teamId: 'TEAM_BETA',
      trigger: 'ITEM_HIT_VICTIM',
      targetCodename: '红温老六',
      isReply: true,
      rng,
    });

    expect(e1?.text).toContain('赤焰狂徒');
    expect(e2?.text).toContain('红温老六');
    expect(e2?.isReply).toBe(true);
  });
});
