import { createHash } from 'node:crypto';
import { mintCharacterDNA, type CharacterRecord, type CharacterSigner } from '@agent-arena/shared-dna';
import type { AuthContext } from './auth.js';
export type Clock = () => number;
function canonicalJson(value:unknown):string{if(value===null||typeof value!=='object')return JSON.stringify(value);if(Array.isArray(value))return `[${value.map(canonicalJson).join(',')}]`;const record=value as Record<string,unknown>;return `{${Object.keys(record).sort().map(key=>`${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;}export class StoreError extends Error { constructor(readonly code: string, message: string) { super(message); this.name = 'StoreError'; } }
export interface MintRequest { codename?: string; statBiases: Record<string, number>; tier: 'balanced' | 'specialist' | 'wildcard'; pool: 'casual' | 'ranked'; idempotencyKey: string; }
export interface CharacterStore {
  mint(auth: AuthContext, request: MintRequest): Promise<CharacterRecord>;
  get(characterId: string): Promise<CharacterRecord | undefined>;
  assertOwner(auth: AuthContext, characterId: string): Promise<CharacterRecord>;
  manageRoster(auth: AuthContext, action: 'assign'|'retire'|'lock_season'|'unlock_season', characterId?: string, slot?: number): Promise<readonly (string|null)[]>;
  quotaRemaining(ownerId: string, pool: 'casual'|'ranked'): Promise<number>;
}
/** DEV_IN_MEMORY_STUB: state is lost on restart and is not shared across processes. Replace with PostgreSQL + Redis before production. */
export class DevInMemoryCharacterStore implements CharacterStore {
  private readonly records = new Map<string, CharacterRecord>();
  private readonly idempotency = new Map<string, { requestHash: string; characterId: string }>();
  private readonly quotas = new Map<string, number[]>();
  private readonly rosters = new Map<string, (string|null)[]>();
  private readonly locked = new Set<string>();
  private readonly mutexes = new Map<string, Promise<void>>();
  constructor(private readonly signer: CharacterSigner, private readonly clock: Clock = Date.now) {}
  private async withOwnerLock<T>(ownerId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.mutexes.get(ownerId) ?? Promise.resolve(); let release!: () => void; const current = new Promise<void>((resolve) => { release = resolve; }); const tail=previous.then(()=>current);
    this.mutexes.set(ownerId, tail); await previous;
    try { return await work(); } finally { release(); if (this.mutexes.get(ownerId) === tail) this.mutexes.delete(ownerId); }
  }
  async mint(auth: AuthContext, request: MintRequest): Promise<CharacterRecord> {
    return this.withOwnerLock(auth.ownerId, async () => {
      const composite = `${auth.ownerId}:${request.idempotencyKey}`, requestHash = createHash('sha256').update(canonicalJson(request)).digest('hex');
      const old = this.idempotency.get(composite);
      if (old) { if (old.requestHash !== requestHash) throw new StoreError('IDEMPOTENCY_CONFLICT','idempotency key was reused with different parameters'); return this.records.get(old.characterId)!; }
      const windowMs = request.pool === 'casual' ? 3_600_000 : 7 * 24 * 3_600_000, limit = request.pool === 'casual' ? 20 : 5, now = this.clock(), quotaKey = `${auth.ownerId}:${request.pool}`;
      if (!Number.isFinite(now)) throw new Error('clock returned a non-finite value');
      const recent = (this.quotas.get(quotaKey) ?? []).filter((stamp) => now - stamp < windowMs);
      if (recent.length >= limit) throw new StoreError('QUOTA_EXCEEDED',`${request.pool} quota exhausted`);
      const seed = Number.parseInt(createHash('sha256').update(`${composite}:${now}:${recent.length}`).digest('hex').slice(0,8),16) >>> 0;
      const mintInput = { charSeed: seed, ownerId: auth.ownerId, tier: request.tier, statBiases: request.statBiases, now: new Date(now), ...(request.codename === undefined ? {} : { codename: request.codename }) }; const unsigned = mintCharacterDNA(mintInput, this.signer);
      const record = unsigned;
      this.records.set(record.characterId, record); this.quotas.set(quotaKey,[...recent,now]); this.idempotency.set(composite,{ requestHash, characterId: record.characterId });
      return record;
    });
  }
  async get(characterId: string) { return this.records.get(characterId); }
  async quotaRemaining(ownerId: string, pool: 'casual'|'ranked'): Promise<number> { const windowMs = pool === 'casual' ? 3_600_000 : 7*24*3_600_000, limit = pool === 'casual' ? 20 : 5, now = this.clock(); return Math.max(0, limit - (this.quotas.get(`${ownerId}:${pool}`) ?? []).filter((stamp) => now-stamp < windowMs).length); }
  async manageRoster(auth: AuthContext, action: 'assign'|'retire'|'lock_season'|'unlock_season', characterId?: string, slot?: number): Promise<readonly (string|null)[]> {
    return this.withOwnerLock(auth.ownerId, async () => {
      const roster = this.rosters.get(auth.ownerId) ?? [null,null,null,null,null];
      if (action !== 'unlock_season' && this.locked.has(auth.ownerId)) throw new StoreError('ROSTER_LOCKED','roster is locked for the season');
      if (action === 'lock_season') this.locked.add(auth.ownerId);
      else if (action === 'unlock_season') this.locked.delete(auth.ownerId);
      else {
        if (slot === undefined) throw new StoreError('INVALID_SLOT','slot is required');
        if (action === 'assign') { if (!characterId) throw new StoreError('INVALID_CHARACTER','character_id is required'); const record = this.records.get(characterId); if (!record || record.ownerId !== auth.ownerId) throw new StoreError('FORBIDDEN_OWNER_MISMATCH','character does not belong to authenticated owner'); roster[slot] = characterId; }
        else { const index = roster.indexOf(characterId ?? ''); if (index < 0) throw new StoreError('CHARACTER_NOT_IN_ROSTER','character not in roster'); roster[index] = null; }
      }
      this.rosters.set(auth.ownerId, roster); return [...roster];
    });
  }
  async assertOwner(auth: AuthContext, characterId: string): Promise<CharacterRecord> { const record = this.records.get(characterId); if (!record) throw new StoreError('CHARACTER_NOT_FOUND','character not found'); if (record.ownerId !== auth.ownerId) throw new StoreError('FORBIDDEN_OWNER_MISMATCH','character does not belong to authenticated owner'); if (!this.signer.verify(record).valid) throw new StoreError('SIGNATURE_INVALID','character signature failed verification'); return record; }
}




