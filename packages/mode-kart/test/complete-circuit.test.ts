import { describe, expect, it } from 'vitest';
import {
  COMPLETE_ITEM_CATALOG,
  COMPLETE_KART_ITEMS,
  CompleteGrandCircuitMap,
  GRAND_CIRCUIT_SECTORS,
  ITEM_ROW_SPECS,
  rollCompleteCircuitItem,
} from '../src/complete-circuit-map.js';

describe('Complete Grand Circuit Map (Dense Item Rows + 10 Items + High Difficulty)', () => {
  it('builds 8 sectors with 9 dense item rows (6-8 boxes per row, >=60 total boxes)', () => {
    const map = new CompleteGrandCircuitMap();
    expect(GRAND_CIRCUIT_SECTORS).toHaveLength(8);
    expect(ITEM_ROW_SPECS).toHaveLength(9);

    const itemBoxes = map.features.filter((f) => f.kind === 'ITEM_BOX');
    expect(itemBoxes.length).toBe(62);

    // 验证第一排起跑后道具箱有 8 个，支持 8 车并排每人吃到
    const row0 = itemBoxes.filter((b) => b.rowIndex === 0);
    expect(row0).toHaveLength(8);

    // 验证闭合连续性
    const p0 = map.sampleAt(0, 0);
    const p1 = map.sampleAt(1, 0);
    expect(Math.abs(p0.x - p1.x)).toBeLessThan(1e-6);
    expect(Math.abs(p0.y - p1.y)).toBeLessThan(1e-6);
  });

  it('supports 10 distinct original items with rank-aware catch-up drop distribution', () => {
    expect(COMPLETE_KART_ITEMS).toHaveLength(10);
    expect(Object.keys(COMPLETE_ITEM_CATALOG)).toHaveLength(10);

    let seed = 99;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const leaderItems = new Set<string>();
    const trailerItems = new Set<string>();
    for (let i = 0; i < 200; i++) {
      leaderItems.add(rollCompleteCircuitItem(1, 1.0, rng));
      trailerItems.add(rollCompleteCircuitItem(8, 1.0, rng));
    }

    expect(leaderItems.has('STATIC_MINE')).toBe(true);
    expect(leaderItems.has('PHASE_SHIELD')).toBe(true);
    expect(trailerItems.has('WARP_SLIPSTREAM')).toBe(true);
    expect(trailerItems.has('ORBITAL_STRIKE')).toBe(true);
  });
});
