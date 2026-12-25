/**
 * Agent Arena 平台会话桥接器（由 platform-hub-server.mjs 自动注入游戏页面）
 * 作用：
 * 1. 读取大厅创建的 AGENT_ARENA_ROOM_SESSION（多模型槽位绑定、赛前提示词、关系系统开关）
 * 2. 拦截游戏内的 /chat/completions 请求，按角色名自动路由到该槽位绑定的独立大模型并通过 /api/llm-proxy 转发（零 CORS）
 * 3. 根据 enableRelationships 开关动态注入或剥离历史宿敌/队友关系上下文
 */
(function initAgentArenaPlatformBridge() {
  const raw = localStorage.getItem('AGENT_ARENA_ROOM_SESSION');
  if (!raw) return;

  let session;
  try {
    session = JSON.parse(raw);
  } catch {
    return;
  }
  if (!session || !Array.isArray(session.slots)) return;

  // 1. 悬浮平台状态条（点击可一键返回统一大厅）
  const pill = document.createElement('div');
  const llmSlotCount = session.slots.filter((s) => s.controllerType === 'LLM_API' && s.modelBinding?.apiKey).length;
  const mcpSlotCount = session.slots.filter((s) => s.controllerType === 'MCP_EXTERNAL').length;
  pill.style.cssText = [
    'position:fixed', 'bottom:14px', 'right:14px', 'z-index:9999',
    'background:rgba(10,15,28,0.92)', 'border:1px solid rgba(56,189,248,0.55)',
    'border-radius:12px', 'padding:7px 12px', 'font-size:11.5px', 'color:#e2e8f0',
    'display:flex', 'align-items:center', 'gap:10px', 'backdrop-filter:blur(12px)',
    'box-shadow:0 8px 28px rgba(0,0,0,0.55)', 'font-family:-apple-system,BlinkMacSystemFont,sans-serif',
  ].join(';');
  pill.innerHTML = `
    <span>🏟 <b>${session.roomId}</b> ｜ 🧠${llmSlotCount}独立模型 ${mcpSlotCount ? `｜ 🔌${mcpSlotCount}MCP` : ''} ｜ 关系:${session.enableRelationships ? '<b style="color:#34d399">开</b>' : '<b style="color:#94a3b8">关</b>'}</span>
    <a href="/platform-lobby.html" style="color:#38bdf8;text-decoration:none;font-weight:700;padding:3px 8px;border-radius:7px;background:rgba(56,189,248,0.16);">返回大厅</a>
  `;
  document.body.appendChild(pill);

  // 2. 自动把大厅的赛前提示词与默认 LLM 开关灌入游戏页，免重复填写
  const firstBound = session.slots.find((s) => s.controllerType === 'LLM_API' && s.modelBinding?.apiKey);
  setTimeout(() => {
    const briefInput = document.getElementById('briefInput');
    if (briefInput && session.preMatchBriefing) {
      briefInput.value = session.preMatchBriefing;
      const saveBriefBtn = document.getElementById('saveBriefBtn');
      if (saveBriefBtn) saveBriefBtn.click();
    }
    if (firstBound && document.getElementById('llmUrl')) {
      document.getElementById('llmUrl').value = firstBound.modelBinding.baseUrl;
      document.getElementById('llmKey').value = firstBound.modelBinding.apiKey;
      document.getElementById('llmModel').value = firstBound.modelBinding.model;
      const saveLlmBtn = document.getElementById('saveLlmBtn');
      if (saveLlmBtn) saveLlmBtn.click();
    }
  }, 450);

  // 2.5 Phase 3: 暴露统一后端 Mind 事件上报接口，并定时拉取后端权威有向关系账本
  let backendMindSnapshot = {};
  async function refreshBackendMinds() {
    try {
      const r = await window.fetch('/api/mind/state');
      if (r.ok) {
        const d = await r.json();
        if (d && d.minds) backendMindSnapshot = d.minds;
      }
    } catch {}
  }
  refreshBackendMinds();
  setInterval(refreshBackendMinds, 4000);

  window.AGENT_ARENA_MIND = {
    reportEvent(type, actorId, targetId, payload = {}) {
      return window.fetch('/api/mind/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: `ev_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
          matchId: session.roomId,
          type,
          actorId,
          targetId,
          payload,
        }),
      }).catch(() => {});
    },
    getSnapshot() { return backendMindSnapshot; },
  };

  // 3. 拦截 fetch：实现同房“不同槽位 -> 路由到不同真实大模型 + 后端权威关系账本注入”
  const origFetch = window.fetch.bind(window);
  window.fetch = async function patchedFetch(input, init) {
    const urlStr = typeof input === 'string' ? input : (input?.url || '');
    if (urlStr.includes('/chat/completions') && init && typeof init.body === 'string') {
      try {
        const reqBody = JSON.parse(init.body);
        const sysMsg = (reqBody.messages || []).find((m) => m.role === 'system')?.content || '';

        // 根据 system prompt 中的角色名匹配该槽位绑定的独立模型
        let matchedSlot = session.slots.find(
          (s) => s.controllerType === 'LLM_API' && s.modelBinding?.apiKey && sysMsg.includes(s.character?.codename)
        );
        if (!matchedSlot) {
          // 按轮询分发给所有已绑定的独立 LLM 槽位，确保不同角色真正在跑不同模型！
          const llmSlots = session.slots.filter((s) => s.controllerType === 'LLM_API' && s.modelBinding?.apiKey);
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
              const relEntries = mindRec && mindRec.relationships
                ? Object.entries(mindRec.relationships).map(([k, v]) => `${k}(怨恨:${v.resentment}/信任:${v.trust}/证据:${v.evidenceCount})`).join('；')
                : '';
              const relNote = session.enableRelationships
                ? `\n【后端权威关系账本：已启用】${relEntries || '暂无跨局历史恩怨，将随本局可验证事件实时更新'}。`
                : `\n【后端权威关系账本：已关闭】纯竞技排位模式，无历史恩怨包袱，每一步只按当下最优胜率决策。`;
              const modelNote = `\n【同房多模型身份】当前由「${mb.presetName} (${mb.model})」独立驱动。`;
              return { ...m, content: m.content + relNote + modelNote };
            }
            return m;
          });

          return origFetch('/api/llm-proxy?raw=1', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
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
      } catch {
        // 解析异常则回退原始 fetch
      }
    }
    return origFetch(input, init);
  };
})();
