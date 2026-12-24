export interface ThreeAnchorConfig { minVal: number; baseVal: number; maxVal: number; lowExp?: number; highExp?: number; }
export function mapStatThreeAnchor(stat: number, config: ThreeAnchorConfig): number {
  if (!Number.isFinite(stat) || stat < 15 || stat > 90) throw new RangeError('stat must be finite and within [15, 90]');
  const { minVal, baseVal, maxVal } = config, lowExp = config.lowExp ?? 1, highExp = config.highExp ?? 1;
  if (![minVal, baseVal, maxVal, lowExp, highExp].every(Number.isFinite) || lowExp <= 0 || highExp <= 0) throw new RangeError('anchor values must be finite and exponents positive');
  if (!((minVal <= baseVal && baseVal <= maxVal) || (minVal >= baseVal && baseVal >= maxVal))) throw new RangeError('anchors must be monotonic');
  if (stat === 15) return minVal; if (stat === 50) return baseVal; if (stat === 90) return maxVal;
  if (stat < 50) { const t = (stat - 15) / 35; return minVal + (baseVal - minVal) * Math.pow(t, lowExp); }
  const t = (stat - 50) / 40; return baseVal + (maxVal - baseVal) * Math.pow(t, highExp);
}
export class StatBoundViolationError extends Error {
  constructor(readonly statName: string, readonly computedValue: number, readonly hardMin: number, readonly hardMax: number, readonly trace: readonly string[]) { super(`stat ${statName}=${computedValue} violates [${hardMin}, ${hardMax}]`); this.name = 'StatBoundViolationError'; }
}
export function assertWithinSafetyBounds(computedValue: number, hardMin: number, hardMax: number, trace: readonly string[], statName = 'unknown'): number {
  if (!Number.isFinite(computedValue) || computedValue < hardMin || computedValue > hardMax) throw new StatBoundViolationError(statName, computedValue, hardMin, hardMax, [...trace]);
  return computedValue;
}
export type SafetyEvaluation = { valid: true; value: number } | { valid: false; value: number; violation: { code: 'STAT_LIMIT_EXCEEDED'; hardMin: number; hardMax: number; overflowAmount: number; trace: readonly string[] }; requiredMatchAction: 'INVALIDATE_AND_FLAG_REVIEW' };
export function evaluateSafetyBounds(value: number, hardMin: number, hardMax: number, trace: readonly string[]): SafetyEvaluation {
  if (Number.isFinite(value) && value >= hardMin && value <= hardMax) return { valid: true, value };
  const overflowAmount = !Number.isFinite(value) ? Number.POSITIVE_INFINITY : value < hardMin ? hardMin - value : value - hardMax;
  return { valid: false, value, violation: { code: 'STAT_LIMIT_EXCEEDED', hardMin, hardMax, overflowAmount, trace: [...trace] }, requiredMatchAction: 'INVALIDATE_AND_FLAG_REVIEW' };
}
export interface GameAdapter { readonly mode: string; mapGene(stat: number, config: ThreeAnchorConfig): number; }
