import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ActivePlan,
  BudgetAndCircuitGuard,
  classifyProviderError,
  CyberHeistThirdPartyAdapter,
  decryptSecret,
  distillSemanticBeliefsFromMatch,
  encryptSecret,
  maskApiKey,
  MatchEvent,
  normalizeToCanonicalCharacter,
  OpenGameRegistry,
  PersistentArenaStore,
} from '../src/index.js';

describe('Phase 6-8: Canonical Storage, Semantic Distillation, Security Guard & 3rd-Party Adapter', () => {
  it('normalizes legacy character formats into strict CanonicalCharacter and persists atomically', () => {
    const tmpFile = path.join(os.tmpdir(), `arena_test_${Date.now()}.json`);
    try {
      const legacy = {
        id: 'legacy_1',
        name: '林彻',
        mbti: 'intj',
        stats: { POW: 10, AGI: 99, VIT: 72, INT: 88, TEC: 82, LCK: 55 },
        personality: { aggression: 15, altruism: -30, tilt_resistance: 65, talkativeness: -40 },
      };
      const canon = normalizeToCanonicalCharacter(legacy);
      expect(canon.genes.POW).toBe(15);
      expect(canon.genes.AGI).toBe(95);
      expect(canon.axes.teamwork).toBe(-30);
      expect(canon.axes.composure).toBe(65);

      const store1 = new PersistentArenaStore(tmpFile);
      store1.upsertCharacter(canon);

      const store2 = new PersistentArenaStore(tmpFile);
      expect(store2.listCharacters()).toHaveLength(1);
      expect(store2.listCharacters()[0]?.codename).toBe('林彻');
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  it('distills verifiable SemanticBeliefs from MatchEvent stream', () => {
    const events: MatchEvent[] = [
      { eventId: 'e1', matchId: 'm1', frame: 60, type: 'PARRY_SUCCESS', actorId: '陆沉', targetId: '阿火', payload: {} },
      { eventId: 'e2', matchId: 'm1', frame: 180, type: 'PARRY_SUCCESS', actorId: '陆沉', targetId: '阿火', payload: {} },
      { eventId: 'e3', matchId: 'm1', frame: 240, type: 'ALLY_BETRAYED', actorId: '苏白', targetId: '阿火', payload: {} },
    ];
    const beliefs = distillSemanticBeliefsFromMatch({ selfEntityId: '阿火', events });
    expect(beliefs.some((b) => b.targetEntityId === '陆沉' && b.statement.includes('弹反'))).toBe(true);
    expect(beliefs.some((b) => b.targetEntityId === '苏白' && b.statement.includes('背叛'))).toBe(true);
  });

  it('enforces call budget, provider circuit breaker, and AES-256-GCM key vault', () => {
    const guard = new BudgetAndCircuitGuard(3, 2, 10_000);
    expect(guard.checkAllowed('m1', 'deepseek', 1000).allowed).toBe(true);
    guard.recordFailure('m1', 'deepseek', classifyProviderError(429, 'rate limit'), 1000);
    guard.recordFailure('m1', 'deepseek', classifyProviderError(502, 'bad gateway'), 1100);

    // Circuit opens after 2 consecutive failures
    expect(guard.checkAllowed('m1', 'deepseek', 1200)).toMatchObject({ allowed: false, reason: 'CIRCUIT_OPEN' });
    // Recovers after cooldown
    expect(guard.checkAllowed('m1', 'deepseek', 12_000).allowed).toBe(true);
    guard.recordSuccess('m1', 'deepseek');
    // 3 calls total hits budget limit
    expect(guard.checkAllowed('m1', 'deepseek', 12_500)).toMatchObject({ allowed: false, reason: 'BUDGET_EXCEEDED' });

    const cipher = encryptSecret('sk-live-1234567890abcdef', 'local-master-secret');
    expect(cipher).not.toContain('sk-live');
    expect(decryptSecret(cipher, 'local-master-secret')).toBe('sk-live-1234567890abcdef');
    expect(maskApiKey('sk-live-1234567890abcdef')).toBe('sk-l****cdef');
  });

  it('registers 3rd-party CyberHeistThirdPartyAdapter without touching core platform', () => {
    const registry = new OpenGameRegistry();
    registry.register(CyberHeistThirdPartyAdapter);
    const plan: ActivePlan = {
      goal: 'REVENGE_TARGET',
      intent: 'RECKLESS_ALL_IN', // Not in heist allowedIntents -> safely clamped
      targetId: 'B',
      reason: 'revenge',
      createdFrame: 0,
      expiresFrame: 120,
      degraded: false,
    };
    const res = registry.dispatchSandboxed('resource-heist-4p', plan);
    expect(res.clamped).toBe(true);
    expect(res.actionCode).toBe('RAID_RIVAL_VAULT');
  });
});
