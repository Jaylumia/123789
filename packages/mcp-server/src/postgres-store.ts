import { createHash } from 'node:crypto';

/**
 * 轻量 SQL Pool 抽象（兼容 pg.Pool / postgres.js 适配器）
 */
export interface SqlQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface SqlPoolLike {
  query<T = Record<string, unknown>>(
    text: string,
    values?: ReadonlyArray<unknown>
  ): Promise<SqlQueryResult<T>>;
}

export interface StoredCharacterRecord {
  character_id: string;
  owner_id: string;
  codename: string;
  pool: 'casual' | 'ranked';
  schema_version: string;
  generator_version: string;
  char_seed: string;
  dna: Record<string, unknown>;
  identity: Record<string, unknown>;
  signature: {
    alg: string;
    key_id: string;
    value: string;
  };
  retired: boolean;
}

export interface IdempotencyLookupResult {
  status: 'NEW' | 'REPLAY' | 'CONFLICT';
  cachedResponse?: Record<string, unknown> | undefined;
}

export function hashRequestPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/**
 * 生产级 PostgreSQL 存储实现（平滑替换 Milestone 1 的 DevInMemoryCharacterStore）
 */
export class PostgresCharacterStore {
  constructor(private readonly pool: SqlPoolLike) {}

  public async checkIdempotency(
    ownerId: string,
    idempotencyKey: string,
    requestHash: string
  ): Promise<IdempotencyLookupResult> {
    const res = await this.pool.query<{
      request_hash: string;
      response_json: Record<string, unknown>;
    }>(
      `SELECT request_hash, response_json
       FROM idempotency_records
       WHERE owner_id = $1 AND idempotency_key = $2 AND expires_at > NOW()`,
      [ownerId, idempotencyKey]
    );
    const row = res.rows[0];
    if (!row) return { status: 'NEW' };
    if (row.request_hash !== requestHash) return { status: 'CONFLICT' };
    return { status: 'REPLAY', cachedResponse: row.response_json };
  }

  public async saveIdempotency(
    ownerId: string,
    idempotencyKey: string,
    requestHash: string,
    responseJson: Record<string, unknown>,
    ttlSeconds = 86400
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO idempotency_records (owner_id, idempotency_key, request_hash, response_json, expires_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW() + ($5 || ' seconds')::interval)
       ON CONFLICT (owner_id, idempotency_key) DO NOTHING`,
      [ownerId, idempotencyKey, requestHash, JSON.stringify(responseJson), ttlSeconds]
    );
  }

  public async insertCharacter(record: StoredCharacterRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO characters (
        character_id, owner_id, codename, pool, schema_version, generator_version,
        char_seed, dna_json, identity_json, signature_alg, signature_key_id, signature_value, retired
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13)`,
      [
        record.character_id,
        record.owner_id,
        record.codename,
        record.pool,
        record.schema_version,
        record.generator_version,
        record.char_seed,
        JSON.stringify(record.dna),
        JSON.stringify(record.identity),
        record.signature.alg,
        record.signature.key_id,
        record.signature.value,
        record.retired,
      ]
    );
  }

  public async getCharacterById(characterId: string): Promise<StoredCharacterRecord | null> {
    const res = await this.pool.query<{
      character_id: string;
      owner_id: string;
      codename: string;
      pool: 'casual' | 'ranked';
      schema_version: string;
      generator_version: string;
      char_seed: string;
      dna_json: Record<string, unknown>;
      identity_json: Record<string, unknown>;
      signature_alg: string;
      signature_key_id: string;
      signature_value: string;
      retired: boolean;
    }>(`SELECT * FROM characters WHERE character_id = $1`, [characterId]);

    const r = res.rows[0];
    if (!r) return null;
    return {
      character_id: r.character_id,
      owner_id: r.owner_id,
      codename: r.codename,
      pool: r.pool,
      schema_version: r.schema_version,
      generator_version: r.generator_version,
      char_seed: r.char_seed,
      dna: r.dna_json,
      identity: r.identity_json,
      signature: {
        alg: r.signature_alg,
        key_id: r.signature_key_id,
        value: r.signature_value,
      },
      retired: r.retired,
    };
  }

  /**
   * 俱乐部 5 槽位管理：仅允许角色归属人操作且未锁定赛季的槽位
   */
  public async assignRosterSlot(
    ownerId: string,
    slotIndex: number,
    characterId: string
  ): Promise<void> {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 4) {
      throw new RangeError('Roster slotIndex must be 0..4');
    }
    const char = await this.getCharacterById(characterId);
    if (!char || char.owner_id !== ownerId || char.retired) {
      throw new Error('CHARACTER_OWNERSHIP_OR_STATE_INVALID');
    }
    await this.pool.query(
      `INSERT INTO roster_slots (owner_id, slot_index, character_id, season_locked, updated_at)
       VALUES ($1, $2, $3, FALSE, NOW())
       ON CONFLICT (owner_id, slot_index)
       DO UPDATE SET character_id = EXCLUDED.character_id, updated_at = NOW()
       WHERE roster_slots.season_locked = FALSE`,
      [ownerId, slotIndex, characterId]
    );
  }
}
