import { describe, expect, it } from 'vitest';
import { runBatchBalanceLabS11 } from '../src/seat-swap-audit.js';

describe('Ruleset s1.1 2000-Match & 200 Seat-Swap Audit', () => {
  it('passes symmetry, pacing (55~95 turns), draw rate (<=5%) and zero hash mismatch gates', () => {
    const report = runBatchBalanceLabS11(2000, 20261223, 200);
    expect(report.replayHashMismatches).toBe(0);
    expect(report.seatSwapAudit.exactMirrorMismatches).toBe(0);
    expect(report.seatSwapAudit.seatGapPct).toBeLessThanOrEqual(2.5);
    expect(report.avgTurns).toBeGreaterThanOrEqual(55);
    expect(report.avgTurns).toBeLessThanOrEqual(95);
    expect(report.drawRatePct).toBeLessThanOrEqual(5.0);
    expect(report.passedAllGates).toBe(true);
  });
});
