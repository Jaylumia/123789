/**
 * Agent Arena 通用 JS/TS 开放游戏客户端 SDK v2.0
 * 同时支持：
 *   1) HTTP 阻塞式请求-响应（适合 TURN_BASED 回合/阶段制游戏）
 *   2) WebSocket 双向实时异步通道（适合 REALTIME_ASYNC 60FPS 动作/赛车/策略游戏，内置心跳与断线重连）
 */
export class AgentArenaSdkClient {
  constructor(opts = {}) {
    const env = typeof process !== 'undefined' && process.env ? process.env : {};
    this.hubUrl = (opts.hubUrl || env.ARENA_HUB_URL || 'http://127.0.0.1:8788').replace(/\/+$/, '');
    this.wsUrl = (opts.wsUrl || env.ARENA_WS_URL || this.hubUrl.replace(/^http/i, 'ws') + '/ws');
    this.roomId = opts.roomId || env.ARENA_ROOM_ID || 'local_room';
    this.gameId = opts.gameId || env.ARENA_GAME_ID || 'js-custom-game';
    this.launchToken = opts.launchToken || env.ARENA_LAUNCH_TOKEN || '';
    this.seats = [];

    this._ws = null;
    this._wsConnected = false;
    this._manualClose = false;
    this._reconnectAttempts = 0;
    this._heartbeatTimer = null;
    this._pendingReqMap = new Map(); // requestId -> { resolve, reject, timer, fallback }
    this._listeners = {
      welcome: new Set(),
      decision: new Set(),
      mcpDecision: new Set(),
      status: new Set(),
      error: new Set(),
    };
  }

  on(event, fn) {
    if (this._listeners[event]) this._listeners[event].add(fn);
    return () => this._listeners[event]?.delete(fn);
  }

  _emit(event, payload) {
    for (const fn of this._listeners[event] || []) {
      try { fn(payload); } catch {}
    }
  }

  async _post(path, payload) {
    const r = await fetch(`${this.hubUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await r.json();
  }

  // ---------------- HTTP 模式（回合/阶段制兼容） ----------------
  async connect() {
    const res = await this._post('/api/sdk/handshake', {
      roomId: this.roomId,
      gameId: this.gameId,
      launchToken: this.launchToken,
    });
    if (res.ok && Array.isArray(res.seats)) this.seats = res.seats;
    return res;
  }

  async requestDecision({ seatIndex, phase, publicObservation, privateObservation = null, actionSchema, deadlineMs = 12000 }) {
    return await this._post('/api/sdk/decision', {
      roomId: this.roomId,
      gameId: this.gameId,
      launchToken: this.launchToken,
      seatIndex,
      phase,
      publicObservation,
      privateObservation,
      actionSchema,
      deadlineMs,
    });
  }

  async emitSocialEvent({ primitive, actorId, targetId = '', note = '', damage }) {
    return await this._post('/api/sdk/social-event', {
      roomId: this.roomId,
      gameId: this.gameId,
      launchToken: this.launchToken,
      primitive,
      actorId,
      targetId,
      note,
      damage,
    });
  }

  async finishMatch(rankings) {
    return await this._post('/api/sdk/finish', {
      roomId: this.roomId,
      gameId: this.gameId,
      launchToken: this.launchToken,
      rankings,
    });
  }

  // ---------------- WebSocket 实时异步模式（60FPS 零阻塞双向流） ----------------
  connectRealtime({ autoReconnect = true, heartbeatMs = 15000, onDecision, onMcpDecision, onStatus } = {}) {
    if (onDecision) this.on('decision', onDecision);
    if (onMcpDecision) this.on('mcpDecision', onMcpDecision);
    if (onStatus) this.on('status', onStatus);

    const WsCtor = globalThis.WebSocket;
    if (typeof WsCtor !== 'function') {
      return Promise.reject(new Error('CURRENT_RUNTIME_HAS_NO_GLOBAL_WEBSOCKET'));
    }

    this._manualClose = false;
    return new Promise((resolve, reject) => {
      let settled = false;
      const urlWithQuery = `${this.wsUrl}${this.wsUrl.includes('?') ? '&' : '?'}roomId=${encodeURIComponent(this.roomId)}&gameId=${encodeURIComponent(this.gameId)}`;
      const ws = new WsCtor(urlWithQuery);
      this._ws = ws;

      ws.addEventListener('open', () => {
        this._wsConnected = true;
        this._reconnectAttempts = 0;
        this._emit('status', { connected: true, wsUrl: this.wsUrl });

        ws.send(JSON.stringify({
          type: 'sdk_hello',
          payload: {
            roomId: this.roomId,
            gameId: this.gameId,
            launchToken: this.launchToken,
          },
        }));

        if (this._heartbeatTimer) clearInterval(this._heartbeatTimer);
        this._heartbeatTimer = setInterval(() => {
          if (this._ws && this._ws.readyState === 1) {
            this._ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          }
        }, heartbeatMs);
      });

      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
          if (msg.type === 'sdk_welcome') {
            if (Array.isArray(msg.payload?.seats)) this.seats = msg.payload.seats;
            this._emit('welcome', msg.payload);
            if (!settled) { settled = true; resolve(msg.payload); }
          } else if (msg.type === 'sdk_decision') {
            const p = msg.payload || {};
            if (p.requestId && this._pendingReqMap.has(p.requestId)) {
              const entry = this._pendingReqMap.get(p.requestId);
              this._pendingReqMap.delete(p.requestId);
              clearTimeout(entry.timer);
              entry.resolve(p);
            }
            this._emit('decision', p);
          } else if (msg.type === 'mcp_decision') {
            this._emit('mcpDecision', msg.payload || {});
          } else if (msg.type === 'sdk_social_ack' || msg.type === 'sdk_finish_ack') {
            const p = msg.payload || {};
            if (p.requestId && this._pendingReqMap.has(p.requestId)) {
              const entry = this._pendingReqMap.get(p.requestId);
              this._pendingReqMap.delete(p.requestId);
              clearTimeout(entry.timer);
              entry.resolve(p);
            }
          }
        } catch (err) {
          this._emit('error', err);
        }
      });

      ws.addEventListener('error', (err) => {
        this._emit('error', err);
        if (!settled) { settled = true; reject(err); }
      });

      ws.addEventListener('close', () => {
        this._wsConnected = false;
        if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
        this._emit('status', { connected: false });
        if (!this._manualClose && autoReconnect) {
          const delay = Math.min(10000, 500 * Math.pow(2, this._reconnectAttempts++));
          setTimeout(() => {
            if (!this._manualClose) {
              this.connectRealtime({ autoReconnect, heartbeatMs }).catch(() => {});
            }
          }, delay);
        }
      });
    });
  }

  /**
   * 实时非阻塞推送观察帧（适合 60FPS 游戏循环，决策就绪后通过 on('decision') 回调推回）
   */
  pushObservation({ seatIndex, phase, frame = 0, publicObservation, privateObservation = null, actionSchema, deadlineMs = 5000, requestId }) {
    if (!this._ws || this._ws.readyState !== 1) return null;
    const reqId = requestId || `obs_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`;
    this._ws.send(JSON.stringify({
      type: 'sdk_observation',
      payload: {
        requestId: reqId,
        roomId: this.roomId,
        gameId: this.gameId,
        launchToken: this.launchToken,
        seatIndex,
        phase,
        frame,
        publicObservation,
        privateObservation,
        actionSchema,
        deadlineMs,
      },
    }));
    return reqId;
  }

  /**
   * 基于 WebSocket 的 Promise 异步决策请求（超时自动按 defaultFallback 显式降级）
   */
  requestDecisionRealtime({ seatIndex, phase, frame = 0, publicObservation, privateObservation = null, actionSchema, deadlineMs = 6000 }) {
    if (!this._ws || this._ws.readyState !== 1) {
      return this.requestDecision({ seatIndex, phase, publicObservation, privateObservation, actionSchema, deadlineMs });
    }
    const reqId = `req_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._pendingReqMap.delete(reqId);
        resolve({
          ok: true,
          requestId: reqId,
          seatIndex,
          phase,
          action: { ...(actionSchema?.defaultFallback || {}) },
          thought: 'WS_DEADLINE_DEGRADED',
          speak: false,
          degraded: true,
        });
      }, deadlineMs + 600);
      this._pendingReqMap.set(reqId, { resolve, timer });
      this.pushObservation({ requestId: reqId, seatIndex, phase, frame, publicObservation, privateObservation, actionSchema, deadlineMs });
    });
  }

  emitSocialEventRealtime({ primitive, actorId, targetId = '', note = '', damage }) {
    if (!this._ws || this._ws.readyState !== 1) {
      return this.emitSocialEvent({ primitive, actorId, targetId, note, damage });
    }
    const reqId = `soc_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this._pendingReqMap.delete(reqId); resolve({ ok: false, timeout: true }); }, 4000);
      this._pendingReqMap.set(reqId, { resolve, timer });
      this._ws.send(JSON.stringify({
        type: 'sdk_social_event',
        payload: { requestId: reqId, roomId: this.roomId, gameId: this.gameId, launchToken: this.launchToken, primitive, actorId, targetId, note, damage },
      }));
    });
  }

  finishMatchRealtime(rankings) {
    if (!this._ws || this._ws.readyState !== 1) return this.finishMatch(rankings);
    const reqId = `fin_${Date.now().toString(36)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this._pendingReqMap.delete(reqId); resolve({ ok: false, timeout: true }); }, 5000);
      this._pendingReqMap.set(reqId, { resolve, timer });
      this._ws.send(JSON.stringify({
        type: 'sdk_finish',
        payload: { requestId: reqId, roomId: this.roomId, gameId: this.gameId, launchToken: this.launchToken, rankings },
      }));
    });
  }

  closeRealtime() {
    this._manualClose = true;
    if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
    for (const entry of this._pendingReqMap.values()) clearTimeout(entry.timer);
    this._pendingReqMap.clear();
    if (this._ws) { try { this._ws.close(); } catch {} this._ws = null; }
  }
}
