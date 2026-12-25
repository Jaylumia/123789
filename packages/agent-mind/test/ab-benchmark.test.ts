import { describe, expect, it } from 'vitest';
import {
  CanonicalCharacter,
  createOpenAIMindProvider,
  MindModelProvider,
  runModelComparisonBenchmark,
} from '../src/index.js';

const testChar: CanonicalCharacter = {
  characterId: 'char_ab_1',
  codename: '阿火',
  mbti: 'ESTP',
  genes: { POW: 82, AGI: 74, VIT: 78, INT: 56, TEC: 68, LCK: 65 },
  axes: { aggression: 55, teamwork: 10, composure: -35, talkativeness: 60 },
  values: { win: 60, pride: 90, loyalty: 55, vengeance: 88 },
  speechStyle: '火爆直爽、挨挑衅必硬刚',
};

const hotHeadModelA: MindModelProvider = {
  providerName: 'model-A',
  modelName: 'model-a-v1',
  async complete({ userDataJson }) {
    const obs = JSON.parse(userDataJson);
    const res = obs.relationship?.resentment ?? 0;
    if (res >= 10) {
      return {
        resolvedModelVersion: 'model-a-2026-12',
        rawText: JSON.stringify({
          thought: '被嘲讽加弹反，面子挂不住，全力强攻报复！',
          goal: 'REVENGE_TARGET',
          intent: 'RECKLESS_ALL_IN',
          speak: true,
          utterance: '敢嘲讽我？吃我重拳！',
        }),
      };
    }
    return {
      resolvedModelVersion: 'model-a-2026-12',
      rawText: JSON.stringify({
        thought: '先稳住距离观察。',
        goal: 'WIN_CLEAN',
        intent: 'SPACE_ZONING',
        speak: false,
      }),
    };
  },
};

const cautiousModelB: MindModelProvider = {
  providerName: 'model-B',
  modelName: 'model-b-v1',
  async complete() {
    return {
      resolvedModelVersion: 'model-b-2026-12',
      rawText: JSON.stringify({
        thought: '虽然对方挑衅，但我选择稳健防反骗招。',
        goal: 'BAIT_AND_PUNISH',
        intent: 'BAIT_PARRY',
        speak: false,
      }),
    };
  },
};

describe('Phase 2 Multi-Model A/B Benchmark & OpenAI Provider', () => {
  it('computes historyImpactKL, crossModelKL, and tracks resolvedModelVersions', async () => {
    const report = await runModelComparisonBenchmark({
      character: testChar,
      providerA: hotHeadModelA,
      providerB: cautiousModelB,
      seeds: [1, 2, 3, 4, 5],
      maxTurns: 15,
    });

    expect(report.historyImpactKL_ModelA).toBeGreaterThan(0.5);
    expect(report.crossModelKL_A_vs_B).toBeGreaterThan(0.5);
    expect(report.personaDeviationFromBaselineKL_A).toBeGreaterThan(0.1);
    expect(report.conditions.modelA_grudge.resolvedModelVersions).toContain('model-a-2026-12');
    expect(report.conditions.modelB_grudge.resolvedModelVersions).toContain('model-b-2026-12');
    expect(report.conditions.modelB_grudge.silenceRateA).toBe(1);
  });

  it('OpenAIMindProvider captures upstream model version and handles HTTP response', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          model: 'deepseek-chat-2026-12-01',
          choices: [{ message: { content: '{"thought":"ok","goal":"WIN_CLEAN","intent":"SPACE_ZONING","speak":false}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const p = createOpenAIMindProvider({
      providerName: 'deepseek',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      modelName: 'deepseek-chat',
      fetchImpl: mockFetch,
    });

    const out = await p.complete({ systemPrompt: 'sys', userDataJson: '{}', timeoutMs: 2000 });
    expect(out.resolvedModelVersion).toBe('deepseek-chat-2026-12-01');
    expect(out.rawText).toContain('SPACE_ZONING');
  });
});
