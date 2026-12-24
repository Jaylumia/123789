import { hkdfSync } from 'node:crypto';
export type RandomSource = () => number;
export function seededRandom(seed: number): RandomSource {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('seed must be an unsigned 32-bit integer');
  let state = seed >>> 0;
  return () => { state = (state + 0x6d2b79f5) >>> 0; let value = state; value = Math.imul(value ^ (value >>> 15), value | 1); value ^= value + Math.imul(value ^ (value >>> 7), value | 61); return ((value ^ (value >>> 14)) >>> 0) / 0x100000000; };
}
export function deriveSeed(seed: number, label: string, version: string): number {
  let value = (seed ^ 0x811c9dc5) >>> 0;
  for (const ch of `${version}:${label}`) value = Math.imul(value ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return value;
}

/** Independent voice stream. Existing legacy stream derivation is intentionally unchanged. */
export function deriveVoiceStream(charSeed: number, generatorVersion = '1.2.0'): RandomSource {
  if (!Number.isSafeInteger(charSeed) || charSeed < 0 || charSeed > 0xffffffff) throw new RangeError('seed must be an unsigned 32-bit integer');
  const ikm = Buffer.alloc(4);
  ikm.writeUInt32LE(charSeed >>> 0);
  const material = Buffer.from(hkdfSync('sha256', ikm, Buffer.from('agent-arena-character-dna'), Buffer.from(`voice_stream:${generatorVersion}`), 4));
  return seededRandom(material.readUInt32LE(0));
}
