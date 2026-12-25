/**
 * Agent Arena 平台会话桥接器 v4.0（Phase 5-8 全闭环）
 * 1. 读取大厅房间会话与后端持久化有向关系/语义信念
 * 2. 通过 SSE (/api/stream/events) 毫秒级接收外部 MCP Agent 决策并直接驱动场内角色
 * 3. 拦截 /chat/completions 路由至各槽位独立大模型（支持后端加密托管密钥）
 */
(function initAgentArenaPlatformBridge() {
  const raw = localStorage.getItem('AGENT_ARENA_ROOM_SESSION');
  if (!raw) return;

  let session;
  try { session = JSON.parse(raw); } catch { return; }
  if (!session || !Array.isArray(session.slots)) return;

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
    <span>🏟 <b>${session.roomId}</b> ｜ 🧠${llmSlotCount}模型 ${mcpSlotCount ? `｜ 🔌${mcpSlotCount}MCP` : ''} ｜ 关系:${session.enableRelationships ? '<b style="color:#34d399">开</b>' : '<b style="color:#94a3b8">关</b>'} ｜ <span id="__sseBadge" style="color:#fbbf24;">SSE连接中</span></span>
    <a href="/platform-lobby.html" style="color:#38bdf8;text-decoration:none;font-weight:700;padding:3px 8px;border-radius:7px;background:rgba(56,189,248,0.16);">返回大厅</a>
  `;
  document.body.appendChild(pill);

  // 1. 建立 SSE 实时通道：接收外部 MCP 决策并直接调用游戏内钩子！
  try {
    const es = new EventSource('/api/stream/events');
    es.addEventListener('connected', () => {
      const b = document.getElementById('__sseBadge');
      if (b) { b.textContent = '📡实时在线'; b.style.color = '#34d399'; }
    });
    es.addEventListener('mcp_decision', (ev) => {
      try {
        const dec = JSON.parse(ev.data);
        if (typeof window.__AGENT_ARENA_APPLY_MCP_DECISION === 'function') {
          window.__AGENT_ARENA_APPLY_MCP_DECISION(dec);
        }
      } catch {}
    });
  } catch {}

  // 2. 自动把大厅赛前简报与 LLM 开关灌入游戏页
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

  // 3. 后端权威 Mind 状态拉取与事件上报接口
  let backendMindSnapshot = {};
  async function refreshBackendMinds() {
    try {
      const r = await origFetch('/api/mind/state');
      if (r.ok) {
        const d = await r.json();
        if (d && d.minds) backendMindSnapshot = d.minds;
      }
    } catch {}
  }

  const origFetch = window.fetch.bind(window);
  refreshBackendMinds();
  setInterval(refreshBackendMinds, 4000);

  window.AGENT_ARENA_MIND = {
    reportEvent(type, actorId, targetId, payload = {}) {
      return origFetch('/api/mind/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: `ev_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
          matchId: session.roomId,
          type, actorId, targetId, payload,
        }),
      }).catch(() => {});
    },
    getSnapshot() { return backendMindSnapshot; },
  };

  // 4. 拦截 /chat/completions：多模型独立路由 + 后端权威关系账本与长期语义信念注入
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
              const mindRec = backendMindSnapshot[`mind_${matchedSlot.character?.codename}`];
              const relEntries = mindRec?.relationships
                ? Object.entries(mindRec.relationships).map(([k, v]) => `${k}(怨恨:${v.resentment}/信任:${v.trust}/证据:${v.evidenceCount})`).join('；')
                : '';
              const beliefs = (mindRec?.semanticBeliefs || []).map((b) => b.statement).join('；');
              const relNote = session.enableRelationships
                ? `\n【后端权威关系与长期记忆：已启用】关系账本：${relEntries || '暂无'}。跨局印象：${beliefs || '暂无'}。`
                : `\n【后端权威关系系统：已关闭】纯竞技排位模式，无历史恩怨包袱，专注当下最优决策。`;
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
              max_tokens: reqBody.max_tokens ?? 200,
            }),
            signal: init.signal,
          });
        }
      } catch {}
    }
    return origFetch(input, init);
  };
})();
