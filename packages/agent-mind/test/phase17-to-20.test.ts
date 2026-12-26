import { describe, expect, it } from 'vitest';
import {
  AuthoritativeWerewolfRoom,
  buildMatchHighlightsReel,
  createAggressiveDeceptivePolicy,
  createCautiousAnalyticalPolicy,
  hasRequiredRole,
  issueArenaJwt,
  MatchEvent,
  runWerewolfSocialBenchmark,
  SlidingWindowRateLimiter,
  verifyArenaJwt,
} from '../src/index.js';

describe('Phase 17-20: Anti-Cheat Multiplayer Werewolf, Social Benchmark, Director & Auth', () => {
  it('Phase 17: enforces zero role leakage in masked server-authoritative Werewolf room', () => {
    const roster = Array.from({ length: 6 }, (_, i) => ({
      playerId: `p_${i}`,
      codename: `玩家${i + 1}`,
      mbti: 'ENTP',
    }));
    // Seat 0,1 = SHADOW, Seat 2 = SEER, Seat 3 = ALCHEMIST, Seat 4,5 = CITIZEN
    const room = new AuthoritativeWerewolfRoom('ww_room_1', 'ABC123', {
      preset: '6P_FAST',
      roster,
      rolesOverride: ['SHADOW', 'SHADOW', 'SEER', 'ALCHEMIST', 'CITIZEN', 'CITIZEN'],
    });

    const s0 = room.claimSeat('tenant_wolf0', 0);
    const s4 = room.claimSeat('tenant_civ4', 4);
    expect(s0).toBe(0);
    expect(s4).toBe(4);

    // Wolf sends secret wolf chat
    room.submitTenantAction({ tenantId: 'tenant_wolf0', actionType: 'WOLF_CHAT', text: '今晚刀3号女巫' });

    // Citizen view MUST NOT see wolf roles, wolf chat, or alchemist potions
    const civView = room.getMaskedView({ tenantId: 'tenant_civ4' });
    expect(civView.viewerRole).toBe('CITIZEN');
    expect(civView.seats[0]?.visibleRole).toBeNull();
    expect(civView.seats[1]?.visibleRole).toBeNull();
    expect(civView.seats[4]?.visibleRole).toBe('CITIZEN');
    expect(civView.wolfChatLog).toHaveLength(0);
    expect(civView.alchemistPotions).toBeNull();

    // Wolf view sees fellow wolf & wolf chat, but NOT seer/citizen roles
    const wolfView = room.getMaskedView({ tenantId: 'tenant_wolf0' });
    expect(wolfView.seats[1]?.visibleRole).toBe('SHADOW');
    expect(wolfView.seats[2]?.visibleRole).toBeNull();
    expect(wolfView.wolfChatLog).toHaveLength(1);

    // Citizen cannot submit WOLF_KILL
    expect(() =>
      room.submitTenantAction({ tenantId: 'tenant_civ4', actionType: 'WOLF_KILL', targetSeat: 2 })
    ).toThrow('INVALID_WOLF_PHASE_OR_ROLE');
  });

  it('Phase 17: runs headless AI杀 social-deduction benchmark and differentiates policies', () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const agg = runWerewolfSocialBenchmark({ policy: createAggressiveDeceptivePolicy(), seeds });
    const cau = runWerewolfSocialBenchmark({ policy: createCautiousAnalyticalPolicy(), seeds });

    expect(agg.matches).toBe(10);
    expect(agg.wolfBluffSeerRate).toBeGreaterThan(cau.wolfBluffSeerRate);
    expect(cau.abstainVoteRate).toBeGreaterThan(agg.abstainVoteRate);
  });

  it('Phase 19: AI Director scores MatchEvents and extracts ranked highlights reel', () => {
    const events: MatchEvent[] = [
      { eventId: 'e1', matchId: 'm1', frame: 10, type: 'TAUNT_RECEIVED', actorId: '阿火', targetId: '陆沉', payload: {} },
      { eventId: 'e2', matchId: 'm1', frame: 40, type: 'PARRY_SUCCESS', actorId: '陆沉', targetId: '阿火', payload: {} },
      { eventId: 'e3', matchId: 'm1', frame: 90, type: 'PROMISE_BROKEN', actorId: '苏白', targetId: '林岚', payload: { note: '背刺盟友' } },
    ];
    const reel = buildMatchHighlightsReel(events, 3);
    expect(reel).toHaveLength(3);
    expect(reel[0]?.sourceEventId).toBe('e3');
    expect(reel[0]?.hypeScore).toBe(96);
    expect(reel[0]?.cameraCue).toBe('PAN_BETRAYAL');
  });

  it('Phase 20: issues/verifies HS256 JWT, enforces RBAC and sliding-window rate limit', () => {
    const secret = 'prod_jwt_secret_2026';
    const token = issueArenaJwt({ tenantId: 'u_admin', name: 'Host', role: 'ADMIN', secret, ttlSec: 60, nowSec: 1000 });
    const ok = verifyArenaJwt(token, secret, 1020);
    expect(ok.valid).toBe(true);
    expect(ok.payload?.sub).toBe('u_admin');
    expect(hasRequiredRole(ok.payload!.role, 'PLAYER')).toBe(true);

    // Expired
    expect(verifyArenaJwt(token, secret, 1100)).toEqual({ valid: false, error: 'TOKEN_EXPIRED' });
    // Tampered
    expect(verifyArenaJwt(token + 'x', secret, 1020).valid).toBe(false);

    // Sliding-window rate limit
    const limiter = new SlidingWindowRateLimiter(2, 10_000);
    expect(limiter.consume('ip_1', 1000).allowed).toBe(true);
    expect(limiter.consume('ip_1', 2000).allowed).toBe(true);
    expect(limiter.consume('ip_1', 3000).allowed).toBe(false);
    expect(limiter.consume('ip_1', 11_500).allowed).toBe(true);
  });
});
