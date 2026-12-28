import { portalState, apiGet, apiPost, getAllAvailablePresets, getActiveSessionByokPayload } from './api.js';

const SDK_PROTOCOL = 'arena-web-sdk/2.0';
let activeIframe = null;
let lastSavedMatchId = '';
let onOpenReplayCb = null;

export function initPlayShell({ onOpenReplay }) {
  onOpenReplayCb = onOpenReplay;

  // Handle postMessage RPC requests from the sandboxed game iframe
  window.addEventListener('message', async (ev) => {
    const msg = ev.data;
    if (!msg || msg.protocol !== SDK_PROTOCOL || msg.kind !== 'REQUEST') return;
    if (!activeIframe || ev.source !== activeIframe.contentWindow) return;

    const reply = (ok, data, error = '') => {
      try {
        activeIframe.contentWindow.postMessage({ protocol: SDK_PROTOCOL, kind: 'RESPONSE', reqId: msg.reqId, ok, data, error }, '*');
      } catch {}
    };

    try {
      const { method, payload = {} } = msg;
      if (method === 'handshake') {
        const room = portalState.currentRoom;
        reply(true, {
          ok: true,
          roomId: room?.roomId || 'web_room',
          inviteCode: room?.inviteCode || '',
          gameId: portalState.currentGame?.gameId || payload.gameId,
          matchMode: room?.matchMode || 'ffa',
          enableRelationships: room?.enableRelationships !== false,
          seats: (room?.slots || []).map((s) => ({
            slotIndex: s.slotIndex,
            teamId: s.teamId,
            controllerType: s.controllerType,
            playerName: s.playerName,
            character: s.character,
          })),
        });
      } else if (method === 'decide') {
        if (payload.matchId) lastSavedMatchId = payload.matchId;
        const res = await apiPost('/api/ai/decide', {
          ...payload,
          roomId: portalState.currentRoom?.roomId || payload.roomId,
          sessionByok: getActiveSessionByokPayload(),
        });
        reply(true, res);
      } else if (method === 'resetSession') {
        const res = await apiPost('/api/ai/session/reset', {
          roomId: portalState.currentRoom?.roomId || '',
          gameId: payload.gameId || portalState.currentGame?.gameId,
        });
        reply(true, res);
      } else if (method === 'getExperience') {
        const q = new URLSearchParams({ codename: payload.codename || '', enableRelationships: String(payload.enableRelationships !== false), roster: Array.isArray(payload.roster) ? payload.roster.join(',') : '' });
        reply(true, await apiGet(`/api/characters/experience?${q.toString()}`));
      } else if (method === 'logDialogue') {
        if (payload.matchId) lastSavedMatchId = payload.matchId;
        reply(true, await apiPost('/api/reviews/dialogue', payload));
      } else if (method === 'logEvent') {
        if (payload.matchId) lastSavedMatchId = payload.matchId;
        reply(true, await apiPost('/api/reviews/event', payload));
      } else if (method === 'saveReview') {
        const saved = await apiPost('/api/reviews/snapshot', payload);
        if (saved?.matchId) lastSavedMatchId = saved.matchId;
        reply(true, saved);
      } else if (method === 'exportReview') {
        const res = await apiGet(`/api/reviews/export?matchId=${encodeURIComponent(payload.matchId || lastSavedMatchId)}`);
        reply(true, res);
      } else if (method === 'exportAllReviews') {
        const res = await apiGet(`/api/reviews/export-all?gameId=${encodeURIComponent(payload.gameId || '')}&limit=${Number(payload.limit || 30)}`);
        reply(true, res);
      } else if (method === 'cleanMind') {
        reply(true, await apiPost('/api/mind/clean', payload));
      } else if (method === 'llmProxy') {
        reply(true, await apiPost('/api/ai/llm-proxy', {
          ...payload,
          gameId: portalState.currentGame?.gameId || payload.gameId,
          sessionByok: getActiveSessionByokPayload(),
        }));
      } else if (method === 'openReplay') {
        if (onOpenReplayCb) onOpenReplayCb(payload.matchId || lastSavedMatchId);
        reply(true, { ok: true });
      } else if (method === 'downloadJson') {
        const fname = String(payload.filename || `arena-review-${lastSavedMatchId || 'latest'}.json`).replace(/[^a-zA-Z0-9._-]/g, '_');
        const blob = new Blob([JSON.stringify(payload.data || {}, null, 2)], { type: 'application/json;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = fname;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        reply(true, { ok: true, filename: fname });
      } else if (method === 'speakVoice') {
        speakBrowserTts(payload.text, payload.mbti);
        reply(true, { ok: true });
      } else if (method === 'sendRoomChat') {
        sendWsChat(payload.text);
        reply(true, { ok: true });
      } else {
        reply(false, null, `UNKNOWN_METHOD:${method}`);
      }
    } catch (err) {
      reply(false, null, String(err?.message || err));
    }
  });

  document.getElementById('copyInviteBtn').addEventListener('click', () => {
    const code = portalState.currentRoom?.inviteCode;
    if (!code) return;
    const url = `${window.location.origin}/r/${code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    document.getElementById('copyInviteBtn').textContent = '✅ 已复制邀请链接';
    setTimeout(() => { document.getElementById('copyInviteBtn').textContent = '📋 复制邀请链接'; }, 1800);
  });

  document.getElementById('reloadSandboxBtn').addEventListener('click', () => {
    if (portalState.currentGame && portalState.currentRoom) mountGameSandbox(portalState.currentGame, portalState.currentRoom);
  });

  document.getElementById('theaterModeBtn')?.addEventListener('click', (e) => {
    const grid = document.getElementById('playLayoutGrid');
    if (!grid) return;
    const on = grid.classList.toggle('theater');
    e.target.classList.toggle('active', on);
    e.target.textContent = on ? '◫ 恢复侧栏' : '◫ 宽屏模式';
  });

  document.getElementById('fullscreenSandboxBtn')?.addEventListener('click', () => {
    const host = document.getElementById('sandboxFrameHost');
    if (!host) return;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else host.requestFullscreen?.().catch(() => {});
  });

  window.addEventListener('keydown', (e) => {
    const playActive = document.getElementById('view-play')?.classList.contains('active');
    if (!playActive) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });

  document.getElementById('openLatestReplayBtn').addEventListener('click', () => {
    if (onOpenReplayCb) onOpenReplayCb(lastSavedMatchId);
  });

  document.getElementById('roomChatSendBtn').addEventListener('click', () => {
    const inp = document.getElementById('roomChatInput');
    if (inp.value.trim()) { sendWsChat(inp.value.trim()); inp.value = ''; }
  });
  document.getElementById('roomChatInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.value.trim()) { sendWsChat(e.target.value.trim()); e.target.value = ''; }
  });

  // Browser Web Speech API Mic Input (STT) -> sends spoken voice directly into room chat & sandboxed game!
  const micBtn = document.getElementById('sttMicBtn');
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRec) {
    const rec = new SpeechRec();
    rec.lang = 'zh-CN';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const txt = ev.results?.[0]?.[0]?.transcript?.trim();
      if (txt) {
        sendWsChat(`🎙 ${txt}`);
        activeIframe?.contentWindow?.postMessage({ protocol: SDK_PROTOCOL, kind: 'PUSH', event: 'player_voice', payload: { text: txt } }, '*');
      }
      micBtn.classList.remove('active');
      micBtn.textContent = '🎙 按住/点击开麦';
    };
    rec.onerror = () => { micBtn.classList.remove('active'); micBtn.textContent = '🎙 按住/点击开麦'; };
    micBtn.addEventListener('click', () => {
      micBtn.classList.add('active');
      micBtn.textContent = '🔴 正在听你说话...';
      try { rec.start(); } catch {}
    });
  } else {
    micBtn.title = '当前浏览器不支持 Web Speech API，可直接在下方聊天框打字';
  }
}

function speakBrowserTts(text, mbti = 'INTP') {
  if (!window.speechSynthesis || !text) return;
  try {
    const u = new SpeechSynthesisUtterance(String(text).slice(0, 80));
    u.lang = 'zh-CN';
    u.rate = String(mbti).startsWith('E') ? 1.15 : 1.0;
    window.speechSynthesis.speak(u);
  } catch {}
}

function connectRoomWs(roomId) {
  if (portalState.ws) { try { portalState.ws.close(); } catch {} }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  portalState.ws = ws;
  const st = document.getElementById('playConnState');
  ws.onopen = () => {
    st.textContent = '🟢 WS已联机';
    ws.send(JSON.stringify({ type: 'subscribe', roomId, playerId: portalState.user?.id || 'guest' }));
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'room_updated' && msg.payload) {
        portalState.currentRoom = msg.payload;
        renderPlaySeats();
        activeIframe?.contentWindow?.postMessage({ protocol: SDK_PROTOCOL, kind: 'PUSH', event: 'room_updated', payload: msg.payload }, '*');
      } else if (msg.type === 'room_chat' && msg.payload) {
        appendRoomChat(msg.payload.sender, msg.payload.text);
      }
    } catch {}
  };
  ws.onclose = () => { st.textContent = '🟡 连接已断开'; };
}

function sendWsChat(text) {
  const sender = portalState.user?.username || '玩家';
  if (portalState.ws?.readyState === 1) {
    portalState.ws.send(JSON.stringify({ type: 'room_chat', sender, text }));
  } else {
    appendRoomChat(sender, text);
  }
}

function appendRoomChat(sender, text) {
  const box = document.getElementById('roomChatBox');
  const div = document.createElement('div');
  div.innerHTML = `<b style="color:#7dd3fc;">${sender}:</b> ${String(text).replace(/</g, '&lt;')}`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

export function renderPlaySeats() {
  const room = portalState.currentRoom;
  if (!room) return;
  const presets = getAllAvailablePresets();
  const fastP = presets.find((p) => p.id === (portalState.user?.dualDefaults?.fastPresetId || portalState.sessionDefaults.fastId)) || presets.find((p) => p.tier === 'fast');
  const slowP = presets.find((p) => p.id === (portalState.user?.dualDefaults?.slowPresetId || portalState.sessionDefaults.slowId)) || presets.find((p) => p.tier === 'slow');
  document.getElementById('playFastModelTxt').textContent = fastP ? `${fastP.presetName} (${fastP.model})` : '本地托管 / 平台默认';
  document.getElementById('playSlowModelTxt').textContent = slowP ? `${slowP.presetName} (${slowP.model})` : '本地托管 / 平台默认';

  const box = document.getElementById('playSeatsBox');
  const chars = portalState.characters || [];
  box.innerHTML = (room.slots || []).map((s, idx) => {
    const curId = s.character?.id || '';
    const hasCur = chars.some((c) => c.id === curId);
    const charOpts = (hasCur ? chars : (s.character ? [s.character, ...chars] : chars))
      .map((c) => `<option value="${c.id}" ${c.id === curId ? 'selected' : ''}>#${idx + 1} ${c.codename} (${c.mbti})</option>`).join('');
    return `
    <div class="slot-mini">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;">
        <select data-seat-char="${idx}" style="flex:1;min-width:0;padding:3px 6px;font-size:10.5px;">${charOpts}</select>
        <select data-seat-ctrl="${idx}" style="width:108px;padding:3px 6px;font-size:10.5px;">
          <option value="LLM_API" ${s.controllerType === 'LLM_API' ? 'selected' : ''}>🧠 大模型 AI</option>
          <option value="LOCAL_BOT" ${s.controllerType === 'LOCAL_BOT' ? 'selected' : ''}>🤖 本地托管</option>
          <option value="HUMAN" ${s.controllerType === 'HUMAN' ? 'selected' : ''}>🎮 人类${s.playerName ? `(${s.playerName})` : ''}</option>
        </select>
      </div>
      ${s.aiTakeoverActive ? '<div style="color:#fbbf24;font-size:10px;margin-top:2px;">⚠ 玩家掉线，60秒保留席位内由 AI 临时托管</div>' : ''}
    </div>`;
  }).join('');

  box.querySelectorAll('[data-seat-char]').forEach((sel) => {
    sel.addEventListener('change', async (e) => {
      const idx = Number(e.target.getAttribute('data-seat-char'));
      const picked = (portalState.characters || []).find((c) => c.id === e.target.value);
      if (!picked) return;
      room.slots[idx].character = picked;
      await apiPost(`/api/rooms/${room.roomId}/update`, { slots: room.slots });
    });
  });
  box.querySelectorAll('[data-seat-ctrl]').forEach((sel) => {
    sel.addEventListener('change', async (e) => {
      const idx = Number(e.target.getAttribute('data-seat-ctrl'));
      room.slots[idx].controllerType = e.target.value;
      await apiPost(`/api/rooms/${room.roomId}/update`, { slots: room.slots });
    });
  });
}

export function mountGameSandbox(game, room) {
  portalState.currentGame = game;
  portalState.currentRoom = room;
  document.getElementById('playTitle').textContent = `${game.coverEmoji || '🎮'} ${game.displayName}`;
  document.getElementById('playInviteBadge').textContent = `邀请码: ${room.inviteCode}`;
  document.getElementById('roomChatBox').innerHTML = '';
  renderPlaySeats();
  connectRoomWs(room.roomId);

  const host = document.getElementById('sandboxFrameHost');
  host.innerHTML = '';
  const iframe = document.createElement('iframe');
  // True browser sandbox isolation: scripts & pointer lock only (same-origin allowed only when sharing local dev port)
  iframe.setAttribute('sandbox', portalState.sandboxOrigin ? 'allow-scripts allow-pointer-lock allow-downloads' : 'allow-scripts allow-same-origin allow-pointer-lock allow-downloads');
  try {
    iframe.name = 'ARENA_HANDSHAKE_V2:' + JSON.stringify({
      roomId: room.roomId,
      gameId: game.gameId,
      matchMode: room.matchMode || 'ffa',
      enableRelationships: room.enableRelationships !== false,
      slots: (room.slots || []).map((s) => ({
        slotIndex: s.slotIndex,
        teamId: s.teamId,
        controllerType: s.controllerType,
        playerName: s.playerName,
        character: s.character,
      })),
    });
  } catch {}
  iframe.src = `${portalState.sandboxOrigin || ''}${game.entryUrl}?roomId=${encodeURIComponent(room.roomId)}`;
  iframe.setAttribute('allow', 'autoplay; fullscreen');
  iframe.addEventListener('load', () => { try { iframe.focus(); } catch {} });
  host.appendChild(iframe);
  activeIframe = iframe;
}
