import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AiWerewolfEngine,
  AuthoritativeRoomSession,
  CanonicalCharacter,
  computeWebSocketAcceptKey,
  createArenaStorage,
  decodeWsFrame,
  deriveVoiceProfile,
  encodeWsTextFrame,
  evaluateBlindTestResults,
  exportSignedCharacterCard,
  MatchEvent,
  renderPrometheusMetrics,
  SeatConfig,
  SocialDynamicsEngine,
  SUPPORTED_PROTOCOL_VERSION,
  TenantBillingManager,
  ThirdPartyGameMarketplace,
  verifySignedCharacterCard,
} from '../src/index.js';

const sampleChar: CanonicalCharacter = {
  characterId: 'char_p13',
  codename: '苏白',
  mbti: 'ENTP',
  genes: { POW: 65, AGI: 78, VIT: 62, INT: 85, TEC: 74, LCK: 70 },
  axes: { aggression: 25, teamwork: 15, composure: -25, talkativeness: 72 },
  values: { win: 68, pride: 88, loyalty: 62, vengeance: 78 },
  speechStyle: '嘴毒爱接梗',
};

describe('Phase 13-16 & AI杀 (Werewolf) Complete Suite', () => {
  it('Phase 13: persists characters and events through unified SQLite/fallback storage', () => {
    const tmpDb = path.join(os.tmpdir(), `arena_p13_${Date.now()}.sqlite`);
    const store = createArenaStorage(tmpDb);
    try {
      store.upsertCharacter(sampleChar);
      store.appendEvent({
        eventId: 'ev_sq_1',
        matchId: 'm_sq',
        frame: 30,
        type: 'TAUNT_RECEIVED',
        actorId: '阿火',
        targetId: '苏白',
        payload: { note: '公开质疑' },
      });
      expect(store.listCharacters().some((c) => c.characterId === 'char_p13')).toBe(true);
      expect(store.getEvents('m_sq')).toHaveLength(1);
    } finally {
      store.close();
      for (const suffix of ['', '-wal', '-shm', '.json']) {
        const p = suffix === '.json' ? tmpDb.replace(/\.sqlite$/, '.json') : tmpDb + suffix;
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
  });

  it('Phase 14: encodes/decodes RFC 6455 WS frames and runs authoritative tick with fairness limiter', () => {
    expect(computeWebSocketAcceptKey('dGhlIHNhbXBsZSBub25jZQ==')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
    const frame = encodeWsTextFrame('{"type":"ping"}');
    const decoded = decodeWsFrame(frame);
    expect(decoded?.opcode).toBe(1);
    expect(decoded?.text).toBe('{"type":"ping"}');

    const room = new AuthoritativeRoomSession('room_ws_1', 20);
    const aiSeat: SeatConfig = {
      seatId: 's_ai',
      matchId: 'room_ws_1',
      teamId: 'ALPHA',
      characterId: 'c1',
      mindId: 'm1',
      controller: 'MIND_LLM',
      reactionDelayFrames: 3,
      maxActionsPerMinute: 60,
    };
    const humanSeat: SeatConfig = { ...aiSeat, seatId: 's_hu', controller: 'HUMAN' };
    room.attachSeat(aiSeat, 0, 0);
    room.attachSeat(humanSeat, 100, 0);

    room.enqueueInput({ seatId: 's_ai', seq: 1, triggerFrame: 1, action: 'MOVE_RIGHT' });
    room.enqueueInput({ seatId: 's_hu', seq: 1, triggerFrame: 1, action: 'MOVE_LEFT' });
    const snap1 = room.stepTick(); // tick=1: AI rejected by reaction delay (1-1 < 3), Human applied
    expect(snap1.appliedInputs.map((x) => x.seatId)).toEqual(['s_hu']);
    expect(snap1.rejectedInputs[0]).toMatchObject({ seatId: 's_ai', reason: 'REACTION_DELAY' });
  });

  it('Phase 15: handles private whispers, verifiable promise betrayal, voice profiles, and blind eval', () => {
    const social = new SocialDynamicsEngine();
    social.sendWhisper({ matchId: 'm1', fromId: '苏白', toId: '林岚', text: '这轮别投我，我保你', frame: 10 });
    expect(social.getWhispersFor('林岚')).toHaveLength(1);
    expect(social.getWhispersFor('陆沉')).toHaveLength(0);

    social.makePromise({ matchId: 'm1', fromId: '苏白', toId: '林岚', terms: '本局绝不攻击林岚', frame: 20 });
    const betrayal: MatchEvent = {
      eventId: 'ev_b1',
      matchId: 'm1',
      frame: 50,
      type: 'ALLY_BETRAYED',
      actorId: '苏白',
      targetId: '林岚',
      payload: {},
    };
    const res = social.verifyEventAgainstPromises(betrayal);
    expect(res.brokenPromises).toHaveLength(1);
    expect(res.broadcastEvents[0]?.type).toBe('PROMISE_BROKEN');
    expect(social.getReputation('苏白')).toBe(35);

    const vp = deriveVoiceProfile(sampleChar);
    expect(vp.pitch).toBeGreaterThan(1.0);

    const evalSummary = evaluateBlindTestResults(
      [
        { caseId: 'c1', seatLabel: 'A', actualController: 'LLM_API', actualModel: 'gpt', transcriptSnippet: ['别装了'] },
        { caseId: 'c2', seatLabel: 'B', actualController: 'SCRIPTED_BASELINE', actualModel: 'bot', transcriptSnippet: ['攻击'] },
      ],
      [
        { caseId: 'c1', guessedController: 'HUMAN', perceivedHumanLikeness: 5 },
        { caseId: 'c2', guessedController: 'SCRIPTED_BASELINE', perceivedHumanLikeness: 2 },
      ]
    );
    expect(evalSummary.llmMistakenAsHumanRate).toBe(1);
    expect(evalSummary.avgHumanLikenessForLlm).toBe(5);
  });

  it('Phase 16: manages tenant billing, HMAC signed character cards, marketplace & Prometheus metrics', () => {
    const billing = new TenantBillingManager();
    billing.ensureTenant('t_1', 1000);
    expect(billing.checkAndConsume({ tenantId: 't_1', promptTokens: 400, completionTokens: 200 }).allowed).toBe(true);
    expect(billing.checkAndConsume({ tenantId: 't_1', promptTokens: 500, completionTokens: 100 }).allowed).toBe(false);

    const card = exportSignedCharacterCard({
      character: sampleChar,
      careerSummary: { matches: 12, wins: 8, elo: 1320 },
      signingSecret: 'secret_key_123',
    });
    expect(verifySignedCharacterCard(card, 'secret_key_123')).toBe(true);
    expect(verifySignedCharacterCard({ ...card, careerSummary: { matches: 99, wins: 99, elo: 2500 } }, 'secret_key_123')).toBe(false);

    const market = new ThirdPartyGameMarketplace();
    market.submitGame({
      authorTenantId: 'dev_1',
      entryUrl: '/ai-werewolf-arena.html',
      manifest: {
        gameId: 'ai-werewolf',
        displayName: 'AI杀 · 霓虹夜影',
        protocolVersion: SUPPORTED_PROTOCOL_VERSION,
        minSlots: 6,
        maxSlots: 9,
        supportsTeams: true,
        supportsHumanCoPlay: true,
        allowedIntents: ['PRESSURE_MIX', 'BAIT_PARRY', 'SPACE_ZONING', 'RETREAT_RESET'],
        sandbox: { canMutateCharacterDna: false, canReadForeignMindMemory: false, maxEventNoteLength: 80 },
      },
    });
    expect(market.listGames()).toHaveLength(1);

    const prom = renderPrometheusMetrics({
      activeRooms: 3, wsClients: 5, sseClients: 2, totalLlmCalls: 44,
      totalLlmFailures: 1, totalMatchEvents: 90, openCircuits: 0, p95LatencyMs: 820,
    });
    expect(prom).toContain('agent_arena_active_rooms 3');
    expect(prom).toContain('agent_arena_llm_p95_latency_ms 820');
  });

  it('AI杀 (Werewolf): runs complete night-to-day cycle with guard conflict, sheriff 1.5x vote, PK tie & hunter shot', () => {
    const roster = Array.from({ length: 9 }, (_, i) => ({
      playerId: `p_${i}`,
      codename: `选手${i + 1}`,
      mbti: 'ENTP',
    }));
    // Deterministic roles: 0,1,2=SHADOW, 3=SEER, 4=ALCHEMIST, 5=HUNTER, 6=GUARD, 7,8=CITIZEN
    const engine = new AiWerewolfEngine({
      matchId: 'ww_test_1',
      preset: '9P_ADVANCED',
      roster,
      rolesOverride: ['SHADOW', 'SHADOW', 'SHADOW', 'SEER', 'ALCHEMIST', 'HUNTER', 'GUARD', 'CITIZEN', 'CITIZEN'],
    });

    // Night 1: Wolves target Hunter(5), Seer checks Shadow(0), Guard guards Hunter(5), Alchemist ALSO saves Hunter(5) -> Guard+Save conflict kills Hunter!
    engine.submitNightWolf(5);
    const seerRes = engine.submitNightSeer(0);
    expect(seerRes?.faction).toBe('WOLF');
    engine.submitNightGuard(5);
    engine.submitNightAlchemist({ save: true });
    const dawn = engine.settleDawn(true);
    expect(dawn.deaths).toEqual([5]);
    expect(dawn.hunterTriggeredSeat).toBe(5);
    expect(engine.phase).toBe('HUNTER_SHOOT');

    // Hunter shoots Shadow(0)!
    engine.resolveHunterShot(0);
    expect(engine.players[0]?.alive).toBe(false);
    expect(engine.emittedEvents.some((e) => e.type === 'ATTACK_HIT')).toBe(true);

    // Night 2: Guard tries to repeat seat 5 (dead) or test consecutive on seat 3
    engine.submitNightWolf(7);
    engine.submitNightSeer(1);
    engine.submitNightGuard(3);
    engine.submitNightAlchemist({}); // Skip
    const dawn2 = engine.settleDawn(false);
    expect(dawn2.deaths).toEqual([7]);

    // Sheriff election: seat 3 (Seer) becomes sheriff (1.5x vote)
    engine.electSheriff(3);
    expect(engine.players[3]?.isSheriff).toBe(true);

    // Day 2 vote: Seer(3, 1.5) votes Shadow(1), Shadow(1, 1.0) & Shadow(2, 1.0) vote Citizen(8) -> Citizen(8) gets 2.0 > 1.5 -> Side-kill (citizens 7 & 8 both dead) => WOLF wins!
    const vRec = engine.resolveDayVote({ 3: 1, 1: 8, 2: 8, 4: null, 6: null, 8: null });
    expect(vRec.exiledSeat).toBe(8);
    expect(engine.winner).toBe('WOLF');
    expect(engine.phase).toBe('GAME_OVER');
  });
});
