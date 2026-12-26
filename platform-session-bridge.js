/**
 * Agent Arena 平台会话桥接器 v5.0（Phase 13-16 完整联机与社交闭环）
 * 1. 自动连接 WebSocket (/ws) + SSE (/api/stream/events) 双通道接收外部 MCP 与多人房间同步
 * 2. 暴露 window.AGENT_ARENA_MIND / AGENT_ARENA_SOCIAL / AGENT_ARENA_LEAGUE
 * 3. 拦截 /chat/completions 路由至各槽位独立大模型并注入后端权威关系、长期语义信念与盟约状态
 */
(function initAgentArenaPlatformBridge() {
  const origFetch = window.fetch.bind(window);
  let session = null;
  try {
    const raw = localStorage.getItem('AGENT_ARENA_ROOM_SESSION');
    if (raw) session = JSON.parse(raw);
  } catch {}

  const roomId = session?.roomId || 'local_room';
  let backendMindSnapshot = {};
  let backendSocialSnapshot = { promises: [], whispers: [] };

  async function refreshBackendState() {
    try {
      const [r1, r2] = await Promise.all([
        origFetch('/api/mind/state'),
        origFetch('/api/social/state'),
      ]);
      if (r1.ok) {
        const d1 = await r1.json();
        if (d1?.minds) backendMindSnapshot = d1.minds;
      }
      if (r2.ok) {
        const d2 = await r2.json();
        if (d2?.ok) backendSocialSnapshot = { promises: d2.promises || [], whispers: d2.whispers || [] };
      }
    } catch {}
  }

  window.AGENT_ARENA_MIND = {
    reportEvent(type, actorId, targetId, payload = {}) {
      return origFetch('/api/mind/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: `ev_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
          matchId: roomId,
          type, actorId, targetId, payload,
        }),
      }).catch(() => {});
    },
    getSnapshot() { return backendMindSnapshot; },
  };

  window.AGENT_ARENA_SOCIAL = {
    whisper(fromId, toId, text) {
      return origFetch('/api/social/whisper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchId: roomId, fromId, toId, text }),
      }).catch(() => {});
    },
    makePromise(fromId, toId, terms) {
      return origFetch('/api/social/promise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchId: roomId, fromId, toId, terms }),
      }).catch(() => {});
    },
    getSnapshot() { return backendSocialSnapshot; },
  };

  window.AGENT_ARENA_LEAGUE = {
    reportResult(idA, modelA, idB, modelB, winner) {
      return origFetch('/api/league/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idA, modelA, idB, modelB, winner }),
      }).catch(() => {});
    },
  };

  refreshBackendState();
  setInterval(refreshBackendState, 4500);

  // 悬浮平台状态条（支持 WS/SSE 实时状态与一键返回大厅）
  if (session && Array.isArray(session.slots)) {
    const pill = document.createElement('div');
    const llmSlotCount = session.slots.filter((s) => s.controllerType === 'LLM_API' && (s.modelBinding?.apiKey || s.modelBinding?.presetId)).length;
    const mcpSlotCount = session.slots.filter((s) => s.controllerType === 'MCP_EXTERNAL').length;
    pill.style.cssText = [
      'position:fixed', 'bottom:14px', 'right:14px', 'z-index:9999',
      'background:rgba(10,15,28,0.92)', 'border:1px solid rgba(56,189,248,0.55)',
      'border-radius:12px', 'padding:7px 12px', 'font-size:11.5px', 'color:#e2e8f0',
      'display:flex', 'align-items:center', 'gap:10px', 'backdrop-filter:blur(12px)',
      'box-shadow:0 8px 28px rgba(0,0,0,0.55)', 'font-family:-apple-system,BlinkMacSystemFont,sans-serif',
    ].join(';');
    pill.innerHTML = `
      <span>🏟 <b>${session.roomId}</b> ｜ 🧠${llmSlotCount}模型 ${mcpSlotCount ? `｜ 🔌${mcpSlotCount}MCP` : ''} ｜ 关系:${session.enableRelationships ? '<b style="color:#34d399">开</b>' : '<b style="color:#94a3b8">关</b>'} ｜ <span id="__rtBadge" style="color:#fbbf24;">连接中</span></span>
      <a href="/platform-lobby.html" style="color:#38bdf8;text-decoration:none;font-weight:700;padding:3px 8px;border-radius:7px;background:rgba(56,189,248,0.16);">返回大厅</a>
    `;
    document.body.appendChild(pill);
  }

  function handleIncomingDecision(dec) {
    if (typeof window.__AGENT_ARENA_APPLY_MCP_DECISION === 'function') {
      window.__AGENT_ARENA_APPLY_MCP_DECISION(dec);
    }
  }

  // 优先连接 WebSocket (/ws)，若失败自动降级 SSE (/api/stream/events)
  let wsConnected = false;
  try {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?roomId=${encodeURIComponent(roomId)}`);
    ws.onopen = () => {
      wsConnected = true;
      const b = document.getElementById('__rtBadge');
      if (b) { b.textContent = '⚡WS实时在线'; b.style.color = '#34d399'; }
      ws.send(JSON.stringify({ type: 'subscribe', roomId }));
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'mcp_decision' && msg.payload) handleIncomingDecision(msg.payload);
      } catch {}
    };
  } catch {}

  try {
    const es = new EventSource('/api/stream/events');
    es.addEventListener('connected', () => {
      if (!wsConnected) {
        const b = document.getElementById('__rtBadge');
        if (b) { b.textContent = '📡SSE在线'; b.style.color = '#34d399'; }
      }
    });
    es.addEventListener('mcp_decision', (ev) => {
      if (wsConnected) return; // 避免 WS+SSE 重复消费同一决策
      try { handleIncomingDecision(JSON.parse(ev.data)); } catch {}
    });
  } catch {}

  if (!session || !Array.isArray(session.slots)) return;

  const firstBound = session.slots.find((s) => s.controllerType === 'LLM_API' && (s.modelBinding?.apiKey || s.modelBinding?.presetId));
  setTimeout(() => {
    const briefInput = document.getElementById('briefInput');
    if (briefInput && session.preMatchBriefing) {
      briefInput.value = session.preMatchBriefing;
      document.getElementById('saveBriefBtn')?.click();
    }
    if (firstBound && document.getElementById('llmUrl')) {
      document.getElementById('llmUrl').value = firstBound.modelBinding.baseUrl || 'http://127.0.0.1:8788';
      document.getElementById('llmKey').value = firstBound.modelBinding.apiKey || 'VAULT_MANAGED';
      document.getElementById('llmModel').value = firstBound.modelBinding.model;
      document.getElementById('saveLlmBtn')?.click();
    }
  }, 450);

  window.fetch = async function patchedFetch(input, init) {
    const urlStr = typeof input === 'string' ? input : (input?.url || '');
    if (urlStr.includes('/chat/completions') && init && typeof init.body === 'string') {
      try {
        const reqBody = JSON.parse(init.body);
        const sysMsg = (reqBody.messages || []).find((m) => m.role === 'system')?.content || '';

        let matchedSlot = session.slots.find(
          (s) => s.controllerType === 'LLM_API' && s.modelBinding && sysMsg.includes(s.character?.codename)
        );
        if (!matchedSlot) {
          const llmSlots = session.slots.filter((s) => s.controllerType === 'LLM_API' && s.modelBinding);
          if (llmSlots.length > 0) {
            const hash = Array.from(sysMsg.slice(0, 60)).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
            matchedSlot = llmSlots[hash % llmSlots.length];
          }
        }

        if (matchedSlot && matchedSlot.modelBinding) {
          const mb = matchedSlot.modelBinding;
          const patchedMessages = (reqBody.messages || []).map((m, idx) => {
            if (idx === 0 && m.role === 'system') {
              const codename = matchedSlot.character?.codename || '';
              const mindRec = backendMindSnapshot[`mind_${codename}`];
              const relEntries = mindRec?.relationships
                ? Object.entries(mindRec.relationships).map(([k, v]) => `${k}(怨恨:${v.resentment}/信任:${v.trust}/证据:${v.evidenceCount})`).join('；')
                : '';
              const beliefs = (mindRec?.semanticBeliefs || []).map((b) => b.statement).join('；');
              const activePromises = (backendSocialSnapshot.promises || [])
                .filter((p) => p.status === 'ACTIVE' && (p.fromId === codename || p.toId === codename))
                .map((p) => `${p.fromId}对${p.toId}立誓:${p.terms}`).join('；');
              const relNote = session.enableRelationships
                ? `\n【后端权威关系与盟约：已启用】关系账本：${relEntries || '暂无'}。跨局印象：${beliefs || '暂无'}。当前有效盟约：${activePromises || '无'}。`
                : `\n【后端权威关系系统：已关闭】纯竞技模式，无历史恩怨包袱，专注本局推理与博弈。`;
              return { ...m, content: m.content + relNote };
            }
            return m;
          });

          return origFetch('/api/llm-proxy?raw=1', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              presetId: mb.presetId,
              baseUrl: mb.baseUrl,
              apiKey: mb.apiKey,
              model: mb.model,
              messages: patchedMessages,
              temperature: reqBody.temperature ?? 0.85,
              max_tokens: reqBody.max_tokens ?? 240,
            }),
            signal: init.signal,
          });
        }
      } catch {}
    }
    return origFetch(input, init);
  };
})();
