import { CONFIG } from './config.mjs';
import { getStore, saveTable, getStorageInfo } from './storage.mjs';
import { latencySamples } from './ai-gateway.mjs';

const toRelSec = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) ? Number(v) : null;

function pct(nums, p) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))] || 0;
}

export function recordCombatEvent(body) {
  const store = getStore();
  const rec = {
    id: `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    ts: body.ts || Date.now(),
    relativeSec: toRelSec(body.relativeSec),
    platformVersion: String(body.platformVersion || CONFIG.VERSION),
    matchId: String(body.matchId || 'local_match'),
    gameId: String(body.gameId || 'unknown'),
    eventType: String(body.eventType || 'EVENT'),
    actor: String(body.actor || ''),
    target: body.target ? String(body.target) : null,
    detail: String(body.detail || '').slice(0, 140),
    meta: body.meta || {},
  };
  store.combatEvents.push(rec);

  // Automatically update cross-match directed relationships on key social/combat events
  if (rec.actor && rec.target && rec.actor !== rec.target) {
    const pair = `${rec.target}->${rec.actor}`;
    const cur = store.relationships[pair] || { trust: 0, resentment: 0, evidenceCount: 0 };
    if (['KART_RAM', 'MISSILE_HIT', 'ROCKET_HIT', 'STORM_HIT', 'COUNTER_HIT', 'GUARD_CRUSH', 'LOOT_BETRAY'].includes(rec.eventType)) {
      cur.resentment = Math.min(100, cur.resentment + (rec.eventType === 'LOOT_BETRAY' ? 25 : 10));
      cur.trust = Math.max(-100, cur.trust - (rec.eventType === 'LOOT_BETRAY' ? 22 : 6));
      cur.evidenceCount++;
      store.relationships[pair] = cur;
      saveTable('relationships');
    } else if (['ALLY_HEAL', 'LOOT_SHARE', 'ALLY_ASSIST'].includes(rec.eventType)) {
      cur.trust = Math.min(100, cur.trust + 14);
      cur.resentment = Math.max(0, cur.resentment - 8);
      cur.evidenceCount++;
      store.relationships[pair] = cur;
      saveTable('relationships');
    }
  }
  saveTable('combatEvents');
  return rec;
}

export function saveReviewSnapshot(snap) {
  const store = getStore();
  const dur = Number(snap.durationSec || 0);
  const hasWinner = Boolean(snap.winner || snap.raceOver);
  // Filter out empty < 3s ghost tabs/restarts so they never pollute valid match history
  if (!hasWinner && dur < 3) {
    return { ...snap, skippedGhost: true, matchId: String(snap.matchId || '') };
  }
  const rec = {
    ...snap,
    matchId: String(snap.matchId || `m_${Date.now().toString(36)}`),
    platformVersion: String(snap.platformVersion || CONFIG.VERSION),
    savedAt: new Date().toISOString(),
  };
  const idx = store.matchReviews.findIndex((r) => r.matchId === rec.matchId);
  if (idx >= 0) store.matchReviews[idx] = rec; else store.matchReviews.push(rec);
  const g = store.games.find((x) => x.gameId === rec.gameId);
  if (g) { g.playCount = (g.playCount || 0) + 1; saveTable('games'); }
  saveTable('matchReviews');
  return rec;
}

export function isValidMatchReview(r) {
  if (!r || !r.matchId) return false;
  const dur = Number(r.durationSec || 0);
  const seats = Array.isArray(r.seats) ? r.seats : [];
  if (!seats.length) return false;
  if (r.gameId === 'fighter-2d') {
    // Reject 0-hit human AFK or < 4s aborted fights
    const totalHits = seats.reduce((a, s) => a + Number(s.hitsLanded || 0), 0);
    return dur >= 4 && (Boolean(r.winner) || totalHits >= 4);
  }
  if (r.gameId === 'drift-kart-3d') {
    return dur >= 15 || Boolean(r.raceOver || r.winner);
  }
  return dur >= 5 || Boolean(r.winner);
}

export function listRecentReviews({ currentVersionOnly = true, validOnly = true, gameId = '' } = {}) {
  const store = getStore();
  const seen = new Set();
  const out = [];
  for (const r of [...(store.matchReviews || [])].reverse()) {
    if (!r.matchId || seen.has(r.matchId)) continue;
    if (gameId && r.gameId !== gameId) continue;
    if (currentVersionOnly && r.platformVersion !== CONFIG.VERSION) continue;
    if (validOnly && !isValidMatchReview(r)) continue;
    seen.add(r.matchId);
    out.push({
      matchId: r.matchId,
      gameId: r.gameId,
      platformVersion: r.platformVersion || 'legacy',
      winner: r.winner || (r.raceOver ? r.seats?.[0]?.codename : '进行中') || '进行中',
      durationSec: r.durationSec || 0,
      seatCount: (r.seats || []).length,
      savedAt: r.savedAt,
    });
  }
  // Only include unsaved in-progress matches when validOnly is explicitly false
  if (!validOnly) {
    for (const d of [...(store.decisionLogs || [])].reverse()) {
      if (!d.matchId || seen.has(d.matchId)) continue;
      if (gameId && d.gameId !== gameId) continue;
      if (currentVersionOnly && d.platformVersion !== CONFIG.VERSION) continue;
      seen.add(d.matchId);
      out.push({
        matchId: d.matchId,
        gameId: d.gameId || 'drift-kart-3d',
        platformVersion: d.platformVersion || 'legacy',
        winner: '进行中',
        durationSec: 0,
        seatCount: 0,
        savedAt: new Date(d.ts || Date.now()).toISOString(),
      });
    }
  }
  return out.slice(0, 40);
}

export function buildMatchReviewExport(targetMatchId = '') {
  const store = getStore();
  const decs = store.decisionLogs || [];
  const evs = store.combatEvents || [];
  const revs = store.matchReviews || [];

  let matchId = String(targetMatchId || '').trim();
  if (!matchId) {
    const validCurrent = listRecentReviews({ currentVersionOnly: true, validOnly: true });
    matchId = validCurrent[0]?.matchId || revs[revs.length - 1]?.matchId || decs[decs.length - 1]?.matchId || 'none';
  }
  const mDecs = decs.filter((d) => d.matchId === matchId);
  const mEvs = evs.filter((e) => e.matchId === matchId);
  const mRev = [...revs].reverse().find((r) => r.matchId === matchId) || null;
  const allTs = [...mDecs.map((x) => x.ts), ...mEvs.map((x) => x.ts)].filter(Number.isFinite);
  const startTs = allTs.length ? Math.min(...allTs) : Date.now();
  const endTs = allTs.length ? Math.max(...allTs) : startTs;

  const resolveRelSec = (rec) => {
    const explicit = toRelSec(rec.relativeSec);
    if (explicit !== null) return explicit;
    return Number(Math.max(0, (rec.ts - startTs) / 1000).toFixed(1));
  };

  const byModel = new Map();
  for (const d of mDecs) {
    const key = d.source === 'HUMAN' ? 'HUMAN' : (d.source === 'LOCAL_CONTROLLER' ? 'LOCAL_CONTROLLER' : (d.model || d.source));
    const st = byModel.get(key) || { model: key, source: d.source, calls: 0, adopted: 0, degraded: 0, staleSpeechDropped: 0, latencies: [], ttfts: [], speechCount: 0, silenceCount: 0, totalChars: 0 };
    st.calls++;
    if (d.status === 'ADOPTED') st.adopted++; else if (d.status === 'DEGRADED') st.degraded++;
    if (d.nonSpeechReason === 'STALE_SPEECH_TTL') st.staleSpeechDropped++;
    if (d.latencyMs > 0) st.latencies.push(d.latencyMs);
    if (d.ttftMs > 0) st.ttfts.push(d.ttftMs);
    if (d.say) { st.speechCount++; st.totalChars += d.say.length; } else st.silenceCount++;
    byModel.set(key, st);
  }
  const modelStats = [...byModel.values()].map((s) => ({
    model: s.model, source: s.source, calls: s.calls, adopted: s.adopted, degraded: s.degraded, staleSpeechDropped: s.staleSpeechDropped,
    ttftMs: { avg: s.ttfts.length ? Math.round(s.ttfts.reduce((a, b) => a + b, 0) / s.ttfts.length) : 0, p95: pct(s.ttfts, 0.95) },
    latencyMs: { avg: s.latencies.length ? Math.round(s.latencies.reduce((a, b) => a + b, 0) / s.latencies.length) : 0, p95: pct(s.latencies, 0.95) },
    speechCount: s.speechCount, silenceCount: s.silenceCount,
    avgChars: s.speechCount ? Number((s.totalChars / s.speechCount).toFixed(1)) : 0,
  }));

  const spoken = mDecs.filter((d) => d.say);
  const aliasMap = new Map();
  const answerKey = {};
  let aSeq = 0;
  const dialogueLog = spoken.map((d, i) => {
    if (!aliasMap.has(d.codename)) {
      aSeq++;
      const al = `Speaker_${String.fromCharCode(64 + aSeq)}`;
      aliasMap.set(d.codename, al);
      answerKey[al] = { codename: d.codename, mbti: d.mbti, persona: d.persona, source: d.source, model: d.model };
    }
    return {
      seq: i + 1, ts: d.ts, relativeSec: resolveRelSec(d),
      codename: d.codename, mbti: d.mbti, persona: d.persona, source: d.source, model: d.model,
      latencyMs: d.latencyMs, triggerDetail: d.triggerDetail || d.triggerEvent, act: d.act, say: d.say,
    };
  });
  const blindTranscript = dialogueLog.map((d) => ({ seq: d.seq, relativeSec: d.relativeSec, speaker: aliasMap.get(d.codename), context: d.triggerDetail, say: d.say }));

  const causalTimeline = [
    ...mEvs.map((e) => ({ ts: e.ts, relativeSec: resolveRelSec(e), kind: 'EVENT', eventType: e.eventType, actor: e.actor, target: e.target, detail: e.detail })),
    ...mDecs.map((d) => ({ ts: d.ts, relativeSec: resolveRelSec(d), kind: d.say ? 'SPEECH' : 'SILENT', actor: d.codename, model: d.model, latencyMs: d.latencyMs, status: d.status, act: d.act, say: d.say })),
  ].sort((a, b) => a.ts - b.ts);

  return {
    ok: true,
    exportedAt: new Date().toISOString(),
    meta: {
      matchId,
      platformVersion: mRev?.platformVersion || mDecs[0]?.platformVersion || CONFIG.VERSION,
      gameId: mRev?.gameId || mDecs[0]?.gameId || 'unknown',
      winner: mRev?.winner || (mRev?.raceOver ? mRev?.seats?.[0]?.codename : null) || null,
      durationSec: mRev?.durationSec || Number(((endTs - startTs) / 1000).toFixed(1)),
      gatewayP95LatencyMs: pct(latencySamples, 0.95),
      storage: getStorageInfo(),
      decisionCount: mDecs.length,
      dialogueCount: dialogueLog.length,
      eventCount: mEvs.length,
    },
    modelStats,
    seatAnalytics: mRev?.seats || [],
    dialogueLog,
    blindTest: { transcript: blindTranscript, answerKey },
    causalTimeline,
    matchSummary: mRev,
  };
}

export function buildAllReviewsExport(gameIdFilter = '', limit = 30, { currentVersionOnly = true, validOnly = true } = {}) {
  const recent = listRecentReviews({ currentVersionOnly, validOnly, gameId: gameIdFilter })
    .slice(0, Math.max(1, Math.min(60, Number(limit || 30))));
  const matches = recent.map((r) => buildMatchReviewExport(r.matchId));
  return {
    ok: true,
    exportedAt: new Date().toISOString(),
    platformVersion: CONFIG.VERSION,
    currentVersionOnly,
    validOnly,
    gameIdFilter: gameIdFilter || 'ALL',
    matchCount: matches.length,
    matches,
  };
}
