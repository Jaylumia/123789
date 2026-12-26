import crypto from 'node:crypto';

export type ArenaRole = 'ADMIN' | 'PLAYER' | 'SPECTATOR';

export interface ArenaJwtPayload {
  sub: string; // tenantId
  name: string;
  role: ArenaRole;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): Buffer {
  const padLen = (4 - (str.length % 4)) % 4;
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

/**
 * 零依赖签发标准 HS256 JWT
 */
export function issueArenaJwt(params: {
  tenantId: string;
  name: string;
  role: ArenaRole;
  secret: string;
  ttlSec?: number;
  nowSec?: number;
}): string {
  const now = params.nowSec ?? Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: ArenaJwtPayload = {
    sub: params.tenantId,
    name: params.name,
    role: params.role,
    iat: now,
    exp: now + (params.ttlSec ?? 3600 * 24),
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', params.secret).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${sig}`;
}

export function verifyArenaJwt(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): { valid: boolean; payload?: ArenaJwtPayload; error?: string } {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, error: 'MALFORMED_JWT' };
  const [header, body, sig] = parts as [string, string, string];
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, error: 'INVALID_SIGNATURE' };
  }
  try {
    const payload = JSON.parse(base64UrlDecode(body).toString('utf-8')) as ArenaJwtPayload;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return { valid: false, error: 'TOKEN_EXPIRED' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, error: 'INVALID_PAYLOAD' };
  }
}

export function hasRequiredRole(actual: ArenaRole, required: ArenaRole): boolean {
  const rank: Record<ArenaRole, number> = { SPECTATOR: 1, PLAYER: 2, ADMIN: 3 };
  return rank[actual] >= rank[required];
}

/**
 * 生产级滑动窗口 HTTP 限流器（按 IP 或 tenantId 防刷）
 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly maxRequests = 120,
    private readonly windowMs = 60_000
  ) {}

  consume(key: string, nowMs = Date.now()): { allowed: boolean; remaining: number; resetInMs: number } {
    const cutoff = nowMs - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= this.maxRequests) {
      this.hits.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        resetInMs: Math.max(0, recent[0]! + this.windowMs - nowMs),
      };
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      resetInMs: this.windowMs,
    };
  }
}
