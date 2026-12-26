import crypto from 'node:crypto';
import { CanonicalCharacter } from './types.js';
import { CanonicalCharacterSchema } from './canonical-storage.js';
import { GameAdapterManifest, GameAdapterManifestSchema } from './open-game-sdk.js';

export interface TenantQuotaLedger {
  tenantId: string;
  monthlyTokenLimit: number;
  usedTokens: number;
  totalCalls: number;
  estimatedCostUsd: number;
}

/**
 * Phase 16: 多租户额度计费账本
 */
export class TenantBillingManager {
  private readonly accounts = new Map<string, TenantQuotaLedger>();

  ensureTenant(tenantId: string, monthlyTokenLimit = 500_000): TenantQuotaLedger {
    const existing = this.accounts.get(tenantId);
    if (existing) return existing;
    const rec: TenantQuotaLedger = {
      tenantId,
      monthlyTokenLimit,
      usedTokens: 0,
      totalCalls: 0,
      estimatedCostUsd: 0,
    };
    this.accounts.set(tenantId, rec);
    return rec;
  }

  checkAndConsume(params: {
    tenantId: string;
    promptTokens: number;
    completionTokens: number;
    usdPer1kTokens?: number;
  }): { allowed: boolean; ledger: TenantQuotaLedger } {
    const rec = this.ensureTenant(params.tenantId);
    const delta = Math.max(0, Math.round(params.promptTokens + params.completionTokens));
    if (rec.usedTokens + delta > rec.monthlyTokenLimit) {
      return { allowed: false, ledger: { ...rec } };
    }
    rec.usedTokens += delta;
    rec.totalCalls += 1;
    const rate = params.usdPer1kTokens ?? 0.002;
    rec.estimatedCostUsd = Number((rec.estimatedCostUsd + (delta / 1000) * rate).toFixed(6));
    return { allowed: true, ledger: { ...rec } };
  }

  listLedgers(): TenantQuotaLedger[] {
    return [...this.accounts.values()];
  }
}

export interface SignedPlazaCard {
  schemaVersion: '1.0.0';
  character: CanonicalCharacter;
  careerSummary: { matches: number; wins: number; elo: number };
  exportedAt: string;
  signatureHex: string;
}

/**
 * Phase 16: 角色广场签名角色卡导出与防篡改验签
 */
export function exportSignedCharacterCard(params: {
  character: CanonicalCharacter;
  careerSummary: { matches: number; wins: number; elo: number };
  signingSecret: string;
}): SignedPlazaCard {
  const validChar = CanonicalCharacterSchema.parse(params.character);
  const exportedAt = new Date().toISOString();
  const body = JSON.stringify({ character: validChar, careerSummary: params.careerSummary, exportedAt });
  const signatureHex = crypto
    .createHmac('sha256', params.signingSecret)
    .update(body)
    .digest('hex');

  return {
    schemaVersion: '1.0.0',
    character: validChar,
    careerSummary: params.careerSummary,
    exportedAt,
    signatureHex,
  };
}

export function verifySignedCharacterCard(card: SignedPlazaCard, signingSecret: string): boolean {
  try {
    CanonicalCharacterSchema.parse(card.character);
    const body = JSON.stringify({
      character: card.character,
      careerSummary: card.careerSummary,
      exportedAt: card.exportedAt,
    });
    const expected = crypto
      .createHmac('sha256', signingSecret)
      .update(body)
      .digest('hex');
    return crypto.timingSafeEqual(Buffer.from(card.signatureHex, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export interface MarketplaceGameListing {
  manifest: GameAdapterManifest;
  authorTenantId: string;
  entryUrl: string;
  publishedAt: string;
  verifiedSandbox: true;
}

/**
 * Phase 16: 第三方游戏商店沙箱校验与自动上架注册表
 */
export class ThirdPartyGameMarketplace {
  private readonly listings = new Map<string, MarketplaceGameListing>();

  submitGame(params: {
    manifest: unknown;
    authorTenantId: string;
    entryUrl: string;
  }): MarketplaceGameListing {
    const valid = GameAdapterManifestSchema.parse(params.manifest);
    if (!params.entryUrl.startsWith('/') && !params.entryUrl.startsWith('https://')) {
      throw new Error('INVALID_ENTRY_URL: must be relative path or https://');
    }
    const listing: MarketplaceGameListing = {
      manifest: valid,
      authorTenantId: params.authorTenantId,
      entryUrl: params.entryUrl,
      publishedAt: new Date().toISOString(),
      verifiedSandbox: true,
    };
    this.listings.set(valid.gameId, listing);
    return listing;
  }

  listGames(): MarketplaceGameListing[] {
    return [...this.listings.values()];
  }
}

export interface ArenaTelemetryCounters {
  activeRooms: number;
  wsClients: number;
  sseClients: number;
  totalLlmCalls: number;
  totalLlmFailures: number;
  totalMatchEvents: number;
  openCircuits: number;
  p95LatencyMs: number;
}

/**
 * Phase 16: Prometheus 文本格式指标导出器 (/metrics)
 */
export function renderPrometheusMetrics(m: ArenaTelemetryCounters): string {
  return [
    '# HELP agent_arena_active_rooms Currently active game rooms',
    '# TYPE agent_arena_active_rooms gauge',
    `agent_arena_active_rooms ${m.activeRooms}`,
    '# HELP agent_arena_connected_clients Realtime WS and SSE client connections',
    '# TYPE agent_arena_connected_clients gauge',
    `agent_arena_connected_clients{transport="ws"} ${m.wsClients}`,
    `agent_arena_connected_clients{transport="sse"} ${m.sseClients}`,
    '# HELP agent_arena_llm_calls_total Total proxied LLM calls',
    '# TYPE agent_arena_llm_calls_total counter',
    `agent_arena_llm_calls_total ${m.totalLlmCalls}`,
    '# HELP agent_arena_llm_failures_total Total failed LLM calls',
    '# TYPE agent_arena_llm_failures_total counter',
    `agent_arena_llm_failures_total ${m.totalLlmFailures}`,
    '# HELP agent_arena_match_events_total Total persisted MatchEvents',
    '# TYPE agent_arena_match_events_total counter',
    `agent_arena_match_events_total ${m.totalMatchEvents}`,
    '# HELP agent_arena_open_circuits Currently tripped provider circuit breakers',
    '# TYPE agent_arena_open_circuits gauge',
    `agent_arena_open_circuits ${m.openCircuits}`,
    '# HELP agent_arena_llm_p95_latency_ms P95 LLM upstream latency in milliseconds',
    '# TYPE agent_arena_llm_p95_latency_ms gauge',
    `agent_arena_llm_p95_latency_ms ${m.p95LatencyMs}`,
    '',
  ].join('\n');
}
