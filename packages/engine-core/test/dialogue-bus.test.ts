import { describe, expect, it } from 'vitest';
import { DialogueBus } from '../src/dialogue-bus.js';
import { applyTauntPerturbation, TAUNT_PERTURBATION_COOLDOWN_FRAMES } from '../src/expression.js';

describe('DialogueBus & ExpressionThrottler', () => {
  it('closes a thread automatically after 3 in-match turns and rejects 4th turn', () => {
    const bus = new DialogueBus({ maxTurnsPerThread: 3, visibleWindowSize: 6 });

    const r1 = bus.publish({
      frame: 10,
      actor_slot: 'P1',
      character_id: 'c1',
      character_name: '鬼手阿七',
      agent_badge: 'Local · 毒舌',
      source: 'local_combinator',
      payload: {
        channel: 'taunt',
        visibility: 'public',
        stage: 'in_match',
        text: '只会龟缩防御吗？',
        tone: 'sarcastic',
        visual_cue: 'none',
        topic_tag: 'mock_turtle',
      },
    });
    expect(r1.accepted).toBe(true);
    const threadId = r1.event!.thread_id!;

    const r2 = bus.publish({
      frame: 11,
      actor_slot: 'P2',
      character_id: 'c2',
      character_name: '青莲诗客',
      agent_badge: 'External · 诗客',
      source: 'external',
      payload: {
        channel: 'reply',
        visibility: 'public',
        stage: 'in_match',
        text: '你倒是破防啊！',
        tone: 'hyped',
        visual_cue: 'flash_gold',
        thread_id: threadId,
        reply_to_event_id: r1.event!.event_id,
      },
    });
    expect(r2.accepted).toBe(true);

    const r3 = bus.publish({
      frame: 12,
      actor_slot: 'P1',
      character_id: 'c1',
      character_name: '鬼手阿七',
      agent_badge: 'Local · 毒舌',
      source: 'local_combinator',
      payload: {
        channel: 'reply',
        visibility: 'public',
        stage: 'in_match',
        text: '下回合拆了你防线！',
        tone: 'rage',
        visual_cue: 'shake',
        thread_id: threadId,
        reply_to_event_id: r2.event!.event_id,
      },
    });
    expect(r3.accepted).toBe(true);
    expect(r3.thread?.closed).toBe(true);

    const r4 = bus.publish({
      frame: 13,
      actor_slot: 'P2',
      character_id: 'c2',
      character_name: '青莲诗客',
      agent_badge: 'External · 诗客',
      source: 'external',
      payload: {
        channel: 'reply',
        visibility: 'public',
        stage: 'in_match',
        text: '还想再补一句',
        tone: 'smug',
        visual_cue: 'none',
        thread_id: threadId,
        reply_to_event_id: r3.event!.event_id,
      },
    });
    expect(r4.accepted).toBe(false);
    expect(r4.throttled?.reason).toBe('THREAD_LIMIT_REACHED');
  });

  it('isolates private_thought from opponent visible window', () => {
    const bus = new DialogueBus();
    bus.publish({
      frame: 5,
      actor_slot: 'P1',
      character_id: 'c1',
      character_name: '阿七',
      agent_badge: 'Local',
      source: 'local_combinator',
      payload: {
        channel: 'thought',
        visibility: 'private_thought',
        stage: 'in_match',
        text: '完了没气了先装强硬',
        tone: 'panicked',
        visual_cue: 'sweat_drop',
      },
    });

    expect(bus.getVisibleWindow('P1')).toHaveLength(1);
    expect(bus.getVisibleWindow('P2')).toHaveLength(0);
  });

  it('enforces 12-frame cooldown and high tilt-resistance immunity on taunt perturbation', () => {
    const first = applyTauntPerturbation({
      targetTiltMeter: 20,
      targetTiltResistance: -50,
      currentFrame: 15,
      lastTauntPerturbFrame: null,
      hadAdvantageEvent: true,
    });
    expect(first.applied).toBe(true);
    expect(first.delta).toBeGreaterThan(0);

    const cooled = applyTauntPerturbation({
      targetTiltMeter: first.nextTiltMeter,
      targetTiltResistance: -50,
      currentFrame: 15 + TAUNT_PERTURBATION_COOLDOWN_FRAMES - 1,
      lastTauntPerturbFrame: first.nextLastPerturbFrame,
      hadAdvantageEvent: true,
    });
    expect(cooled.applied).toBe(false);
    expect(cooled.reason).toBe('COOLDOWN_ACTIVE');

    const immune = applyTauntPerturbation({
      targetTiltMeter: 20,
      targetTiltResistance: 80,
      currentFrame: 40,
      lastTauntPerturbFrame: null,
      hadAdvantageEvent: true,
    });
    expect(immune.applied).toBe(false);
    expect(immune.reason).toBe('IMMUNE_HIGH_RESISTANCE');
  });
});
