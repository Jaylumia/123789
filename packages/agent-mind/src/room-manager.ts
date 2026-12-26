import crypto from 'node:crypto';
import { GameAdapterId } from './game-adapters.js';

export interface TenantSession {
  token: string;
  tenantId: string;
  agentName: string;
  role: 'PLAYER' | 'SPECTATOR' | 'ADMIN';
  createdAtMs: number;
}

export interface ManagedRoom {
  roomId: string;
  inviteCode: string;
  gameId: GameAdapterId | string;
  ownerTenantId: string;
  enableRelationships: boolean;
  maxSlots: number;
  status: 'WAITING' | 'RUNNING' | 'FINISHED';
  playerTenants: Record<number, string>; // slotIndex -> tenantId
  spectatorTenantIds: string[];
  createdAtMs: number;
}

/**
 * Phase 10: 多房间生命周期管理 + 多租户 Token 隔离
 */
export class MultiRoomManager {
  private readonly rooms = new Map<string, ManagedRoom>();
  private readonly tenants = new Map<string, TenantSession>();

  issueTenantToken(params: {
    tenantId: string;
    agentName: string;
    role?: 'PLAYER' | 'SPECTATOR' | 'ADMIN';
  }): TenantSession {
    const token = `aat_${crypto.randomBytes(16).toString('hex')}`;
    const session: TenantSession = {
      token,
      tenantId: params.tenantId,
      agentName: params.agentName,
      role: params.role ?? 'PLAYER',
      createdAtMs: Date.now(),
    };
    this.tenants.set(token, session);
    return session;
  }

  verifyToken(token: string): TenantSession | null {
    return this.tenants.get(token) ?? null;
  }

  createRoom(params: {
    ownerToken: string;
    gameId: GameAdapterId | string;
    maxSlots: number;
    enableRelationships: boolean;
  }): ManagedRoom {
    const owner = this.verifyToken(params.ownerToken);
    if (!owner) throw new Error('UNAUTHORIZED_TOKEN');

    const roomId = `room_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const inviteCode = crypto.randomBytes(3).toString('hex').toUpperCase();
    const room: ManagedRoom = {
      roomId,
      inviteCode,
      gameId: params.gameId,
      ownerTenantId: owner.tenantId,
      enableRelationships: params.enableRelationships,
      maxSlots: params.maxSlots,
      status: 'WAITING',
      playerTenants: {},
      spectatorTenantIds: [],
      createdAtMs: Date.now(),
    };
    this.rooms.set(roomId, room);
    return room;
  }

  joinRoomByInvite(params: {
    token: string;
    inviteCode: string;
    asSpectator?: boolean;
  }): { room: ManagedRoom; slotIndex: number | null; mode: 'PLAYER' | 'SPECTATOR' } {
    const session = this.verifyToken(params.token);
    if (!session) throw new Error('UNAUTHORIZED_TOKEN');

    const room = [...this.rooms.values()].find((r) => r.inviteCode === params.inviteCode.toUpperCase());
    if (!room) throw new Error('ROOM_NOT_FOUND');

    if (params.asSpectator || session.role === 'SPECTATOR') {
      if (!room.spectatorTenantIds.includes(session.tenantId)) {
        room.spectatorTenantIds.push(session.tenantId);
      }
      return { room, slotIndex: null, mode: 'SPECTATOR' };
    }

    // 幂等重连：已占槽位直接返回
    for (const [idxStr, tid] of Object.entries(room.playerTenants)) {
      if (tid === session.tenantId) {
        return { room, slotIndex: Number(idxStr), mode: 'PLAYER' };
      }
    }

    for (let i = 0; i < room.maxSlots; i++) {
      if (!room.playerTenants[i]) {
        room.playerTenants[i] = session.tenantId;
        return { room, slotIndex: i, mode: 'PLAYER' };
      }
    }
    throw new Error('ROOM_FULL');
  }

  setRoomStatus(roomId: string, ownerToken: string, status: ManagedRoom['status']): ManagedRoom {
    const owner = this.verifyToken(ownerToken);
    const room = this.rooms.get(roomId);
    if (!owner || !room) throw new Error('NOT_FOUND');
    if (room.ownerTenantId !== owner.tenantId && owner.role !== 'ADMIN') {
      throw new Error('FORBIDDEN_NOT_OWNER');
    }
    room.status = status;
    return room;
  }

  listRooms(): ManagedRoom[] {
    return [...this.rooms.values()];
  }
}
