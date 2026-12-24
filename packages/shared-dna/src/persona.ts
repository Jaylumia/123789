import type { RandomSource } from './prng.js';
export function samplePersona(rng: RandomSource): { aggression: number; altruism: number; riskTolerance: number; tiltResistance: number } {
  const axis = () => { const u = Math.max(rng(), Number.MIN_VALUE), v = rng(); const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); return Math.max(-100, Math.min(100, Math.round(z * 48))); };
  return { aggression: axis(), altruism: axis(), riskTolerance: axis(), tiltResistance: axis() };
}
