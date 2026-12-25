import { describe, expect, it } from 'vitest';
import {
  CanonicalCharacter,
  MatchEvent,
  MindHubStore,
  MindModelProvider,
} from '../src/index.js';

const sampleChar: CanonicalCharacter = {
  characterId: 'char_cross_game',
  codename: '阿火',
  mbti: 'ESTP',
  genes: { POW: 84, AGI: 75, VIT: 82, INT: 58, TEC: 68, LCK: 62 },
  axes: { aggression: 60, teamwork: 15, composure: -40, talkativeness: 50 },
  values: { win: 60, pride: 90, loyalty: 65, vengeance: 88 },
  speechStyle: '火爆直爽',
};

const revengeProvider: MindModelProvider = {
  providerName: 'mock',
  modelName: 'mock-v1',
  async complete({ userDataJson }) {
    const obs = JSON.parse(userDataJson);
    const resentment = obs.relationship?.resentment ?? 0;
    return {
      resolvedModelVersion: 'mock-v1',
      rawText: JSON.stringify({
        thought: resentment > 0 ? '记仇触发，优先报复目标' : '正常推进',
        goal: resentment > 0 ? 'REVENGE_TARGET' : 'WIN_CLEAN',
        intent: resentment > 0 ? 'RECKLESS_ALL_IN' : 'PRESSURE_MIX',
        speak: false,
      }),
    };
  },
};

describe('Phase 3 Unified MindHubStore & Cross-Game Adapters', () => {
  it('drives fighter-2d, drift-kart-3d, and wuxia-3d from the exact same MindState and MatchEvent stream', async () => {
    const hub = new MindHubStore();
    hub.registerMind({
      mindId: 'mind_ahuo',
      selfEntityId: '阿火',
      character: sampleChar,
      modelProvider: 'mock',
      modelName: 'mock-v1',
      enableMemory: true,
      enableRelationships: true,
    });

    const taunt: MatchEvent = {
      eventId: 'ev_cross_1',
      matchId: 'm_cross',
      frame: 100,
      type: 'TAUNT_RECEIVED',
      actorId: '陆沉',
      targetId: '阿火',
      payload: { note: '弯道挑衅' },
    };
    hub.ingestEvent(taunt);

    const obs = {
      frame: 120,
      selfHp: 850,
      selfMeter: 40,
      oppId: '陆沉',
      oppHp: 900,
      oppMeter: 30,
      distancePx: 120,
      selfCornerDistPx: 200,
      oppCornerDistPx: 200,
      recentPublicChat: [],
    };

    const fCmd = await hub.stepAndAdapt({ mindId: 'mind_ahuo', gameId: 'fighter-2d', obs, provider: revengeProvider });
    const kCmd = await hub.stepAndAdapt({ mindId: 'mind_ahuo', gameId: 'drift-kart-3d', obs, provider: revengeProvider });
    const wCmd = await hub.stepAndAdapt({ mindId: 'mind_ahuo', gameId: 'wuxia-3d', obs, provider: revengeProvider });

    expect(fCmd.command.tacticCode).toBe('PRESSURE');
    expect(kCmd.command.tacticCode).toBe('REVENGE_BUMP');
    expect(kCmd.command.itemPolicy).toBe('SAVE_FOR_RIVAL');
    expect(wCmd.command.tacticCode).toBe('EDGE_KNOCKOFF');
    expect(hub.getEventLog()).toHaveLength(1);
    expect(hub.getMind('mind_ahuo')?.relationships['陆沉']?.evidenceEventIds).toContain('ev_cross_1');
  });
});
