import { describe, expect, it } from 'vitest';
import {
  computeTrackForces,
  resolveKartMomentumCollision,
} from '../src/kart-physics-v5.js';

describe('Kart Real Physics Engine v5 (Mass, Momentum Collision, Centrifugal & Slope)', () => {
  it('transfers larger lateral knockback to a lighter kart when rammed by a heavy kart', () => {
    const res = resolveKartMomentumCollision({
      massA: 410, // heavy
      massB: 285, // light
      speedA: 0.0012,
      speedB: 0.0010,
      laneA: -0.1,
      laneB: 0.1,
      distA: 0.500,
      distB: 0.501,
    });

    expect(Math.abs(res.bLatVelDelta)).toBeGreaterThan(Math.abs(res.aLatVelDelta));
    // Rear-ending faster heavy car pushes lighter front car forward and slows down
    expect(res.bSpeedDelta).toBeGreaterThan(0);
    expect(res.aSpeedDelta).toBeLessThan(0);
    expect(Math.abs(res.bSpinImpulse)).toBeGreaterThan(Math.abs(res.aSpinImpulse));
  });

  it('computes centrifugal force, uphill gravity penalty, and slipstream drag reduction', () => {
    const openAir = computeTrackForces({
      speed: 0.001,
      maxSpeed: 0.001,
      massKg: 400,
      curvature: 0.15,
      slope: 0.12, // uphill
      inSlipstream: false,
    });
    const slipstream = computeTrackForces({
      speed: 0.001,
      maxSpeed: 0.001,
      massKg: 400,
      curvature: 0.15,
      slope: -0.12, // downhill
      inSlipstream: true,
    });

    expect(openAir.centrifugalLatAccel).toBeLessThan(0);
    expect(openAir.slopeLongAccel).toBeLessThan(0);
    expect(slipstream.slopeLongAccel).toBeGreaterThan(0);
    expect(slipstream.aeroDragDecel).toBeLessThan(openAir.aeroDragDecel);
  });
});
