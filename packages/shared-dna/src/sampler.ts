import { STAT_KEYS, type StatKey } from './schema.js';
import type { RandomSource } from './prng.js';
export type Tier = 'balanced' | 'specialist' | 'wildcard';
export type StatBiases = Partial<Record<StatKey, number>>;
const ALPHA: Record<Tier, number> = { balanced: 15, specialist: 4.5, wildcard: 1.6 };
const MIN = 15, MAX_EXTRA = 75, EXTRA = 210;
function normal(rng: RandomSource): number {
  const u = Math.max(rng(), Number.MIN_VALUE), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function gamma(alpha: number, rng: RandomSource): number {
  if (!(alpha > 0) || !Number.isFinite(alpha)) throw new RangeError('gamma shape must be finite and positive');
  if (alpha < 1) return gamma(alpha + 1, rng) * Math.pow(Math.max(rng(), Number.MIN_VALUE), 1 / alpha);
  const d = alpha - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (let attempt = 0; attempt < 10000; attempt++) {
    const x = normal(rng), base = 1 + c * x;
    if (base <= 0) continue;
    const v = base * base * base, u = rng();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(Math.max(u, Number.MIN_VALUE)) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  throw new Error('deterministic gamma sampler did not converge within 10000 attempts');
}
export function sampleSixStats(biasWeights: StatBiases, tier: Tier, rng: RandomSource): Record<StatKey, number> {
  if (!(tier in ALPHA)) throw new RangeError(`unknown tier ${tier}`);
  const weights = STAT_KEYS.map((key) => {
    const value = biasWeights[key] ?? 1;
    if (!Number.isFinite(value)) throw new RangeError(`${key} bias must be finite`);
    return Math.max(0.5, Math.min(2.2, value));
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0), alphaTotal = ALPHA[tier];
  let extras = weights.map((weight) => gamma((weight / total) * alphaTotal, rng));
  const gammaTotal = extras.reduce((sum, value) => sum + value, 0);
  if (!(gammaTotal > 0) || !Number.isFinite(gammaTotal)) throw new Error('invalid gamma sample total');
  extras = extras.map((value) => value * EXTRA / gammaTotal);
  const locked = STAT_KEYS.map(() => false);
  for (let iteration = 0; iteration < 6; iteration++) {
    let overflow = 0;
    for (let i = 0; i < extras.length; i++) if (!locked[i] && extras[i]! > MAX_EXTRA) { overflow += extras[i]! - MAX_EXTRA; extras[i] = MAX_EXTRA; locked[i] = true; }
    if (overflow <= 1e-12) break;
    const open = extras.map((value, i) => locked[i] ? 0 : value);
    const openSum = open.reduce((sum, value) => sum + value, 0);
    const count = locked.filter((value) => !value).length;
    if (count === 0) throw new Error('water-filling invariant failed: no unlocked dimensions');
    extras = extras.map((value, i) => locked[i] ? value : value + overflow * (openSum > 1e-12 ? value / openSum : 1 / count));
    if (iteration === 5) throw new Error('water-filling invariant failed to converge');
  }
  const floors = extras.map((value) => Math.min(MAX_EXTRA, Math.floor(value)));
  const deficit = EXTRA - floors.reduce((sum, value) => sum + value, 0);
  const order = STAT_KEYS.map((key, index) => ({ index, fraction: extras[index]! - floors[index]! })).filter(({ index }) => floors[index]! < MAX_EXTRA).sort((a, b) => Math.abs(b.fraction - a.fraction) < 1e-12 ? a.index - b.index : b.fraction - a.fraction);
  if (deficit < 0 || deficit > order.length) throw new Error('largest-remainder invariant failed');
  for (let i = 0; i < deficit; i++) floors[order[i]!.index]!++;
  const result = Object.fromEntries(STAT_KEYS.map((key, index) => [key, MIN + floors[index]!])) as Record<StatKey, number>;
  if (Object.values(result).reduce((sum, value) => sum + value, 0) !== 300 || Object.values(result).some((value) => !Number.isInteger(value) || value < 15 || value > 90)) throw new Error('sampled stats violated hard invariants');
  return result;
}
