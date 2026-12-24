import { describe, expect, it } from 'vitest';
import { HmacSha256Signer, mintCharacterDNA } from '../src/index.js';
const signer = new HmacSha256Signer({ k1: 'test-secret-with-at-least-16-chars' }, 'k1');
describe('character signing', () => {
  it('signs and verifies a record and detects DNA tampering', () => {
    const record = mintCharacterDNA({ charSeed: 44, ownerId: 'a' }, signer);
    expect(signer.verify(record).valid).toBe(true);
    expect(signer.verify({ ...record, dna: { ...record.dna, stats: { ...record.dna.stats, POW: record.dna.stats.POW + 1 } } }).valid).toBe(false);
  });
  it('rejects an unknown key id', () => {
    const record = mintCharacterDNA({ charSeed: 44 }, signer);
    expect(signer.verify({ ...record, signature: { ...record.signature, keyId: 'missing' } })).toEqual({ valid: false, reason: 'UNKNOWN_KEY_ID' });
  });
});
