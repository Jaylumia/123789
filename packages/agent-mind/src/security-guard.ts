import crypto from 'node:crypto';

export type ProviderErrorKind = 'RATE_LIMIT' | 'AUTH_ERROR' | 'TIMEOUT' | 'UPSTREAM_5XX' | 'NETWORK_OR_UNKNOWN';

export function classifyProviderError(statusCode: number | undefined, message: string): ProviderErrorKind {
  if (statusCode === 401 || statusCode === 403) return 'AUTH_ERROR';
  if (statusCode === 429) return 'RATE_LIMIT';
  if (statusCode !== undefined && statusCode >= 500) return 'UPSTREAM_5XX';
  if (/abort|timeout/i.test(message)) return 'TIMEOUT';
  return 'NETWORK_OR_UNKNOWN';
}

export interface CircuitState {
  failures: number;
  openUntilMs: number;
  lastErrorKind?: ProviderErrorKind;
}

/**
 * 生产级单局调用预算 + 供应商熔断器
 */
export class BudgetAndCircuitGuard {
  private readonly matchCallCounts = new Map<string, number>();
  private readonly circuits = new Map<string, CircuitState>();

  constructor(
    private readonly maxCallsPerMatch = 120,
    private readonly failureThreshold = 4,
    private readonly cooldownMs = 30_000
  ) {}

  checkAllowed(matchId: string, providerKey: string, nowMs = Date.now()): {
    allowed: boolean;
    reason?: 'BUDGET_EXCEEDED' | 'CIRCUIT_OPEN';
    remainingBudget: number;
  } {
    const used = this.matchCallCounts.get(matchId) ?? 0;
    const remaining = Math.max(0, this.maxCallsPerMatch - used);
    if (used >= this.maxCallsPerMatch) {
      return { allowed: false, reason: 'BUDGET_EXCEEDED', remainingBudget: 0 };
    }
    const c = this.circuits.get(providerKey);
    if (c && c.openUntilMs > nowMs) {
      return { allowed: false, reason: 'CIRCUIT_OPEN', remainingBudget: remaining };
    }
    return { allowed: true, remainingBudget: remaining };
  }

  recordSuccess(matchId: string, providerKey: string): void {
    this.matchCallCounts.set(matchId, (this.matchCallCounts.get(matchId) ?? 0) + 1);
    this.circuits.set(providerKey, { failures: 0, openUntilMs: 0 });
  }

  recordFailure(
    matchId: string,
    providerKey: string,
    kind: ProviderErrorKind,
    nowMs = Date.now()
  ): CircuitState {
    this.matchCallCounts.set(matchId, (this.matchCallCounts.get(matchId) ?? 0) + 1);
    const prev = this.circuits.get(providerKey) ?? { failures: 0, openUntilMs: 0 };
    const failures = prev.failures + 1;
    const openUntilMs = failures >= this.failureThreshold ? nowMs + this.cooldownMs : 0;
    const next: CircuitState = { failures, openUntilMs, lastErrorKind: kind };
    this.circuits.set(providerKey, next);
    return next;
  }

  getStatus(matchId: string): { used: number; limit: number; circuits: Record<string, CircuitState> } {
    return {
      used: this.matchCallCounts.get(matchId) ?? 0,
      limit: this.maxCallsPerMatch,
      circuits: Object.fromEntries(this.circuits.entries()),
    };
  }
}

/**
 * 后端 API Key AES-256-GCM 加密与脱敏掩码工具
 */
export function encryptSecret(plainText: string, masterKeyHex: string): string {
  const key = crypto.createHash('sha256').update(masterKeyHex).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plainText, 'utf-8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(cipherText: string, masterKeyHex: string): string {
  const [ivHex, tagHex, encHex] = cipherText.split(':');
  if (!ivHex || !tagHex || !encHex) throw new Error('INVALID_CIPHERTEXT');
  const key = crypto.createHash('sha256').update(masterKeyHex).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const dec = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
  return dec.toString('utf-8');
}

export function maskApiKey(rawKey: string): string {
  if (rawKey.length <= 8) return '****';
  return `${rawKey.slice(0, 4)}****${rawKey.slice(-4)}`;
}
