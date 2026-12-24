import { describe, expect, it } from 'vitest';
import {
  computeAlivePhysicalPlan,
  evaluateAliveArchetype,
} from '../src/alive-ai-controller.js';

describe('Alive AI Controller (Visibly Differentiated Driving & Dynamic Grudge Switching)', () => {
  it('switches a calm driver into RIVAL_BULLY when grudge or tilt crosses threshold', () => {
    const calm = evaluateAliveArchetype({
      slotId: 'K1',
      codename: '陆沉',
      mbti: 'INTJ',
      baseArchetype: 'SLIPSTREAM_SHARK',
      currentArchetype: 'SLIPSTREAM_SHARK',
      tilt: 15,
      tiltThreshold: 65,
      grudgeBook: {},
      targetRival: null,
      rank: 2,
      lap: 1,
      totalLaps: 3,
      slotsCount: 1,
    });
    expect(calm.archetype).toBe('SLIPSTREAM_SHARK');

    const tilted = evaluateAliveArchetype({
      slotId: 'K1',
      codename: '陆沉',
      mbti: 'INTJ',
      baseArchetype: 'SLIPSTREAM_SHARK',
      currentArchetype: 'SLIPSTREAM_SHARK',
      tilt: 70,
      tiltThreshold: 65,
      grudgeBook: { 阿火: 2 },
      targetRival: null,
      rank: 4,
      lap: 2,
      totalLaps: 3,
      slotsCount: 1,
    });
    expect(tilted.archetype).toBe('RIVAL_BULLY');
    expect(tilted.targetRival).toBe('阿火');
  });

  it('produces visibly distinct lanes, ramming, and avoidance across archetypes', () => {
    const apex = computeAlivePhysicalPlan({
      archetype: 'APEX_CUTTER',
      isCorner: true,
      nearbyItemBoxLane: 0.7,
      nearbyBoostLane: 0.0,
      frontCarLane: 0.2,
      rivalLane: 0.6,
      slotsCount: 0,
      tilt: 10,
    });
    const greed = computeAlivePhysicalPlan({
      archetype: 'ITEM_GREED',
      isCorner: true,
      nearbyItemBoxLane: 0.7,
      nearbyBoostLane: 0.0,
      frontCarLane: 0.2,
      rivalLane: 0.6,
      slotsCount: 0,
      tilt: 10,
    });
    const bully = computeAlivePhysicalPlan({
      archetype: 'RIVAL_BULLY',
      isCorner: true,
      nearbyItemBoxLane: 0.7,
      nearbyBoostLane: 0.0,
      frontCarLane: 0.2,
      rivalLane: 0.6,
      slotsCount: 0,
      tilt: 80,
    });

    expect(apex.desiredLane).toBeLessThan(-0.8);
    expect(greed.desiredLane).toBe(0.7);
    expect(bully.desiredLane).toBe(0.6);
    expect(bully.wantRamTarget).toBe(true);
    expect(apex.wantRamTarget).toBe(false);
  });
});
