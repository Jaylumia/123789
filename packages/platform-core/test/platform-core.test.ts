import { describe, expect, it } from 'vitest';
import {
  forgeCharacterFromPromptLocal,
  generateRandomCharacter,
} from '../src/character-forge.js';
import {
  createUnifiedRoomSession,
  formatRelationshipContextForAgent,
} from '../src/room-orchestrator.js';

describe('Agent Arena Unified Platform Core', () => {
  it('generates bell-curve random characters and prompt-forged characters with 6-dim genes', () => {
    const randChar = generateRandomCharacter(() => 0.5);
    expect(randChar.genes.POW).toBeGreaterThanOrEqual(15);
    expect(randChar.genes.POW).toBeLessThanOrEqual(95);
    expect(randChar.originMode).toBe('RANDOM_GACHA');

    const hotTank = forgeCharacterFromPromptLocal('重装暴躁老哥，爱红温硬刚', () => 0.5);
    expect(hotTank.originMode).toBe('PROMPT_FORGED');
    expect(hotTank.genes.VIT).toBeGreaterThan(randChar.genes.VIT);
    expect(hotTank.axes.aggression).toBeGreaterThan(randChar.axes.aggression);
    expect(hotTank.axes.composure).toBeLessThan(randChar.axes.composure);
  });

  it('orchestrates multi-model room slots and honors the relationship system toggle', () => {
    const c1 = generateRandomCharacter(() => 0.3);
    const c2 = generateRandomCharacter(() => 0.7);

    const relMap = {
      [c1.id]: [{ targetCharacterId: c2.id, targetCodename: c2.codename, grudgeCount: 3, assistCount: 0, lastSummary: '上局连炸3次' }],
    };

    const withRel = createUnifiedRoomSession({
      gameId: 'drift-kart-3d',
      matchMode: 'ffa',
      enableRelationships: true,
      preMatchBriefing: '目标前三',
      slots: [
        { slotIndex: 0, teamId: 'SOLO_0', controllerType: 'LLM_API', character: c1 },
        { slotIndex: 1, teamId: 'SOLO_1', controllerType: 'HUMAN', character: c2 },
      ],
      relationships: relMap,
    });
    expect(formatRelationshipContextForAgent(withRel, c1.id)).toContain('上局连炸3次');

    const withoutRel = createUnifiedRoomSession({
      gameId: 'drift-kart-3d',
      matchMode: 'team',
      enableRelationships: false,
      preMatchBriefing: '目标前三',
      slots: [
        { slotIndex: 0, teamId: 'ALPHA', controllerType: 'LLM_API', character: c1 },
        { slotIndex: 1, teamId: 'BETA', controllerType: 'MCP_EXTERNAL', character: c2 },
      ],
      relationships: relMap,
    });
    expect(formatRelationshipContextForAgent(withoutRel, c1.id)).toContain('已关闭');
    expect(withoutRel.slots[0]?.teamId).toBe('ALPHA');
    expect(withoutRel.slots[1]?.teamId).toBe('BETA');
  });
});
