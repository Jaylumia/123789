/**
 * @arena/web-sdk v2.0 — Official Browser Sandbox SDK for Agent Arena Web Platform
 *
 * Security model:
 *  - Games run inside <iframe sandbox="allow-scripts allow-pointer-lock"> on an isolated origin.
 *  - Zero access to Portal cookies, localStorage, or raw LLM API keys.
 *  - All platform operations go strictly through structured window.postMessage RPC to the Portal Shell,
 *    with automatic standalone fallback when opened directly in dev mode.
 *  - Includes OPFS / CacheStorage asset cache helper for large 2D/3D/RPG games (100MB ~ 1GB+).
 */
(function initArenaWebSdk() {
  if (window.ArenaWebSDK) return;

  const PROTOCOL = 'arena-web-sdk/2.0';
  const pending = new Map();
  const listeners = new Map();
  let seq = 0;
  let cachedHandshake = null;

  const isInIframe = (() => {
    try { return window.self !== window.top; } catch { return true; }
  })();

  function emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try { fn(payload); } catch {}
    }
  }

  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || msg.protocol !== PROTOCOL) return;
    if (msg.kind === 'RESPONSE' && msg.reqId && pending.has(msg.reqId)) {
      const { resolve, reject, timer } = pending.get(msg.reqId);
      clearTimeout(timer);
      pending.delete(msg.reqId);
      if (msg.ok) resolve(msg.data);
      else reject(new Error(msg.error || 'SDK_RPC_FAILED'));
    } else if (msg.kind === 'PUSH' && msg.event) {
      emit(msg.event, msg.payload);
    }
  });

  function rpc(method, payload = {}, timeoutMs = 15000) {
    if (!isInIframe) {
      return standaloneFallback(method, payload);
    }
    return new Promise((resolve, reject) => {
      const reqId = `sdk_${Date.now().toString(36)}_${++seq}`;
      const timer = setTimeout(() => {
        if (pending.has(reqId)) {
          pending.delete(reqId);
          reject(new Error(`SDK_TIMEOUT:${method}`));
        }
      }, timeoutMs);
      pending.set(reqId, { resolve, reject, timer });
      window.parent.postMessage({ protocol: PROTOCOL, kind: 'REQUEST', reqId, method, payload }, '*');
    });
  }

  async function standaloneFallback(method, payload) {
    // Dev standalone fallback when game HTML is opened directly outside Portal iframe
    const post = async (url, body) => {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      return r.json();
    };
    if (method === 'handshake') {
      return {
        ok: true,
        standalone: true,
        roomId: payload.roomId || `dev_${Date.now().toString(36)}`,
        gameId: payload.gameId || 'unknown',
        matchMode: 'ffa',
        enableRelationships: true,
        seats: [],
      };
    }
    if (method === 'decide') return post('/api/ai/decide', payload);
    if (method === 'resetSession') return post('/api/ai/session/reset', payload);
    if (method === 'logDialogue') return post('/api/reviews/dialogue', payload);
    if (method === 'logEvent') return post('/api/reviews/event', payload);
    if (method === 'saveReview') return post('/api/reviews/snapshot', payload);
    if (method === 'getExperience') {
      const q = new URLSearchParams({ codename: payload.codename || '', enableRelationships: String(payload.enableRelationships !== false), roster: Array.isArray(payload.roster) ? payload.roster.join(',') : '' });
      const r = await fetch(`/api/characters/experience?${q.toString()}`);
      return r.json();
    }
    if (method === 'exportReview') {
      const r = await fetch(`/api/reviews/export?matchId=${encodeURIComponent(payload.matchId || '')}`);
      return r.json();
    }
    if (method === 'exportAllReviews') {
      const r = await fetch(`/api/reviews/export-all?gameId=${encodeURIComponent(payload.gameId || '')}&limit=${Number(payload.limit || 30)}`);
      return r.json();
    }
    if (method === 'cleanMind') return post('/api/mind/clean', payload);
    if (method === 'llmProxy') return post('/api/ai/llm-proxy', payload);
    return { ok: true };
  }

  // OPFS + Cache API Large Asset Helper (enables 100MB ~ 1GB+ browser RPG/3D assets with instant reload)
  async function cacheAsset(assetKey, url) {
    const safeName = String(assetKey || 'asset').replace(/[^a-zA-Z0-9._-]/g, '_');
    try {
      if (navigator.storage?.getDirectory) {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('arena-assets', { create: true });
        try {
          const fh = await dir.getFileHandle(safeName);
          const file = await fh.getFile();
          if (file.size > 0) return { fromCache: 'OPFS', sizeBytes: file.size, blob: file };
        } catch {}
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP_${resp.status}`);
        const buf = await resp.arrayBuffer();
        const fh = await dir.getFileHandle(safeName, { create: true });
        const writable = await fh.createWritable();
        await writable.write(buf);
        await writable.close();
        return { fromCache: 'NETWORK_SAVED_OPFS', sizeBytes: buf.byteLength, blob: new Blob([buf]) };
      }
    } catch {}
    const resp = await fetch(url);
    const blob = await resp.blob();
    return { fromCache: 'NETWORK_ONLY', sizeBytes: blob.size, blob };
  }

  window.ArenaWebSDK = {
    version: '2.0.0',
    isSandboxed: isInIframe,
    async handshake(opts = {}) {
      cachedHandshake = await rpc('handshake', opts, 6000);
      return cachedHandshake;
    },
    getHandshake() { return cachedHandshake; },
    decide(opts) { return rpc('decide', opts, Math.max(12000, Number(opts?.timeoutMs || 10000) + 2500)); },
    resetSession(gameId) { return rpc('resetSession', { gameId }, 5000).catch(() => ({ ok: false })); },
    getExperience(codename, enableRelationships = true, roster = null) { return rpc('getExperience', { codename, enableRelationships, roster }, 5000).catch(() => ({ ok: false, judgments: {} })); },
    logDialogue(entry) { return rpc('logDialogue', entry, 5000).catch(() => ({ ok: false })); },
    logEvent(entry) { return rpc('logEvent', entry, 5000).catch(() => ({ ok: false })); },
    saveReview(snapshot) { return rpc('saveReview', snapshot, 8000).catch(() => ({ ok: false })); },
    exportReview(matchId) { return rpc('exportReview', { matchId }, 8000); },
    exportAllReviews(gameId = '', limit = 30) { return rpc('exportAllReviews', { gameId, limit }, 12000); },
    cleanMind(mode = 'decay_grudges') { return rpc('cleanMind', { mode }, 5000).catch(() => ({ ok: false })); },
    llmProxy(opts) { return rpc('llmProxy', opts, 16000); },
    openReplay(matchId) { return rpc('openReplay', { matchId }, 4000).catch(() => ({ ok: false })); },
    downloadJson(filename, data) {
      if (!isInIframe) {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = filename || 'arena-review.json'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        return Promise.resolve({ ok: true });
      }
      return rpc('downloadJson', { filename, data }, 6000);
    },
    sendRoomChat(text) { return rpc('sendRoomChat', { text }, 4000).catch(() => ({ ok: false })); },
    speakVoice(sender, text, mbti) { return rpc('speakVoice', { sender, text, mbti }, 2000).catch(() => ({ ok: false })); },
    cacheAsset,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
  };
})();
