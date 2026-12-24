import { describe, expect, it } from 'vitest';
import {
  decidePersonaTacticalIntent,
  requestLlmDriverDecision,
  translateStyleToPhysics,
} from '../src/ai-driver-brain.js';

describe('Platform Benchmark: Persona + DNA -> Differentiated AI Driver Brain', () => {
  it('produces completely different driving styles & item policies for different personas/DNAs', () => {
    const guardian = decidePersonaTacticalIntent({
      slotId: 'KART_2',
      codename: '忠犬盾卫',
      rank: 3,
      lap: 1,
      sectorName: '赛博死亡发卡弯',
      heldItem: 'PHASE_SHIELD',
      tilt: 10,
      stats: { POW: 50, AGI: 55, VIT: 60, TEC: 55, INT: 45, LCK: 35 },
      persona: { aggression: -20, altruism: 85, risk_tolerance: -10, tilt_resistance: 60 },
      topRivalGrudge: 0,
      recentChat: [],
    });

    const rammer = decidePersonaTacticalIntent({
      slotId: 'KART_3',
      codename: '红温老六',
      rank: 5,
      lap: 2,
      sectorName: '立交激光 S 险道',
      heldItem: 'OVERLOAD_SEEKER',
      tilt: 72,
      stats: { POW: 65, AGI: 60, VIT: 40, TEC: 35, INT: 30, LCK: 70 },
      persona: { aggression: 75, altruism: -80, risk_tolerance: 65, tilt_resistance: -65 },
      topRivalName: '赤焰狂徒',
      topRivalGrudge: 2,
      recentChat: [],
    });

    expect(guardian.driving_style).toBe('TEAM_GUARDIAN');
    expect(guardian.item_policy).toBe('SAVE_FOR_DEFENSE');
    expect(rammer.driving_style).toBe('RIVAL_RAMMER');
    expect(rammer.item_policy).toBe('HOLD_FOR_RIVAL');
    expect(rammer.target_rival_name).toBe('赤焰狂徒');

    // 物理执行参数也完全不同
    const physG = translateStyleToPhysics(guardian.driving_style, 55);
    const physR = translateStyleToPhysics(rammer.driving_style, 35);
    expect(physR.ramRival).toBe(true);
    expect(physG.ramRival).toBe(false);
    expect(physG.hazardAvoidDistance).toBeGreaterThan(physR.hazardAvoidDistance);
  });

  it('parses structured LLM tactical JSON cleanly when connected to real LLM', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  driving_style: 'SHORTCUT_GAMBLER',
                  item_policy: 'HOLD_FOR_CHOKEPOINT',
                  taunt: '赌命切量子捷径，你们吃尾气吧！',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const res = await requestLlmDriverDecision(
      {
        slotId: 'KART_7',
        codename: '赌狗奇兵',
        rank: 4,
        lap: 2,
        sectorName: '量子捷径急弯',
        heldItem: 'NITRO_SURGE',
        tilt: 20,
        stats: { POW: 40, AGI: 65, VIT: 35, TEC: 45, INT: 30, LCK: 85 },
        persona: { aggression: 35, altruism: -30, risk_tolerance: 85, tilt_resistance: 0 },
        topRivalGrudge: 0,
        recentChat: [],
      },
      {
        baseUrl: 'https://api.example.invalid/v1',
        apiKey: 'sk-test',
        model: 'gpt-4o-mini',
        fetchImpl: mockFetch,
      }
    );

    expect(res.source).toBe('real_llm');
    expect(res.intent.driving_style).toBe('SHORTCUT_GAMBLER');
    expect(res.intent.item_policy).toBe('HOLD_FOR_CHOKEPOINT');
    expect(res.intent.taunt).toContain('量子捷径');
  });
});
