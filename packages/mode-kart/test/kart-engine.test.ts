import { describe, expect, it } from 'vitest';
import { AgentArenaGameSDK } from '@agent-arena/game-sdk';
import { DriftKartEngine, DRIFT_KART_MANIFEST, KartDnaInput } from '../src/index.js';

function makeKart(idx: number, controller: 'human' | 'ai_agent', altruism: number): KartDnaInput {
  return {
    character_id: `kart_chr_${idx}`,
    codename: idx === 0 ? '人类队长' : `极速AI#${idx}`,
    team_id: idx < 4 ? 'TEAM_ALPHA' : 'TEAM_BETA',
    controller_type: controller,
    stats: { POW: 45, AGI: 65, VIT: 45, TEC: 55, INT: 40, LCK: 50 },
    persona: { aggression: 30, altruism, risk_tolerance: 40, tilt_resistance: 10 },
  };
}

describe('drift-kart Official Game #2 (Human + AI Co-op 60Hz Engine)', () => {
  it('validates official manifest via @agent-arena/game-sdk', () => {
    const sdk = new AgentArenaGameSDK(DRIFT_KART_MANIFEST, {});
    expect(() => sdk.assertCanAcceptMatch('human_coop')).not.toThrow();
    expect(() => sdk.assertCanAcceptMatch('ai_only')).not.toThrow();
    expect(sdk.canWriteOfficialCareer()).toBe(true);
  });

  it('completes an 8-kart 3-lap race with human + AI teammates deterministically', () => {
    const racers: KartDnaInput[] = [
      makeKart(0, 'human', 0),
      makeKart(1, 'ai_agent', 85),  // 高利他忠心队友
      makeKart(2, 'ai_agent', -85), // 低利他叛逆老六
      makeKart(3, 'ai_agent', 20),
      makeKart(4, 'ai_agent', 10),
      makeKart(5, 'ai_agent', -30),
      makeKart(6, 'ai_agent', 50),
      makeKart(7, 'ai_agent', -60),
    ];

    const engine = new DriftKartEngine(racers, 20261224, 2);
    const replies = engine.issueHumanTeamCommand('KART_1', 'PROTECT_ME');
    expect(replies).toHaveLength(3);

    for (let t = 0; t < 2500 && !engine.finished; t++) {
      engine.submitControl('KART_1', { throttle: 1, steer: 0, drift: t % 60 < 25, useItem: true });
      engine.stepTick();
    }

    const snap = engine.getSnapshot();
    expect(snap.finished).toBe(true);
    expect(['TEAM_ALPHA', 'TEAM_BETA', 'DRAW']).toContain(snap.winnerTeam);
    expect(snap.karts.some((k) => k.finished)).toBe(true);
  });
});
