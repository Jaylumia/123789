import crypto from 'node:crypto';
import { CONFIG } from './config.mjs';
import { getStore } from './storage.mjs';

const rooms = new Map();       // roomId -> Room
const inviteIndex = new Map(); // INVITE_CODE -> roomId

function genInviteCode() {
  for (let i = 0; i < 10; i++) {
    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    if (!inviteIndex.has(code)) return code;
  }
  return `R${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

export function createRoom({ gameId, ownerId, ownerName, matchMode = 'ffa', enableRelationships = true, maxSlots, dualModelDefaults = null, slots = null }) {
  const store = getStore();
  const game = store.games.find((g) => g.gameId === gameId) || store.games[0];
  const count = Math.max(game.minSlots || 1, Math.min(game.maxSlots || 8, Number(maxSlots || game.maxSlots || 4)));
  const roomId = `room_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const inviteCode = genInviteCode();

  // Smart diverse roster picker: prefers unique base names & mixed MBTIs (avoids filling room with X / X·改 / X·改·改 clones)
  const pickDiverseChars = (allChars, n) => {
    const baseName = (c) => String(c?.codename || '').replace(/(?:·改)+$/g, '').trim();
    const isClone = (c) => /·改$/.test(String(c?.codename || ''));
    const chosen = [];
    const usedIds = new Set();
    const usedBases = new Set();
    const usedMbtis = new Set();
    const tryAdd = (pool, requireUniqueMbti) => {
      for (const c of pool) {
        if (chosen.length >= n) break;
        if (usedIds.has(c.id)) continue;
        const bn = baseName(c);
        if (usedBases.has(bn)) continue;
        if (requireUniqueMbti && usedMbtis.has(c.mbti)) continue;
        chosen.push(c); usedIds.add(c.id); usedBases.add(bn); usedMbtis.add(c.mbti);
      }
    };
    const nonClones = allChars.filter((c) => !isClone(c));
    tryAdd(nonClones, true);
    tryAdd(nonClones, false);
    tryAdd(allChars, false);
    while (chosen.length < n && allChars.length > 0) {
      chosen.push(allChars[chosen.length % allChars.length]);
    }
    return chosen;
  };
  const autoRoster = pickDiverseChars(store.characters, count);

  const builtSlots = Array.from({ length: count }, (_, idx) => {
    const incoming = Array.isArray(slots) ? slots[idx] : null;
    const ch = incoming?.character || autoRoster[idx] || store.characters[idx % store.characters.length];
    return {
      slotIndex: idx,
      teamId: matchMode === 'squad4' ? (['BLUE', 'GREEN', 'RED', 'GOLD'][Math.floor(idx / 2) % 4]) : (matchMode === 'team' ? (idx < Math.ceil(count / 2) ? 'BLUE' : 'GREEN') : `SOLO_${idx}`),
      controllerType: incoming?.controllerType || (idx === 0 ? 'HUMAN' : 'LLM_API'),
      playerId: idx === 0 && (incoming?.controllerType || 'HUMAN') === 'HUMAN' ? ownerId : null,
      playerName: idx === 0 && (incoming?.controllerType || 'HUMAN') === 'HUMAN' ? ownerName : null,
      disconnectedAt: null,
      aiTakeoverActive: false,
      character: ch,
      fastPresetId: incoming?.fastPresetId || '',
      slowPresetId: incoming?.slowPresetId || '',
      dualModel: incoming?.dualModel || null,
      modelBinding: incoming?.modelBinding || null,
    };
  });

  const room = {
    roomId,
    inviteCode,
    gameId: game.gameId,
    gameName: game.displayName,
    ownerId,
    ownerName: ownerName || 'Host',
    matchMode,
    enableRelationships: enableRelationships !== false,
    dualModelDefaults: dualModelDefaults || { fast: null, slow: null },
    status: 'WAITING',
    slots: builtSlots,
    spectators: [],
    chatHistory: [],
    createdAt: Date.now(),
    lastActiveAt: Date.now(),
  };
  rooms.set(roomId, room);
  inviteIndex.set(inviteCode, roomId);
  return room;
}

export function getRoomByIdOrCode(idOrCode) {
  const raw = String(idOrCode || '').trim();
  if (!raw) return null;
  if (rooms.has(raw)) return rooms.get(raw);
  const byCode = inviteIndex.get(raw.toUpperCase());
  return byCode ? rooms.get(byCode) : null;
}

export function listPublicRooms(gameId = '') {
  const now = Date.now();
  const out = [];
  for (const r of rooms.values()) {
    if (gameId && r.gameId !== gameId) continue;
    const humanCount = r.slots.filter((s) => s.controllerType === 'HUMAN' && s.playerId).length;
    out.push({
      roomId: r.roomId,
      inviteCode: r.inviteCode,
      gameId: r.gameId,
      gameName: r.gameName,
      ownerName: r.ownerName,
      matchMode: r.matchMode,
      status: r.status,
      humanCount,
      maxSlots: r.slots.length,
      spectatorCount: r.spectators.length,
      ageSec: Math.round((now - r.createdAt) / 1000),
    });
  }
  return out;
}

export function joinRoom(idOrCode, { playerId, playerName, asSpectator = false }) {
  const room = getRoomByIdOrCode(idOrCode);
  if (!room) throw new Error('房间不存在或邀请码已失效');
  room.lastActiveAt = Date.now();

  // 1. Check reconnect to existing reserved seat first!
  const existing = room.slots.find((s) => s.playerId === playerId);
  if (existing) {
    existing.disconnectedAt = null;
    existing.aiTakeoverActive = false;
    existing.controllerType = 'HUMAN';
    return { room, mode: 'RECONNECTED', slotIndex: existing.slotIndex };
  }

  if (asSpectator) {
    if (!room.spectators.some((sp) => sp.playerId === playerId)) {
      room.spectators.push({ playerId, playerName: playerName || '观众', joinedAt: Date.now() });
    }
    return { room, mode: 'SPECTATOR', slotIndex: null };
  }

  // 2. Claim an open human slot or convert an AI slot to human if open
  let open = room.slots.find((s) => s.controllerType === 'HUMAN' && !s.playerId);
  if (!open) open = room.slots.find((s) => !s.playerId && s.controllerType !== 'LOCAL_BOT');
  if (!open) open = room.slots.find((s) => !s.playerId);
  if (!open) throw new Error('房间席位已满，可选择观战模式进入');

  open.controllerType = 'HUMAN';
  open.playerId = playerId;
  open.playerName = playerName || 'Player';
  open.disconnectedAt = null;
  open.aiTakeoverActive = false;
  return { room, mode: 'PLAYER', slotIndex: open.slotIndex };
}

export function updateRoomSlots(roomId, { slots, dualModelDefaults, matchMode, enableRelationships }) {
  const room = getRoomByIdOrCode(roomId);
  if (!room) throw new Error('房间不存在');
  room.lastActiveAt = Date.now();
  if (matchMode) {
    room.matchMode = matchMode;
    const cnt = room.slots.length;
    room.slots.forEach((s, idx) => {
      s.teamId = matchMode === 'squad4'
        ? (['BLUE', 'GREEN', 'RED', 'GOLD'][Math.floor(idx / 2) % 4])
        : (matchMode === 'team' ? (idx < Math.ceil(cnt / 2) ? 'BLUE' : 'GREEN') : `SOLO_${idx}`);
    });
  }
  if (typeof enableRelationships === 'boolean') room.enableRelationships = enableRelationships;
  if (dualModelDefaults) room.dualModelDefaults = dualModelDefaults;
  if (Array.isArray(slots)) {
    slots.forEach((patch, idx) => {
      if (!room.slots[idx]) return;
      const s = room.slots[idx];
      if (patch.controllerType) s.controllerType = patch.controllerType;
      if (patch.character) s.character = patch.character;
      if (patch.fastPresetId !== undefined) s.fastPresetId = patch.fastPresetId;
      if (patch.slowPresetId !== undefined) s.slowPresetId = patch.slowPresetId;
      if (patch.dualModel !== undefined) s.dualModel = patch.dualModel;
      if (patch.modelBinding !== undefined) s.modelBinding = patch.modelBinding;
    });
  }
  return room;
}

export function markPlayerDisconnected(roomId, playerId) {
  const room = getRoomByIdOrCode(roomId);
  if (!room) return null;
  const seat = room.slots.find((s) => s.playerId === playerId);
  if (seat) {
    seat.disconnectedAt = Date.now();
    seat.aiTakeoverActive = true; // AI temporarily takes over during 60s reconnect window
  }
  // Host migration if owner disconnected
  if (room.ownerId === playerId) {
    const nextHuman = room.slots.find((s) => s.playerId && s.playerId !== playerId && !s.disconnectedAt);
    if (nextHuman) {
      room.ownerId = nextHuman.playerId;
      room.ownerName = nextHuman.playerName || 'Host';
    }
  }
  return room;
}

export function sweepRooms() {
  const now = Date.now();
  for (const [rid, r] of rooms.entries()) {
    // Release seats whose reconnect grace window expired
    for (const s of r.slots) {
      if (s.disconnectedAt && (now - s.disconnectedAt > CONFIG.ROOM_RECONNECT_GRACE_MS)) {
        s.playerId = null;
        s.playerName = null;
        s.disconnectedAt = null;
        s.controllerType = 'LLM_API';
        s.aiTakeoverActive = false;
      }
    }
    // Clean up completely idle rooms
    if (now - r.lastActiveAt > CONFIG.ROOM_IDLE_TTL_MS) {
      inviteIndex.delete(r.inviteCode);
      rooms.delete(rid);
    }
  }
}

export function getActiveRoomCount() { return rooms.size; }
