import { describe, expect, it } from 'vitest';
import { NaturalPersonaProfile } from '@agent-arena/shared-dna';
import {
  decideSituationalNaturalIntent,
  shouldDriverSpeakNow,
} from '../src/natural-driver-brain.js';

describe('Situational Natural Driver Brain (Normal Persona + MBTI)', () => {
  const normalIntp: NaturalPersonaProfile = {
    aggression: 10,
    altruism: 12,
    risk_tolerance: 5,
    tilt_resistance: 25,
    mbti: 'INTP',
    talkativeness: 0.40,
    temperament_note: 'INTP · 均衡自然派',
  };

  it('adapts naturally: steady on lap 1, gambles on final lap when trailing closely', () => {
    const lap1 = decideSituationalNaturalIntent({
      slotId: 'KART_1',
      codename: '正常车手',
      rank: 1,
      lap: 1,
      totalLaps: 3,
      gapToLeader: 0,
      sectorName: '霓虹8车宽发车直道',
      heldItem: 'PHASE_SHIELD',
      tilt: 10,
      stats: { POW: 50, AGI: 55, VIT: 50, TEC: 60, INT: 55, LCK: 45 },
      persona: normalIntp,
      topRivalGrudge: 0,
      recentChat: [],
    });

    const lap3Close = decideSituationalNaturalIntent({
      slotId: 'KART_1',
      codename: '正常车手',
      rank: 2,
      lap: 3,
      totalLaps: 3,
      gapToLeader: 0.08,
      sectorName: '量子捷径急弯',
      heldItem: 'NITRO_SURGE',
      tilt: 25,
      stats: { POW: 50, AGI: 55, VIT: 50, TEC: 60, INT: 55, LCK: 45 },
      persona: normalIntp,
      topRivalGrudge: 0,
      recentChat: [],
    });

    expect(lap1.driving_style).toBe('SAFE_DRAFTER');
    expect(['SHORTCUT_GAMBLER', 'APEX_CUTTER']).toContain(lap3Close.driving_style);
  });

  it('gives E-type higher casual speaking frequency than I-type', () => {
    const enfp: NaturalPersonaProfile = { ...normalIntp, mbti: 'ENFP', talkativeness: 0.90 };
    let eTalks = 0;
    let iTalks = 0;
    for (let i = 0; i < 100; i++) {
      const r = i / 100;
      if (shouldDriverSpeakNow(enfp, false, () => r)) eTalks++;
      if (shouldDriverSpeakNow(normalIntp, false, () => r)) iTalks++;
    }
    expect(eTalks).toBeGreaterThan(iTalks);
  });
});
