import { describe, expect, it } from 'vitest';
import { NaturalPersonaProfile } from '@agent-arena/shared-dna';
import {
  DialogueActorProfile,
  EnvironmentSnapshot,
  NaturalDialogueOrchestrator,
} from '../src/natural-dialogue-orchestrator.js';

function makeActor(
  slotId: string,
  codename: string,
  mbti: NaturalPersonaProfile['mbti'],
  talkativeness: number,
  tilt = 15,
  altruism = 10
): DialogueActorProfile {
  return {
    slotId,
    codename,
    persona: {
      aggression: 10,
      altruism,
      risk_tolerance: 10,
      tilt_resistance: 20,
      mbti,
      talkativeness,
      temperament_note: `${mbti} · 均衡自然派`,
    },
    tilt,
    rankOrHpSummary: '第2名，状态良好',
  };
}

describe('Dual-Track Natural Dialogue Orchestrator (Event + Ambient + Follow-up + Silence)', () => {
  const stormEnv: EnvironmentSnapshot = {
    gameId: 'drift-kart',
    tick: 600,
    environmentTag: 'STORM_ACTIVE',
    environmentSummary: '第2圈赛博死亡发卡弯，电磁风暴生效中',
  };

  it('produces distinct environmental reactions and honors silence for calm INTJ', async () => {
    const orch = new NaturalDialogueOrchestrator({ rng: () => 0.1 });
    const intj = makeActor('K1', '冷静算盘', 'INTJ', 0.36, 10, 0);
    const entp = makeActor('K2', '整活选手', 'ENTP', 0.88, 10, 0);
    const isfj = makeActor('K3', '暖心盾卫', 'ISFJ', 0.45, 10, 35);

    const rIntj = await orch.tryAmbientChatter([intj], stormEnv);
    expect(rIntj).toBeNull(); // 冷静 INTJ 在电磁风暴中选择沉默专注操作

    const rEntp = await orch.tryAmbientChatter([entp], stormEnv);
    expect(rEntp?.track).toBe('AMBIENT');
    expect(rEntp?.text).toContain('电磁风暴');

    // 全局闲聊冷却期间，第2次普通闲聊被节流
    const throttled = await orch.tryAmbientChatter([isfj], { ...stormEnv, tick: 650 });
    expect(throttled).toBeNull();

    // 突发事件轨道可以打断全局闲聊冷却
    const evMsg = await orch.handleEvent(
      isfj,
      { ...stormEnv, tick: 655 },
      {
        kind: 'ITEM_HIT_VICTIM',
        summary: '整活选手用追踪弹命中了暖心盾卫',
        actorSlotId: 'K3',
        targetCodename: '整活选手',
        grudgeCount: 1,
        highPriority: true,
      }
    );
    expect(evMsg?.track).toBe('EVENT');
    expect(evMsg?.text).toContain('整活选手');
  });

  it('honors LLM right to remain silent ({ speak: false }) and supports natural follow-up', async () => {
    const orch = new NaturalDialogueOrchestrator({ rng: () => 0.2, maxFollowUpDepth: 2 });
    const enfp = makeActor('K1', '气氛组', 'ENFP', 0.9, 10, 20);
    const istp = makeActor('K2', '沉默高手', 'ISTP', 0.3, 10, 0);

    const silentFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ speak: false }) } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const silentRes = await orch.handleEvent(
      istp,
      stormEnv,
      { kind: 'OVERTAKE', summary: '沉默高手完成了内弯超车', actorSlotId: 'K2', highPriority: true },
      { baseUrl: 'https://api.example.invalid/v1', apiKey: 'sk-test', model: 'gpt-4o-mini', fetchImpl: silentFetch }
    );
    expect(silentRes).toBeNull();
    expect(orch.getHistory()).toHaveLength(0);

    // ENFP 发起闲聊 -> 另一名角色通过 LLM 自然接茬
    const replyFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  speak: true,
                  text: '气氛组别奶了，前面激光门开着呢。',
                  tone: 'playful',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const starter = await orch.tryAmbientChatter([enfp], stormEnv);
    expect(starter).not.toBeNull();

    const followUp = await orch.tryNaturalFollowUp(
      { replyTo: starter!, depth: 0 },
      [enfp, istp],
      { ...stormEnv, tick: 660 },
      { baseUrl: 'https://api.example.invalid/v1', apiKey: 'sk-test', model: 'gpt-4o-mini', fetchImpl: replyFetch }
    );
    expect(followUp?.track).toBe('FOLLOW_UP');
    expect(followUp?.replyToMessageId).toBe(starter!.id);
    expect(followUp?.source).toBe('real_llm');
    expect(followUp?.text).toContain('激光门');

    // 达到最大接茬深度后自动停止，防无限循环刷屏
    const stopped = await orch.tryNaturalFollowUp(
      { replyTo: followUp!, depth: 2 },
      [enfp, istp],
      { ...stormEnv, tick: 720 }
    );
    expect(stopped).toBeNull();
  });
});
