import { describe, expect, it } from 'vitest';
import {
  CanonicalCharacter,
  DynamicActionSchemaDef,
  issueGameLaunchToken,
  mapSocialPrimitiveToMatchEvent,
  MindModelProvider,
  stepDynamicGameDecision,
  UNIVERSAL_PROTOCOL_VERSION,
  UniversalGameManifestSchema,
  validateDynamicAction,
  verifyGameLaunchToken,
} from '../src/index.js';

const testChar: CanonicalCharacter = {
  characterId: 'c_dyn_1',
  codename: '苏白',
  mbti: 'ENTP',
  genes: { POW: 65, AGI: 78, VIT: 60, INT: 86, TEC: 76, LCK: 72 },
  axes: { aggression: 25, teamwork: 12, composure: 15, talkativeness: 70 },
  values: { win: 70, pride: 88, loyalty: 60, vengeance: 75 },
  speechStyle: '嘴毒爱整活',
};

const pokerSchema: DynamicActionSchemaDef = {
  type: 'object',
  properties: {
    move: { type: 'string', enum: ['FOLD', 'CHECK', 'CALL', 'RAISE', 'ALL_IN'] },
    raiseAmount: { type: 'integer', minimum: 0, maximum: 500 },
  },
  required: ['move'],
  defaultFallback: { move: 'CHECK', raiseAmount: 0 },
};

describe('Universal Open Game Protocol & Dynamic Action Schema (v2.0)', () => {
  it('validates external desktop game manifest and rejects unsafe sandbox flags', () => {
    const valid = UniversalGameManifestSchema.parse({
      gameId: 'cyber-poker-6p',
      displayName: '赛博德州 6人桌',
      version: '1.0.0',
      protocolVersion: UNIVERSAL_PROTOCOL_VERSION,
      engine: 'unity',
      executable: { win32: './bin/CyberPoker.exe' },
      clockMode: 'TURN_BASED',
      visibilityMode: 'PER_SEAT_SECRET',
      topology: { modes: ['SOLO_FFA'], minSeats: 2, maxSeats: 6, allowHuman: true },
      actionSchemas: { BETTING_TURN: pokerSchema },
      sandbox: { canMutateCharacterDna: false, canReadForeignMindMemory: false, maxEventNoteLength: 80 },
    });
    expect(valid.engine).toBe('unity');

    expect(() =>
      UniversalGameManifestSchema.parse({
        ...valid,
        sandbox: { canMutateCharacterDna: true, canReadForeignMindMemory: false, maxEventNoteLength: 80 },
      })
    ).toThrow();
  });

  it('validates & clamps dynamic actions and degrades cleanly on illegal enum or provider timeout', async () => {
    const ok = validateDynamicAction(pokerSchema, { move: 'RAISE', raiseAmount: 9999 });
    expect(ok.valid).toBe(true);
    expect(ok.sanitized).toEqual({ move: 'RAISE', raiseAmount: 500 });

    const bad = validateDynamicAction(pokerSchema, { move: 'CHEAT_WIN' });
    expect(bad.valid).toBe(false);
    expect(bad.sanitized).toEqual({ move: 'CHECK', raiseAmount: 0 });

    const mockProvider: MindModelProvider = {
      providerName: 'mock',
      modelName: 'mock-poker-v1',
      async complete() {
        return {
          resolvedModelVersion: 'mock-poker-v1',
          rawText: JSON.stringify({
            thought: '我拿了双A，加注200试探对面。',
            action: { move: 'RAISE', raiseAmount: 200 },
            speak: true,
            utterance: '跟不跟？不跟就弃牌吧。',
          }),
        };
      },
    };

    const res = await stepDynamicGameDecision({
      character: testChar,
      gameDisplayName: '赛博德州',
      phase: 'BETTING_TURN',
      actionSchema: pokerSchema,
      publicObservation: { pot: 120 },
      privateObservation: { hand: ['AS', 'AH'] },
      provider: mockProvider,
    });
    expect(res.degraded).toBe(false);
    expect(res.action).toEqual({ move: 'RAISE', raiseAmount: 200 });
    expect(res.utterance).toContain('弃牌');

    const timeoutProvider: MindModelProvider = {
      providerName: 'broken',
      modelName: 'timeout',
      async complete() {
        throw new Error('TIMEOUT');
      },
    };
    const fallback = await stepDynamicGameDecision({
      character: testChar,
      gameDisplayName: '赛博德州',
      phase: 'BETTING_TURN',
      actionSchema: pokerSchema,
      publicObservation: { pot: 120 },
      provider: timeoutProvider,
    });
    expect(fallback.degraded).toBe(true);
    expect(fallback.action).toEqual({ move: 'CHECK', raiseAmount: 0 });
  });

  it('maps cross-game social primitives and verifies HMAC game launch tokens', () => {
    const ev = mapSocialPrimitiveToMatchEvent({
      matchId: 'm_dice_1',
      frame: 4,
      primitive: 'BETRAYED',
      actorId: '阿火',
      targetId: '林岚',
      note: '关键局拆穿盟友',
    });
    expect(ev.type).toBe('ALLY_BETRAYED');
    expect(ev.actorId).toBe('阿火');

    const token = issueGameLaunchToken({ roomId: 'room_1', gameId: 'cyber-dice-duel', secret: 's3cr3t' });
    expect(verifyGameLaunchToken(token, 's3cr3t')).toEqual({
      valid: true,
      roomId: 'room_1',
      gameId: 'cyber-dice-duel',
    });
    expect(verifyGameLaunchToken(token + 'x', 's3cr3t').valid).toBe(false);
  });
});
