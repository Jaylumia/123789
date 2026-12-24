import { describe, expect, it } from 'vitest';
import { mapStatThreeAnchor, evaluateSafetyBounds, RuntimeEmotionState } from '../src/index.js';
describe('engine core', () => {
 it('maps all three anchors exactly and rejects invalid input', () => { const c = { minVal: 2, baseVal: 4, maxVal: 9, lowExp: 0.7, highExp: 0.8 }; expect(mapStatThreeAnchor(15,c)).toBe(2); expect(mapStatThreeAnchor(50,c)).toBe(4); expect(mapStatThreeAnchor(90,c)).toBe(9); expect(() => mapStatThreeAnchor(91,c)).toThrow(RangeError); });
 it('marks runtime bounds violations for invalidation', () => { const result = evaluateSafetyBounds(11,0,10,['buff']); expect(result.valid).toBe(false); if (result.valid) throw new Error('expected invalid runtime bounds'); expect(result.requiredMatchAction).toBe('INVALIDATE_AND_FLAG_REVIEW'); });
 it('tracks frames and deduplicates events', () => { const e = new RuntimeEmotionState({tiltResistance:-100,enterThreshold:0.5,exitThreshold:0.2,cooldownFrames:10}); expect(e.apply({eventId:'x',kind:'setback',intensity:1},1)).toBe('TILTED'); expect(e.apply({eventId:'x',kind:'success',intensity:1},2)).toBe('TILTED'); expect(() => e.apply({eventId:'y',kind:'setback',intensity:1},1)).toThrow(RangeError); });
});

