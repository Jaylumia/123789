import { deriveSeed, deriveVoiceStream, seededRandom } from './prng.js';
import { deriveVoiceProfile } from './voice.js';
import { diagnose } from './diagnosis.js';
import { samplePersona } from './persona.js';
import { sampleSixStats, type StatBiases, type Tier } from './sampler.js';
import { TRAITS } from './traits.js';
import type { CharacterRecord } from './schema.js';
import type { CharacterSigner } from './signing.js';
export interface MintInput { charSeed: number; codename?: string; ownerId?: string; tier?: Tier; statBiases?: StatBiases; now?: Date; generatorVersion?: string; speechStyle?: string; }
export function mintCharacterDNA(input: MintInput, signer?: CharacterSigner): CharacterRecord {
  const version = input.generatorVersion ?? '1.2.0';
  if (!['1.0.0', '1.1.0', '1.2.0'].includes(version)) throw new RangeError('unsupported generator version');
  const legacyStreamsVersion = version === '1.2.0' ? '1.1.0' : version;
  const root = (label: string) => seededRandom(deriveSeed(input.charSeed, label, legacyStreamsVersion));
  const stats = sampleSixStats(input.statBiases ?? {}, input.tier ?? 'balanced', root('stats'));
  const persona = samplePersona(root('persona'));
  const trait = TRAITS[Math.floor(root('trait')() * TRAITS.length)]!;
  const diagnosis = diagnose(stats, trait.traitId);
  const voiceProfile = version === '1.2.0'
    ? deriveVoiceProfile({ persona: { aggression: persona.aggression, altruism: persona.altruism, risk_tolerance: persona.riskTolerance, tilt_resistance: persona.tiltResistance }, ...(input.speechStyle === undefined ? {} : { speechStyle: input.speechStyle }) }, { next: deriveVoiceStream(input.charSeed, version) })
    : undefined;
  const suffix = deriveSeed(input.charSeed, 'id', version).toString(16).padStart(8, '0');
  const unsigned = { characterId: `chr_${suffix}`, schemaVersion: '0.2-lite' as const, generatorVersion: version, charSeed: input.charSeed, codename: (input.codename ?? 'Newcomer').slice(0, 40), dna: { stats, persona, traitId: trait.traitId, ...diagnosis }, ...(voiceProfile === undefined ? {} : { identity: { voice_profile: voiceProfile } }), ownerId: input.ownerId ?? 'local-dev', createdAt: (input.now ?? new Date(0)).toISOString() };
  const signedPayload = { characterId: unsigned.characterId, schemaVersion: unsigned.schemaVersion, generatorVersion: unsigned.generatorVersion, charSeed: unsigned.charSeed, dna: unsigned.dna, ...(unsigned.generatorVersion === '1.2.0' ? { identity: unsigned.identity } : {}) };
  const signature = signer?.sign(signedPayload) ?? { algorithm: 'HMAC-SHA256' as const, keyId: 'unsigned-dev', value: '0'.repeat(64) };
  return { ...unsigned, signature };
}



