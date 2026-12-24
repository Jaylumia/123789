import { createHmac, timingSafeEqual } from 'node:crypto';
import { CharacterRecordSchema, type AuthSignature, type CharacterRecord } from './schema.js';
export interface VerifyResult { valid: boolean; reason?: 'UNKNOWN_KEY_ID' | 'ALGO_MISMATCH' | 'MISSING_SIGNED_FIELD' | 'SIGNATURE_MISMATCH' | 'VERSION_UNSUPPORTED'; }
export interface CharacterSigner { sign(payload: unknown): AuthSignature; verify(record: unknown): VerifyResult; }
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
}
function signedPayload(record: Partial<CharacterRecord>): Record<string, unknown> {
  const keys = ['characterId', 'schemaVersion', 'generatorVersion', 'charSeed', 'dna'] as const;
  for (const key of keys) if (record[key] === undefined) throw new Error(`missing signed field ${key}`);
  const payload: Record<string, unknown> = Object.fromEntries(keys.map((key) => [key, record[key]]));
  if(record.generatorVersion==='1.2.0'){if(!record.identity?.voice_profile)throw new Error('missing signed voice profile');payload['identity']=record.identity;}
  return payload;
}
/** Internal single-trusted-server signing only. Never distribute the HMAC key to clients or third-party adapters. */
export class HmacSha256Signer implements CharacterSigner {
  constructor(private readonly keyring: Readonly<Record<string, string>>, private readonly activeKeyId: string) {
    if (!keyring[activeKeyId]) throw new Error('active key id is not present in keyring');
    if (Object.values(keyring).some((secret) => secret.length < 16)) throw new Error('HMAC secrets must be at least 16 characters');
  }
  sign(payload: unknown): AuthSignature { const value = createHmac('sha256', this.keyring[this.activeKeyId]!).update(canonical(payload)).digest('hex'); return { algorithm: 'HMAC-SHA256', keyId: this.activeKeyId, value }; }
  verify(input: unknown): VerifyResult {
    const parsed = CharacterRecordSchema.safeParse(input);
    if (!parsed.success) return { valid: false, reason: 'MISSING_SIGNED_FIELD' };
    const record = parsed.data;
    if (record.schemaVersion !== '0.2-lite' || !['1.0.0','1.1.0','1.2.0'].includes(record.generatorVersion)) return { valid: false, reason: 'VERSION_UNSUPPORTED' };
    if (record.generatorVersion === '1.2.0' && !record.identity?.voice_profile) return { valid: false, reason: 'MISSING_SIGNED_FIELD' };
    if (record.signature.algorithm !== 'HMAC-SHA256') return { valid: false, reason: 'ALGO_MISMATCH' };
    const secret = this.keyring[record.signature.keyId]; if (!secret) return { valid: false, reason: 'UNKNOWN_KEY_ID' };
    const expected = createHmac('sha256', secret).update(canonical(signedPayload(record))).digest(); const actual = Buffer.from(record.signature.value, 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual) ? { valid: true } : { valid: false, reason: 'SIGNATURE_MISMATCH' };
  }
}
export { canonical as canonicalizeForSigning };



