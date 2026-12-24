import { describe, expect, it } from 'vitest';
import {
  FighterDnaInput,
  simulateFighterMatchS11,
} from '../src/ruleset-s1-1.js';
import { simulateRelayTeamMatch } from '../src/relay-match.js';

function makeFighter(id: string, name: string, trait: FighterDnaInput['trait_id'], agg: number): FighterDnaInput {
  return {
    character_id: id,
    codename: name,
    stats: { POW: 60, AGI: 55, VIT: 50, TEC: 45, INT: 45, LCK: 45 },
    persona: { aggression: agg, altruism: -40, risk_tolerance: 35, tilt_resistance: -20 },
    trait_id: trait,
  };
}

describe('Ruleset s1.1 Fighter Engine', () => {
  it('is 100% bit-exact deterministic and perfectly seat-swap symmetric', () => {
    const fA = makeFighter('a', '红莲行者', 'GLASS_CANNON', 70);
    const fB = makeFighter('b', '黑曜铁盾', 'IRON_TURTLE', -55);

    const m1 = simulateFighterMatchS11(fA, fB, { affix: 'CORNER_AMPLIFIER', seedP1: 1111, seedP2: 2222 });
    const m1Again = simulateFighterMatchS11(fA, fB, { affix: 'CORNER_AMPLIFIER', seedP1: 1111, seedP2: 2222 });
    expect(m1.finalStateHash).toBe(m1Again.finalStateHash);
    expect(m1.winner).toBe(m1Again.winner);

    const swapped = simulateFighterMatchS11(fB, fA, { affix: 'CORNER_AMPLIFIER', seedP1: 2222, seedP2: 1111 });
    const expectedSwappedWinner = m1.winner === 'P1' ? 'P2' : m1.winner === 'P2' ? 'P1' : 'DRAW';
    expect(swapped.winner).toBe(expectedSwappedWinner);
    expect(swapped.totalTurns).toBe(m1.totalTurns);
  });

  it('runs a complete 3v3 Club Relay Team Match with winner carryover', () => {
    const t1: [FighterDnaInput, FighterDnaInput, FighterDnaInput] = [
      makeFighter('t1_1', '疾风先锋', 'MOMENTUM_ENGINE', 65),
      makeFighter('t1_2', '毒舌中坚', 'GREEDY_HANDS', 25),
      makeFighter('t1_3', '狂战大将', 'LAST_STAND_BERSERKER', 85),
    ];
    const t2: [FighterDnaInput, FighterDnaInput, FighterDnaInput] = [
      makeFighter('t2_1', '霜铁守卫', 'IRON_TURTLE', -50),
      makeFighter('t2_2', '赌命刺客', 'BLOOD_PACT_GAMBLER', 40),
      makeFighter('t2_3', '混沌终结', 'CHAOS_CATALYST', 50),
    ];

    const relay = simulateRelayTeamMatch(t1, t2, { baseSeed: 20261223, affix: 'HYPER_METER' });
    expect(relay.totalRounds).toBeGreaterThanOrEqual(3);
    expect(relay.totalRounds).toBeLessThanOrEqual(5);
    expect(['TEAM_1', 'TEAM_2', 'DRAW']).toContain(relay.winnerTeam);
  });
});
