export type MintPool = 'casual' | 'ranked';

export interface RedisLikeClient {
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
  set(key: string, value: string, ...args: Array<string | number>): Promise<string | null>;
  del(key: string): Promise<number>;
}

export interface QuotaCheckResult {
  allowed: boolean;
  pool: MintPool;
  used: number;
  limit: number;
  retryAfterMs: number;
}

export const POOL_QUOTA_RULES: Record<MintPool, { limit: number; windowMs: number }> = {
  casual: { limit: 20, windowMs: 60 * 60 * 1000 },         // 20 次 / 1 小时
  ranked: { limit: 5, windowMs: 7 * 24 * 60 * 60 * 1000 }, // 5 次 / 7 天
};

// Redis 原子滑窗计数 Lua 脚本（彻底消除多进程并发超发）
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local current = redis.call('ZCARD', key)
if current >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = window
  if oldest[2] then
    retry = math.max(1, (tonumber(oldest[2]) + window) - now)
  end
  return {0, current, retry}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, current + 1, 0}
`;

/**
 * 生产级 Redis 双池独立滑窗配额 + 分布式互斥锁
 * - 兼容 ioredis / node-redis 客户端适配器
 * - casual 与 ranked 严格隔离
 */
export class RedisQuotaLimiter {
  private readonly redis: RedisLikeClient;
  private readonly nowMs: () => number;
  private readonly keyPrefix: string;

  constructor(
    redis: RedisLikeClient,
    options: { nowMs?: () => number; keyPrefix?: string } = {}
  ) {
    this.redis = redis;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.keyPrefix = options.keyPrefix ?? 'aa:quota';
  }

  public async consumeMintQuota(
    ownerId: string,
    pool: MintPool,
    requestId: string
  ): Promise<QuotaCheckResult> {
    const rule = POOL_QUOTA_RULES[pool];
    const now = this.nowMs();
    const key = `${this.keyPrefix}:${pool}:${ownerId}`;
    const member = `${now}:${requestId}`;

    const raw = (await this.redis.eval(
      SLIDING_WINDOW_LUA,
      1,
      key,
      now,
      rule.windowMs,
      rule.limit,
      member
    )) as [number, number, number];

    const allowed = Number(raw[0]) === 1;
    const used = Number(raw[1]);
    const retryAfterMs = Number(raw[2]);

    return {
      allowed,
      pool,
      used,
      limit: rule.limit,
      retryAfterMs,
    };
  }

  /**
   * 跨进程分布式互斥锁（按 ownerId 串行化铸造与阵容变更）
   */
  public async withOwnerLock<T>(
    ownerId: string,
    ttlMs: number,
    fn: () => Promise<T>
  ): Promise<T> {
    const lockKey = `${this.keyPrefix}:lock:${ownerId}`;
    const token = `${this.nowMs()}_${Math.random().toString(36).slice(2)}`;
    const acquired = await this.redis.set(lockKey, token, 'PX', ttlMs, 'NX');
    if (!acquired) {
      throw new Error('OWNER_CONCURRENCY_LOCK_BUSY');
    }
    try {
      return await fn();
    } finally {
      await this.redis.del(lockKey);
    }
  }
}
