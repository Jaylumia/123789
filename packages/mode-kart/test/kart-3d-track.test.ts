import { describe, expect, it } from 'vitest';
import {
  CIRCUIT_3D_CONTROL_POINTS,
  CIRCUIT_3D_SECTORS,
  compute3DDriverPose,
  DEFAULT_KART_3D_RIG,
} from '../src/kart-3d-track.js';

describe('3D Kart Track Elevation & Articulated Driver Rig', () => {
  it('defines 18 3D control points with genuine elevation change across 8 sectors', () => {
    expect(CIRCUIT_3D_CONTROL_POINTS).toHaveLength(18);
    expect(CIRCUIT_3D_SECTORS).toHaveLength(8);

    const ys = CIRCUIT_3D_CONTROL_POINTS.map((p) => p.y);
    const maxElevation = Math.max(...ys);
    const minElevation = Math.min(...ys);
    expect(maxElevation - minElevation).toBeGreaterThanOrEqual(35);
  });

  it('computes coherent front wheel steering, driver body lean, and boost pitch', () => {
    const rightTurnBoost = compute3DDriverPose(1, true, false);
    const leftTurnStun = compute3DDriverPose(-1, false, true);

    expect(rightTurnBoost.wheelSteerRad).toBeCloseTo(DEFAULT_KART_3D_RIG.maxSteerAngleRad, 5);
    expect(rightTurnBoost.driverLeanRad).toBeLessThan(0);
    expect(rightTurnBoost.torsoPitchRad).toBeGreaterThan(0.15);

    expect(leftTurnStun.wheelSteerRad).toBeCloseTo(-DEFAULT_KART_3D_RIG.maxSteerAngleRad, 5);
    expect(leftTurnStun.driverLeanRad).toBeGreaterThan(0);
    expect(leftTurnStun.torsoPitchRad).toBeLessThan(0);
  });
});
