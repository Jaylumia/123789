/**
 * Agent Arena — Universal M5 Language, Group-Chat Floor Control & Gateway Runtime (v2.0)
 * Auto-injected by platform-hub-server.mjs into all 6 games.
 *
 * Eliminates all 6 systemic language/M5 bugs:
 *  1. Unified /api/m5/decide gateway for ALL 6 games (per-seat multi-model + no browser CORS)
 *  2. Strict early return on BUDGET_EXCEEDED / STALE_REJECTED / DEGRADED (no silent local overwrite)
 *  3. Explicit /api/m5/session/reset on every rematch + firstTurn resetMemory guard
 *  4. Real Floor Control (1~2 most relevant responders, not 7-AI stampede)
 *  5. Bounded AI-to-AI reply chain (maxChainDepth = 2) for authentic multi-agent banter/negotiation
 *  6. Real per-character MBTI voice synthesis dispatch (never hardcoded 'ENTP')
 */
(function initAgentArenaM5Client() {
  if (window.AGENT_ARENA_M5) return;

  const sessionState = {
    gameId: '',
    sessionEpoch: 0,
    seatInitialized: new Set(),
    seatLastSpokeAt: new Map(),
    activeChainTimers: [],
    inflightSeats: new Set(),
  };

  function clearPendingChains() {
    while (sessionState.activeChainTimers.length) {
      clearTimeout(sessionState.activeChainTimers.pop());
    }
    sessionState.inflightSeats.clear();
  }

  async function resetSession(gameId) {
    clearPendingChains();
    sessionState.gameId = String(gameId || 'unknown');
    sessionState.sessionEpoch++;
    sessionState.seatInitialized.clear();
    sessionState.seatLastSpokeAt.clear();
    try {
      await fetch('/api/m5/session/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId: sessionState.gameId }),
      });
    } catch {}
  }

  async function hydrateExperience(gameId, agents, enableRelationships, includeCommitments = true) {
    if (!enableRelationships || !Array.isArray(agents)) return;
    for (const ag of agents) {
      if (!ag || ag.isHuman) continue;
      const name = ag.rawName || ag.codename || ag.name;
      if (!name) continue;
      try {
        const r = await fetch(`/api/m5/experience?codename=${encodeURIComponent(name)}&enableRelationships=true&includeCommitments=${includeCommitments ? 'true' : 'false'}`);
        if (!r.ok) continue;
        const d = await r.json();
        if (d.ok && d.judgments && typeof d.judgments === 'object') {
          if (ag.sharedState && ag.sharedState.judgments) {
            Object.assign(ag.sharedState.judgments, d.judgments);
          } else {
            ag.crossMatchJudgments = d.judgments;
          }
        }
      } catch {}
    }
  }

  /**
   * Unified server-side decision call.
   * Returns { handledByGateway: boolean, usedModel: boolean, status, decision, model, latencyMs, nonSpeechReason, staleReason, historyReferenced }
   * IMPORTANT: If handledByGateway === true, caller MUST NOT fall through to local fake dialogue!
   */
  async function decide(opts) {
    const epochAtStart = sessionState.sessionEpoch;
    const seatKey = `${opts.gameId}:${opts.seatIndex}`;
    if (sessionState.inflightSeats.has(seatKey)) {
      return {
        handledByGateway: true,
        usedModel: false,
        status: 'SUPPRESSED',
        nonSpeechReason: 'BUDGET_EXCEEDED',
        latencyMs: 0,
      };
    }
    const isFirstTurn = !sessionState.seatInitialized.has(seatKey);
    sessionState.inflightSeats.add(seatKey);
    try {
      const resp = await fetch('/api/m5/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId: opts.gameId,
          matchId: opts.matchId || undefined,
          seatIndex: opts.seatIndex,
          codename: opts.codename,
          mbti: opts.mbti || '',
          persona: opts.persona || '',
          team: opts.team || '',
          triggerEvent: opts.triggerEvent || '',
          triggerDetail: opts.triggerDetail || '',
          incomingSender: opts.incomingSender || null,
          isAiToAi: Boolean(opts.isAiToAi),
          chainDepth: Number(opts.chainDepth || 0),
          stateSnapshot: opts.stateSnapshot || null,
          enableRelationships: opts.enableRelationships !== false,
          includeCommitments: opts.includeCommitments !== false,
          activePredicates: Array.isArray(opts.activePredicates) ? opts.activePredicates : [],
          urgentSpeech: Boolean(opts.urgentSpeech),
          resetMemory: Boolean(opts.resetMemory || isFirstTurn),
          systemPrompt: opts.systemPrompt || '',
          userPrompt: opts.userPrompt || '',
          brainTier: opts.brainTier || 'auto',
          speechTtlMs: opts.speechTtlMs || 0,
          enableStream: opts.enableStream !== false,
          compactMode: Boolean(opts.compactMode),
          maxTokens: opts.maxTokens,
          temperature: opts.temperature,
          maxHistoryTurns: opts.maxHistoryTurns,
          modelOverride: opts.modelOverride || undefined,
          timeoutMs: opts.timeoutMs || 10000,
        }),
      });
      if (epochAtStart !== sessionState.sessionEpoch) {
        return { handledByGateway: true, usedModel: false, status: 'STALE_SESSION', nonSpeechReason: 'SCHEDULER_SUPPRESSED', latencyMs: 0 };
      }
      if (!resp.ok) {
        return { handledByGateway: false, usedModel: false, status: 'HUB_HTTP_ERROR', latencyMs: 0 };
      }
      const hd = await resp.json();
      if (hd.nonSpeechReason === 'BUDGET_EXCEEDED') {
        return {
          handledByGateway: true,
          usedModel: Boolean(hd.usedModel),
          status: 'BUDGET_EXCEEDED',
          nonSpeechReason: 'BUDGET_EXCEEDED',
          latencyMs: hd.latencyMs || 0,
        };
      }
      if (!hd.usedModel) {
        // Seat genuinely has no LLM bound -> caller may use local M5 controller
        return {
          handledByGateway: false,
          usedModel: false,
          status: 'LOCAL_FALLBACK',
          experience: hd.experience || null,
          latencyMs: hd.latencyMs || 0,
        };
      }
      sessionState.seatInitialized.add(seatKey);
      if (hd.status === 'ADOPTED' && hd.decision && hd.decision.communication?.type !== 'SILENCE' && hd.decision.communication?.message) {
        sessionState.seatLastSpokeAt.set(seatKey, Date.now());
      }
      return {
        handledByGateway: true,
        usedModel: true,
        status: hd.status || 'ADOPTED',
        decision: hd.decision || null,
        model: hd.model || 'llm',
        brainTier: hd.brainTier || opts.brainTier || 'auto',
        routeSource: hd.routeSource || '',
        latencyMs: hd.latencyMs || 0,
        ttftMs: hd.ttftMs || 0,
        nonSpeechReason: hd.nonSpeechReason || null,
        staleReason: hd.staleReason || null,
        historyReferenced: Boolean(hd.historyReferenced),
        error: hd.error || '',
      };
    } catch {
      // Hub offline -> allow graceful local M5 fallback
      return { handledByGateway: false, usedModel: false, status: 'HUB_OFFLINE', latencyMs: 0 };
    } finally {
      sessionState.inflightSeats.delete(seatKey);
    }
  }

  /**
   * Floor Controller: selects at most maxResponders (default 2) most relevant AIs to reply
   * instead of waking up the entire table simultaneously.
   */
  function selectResponders(candidates, ctx = {}) {
    const maxN = Math.max(1, Number(ctx.maxResponders ?? 2));
    const msgText = String(ctx.messageText || '');
    const senderRaw = String(ctx.senderRaw || '');
    const targetRaw = String(ctx.targetRaw || '');
    const now = Date.now();
    const excludeSet = new Set(ctx.excludeNames || []);
    if (senderRaw) excludeSet.add(senderRaw);

    const scored = [];
    for (const c of candidates || []) {
      if (!c || c.isHuman) continue;
      if (c.alive === false || c.finished === true || c.downed === true) continue;
      const raw = String(c.rawName || c.codename || c.name || '');
      if (!raw || excludeSet.has(raw)) continue;

      let score = 10 + Math.random() * 8;
      // 1. Direct name mention in message
      if (msgText && raw.length >= 2 && msgText.includes(raw)) score += 110;
      // 2. Explicit target of event / betrayal / provocation
      if (targetRaw && raw === targetRaw) score += 70;
      // 3. Same team responder preference when team request
      if (ctx.preferTeam && c.team === ctx.preferTeam) score += 35;
      // 4. Active commitment holder has direct stake
      const activeC = c.sharedState?.activeCommitments || [];
      if (activeC.length > 0) score += 22;
      // 5. High hostility or loyalty stake
      const jud = c.sharedState?.judgments?.[senderRaw];
      if (jud && (Math.abs(jud.reliability || 0) >= 25 || (jud.hostility || 0) >= 35)) score += 24;
      // 6. Extraversion bonus
      if (String(c.mbti || '').startsWith('E')) score += 12;
      // 7. Recency cooldown penalty (avoid same AI hogging the mic)
      const lastMs = sessionState.seatLastSpokeAt.get(`${ctx.gameId || sessionState.gameId}:${c.slotIndex ?? c.seatIndex ?? 0}`) || 0;
      if (now - lastMs < 2600) score -= 40;

      scored.push({ agent: c, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxN).map((x) => x.agent);
  }

  /**
   * Bounded AI-to-AI Reply Chain (maxChainDepth = 2):
   * When AI A speaks a socially reactive line, picks 1 relevant AI B to respond organically.
   */
  function scheduleAiReplyChain(params) {
    const chainDepth = Number(params.chainDepth || 0);
    const maxDepth = Number(params.maxDepth ?? 2);
    if (chainDepth >= maxDepth) return;
    const comm = params.comm;
    if (!comm || comm.type === 'SILENCE' || !comm.message) return;
    if (!['REQUEST', 'COMMITMENT', 'SOCIAL', 'EMOTION'].includes(comm.type)) return;

    const epochAtSchedule = sessionState.sessionEpoch;
    const speakerRaw = String(params.speaker?.rawName || params.speaker?.codename || '');
    // 只有当这句话点名了某人、或处于明确请求/高情绪互动时才顺理成章接茬，避免无事互聊刷屏
    const msgTxt = String(comm.message || '');
    const mentionedSomeone = (params.candidates || []).some((c) => {
      const rn = String(c?.rawName || c?.codename || '');
      return rn.length >= 2 && rn !== speakerRaw && msgTxt.includes(rn);
    });
    if (!mentionedSomeone && comm.type !== 'REQUEST' && Math.random() > 0.35) return;

    const picked = selectResponders(params.candidates, {
      gameId: params.gameId,
      messageText: comm.message,
      senderRaw: speakerRaw,
      targetRaw: params.targetRaw || '',
      preferTeam: params.preferTeam || null,
      excludeNames: params.visitedNames || [speakerRaw],
      maxResponders: 1,
    });
    if (!picked.length) return;
    const responder = picked[0];
    const delayMs = Number(params.delayMs || (820 + Math.floor(Math.random() * 520)));
    const tm = setTimeout(() => {
      if (epochAtSchedule !== sessionState.sessionEpoch) return;
      const nextVisited = [...new Set([...(params.visitedNames || []), speakerRaw, String(responder.rawName || responder.codename || '')])];
      params.onReply(responder, {
        sender: params.speaker?.codename || speakerRaw,
        senderRaw: speakerRaw,
        senderTeam: params.speaker?.team,
        text: String(comm.message),
        chainDepth: chainDepth + 1,
        visitedNames: nextVisited,
        isAiToAi: true,
      });
    }, delayMs);
    sessionState.activeChainTimers.push(tm);
  }

  function recordSeatSpoke(gameId, seatIndex) {
    sessionState.seatLastSpokeAt.set(`${gameId}:${seatIndex}`, Date.now());
  }

  function speakVoice(sender, text, mbti) {
    if (!window.AGENT_ARENA_VOICE || !text) return;
    const clean = String(text).replace(/<[^>]+>/g, '').trim();
    if (!clean || clean.startsWith('（选择主动沉默')) return;
    window.AGENT_ARENA_VOICE.speak(sender, clean, mbti || 'INTP');
  }

  function logDialogue(entry) {
    try {
      fetch('/api/m5/dialogue', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      }).catch(() => {});
    } catch {}
  }

  function logRaceEvent(entry) {
    try {
      fetch('/api/m5/race-event', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      }).catch(() => {});
    } catch {}
  }

  function saveMatchReview(snapshot) {
    try {
      fetch('/api/m5/review-snapshot', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot),
      }).catch(() => {});
    } catch {}
  }

  window.AGENT_ARENA_M5 = {
    version: '2.2.0',
    resetSession,
    hydrateExperience,
    decide,
    selectResponders,
    scheduleAiReplyChain,
    recordSeatSpoke,
    speakVoice,
    logDialogue,
    logRaceEvent,
    saveMatchReview,
  };
})();
