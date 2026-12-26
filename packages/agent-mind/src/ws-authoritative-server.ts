import crypto from 'node:crypto';
import { FairnessRateLimiter } from './open-game-sdk.js';
import { SeatConfig } from './types.js';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export function computeWebSocketAcceptKey(secWebSocketKey: string): string {
  return crypto
    .createHash('sha1')
    .update(secWebSocketKey.trim() + WS_MAGIC_GUID)
    .digest('base64');
}

/**
 * RFC 6455 文本帧编码器（服务端发往客户端不加掩码）
 */
export function encodeWsTextFrame(payloadText: string): Buffer {
  const payload = Buffer.from(payloadText, 'utf-8');
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export interface DecodedWsFrame {
  opcode: number;
  text: string;
  bytesConsumed: number;
}

/**
 * RFC 6455 帧解码器（支持客户端带掩码帧与心跳 Ping/Pong/Close）
 */
export function decodeWsFrame(buf: Buffer): DecodedWsFrame | null {
  if (buf.length < 2) return null;
  const opcode = buf[0]! & 0x0f;
  const masked = (buf[1]! & 0x80) !== 0;
  let payloadLen = buf[1]! & 0x7f;
  let offset = 2;

  if (payloadLen === 126) {
    if (buf.length < 4) return null;
    payloadLen = buf.readUInt16BE(2);
    offset = 4;
  } else if (payloadLen === 127) {
    if (buf.length < 10) return null;
    payloadLen = Number(buf.readBigUInt64BE(2));
    offset = 10;
  }

  const maskLen = masked ? 4 : 0;
  if (buf.length < offset + maskLen + payloadLen) return null;

  let payload = Buffer.alloc(payloadLen);
  if (masked) {
    const mask = buf.subarray(offset, offset + 4);
    const raw = buf.subarray(offset + 4, offset + 4 + payloadLen);
    for (let i = 0; i < payloadLen; i++) {
      payload[i] = raw[i]! ^ mask[i % 4]!;
    }
  } else {
    payload = Buffer.from(buf.subarray(offset, offset + payloadLen));
  }

  return {
    opcode,
    text: payload.toString('utf-8'),
    bytesConsumed: offset + maskLen + payloadLen,
  };
}

export interface AuthoritativeInputCommand {
  seatId: string;
  seq: number;
  triggerFrame: number;
  action: string;
  meta?: Record<string, unknown>;
}

export interface AuthoritativeDeltaSnapshot {
  roomId: string;
  tick: number;
  appliedInputs: AuthoritativeInputCommand[];
  rejectedInputs: Array<{ seatId: string; seq: number; reason: string }>;
  seatPositions: Record<string, { x: number; y: number; hp: number; lastAction: string }>;
}

/**
 * Phase 14: 权威房间 Tick 循环引擎
 * - 统一仲裁多人类 + 远程 MCP Agent 输入
 * - 幂等 seq 防重放 + 服务端 FairnessRateLimiter（反应延迟 & APM 上限）
 * - 每 Tick 产出可广播的 Delta Snapshot，前端仅做插值渲染与输入采集
 */
export class AuthoritativeRoomSession {
  public tick = 0;
  private readonly seats = new Map<string, SeatConfig>();
  private readonly lastSeqBySeat = new Map<string, number>();
  private readonly pendingInputs: AuthoritativeInputCommand[] = [];
  private readonly fairness = new FairnessRateLimiter();
  private readonly state = new Map<string, { x: number; y: number; hp: number; lastAction: string }>();

  constructor(public readonly roomId: string, public readonly fps = 20) {}

  attachSeat(seat: SeatConfig, startX = 0, startY = 0): void {
    this.seats.set(seat.seatId, seat);
    if (!this.state.has(seat.seatId)) {
      this.state.set(seat.seatId, { x: startX, y: startY, hp: 1000, lastAction: 'IDLE' });
    }
  }

  enqueueInput(cmd: AuthoritativeInputCommand): { accepted: boolean; reason?: string } {
    const seat = this.seats.get(cmd.seatId);
    if (!seat) return { accepted: false, reason: 'UNKNOWN_SEAT' };
    const lastSeq = this.lastSeqBySeat.get(cmd.seatId) ?? 0;
    if (cmd.seq <= lastSeq) return { accepted: false, reason: 'DUPLICATE_OR_STALE_SEQ' };
    this.pendingInputs.push(cmd);
    return { accepted: true };
  }

  stepTick(): AuthoritativeDeltaSnapshot {
    this.tick++;
    const appliedInputs: AuthoritativeInputCommand[] = [];
    const rejectedInputs: Array<{ seatId: string; seq: number; reason: string }> = [];

    const batch = this.pendingInputs.splice(0, this.pendingInputs.length);
    for (const cmd of batch) {
      const seat = this.seats.get(cmd.seatId);
      if (!seat) {
        rejectedInputs.push({ seatId: cmd.seatId, seq: cmd.seq, reason: 'UNKNOWN_SEAT' });
        continue;
      }
      const check = this.fairness.canExecuteAction({
        seat,
        triggerFrame: cmd.triggerFrame,
        currentFrame: this.tick,
        fps: this.fps,
      });
      if (!check.allowed) {
        rejectedInputs.push({ seatId: cmd.seatId, seq: cmd.seq, reason: check.reason ?? 'THROTTLED' });
        continue;
      }

      this.lastSeqBySeat.set(cmd.seatId, cmd.seq);
      const st = this.state.get(cmd.seatId)!;
      if (cmd.action === 'MOVE_LEFT') st.x -= 10;
      else if (cmd.action === 'MOVE_RIGHT') st.x += 10;
      else if (cmd.action === 'MOVE_UP') st.y += 10;
      else if (cmd.action === 'MOVE_DOWN') st.y -= 10;
      st.lastAction = cmd.action;
      appliedInputs.push(cmd);
    }

    return {
      roomId: this.roomId,
      tick: this.tick,
      appliedInputs,
      rejectedInputs,
      seatPositions: Object.fromEntries([...this.state.entries()].map(([k, v]) => [k, { ...v }])),
    };
  }
}
