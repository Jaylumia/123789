/**
 * Legacy Game Adapter v2.2 — Universal Browser Sandbox Bridge
 * Enables drift-kart-3d, fighter-2d, ai-werewolf, wuxia-3d, legion-td-3d, and zombie-shelter-3d
 * to run cleanly inside <iframe sandbox> with ZERO direct backend API calls and ZERO API keys in the game frame!
 */
(function initLegacySandboxAdapter() {
  if (!window.ArenaWebSDK || window.__ARENA_LEGACY_ADAPTER_READY) return;
  window.__ARENA_LEGACY_ADAPTER_READY = true;

  // 1. Synchronous Room Session Bootstrap via window.name (contains ONLY public non-secret room roster!)
  let injectedRoomSession = null;
  try {
    const wn = String(window.name || '');
    if (wn.startsWith('ARENA_HANDSHAKE_V2:')) {
      injectedRoomSession = JSON.parse(wn.slice('ARENA_HANDSHAKE_V2:'.length));
    }
  } catch {}

  try {
    const origGetItem = Storage.prototype.getItem;
    const origSetItem = Storage.prototype.setItem;
    Storage.prototype.getItem = function patchedGetItem(key) {
      if (key === 'AGENT_ARENA_ROOM_SESSION' && injectedRoomSession) {
        return JSON.stringify(injectedRoomSession);
      }
      try { return origGetItem.call(this, key); } catch { return null; }
    };
    Storage.prototype.setItem = function patchedSetItem(key, val) {
      try { return origSetItem.call(this, key, val); } catch {}
    };
  } catch {}

  window.ArenaWebSDK.on('room_updated', (room) => {
    if (room && Array.isArray(room.slots)) {
      injectedRoomSession = {
        roomId: room.roomId,
        gameId: room.gameId,
        matchMode: room.matchMode || 'ffa',
        enableRelationships: room.enableRelationships !== false,
        slots: room.slots,
      };
    }
  });

  // 2. Transparent fetch('/api/...') -> ArenaWebSDK postMessage RPC Interceptor
  const nativeFetch = window.fetch.bind(window);
  const mkJsonResp = (obj, status = 200) => new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

  if (window.ArenaWebSDK.isSandboxed) {
    window.fetch = async function sandboxedFetch(input, init = {}) {
      const urlStr = typeof input === 'string' ? input : (input?.url || '');
      let pathname = '';
      let searchParams = null;
      try {
        const u = new URL(urlStr, window.location.origin);
        pathname = u.pathname;
        searchParams = u.searchParams;
      } catch {
        return nativeFetch(input, init);
      }
      if (!pathname.startsWith('/api/')) return nativeFetch(input, init);

      let body = {};
      if (init?.body && typeof init.body === 'string') {
        try { body = JSON.parse(init.body); } catch {}
      }

      try {
        if (pathname === '/api/m5/decide' || pathname === '/api/ai/decide') {
          return mkJsonResp(await window.ArenaWebSDK.decide(body));
        }
        if (pathname === '/api/m5/session/reset' || pathname === '/api/ai/session/reset') {
          return mkJsonResp(await window.ArenaWebSDK.resetSession(body.gameId || ''));
        }
        if (pathname === '/api/m5/dialogue' || pathname === '/api/reviews/dialogue') {
          return mkJsonResp(await window.ArenaWebSDK.logDialogue(body));
        }
        if (pathname === '/api/m5/race-event' || pathname === '/api/reviews/event' || pathname === '/api/mind/event' || pathname === '/api/m5/telemetry') {
          return mkJsonResp(await window.ArenaWebSDK.logEvent({
            matchId: body.matchId || injectedRoomSession?.roomId || 'web_match',
            gameId: body.gameId || injectedRoomSession?.gameId || 'unknown',
            eventType: body.eventType || body.type || body.eventKind || 'EVENT',
            actor: body.actor || body.actorId || body.payload?.agent || 'system',
            target: body.target || body.targetId || null,
            detail: body.detail || body.payload?.note || body.payload?.move || '',
            meta: body.meta || body.payload || {},
          }));
        }
        if (pathname === '/api/m5/review-snapshot' || pathname === '/api/reviews/snapshot') {
          return mkJsonResp(await window.ArenaWebSDK.saveReview(body));
        }
        if (pathname === '/api/m5/review-export' || pathname === '/api/reviews/export') {
          return mkJsonResp(await window.ArenaWebSDK.exportReview(searchParams?.get('matchId') || ''));
        }
        if (pathname === '/api/m5/experience' || pathname === '/api/characters/experience') {
          return mkJsonResp(await window.ArenaWebSDK.getExperience(searchParams?.get('codename') || '', searchParams?.get('enableRelationships') !== 'false'));
        }
        if (pathname === '/api/mind/clean') {
          return mkJsonResp(await window.ArenaWebSDK.cleanMind(body.mode || 'decay_grudges'));
        }
        if (pathname === '/api/llm-proxy' || pathname === '/api/ai/llm-proxy') {
          const res = await window.ArenaWebSDK.llmProxy(body);
          if (res?.ok && !res.choices) {
            res.choices = [{ index: 0, message: { role: 'assistant', content: res.content || '' } }];
          }
          return mkJsonResp(res);
        }
        if (pathname === '/api/mcp/room/decisions') {
          return mkJsonResp({ ok: true, decisions: [] });
        }
        if (pathname === '/api/mcp/room/state') {
          return mkJsonResp({ ok: true, room: injectedRoomSession });
        }
        if (pathname === '/api/mind/state') {
          return mkJsonResp({ ok: true, enableRelationships: injectedRoomSession?.enableRelationships !== false, minds: {}, recentEvents: [] });
        }
        if (pathname === '/api/m5/commitments' || pathname === '/api/m5/commitments/resolve') {
          return mkJsonResp({ ok: true, commitment: { ...body, status: body.status || 'ACCEPTED' } });
        }
        if (pathname === '/api/social/state') {
          return mkJsonResp({ ok: true, promises: [], whispers: [], reputation: {} });
        }
        if (pathname === '/api/director/highlights') {
          return mkJsonResp({ ok: true, count: 0, highlights: [] });
        }
        if (pathname === '/api/ww/rooms') {
          return mkJsonResp({ ok: true, rooms: [] });
        }
        if (pathname === '/api/league/report') {
          return mkJsonResp(await window.ArenaWebSDK.logEvent({
            gameId: injectedRoomSession?.gameId || 'unknown',
            eventType: 'LEAGUE_RESULT',
            actor: body.idA || 'winner',
            target: body.idB || 'loser',
            detail: `winner=${body.winner || 'A'}`,
          }));
        }
        return mkJsonResp({ ok: true, shimmed: true });
      } catch (err) {
        return mkJsonResp({ ok: false, error: String(err?.message || err) }, 502);
      }
    };
  }

  // 3. Complete AGENT_ARENA_M5 / MIND / VOICE / LEAGUE Sandbox Shims
  const sessionState = {
    gameId: injectedRoomSession?.gameId || '',
    sessionEpoch: 0,
    seatInitialized: new Set(),
    seatLastSpokeAt: new Map(),
    activeChainTimers: [],
    inflightSeats: new Set(),
  };

  function clearPendingChains() {
    while (sessionState.activeChainTimers.length) clearTimeout(sessionState.activeChainTimers.pop());
    sessionState.inflightSeats.clear();
  }

  async function resetSession(gameId) {
    clearPendingChains();
    sessionState.gameId = String(gameId || 'unknown');
    sessionState.sessionEpoch++;
    sessionState.seatInitialized.clear();
    sessionState.seatLastSpokeAt.clear();
    await window.ArenaWebSDK.resetSession(sessionState.gameId);
  }

  async function hydrateExperience(gameId, agents, enableRelationships) {
    if (!enableRelationships || !Array.isArray(agents)) return;
    const rosterNames = agents.map((a) => String(a?.rawName || a?.codename || a?.name || '').trim()).filter(Boolean);
    const rosterSet = new Set(rosterNames);
    for (const ag of agents) {
      if (!ag || ag.isHuman) continue;
      const name = ag.rawName || ag.codename || ag.name;
      if (!name) continue;
      const d = await window.ArenaWebSDK.getExperience(name, true, rosterNames);
      if (d?.ok && d.judgments && typeof d.judgments === 'object') {
        const filtered = {};
        for (const [subj, val] of Object.entries(d.judgments)) {
          if (rosterSet.has(subj) && subj !== name && ((val.hostility || 0) > 0 || (val.reliability || 0) !== 0)) {
            filtered[subj] = val;
          }
        }
        if (ag.sharedState?.judgments) Object.assign(ag.sharedState.judgments, filtered);
        else ag.crossMatchJudgments = filtered;
      }
    }
  }

  async function decide(opts) {
    const epochAtStart = sessionState.sessionEpoch;
    const seatKey = `${opts.gameId}:${opts.seatIndex}`;
    if (sessionState.inflightSeats.has(seatKey)) {
      return { handledByGateway: true, usedModel: false, status: 'SUPPRESSED', nonSpeechReason: 'BUDGET_EXCEEDED', latencyMs: 0 };
    }
    const isFirstTurn = !sessionState.seatInitialized.has(seatKey);
    sessionState.inflightSeats.add(seatKey);
    try {
      const hd = await window.ArenaWebSDK.decide({ ...opts, resetMemory: Boolean(opts.resetMemory || isFirstTurn) });
      if (epochAtStart !== sessionState.sessionEpoch) {
        return { handledByGateway: true, usedModel: false, status: 'STALE_SESSION', nonSpeechReason: 'SCHEDULER_SUPPRESSED', latencyMs: 0 };
      }
      if (!hd || hd.error === 'HUB_OFFLINE') {
        return { handledByGateway: false, usedModel: false, status: 'HUB_OFFLINE', latencyMs: 0 };
      }
      if (hd.nonSpeechReason === 'BUDGET_EXCEEDED') {
        return { handledByGateway: true, usedModel: Boolean(hd.usedModel), status: 'BUDGET_EXCEEDED', nonSpeechReason: 'BUDGET_EXCEEDED', latencyMs: hd.latencyMs || 0 };
      }
      if (!hd.usedModel) {
        return { handledByGateway: false, usedModel: false, status: 'LOCAL_FALLBACK', latencyMs: hd.latencyMs || 0 };
      }
      sessionState.seatInitialized.add(seatKey);
      if (hd.status === 'ADOPTED' && hd.decision && (hd.decision.say || hd.decision.communication?.message)) {
        sessionState.seatLastSpokeAt.set(seatKey, Date.now());
      }
      return {
        handledByGateway: true,
        usedModel: true,
        status: hd.status || 'ADOPTED',
        decision: hd.decision || null,
        model: hd.model || 'llm',
        brainTier: hd.brainTier || opts.brainTier || 'fast',
        routeSource: hd.routeSource || '',
        latencyMs: hd.latencyMs || 0,
        ttftMs: hd.ttftMs || 0,
        nonSpeechReason: hd.nonSpeechReason || null,
        historyReferenced: Boolean(hd.historyReferenced),
        error: hd.error || '',
      };
    } catch {
      return { handledByGateway: false, usedModel: false, status: 'HUB_OFFLINE', latencyMs: 0 };
    } finally {
      sessionState.inflightSeats.delete(seatKey);
    }
  }

  // Longest-name-first mention extractor: prevents "星轨·改·改" from falsely matching "星轨·改" or "星轨"
  function findMentionedNames(msgText, candidates, excludeSet = new Set()) {
    const mentioned = new Set();
    let work = String(msgText || '');
    if (!work) return mentioned;
    const names = [...new Set(
      (candidates || [])
        .map((c) => String(c?.rawName || c?.codename || c?.name || ''))
        .filter((rn) => rn.length >= 2)
    )].sort((a, b) => b.length - a.length);
    for (const rn of names) {
      if (work.includes(rn)) {
        if (!excludeSet.has(rn)) mentioned.add(rn);
        work = work.split(rn).join(' ');
      }
    }
    return mentioned;
  }

  function selectResponders(candidates, ctx = {}) {
    const maxN = Math.max(1, Number(ctx.maxResponders ?? 2));
    const msgText = String(ctx.messageText || '');
    const senderRaw = String(ctx.senderRaw || '');
    const targetRaw = String(ctx.targetRaw || '');
    const now = Date.now();
    const excludeSet = new Set(ctx.excludeNames || []);
    if (senderRaw) excludeSet.add(senderRaw);
    const mentionedSet = findMentionedNames(msgText, candidates, excludeSet);
    const scored = [];
    for (const c of candidates || []) {
      if (!c || c.isHuman || c.alive === false || c.finished === true) continue;
      const raw = String(c.rawName || c.codename || c.name || '');
      if (!raw || excludeSet.has(raw)) continue;
      let score = 10 + Math.random() * 8;
      if (mentionedSet.has(raw)) score += 120;
      if (targetRaw && raw === targetRaw) score += 70;
      if (ctx.preferTeam && c.team === ctx.preferTeam) score += 35;
      const clampedAx = window.ArenaPersonality
        ? window.ArenaPersonality.clampAxesToMbti(c.mbti, c.axes)
        : { talkativeness: Number(c.axes?.talkativeness ?? (String(c.mbti || '').startsWith('E') ? 30 : -20)) };
      score += Math.round((clampedAx.talkativeness || 0) * 0.28);
      const lastMs = sessionState.seatLastSpokeAt.get(`${ctx.gameId || sessionState.gameId}:${c.slotIndex ?? c.seatIndex ?? 0}`) || 0;
      if (now - lastMs < 2600) score -= 40;
      scored.push({ agent: c, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxN).map((x) => x.agent);
  }

  function scheduleAiReplyChain(params) {
    const chainDepth = Number(params.chainDepth || 0);
    const maxDepth = Number(params.maxDepth ?? 2);
    if (chainDepth >= maxDepth) return;
    const comm = params.comm;
    if (!comm || comm.type === 'SILENCE' || !comm.message) return;
    const epochAtSchedule = sessionState.sessionEpoch;
    const speakerRaw = String(params.speaker?.rawName || params.speaker?.codename || '');
    const msgTxt = String(comm.message || '');
    const mentionedSet = findMentionedNames(msgTxt, params.candidates, new Set([speakerRaw]));
    const mentioned = mentionedSet.size > 0;
    if (!mentioned && comm.type !== 'REQUEST' && Math.random() > 0.35) return;
    const picked = selectResponders(params.candidates, {
      gameId: params.gameId, messageText: comm.message, senderRaw: speakerRaw,
      targetRaw: params.targetRaw || '', excludeNames: params.visitedNames || [speakerRaw], maxResponders: 1,
    });
    if (!picked.length) return;
    const responder = picked[0];
    const tm = setTimeout(() => {
      if (epochAtSchedule !== sessionState.sessionEpoch) return;
      const nextVisited = [...new Set([...(params.visitedNames || []), speakerRaw, String(responder.rawName || responder.codename || '')])];
      params.onReply(responder, {
        sender: params.speaker?.codename || speakerRaw, senderRaw: speakerRaw, senderTeam: params.speaker?.team,
        text: String(comm.message), chainDepth: chainDepth + 1, visitedNames: nextVisited, isAiToAi: true,
      });
    }, 820 + Math.floor(Math.random() * 480));
    sessionState.activeChainTimers.push(tm);
  }

  let voiceEnabled = false;
  window.AGENT_ARENA_VOICE = {
    isEnabled() { return voiceEnabled; },
    toggle() { voiceEnabled = !voiceEnabled; return voiceEnabled; },
    setEnabled(v) { voiceEnabled = Boolean(v); return voiceEnabled; },
    clear() { try { window.speechSynthesis?.cancel(); } catch {} },
    speak(sender, text, mbti) {
      if (!voiceEnabled) return;
      window.ArenaWebSDK.speakVoice(sender, text, mbti);
    },
  };

  window.AGENT_ARENA_MIND = {
    reportEvent(type, actorId, targetId, payload = {}) {
      window.ArenaWebSDK.logEvent({
        matchId: payload.matchId || injectedRoomSession?.roomId || 'web_match',
        gameId: injectedRoomSession?.gameId || sessionState.gameId || 'unknown',
        relativeSec: payload.relativeSec ?? null,
        eventType: type,
        actor: actorId,
        target: targetId || null,
        detail: payload.move || payload.note || '',
        meta: payload,
      });
    },
  };

  window.AGENT_ARENA_LEAGUE = {
    reportResult(idA, modelA, idB, modelB, winner = 'A') {
      window.ArenaWebSDK.logEvent({
        gameId: injectedRoomSession?.gameId || sessionState.gameId || 'unknown',
        eventType: 'LEAGUE_RESULT',
        actor: idA,
        target: idB,
        detail: `winner=${winner} (${modelA} vs ${modelB})`,
      });
    },
  };

  window.AGENT_ARENA_M5 = {
    version: '2.4.0-universal-sandbox',
    resetSession,
    hydrateExperience,
    decide,
    selectResponders,
    scheduleAiReplyChain,
    recordSeatSpoke(gameId, seatIndex) { sessionState.seatLastSpokeAt.set(`${gameId}:${seatIndex}`, Date.now()); },
    speakVoice(sender, text, mbti) { window.AGENT_ARENA_VOICE.speak(sender, text, mbti); },
    logDialogue(entry) { window.ArenaWebSDK.logDialogue(entry); },
    logRaceEvent(entry) { window.ArenaWebSDK.logEvent(entry); },
    saveMatchReview(snapshot) { window.ArenaWebSDK.saveReview(snapshot); },
    reportTelemetry(gameId, eventKind, payload) { window.ArenaWebSDK.logEvent({ gameId, eventType: String(eventKind || 'TELEMETRY').toUpperCase(), actor: payload?.actor || 'system', meta: payload || {} }); },
  };

  // 4. Universal Browser Sandbox Ergonomics
  window.addEventListener('DOMContentLoaded', () => {
    if (window.ArenaWebSDK.isSandboxed) {
      const llmBtn = document.getElementById('llmBtn');
      if (llmBtn) llmBtn.style.display = 'none';
    }
    window.ArenaWebSDK.handshake({ gameId: injectedRoomSession?.gameId || '' }).catch(() => {});
  });

  window.ArenaWebSDK.on('player_voice', ({ text }) => {
    if (!text) return;
    const gid = injectedRoomSession?.gameId || '';
    if (gid === 'drift-kart-3d' || gid === 'fighter-2d') return;
    const inp = document.getElementById('humanChatInput') || document.getElementById('chatInput') || document.querySelector('input[type="text"]');
    const btn = document.getElementById('sendChatBtn') || document.getElementById('btnSendChat');
    if (inp && btn) { inp.value = text; btn.click(); }
  });
})();
