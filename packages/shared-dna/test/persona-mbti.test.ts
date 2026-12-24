import { describe, expect, it } from 'vitest';
import {
  buildNaturalPersonaPrompt,
  generateNaturalPersona,
  MBTI_TYPES,
  sampleBellCurveAxis,
} from '../src/persona-mbti.js';

function makeRng(seed = 20261224): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Natural Bell-Curve 4-Axis + MBTI Persona System', () => {
  it('concentrates majority of sampled axes in the normal [-40, +40] range with rare extremes', () => {
    const rng = makeRng(1001);
    const n = 2000;
    let normalCount = 0;
    let extremeCount = 0;

    for (let i = 0; i < n; i++) {
      const v = sampleBellCurveAxis(rng);
      expect(v).toBeGreaterThanOrEqual(-100);
      expect(v).toBeLessThanOrEqual(100);
      if (Math.abs(v) <= 40) normalCount++;
      if (Math.abs(v) >= 70) extremeCount++;
    }

    // 超过 75% 是正常区间，极端性格占比低于 8%
    expect(normalCount / n).toBeGreaterThan(0.75);
    expect(extremeCount / n).toBeLessThan(0.08);
  });

  it('generates valid MBTI profile and natural non-forced LLM prompt', () => {
    const rng = makeRng(2026);
    const profile = generateNaturalPersona(rng);
    expect(MBTI_TYPES).toContain(profile.mbti);
    expect(profile.talkativeness).toBeGreaterThanOrEqual(0.22);
    expect(profile.talkativeness).toBeLessThanOrEqual(0.96);

    const prompt = buildNaturalPersonaPrompt('星轨测试员', profile, 20);
    expect(prompt).toContain(profile.mbti);
    expect(prompt).toContain('严禁为了演戏而硬凹夸张人设');
  });
});
