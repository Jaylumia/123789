import { describe, expect, it } from 'vitest';
import {
  ARCADE_MOVE_TABLE,
  BASE_FIGHTER_POSES,
  deriveBodyProportions,
  FIGHTER_ANIM_STATES,
  interpolatePose,
} from '../src/fighter-rig.js';
import { ARCADE_STAGE_IDS, ARCADE_STAGES } from '../src/arcade-stages.js';

describe('Arcade 2D Fighter Skeleton Rig & Stages', () => {
  it('provides keyframe poses for all 15 animation states and interpolates smoothly', () => {
    expect(FIGHTER_ANIM_STATES).toHaveLength(15);
    for (const st of FIGHTER_ANIM_STATES) {
      expect(BASE_FIGHTER_POSES[st]).toBeDefined();
    }

    const mid = interpolatePose(BASE_FIGHTER_POSES.IDLE, BASE_FIGHTER_POSES.HEAVY_STRIKE, 0.5);
    expect(mid.frontHip).toBeCloseTo(
      (BASE_FIGHTER_POSES.IDLE.frontHip + BASE_FIGHTER_POSES.HEAVY_STRIKE.frontHip) / 2,
      5
    );
  });

  it('scales fighter skeleton proportions distinctly based on POW/AGI/VIT DNA', () => {
    const heavyBruiser = deriveBodyProportions({ POW: 85, AGI: 30, VIT: 85 });
    const agileStriker = deriveBodyProportions({ POW: 35, AGI: 88, VIT: 35 });

    expect(heavyBruiser.shoulderWidth).toBeGreaterThan(agileStriker.shoulderWidth);
    expect(heavyBruiser.limbThickness).toBeGreaterThan(agileStriker.limbThickness);
    expect(agileStriker.scarfLength).toBeGreaterThan(heavyBruiser.scarfLength);
  });

  it('defines 3 distinct arcade stages and complete move frame data', () => {
    expect(ARCADE_STAGE_IDS).toHaveLength(3);
    for (const id of ARCADE_STAGE_IDS) {
      expect(ARCADE_STAGES[id].name.length).toBeGreaterThan(2);
    }
    expect(ARCADE_MOVE_TABLE.THROW.isUnblockable).toBe(true);
    expect(ARCADE_MOVE_TABLE.OVERDRIVE_ULT.isSuper).toBe(true);
  });
});
