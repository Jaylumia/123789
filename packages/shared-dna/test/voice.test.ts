import { describe, expect, it } from 'vitest';
import { deriveVoiceProfile, VoicePRNG } from '../src/voice.js';

function mulberry32(seed: number): VoicePRNG {
  let a = seed >>> 0;
  return {
    next(): number {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

describe('VoiceProfile deterministic derivation', () => {
  it('produces bit-identical VoiceProfile for identical seed and persona', () => {
    const input = {
      persona: { aggression: 60, altruism: -70, risk_tolerance: 50, tilt_resistance: -40 },
      speechStyle: 'sarcastic_street_hustler',
    };
    const v1 = deriveVoiceProfile(input, mulberry32(20261223));
    const v2 = deriveVoiceProfile(input, mulberry32(20261223));
    expect(v1).toEqual(v2);
  });

  it('produces diverse archetypes across seeds without violating bounds', () => {
    const seen = new Set<string>();
    for (let i = 1; i <= 120; i++) {
      const profile = deriveVoiceProfile(
        {
          persona: {
            aggression: ((i * 37) % 201) - 100,
            altruism: ((i * 53) % 201) - 100,
            risk_tolerance: ((i * 71) % 201) - 100,
            tilt_resistance: ((i * 29) % 201) - 100,
          },
        },
        mulberry32(9000 + i)
      );
      seen.add(profile.archetype);
      expect(profile.taunt_affinity).toBeGreaterThanOrEqual(0.15);
      expect(profile.taunt_affinity).toBeLessThanOrEqual(0.95);
    }
    expect(seen.size).toBe(6);
  });
});

describe('generator 1.2 voice identity compatibility', () => {
  it('adds a deterministic signed voice profile without changing legacy DNA streams', async () => {
    const { mintCharacterDNA } = await import('../src/generator.js');
    const { HmacSha256Signer } = await import('../src/signing.js');
    const signer = new HmacSha256Signer({ key: 'voice-test-secret-with-enough-length' }, 'key');
    const legacy = mintCharacterDNA({ charSeed: 20261223, generatorVersion: '1.1.0' }, signer);
    const current = mintCharacterDNA({ charSeed: 20261223, generatorVersion: '1.2.0', speechStyle: 'sarcastic_street_hustler' }, signer);
    expect(current.dna.stats).toEqual(legacy.dna.stats);
    expect(current.dna.persona).toEqual(legacy.dna.persona);
    expect(current.dna.traitId).toEqual(legacy.dna.traitId);
    expect(current.identity?.voice_profile).toBeDefined();
    expect(current.identity?.voice_profile?.archetype).toBeTruthy();
    expect(signer.verify(legacy).valid).toBe(true);
    expect(signer.verify(current).valid).toBe(true);
  });
  it('keeps 1.0.0 and 1.1.0 profiles verifiable', async () => {
    const { mintCharacterDNA } = await import('../src/generator.js');
    const { HmacSha256Signer } = await import('../src/signing.js');
    const signer = new HmacSha256Signer({ key: 'legacy-test-secret-with-enough-length' }, 'key');
    for (const generatorVersion of ['1.0.0', '1.1.0']) {
      const record = mintCharacterDNA({ charSeed: 91, generatorVersion }, signer);
      expect(signer.verify(record).valid).toBe(true);
      expect(record.identity?.voice_profile).toBeUndefined();
    }
  });
});

describe('generator 1.2 voice identity compatibility', () => {
  it('adds a deterministic signed voice profile without changing legacy DNA streams', async () => {
    const { mintCharacterDNA } = await import('../src/generator.js');
    const { HmacSha256Signer } = await import('../src/signing.js');
    const signer = new HmacSha256Signer({ key: 'voice-test-secret-with-enough-length' }, 'key');
    const legacy = mintCharacterDNA({ charSeed: 20261223, generatorVersion: '1.1.0' }, signer);
    const current = mintCharacterDNA({ charSeed: 20261223, generatorVersion: '1.2.0', speechStyle: 'sarcastic_street_hustler' }, signer);
    expect(current.dna.stats).toEqual(legacy.dna.stats);
    expect(current.dna.persona).toEqual(legacy.dna.persona);
    expect(current.dna.traitId).toEqual(legacy.dna.traitId);
    expect(current.identity?.voice_profile).toBeDefined();
    expect(current.identity?.voice_profile?.archetype).toBeTruthy();
    expect(signer.verify(legacy).valid).toBe(true);
    expect(signer.verify(current).valid).toBe(true);
  });
  it('verifies archived generator versions 1.0 and 1.1', async () => {
    const { mintCharacterDNA } = await import('../src/generator.js');
    const { HmacSha256Signer } = await import('../src/signing.js');
    const signer = new HmacSha256Signer({ key: 'legacy-test-secret-with-enough-length' }, 'key');
    for (const generatorVersion of ['1.0.0', '1.1.0']) {
      const record = mintCharacterDNA({ charSeed: 91, generatorVersion }, signer);
      expect(signer.verify(record).valid).toBe(true);
      expect(record.identity?.voice_profile).toBeUndefined();
    }
  });
});
