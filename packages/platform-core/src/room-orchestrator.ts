import { PlatformCharacter } from './character-forge.js';

export type SupportedGameId = 'drift-kart-3d' | 'wuxia-3d' | 'fighter-2d';
export type RoomMatchMode = 'ffa' | 'team';
export type SlotControllerType = 'HUMAN' | 'LLM_API' | 'MCP_EXTERNAL' | 'LOCAL_BOT';

export interface ModelEndpointBinding {
  presetName: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface RoomSlotConfig {
  slotIndex: number;
  teamId: string;
  controllerType: SlotControllerType;
  character: PlatformCharacter;
  modelBinding?: ModelEndpointBinding;
  mcpClientId?: string;
}

export interface RelationshipRecord {
  targetCharacterId: string;
  targetCodename: string;
  grudgeCount: number;
  assistCount: number;
  lastSummary: string;
}

export interface UnifiedRoomSession {
  roomId: string;
  gameId: SupportedGameId;
  matchMode: RoomMatchMode;
  /** 平台级开关：是否启用跨局/局内关系账本（宿敌/默契） */
  enableRelationships: boolean;
  preMatchBriefing: string;
  slots: RoomSlotConfig[];
  relationships: Record<string, RelationshipRecord[]>; // characterId -> records
  createdAt: string;
}

export const GAME_SLOT_LIMITS: Record<SupportedGameId, number> = {
  'drift-kart-3d': 8,
  'wuxia-3d': 6,
  'fighter-2d': 2,
};

/**
 * 校验并构建多模型同房调度会话
 */
export function createUnifiedRoomSession(params: {
  gameId: SupportedGameId;
  matchMode: RoomMatchMode;
  enableRelationships: boolean;
  preMatchBriefing: string;
  slots: RoomSlotConfig[];
  relationships?: Record<string, RelationshipRecord[]>;
}): UnifiedRoomSession {
  const maxSlots = GAME_SLOT_LIMITS[params.gameId];
  if (params.slots.length < 2 || params.slots.length > maxSlots) {
    throw new Error(`Game ${params.gameId} requires 2..${maxSlots} slots, got ${params.slots.length}`);
  }

  return {
    roomId: `room_${Date.now().toString(36)}`,
    gameId: params.gameId,
    matchMode: params.matchMode,
    enableRelationships: params.enableRelationships,
    preMatchBriefing: params.preMatchBriefing.trim(),
    slots: params.slots.map((s, idx) => ({
      ...s,
      slotIndex: idx,
      teamId: params.matchMode === 'team' ? (idx % 2 === 0 ? 'ALPHA' : 'BETA') : `SOLO_${idx}`,
    })),
    relationships: params.enableRelationships ? (params.relationships ?? {}) : {},
    createdAt: new Date().toISOString(),
  };
}

/**
 * 根据房间的 enableRelationships 开关，生成喂给某个 Agent 的标准化关系上下文
 */
export function formatRelationshipContextForAgent(
  session: UnifiedRoomSession,
  characterId: string
): string {
  if (!session.enableRelationships) {
    return '关系系统：已关闭（纯竞技模式，无历史恩怨包袱，专注本局胜负）';
  }
  const list = session.relationships[characterId] ?? [];
  if (list.length === 0) {
    return '关系系统：已启用（当前暂无历史恩怨，将随本局互动实时记录宿敌与默契）';
  }
  const items = list.map(
    (r) => `${r.targetCodename}(恩怨:${r.grudgeCount}次/配合:${r.assistCount}次${r.lastSummary ? ' · ' + r.lastSummary : ''})`
  );
  return `关系系统：已启用 | 历史关系账本：${items.join('；')}`;
}
