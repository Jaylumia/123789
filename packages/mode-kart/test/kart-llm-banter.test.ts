import { describe, expect, it } from 'vitest';
import {
  generateRealLlmKartBanter,
  KartGrudgeMemory,
} from '../src/kart-llm-banter.js';

describe('Kart Grudge Memory & Async Real LLM Banter', () => {
  it('tracks rivalry grudge counts and reflects them in contextual fallback', async () => {
    const memory = new KartGrudgeMemory();
    memory.recordItemHit('KART_1', '红温老六');
    const count = memory.recordItemHit('KART_1', '红温老六');
    expect(count).toBe(2);

    const res = await generateRealLlmKartBanter({
      tick: 1200,
      lap: 2,
      totalLaps: 3,
      sectorName: '赛博发卡弯',
      speakerSlot: 'KART_1',
      speakerName: '忠犬盾卫',
      speakerPersona: '暴躁记仇',
      speakerRank: 3,
      eventKind: 'ITEM_HIT_VICTIM',
      targetName: '红温老六',
      itemName: '追踪过载弹',
      grudgeCount: count,
      recentPublicChat: [],
    });

    expect(res.source).toBe('contextual_fallback');
    expect(res.text).toContain('红温老六');
    expect(res.text).toContain('2');
  });

  it('uses real LLM response when configured and strips unsafe characters', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '"红温老六你敢在发卡弯炸我两次？下个弯道把你撞进护栏！"\n' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const res = await generateRealLlmKartBanter(
      {
        tick: 1400,
        lap: 2,
        totalLaps: 3,
        sectorName: '赛博发卡弯',
        speakerSlot: 'KART_1',
        speakerName: '忠犬盾卫',
        speakerPersona: '暴躁记仇',
        speakerRank: 2,
        eventKind: 'ITEM_HIT_VICTIM',
        targetName: '红温老六',
        itemName: '追踪过载弹',
        grudgeCount: 2,
        recentPublicChat: ['红温老六: 哈哈哈哈吃我追踪弹！'],
      },
      {
        baseUrl: 'https://api.example.invalid/v1',
        apiKey: 'sk-test',
        model: 'deepseek-chat',
        fetchImpl: mockFetch,
      }
    );

    expect(res.source).toBe('real_llm');
    expect(res.text).toContain('红温老六');
    expect(res.text).not.toContain('"');
  });
});
