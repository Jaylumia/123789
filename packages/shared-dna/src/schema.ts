import { VoiceProfileSchema, type VoiceProfile } from './voice.js';
import { z } from 'zod';
export const STAT_KEYS = ['POW', 'AGI', 'VIT', 'TEC', 'INT', 'LCK'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export const PersonaAxisSchema = z.object({ aggression: z.number().int().min(-100).max(100), altruism: z.number().int().min(-100).max(100), riskTolerance: z.number().int().min(-100).max(100), tiltResistance: z.number().int().min(-100).max(100) }).strict();
export const StatsSchema = z.object({ POW: z.number().int().min(15).max(90), AGI: z.number().int().min(15).max(90), VIT: z.number().int().min(15).max(90), TEC: z.number().int().min(15).max(90), INT: z.number().int().min(15).max(90), LCK: z.number().int().min(15).max(90) }).strict().refine((s) => Object.values(s).reduce((a, b) => a + b, 0) === 300, 'stats must sum to 300');
export const CharacterDNASchema = z.object({ stats: StatsSchema, persona: PersonaAxisSchema, traitId: z.string().min(1), archetypeTags: z.array(z.string()), modeAffinity: z.record(z.enum(['S', 'A', 'B', 'C', 'D'])) }).strict();
export const IdentitySchema = z.object({ voice_profile: VoiceProfileSchema.optional() }).strict();
export const AuthSignatureSchema = z.object({ algorithm: z.literal('HMAC-SHA256'), keyId: z.string().min(1), value: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const CharacterRecordSchema = z.object({ characterId: z.string().min(1), schemaVersion: z.literal('0.2-lite'), generatorVersion: z.string().min(1), charSeed: z.number().int().nonnegative(), codename: z.string().min(1).max(40), dna: CharacterDNASchema, identity: IdentitySchema.optional(), ownerId: z.string().min(1), createdAt: z.string().datetime(), signature: AuthSignatureSchema }).strict();
export type CharacterIdentity = { voice_profile?: VoiceProfile };
export type CharacterDNA = z.infer<typeof CharacterDNASchema>;
export type CharacterRecord = z.infer<typeof CharacterRecordSchema>;
export type AuthSignature = z.infer<typeof AuthSignatureSchema>;


