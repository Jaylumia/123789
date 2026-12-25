import { describe, expect, it } from 'vitest';
import {
  ActivePlan,
  FairnessRateLimiter,
  OpenGameRegistry,
  SeatConfig,
  SUPPORTED_PROTOCOL_VERSION,
} from '../src/index.js';

describe('Phase 4 Open Game SDK, Sandbox & Human Co-Play Fairness', () => {
  it('registers a third-party game manifest and clamps disallowed intents inside sandbox', () => {
    const registry = new OpenGameRegistry();
    registry.register({
      manifest: {
        gameId: 'cyber-chess-3d',
        displayName: '赛博战棋 3D',
        protocolVersion: SUPPORTED_PROTOCOL_VERSION,
        minSlots: 2,
        maxSlots: 4,
        supportsTeams: true,
        supportsHumanCoPlay: true,
        allowedIntents: ['SPACE_ZONING', 'PRESSURE_MIX'],
        sandbox: {
          canMutateCharacterDna: false,
          canReadForeignMindMemory: false,
          maxEventNoteLength: 60,
        },
      },
      translateIntent(plan) {
        return { actionCode: `CHESS_${plan.intent}` };
      },
    });

    const illegalPlan: ActivePlan = {
      goal: 'REVENGE_TARGET',
      intent: 'RECKLESS_ALL_IN',
      targetId: 'B',
      reason: 'test clamp',
      createdFrame: 0,
      expiresFrame: 120,
      degraded: false,
    };

    const res = registry.dispatchSandboxed('cyber-chess-3d', illegalPlan);
    expect(res.clamped).toBe(true);
    expect(res.actionCode).toBe('CHESS_SPACE_ZONING');
  });

  it('enforces reaction delay and APM cap for AI seats while keeping HUMAN seats unrestricted', () => {
    const limiter = new FairnessRateLimiter();
    const aiSeat: SeatConfig = {
      seatId: 'seat_ai_1',
      matchId: 'm1',
      teamId: 'ALPHA',
      characterId: 'c1',
      mindId: 'm1',
      controller: 'MIND_LLM',
      reactionDelayFrames: 12,
      maxActionsPerMinute: 2,
    };
    const humanSeat: SeatConfig = {
      ...aiSeat,
      seatId: 'seat_human_1',
      controller: 'HUMAN',
    };

    // Too fast (< 12 frames reaction delay)
    expect(limiter.canExecuteAction({ seat: aiSeat, triggerFrame: 100, currentFrame: 105 })).toEqual({
      allowed: false,
      reason: 'REACTION_DELAY',
    });

    // Allowed twice within 1 minute window
    expect(limiter.canExecuteAction({ seat: aiSeat, triggerFrame: 100, currentFrame: 112 }).allowed).toBe(true);
    expect(limiter.canExecuteAction({ seat: aiSeat, triggerFrame: 120, currentFrame: 135 }).allowed).toBe(true);

    // 3rd action within 1 minute hits APM cap
    expect(limiter.canExecuteAction({ seat: aiSeat, triggerFrame: 140, currentFrame: 160 })).toEqual({
      allowed: false,
      reason: 'APM_LIMIT',
    });

    // Human seat is never throttled
    expect(limiter.canExecuteAction({ seat: humanSeat, triggerFrame: 100, currentFrame: 101 }).allowed).toBe(true);
  });
});
