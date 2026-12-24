import { describe, expect, it } from 'vitest';
import { mintCharacterDNA, sampleSixStats, seededRandom } from '../src/index.js';

describe('six-stat sampling', () => {
  it('respects bounds, exact budget, and determinism', () => {
    const first = sampleSixStats({}, 'balanced', seededRandom(42));
    expect(sampleSixStats({}, 'balanced', seededRandom(42))).toEqual(first);
    expect(Object.values(first).every((value) => Number.isInteger(value) && value >= 15 && value <= 90)).toBe(true);
    expect(Object.values(first).reduce((sum, value) => sum + value, 0)).toBe(300);
  });
  it('runs 10,000 fixed-seed generations with strict invariants', () => {
    let state = 20261222;
    const nextSeed = () => { state = (state + 0x9e3779b9) | 0; return state >>> 0; };
    let wildcardVariance = 0;
    let balancedVariance = 0;
    let polarized = 0;
    for (let i = 0; i < 10000; i++) {
      const tier = i % 2 ? 'wildcard' : 'balanced';
      const record = mintCharacterDNA({ charSeed: nextSeed(), tier });
      const values = Object.values(record.dna.stats);
      expect(values.reduce((sum, value) => sum + value, 0)).toBe(300);
      expect(values.every((value) => Number.isInteger(value) && value >= 15 && value <= 90)).toBe(true);
      const mean = 50;
      const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 6;
      if (tier === 'wildcard') { wildcardVariance += variance; if (Math.max(...values) >= 80) polarized++; }
      else balancedVariance += variance;
    }
    expect(wildcardVariance).toBeGreaterThan(balancedVariance);
    expect(polarized).toBeGreaterThan(0);
  });
  it('rejects non-finite bias values', () => { expect(() => sampleSixStats({ POW: Number.NaN }, 'balanced', seededRandom(1))).toThrow(RangeError); });
});
