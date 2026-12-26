import { describe, expect, it } from 'vitest';
import {
  AgentLeagueLadder,
  AgentMindState,
  buildMatchReplayTimeline,
  CanonicalCharacter,
  MatchEvent,
  MultiRoomManager,
} from '../src/index.js';

describe('Phase 9-12: Multi-Room Isolation, Replay Timeline & Elo League Ladder', () => {
  it('manages isolated multi-rooms with invite codes, spectators, and owner permissions', () => {
    const mgr = new MultiRoomManager();
    const owner = mgr.issueTenantToken({ tenantId: 'u_owner', agentName: 'HostAgent' });
    const player2 = mgr.issueTenantToken({ tenantId: 'u_p2', agentName: 'DeepSeekPlayer' });
    const spec = mgr.issueTenantToken({ tenantId: 'u_spec', agentName: 'Viewer', role: 'SPECTATOR' });

    const room = mgr.createRoom({
      ownerToken: owner.token,
      gameId: 'drift-kart-3d',
      maxSlots: 2,
      enableRelationships: true,
    });

    const j1 = mgr.joinRoomByInvite({ token: owner.token, inviteCode: room.inviteCode });
    const j2 = mgr.joinRoomByInvite({ token: player2.token, inviteCode: room.inviteCode });
    const js = mgr.joinRoomByInvite({ token: spec.token, inviteCode: room.inviteCode, asSpectator: true });

    expect(j1.slotIndex).toBe(0);
    expect(j2.slotIndex).toBe(1);
    expect(js.mode).toBe('SPECTATOR');
    expect(room.spectatorTenantIds).toContain('u_spec');

    // Non-owner cannot change room status
    expect(() => mgr.setRoomStatus(room.roomId, player2.token, 'RUNNING')).toThrow('FORBIDDEN_NOT_OWNER');
    expect(mgr.setRoomStatus(room.roomId, owner.token, 'RUNNING').status).toBe('RUNNING');
  });

  it('replays MatchEvent timeline deterministically and updates cross-model Elo ladder', () => {
    const ch: CanonicalCharacter = {
      characterId: 'c1',
      codename: '阿火',
      mbti: 'ESTP',
      genes: { POW: 82, AGI: 74, VIT: 78, INT: 56, TEC: 68, LCK: 65 },
      axes: { aggression: 55, teamwork: 10, composure: -35, talkativeness: 60 },
      values: { win: 60, pride: 90, loyalty: 55, vengeance: 88 },
      speechStyle: '火爆直爽',
    };
    const initialMind: AgentMindState = {
      mindId: 'm_ahuo',
      characterId: 'c1',
      modelProvider: 'deepseek',
      modelName: 'deepseek-chat',
      resolvedModelVersion: 'deepseek-chat',
      promptHash: 'abc',
      enableMemory: true,
      enableRelationships: true,
      currentPlan: null,
      workingEvents: [],
      episodicMemories: [],
      semanticBeliefs: [],
      relationships: {},
      llmCalls: 0,
      degradedCalls: 0,
      silentTurns: 0,
      spokenTurns: 0,
    };

    const events: MatchEvent[] = [
      { eventId: 'e1', matchId: 'm1', frame: 10, type: 'TAUNT_RECEIVED', actorId: '陆沉', targetId: '阿火', payload: {} },
      { eventId: 'e2', matchId: 'm1', frame: 60, type: 'ATTACK_HIT', actorId: '陆沉', targetId: '阿火', payload: { damage: 150 } },
    ];
    const timeline = buildMatchReplayTimeline({ initialMind, character: ch, selfEntityId: '阿火', events });
    expect(timeline).toHaveLength(2);
    expect(timeline[0]!.mindSnapshot.relationships['陆沉']?.resentment).toBeGreaterThan(0);
    expect(timeline[1]!.mindSnapshot.relationships['陆沉']?.resentment).toBeGreaterThan(
      timeline[0]!.mindSnapshot.relationships['陆沉']?.resentment ?? 0
    );

    const ladder = new AgentLeagueLadder();
    ladder.recordMatchResult({ idA: 'agent_gpt', modelA: 'gpt-4o-mini', idB: 'agent_ds', modelB: 'deepseek-chat', winner: 'A' });
    const board = ladder.getLeaderboard();
    expect(board[0]?.entityId).toBe('agent_gpt');
    expect(board[0]?.rating).toBeGreaterThan(1200);
    expect(board[1]?.rating).toBeLessThan(1200);
  });
});
