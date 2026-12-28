import { apiGet, apiPost } from './api.js';

let currentBundle = null;

export function initReplayView() {
  document.getElementById('replayMatchSel').addEventListener('change', (e) => {
    if (e.target.value) loadReplayDetail(e.target.value);
  });
  document.getElementById('copyReplayLinkBtn').addEventListener('click', () => {
    if (!currentBundle?.meta?.matchId) return;
    const url = `${window.location.origin}/replay/${currentBundle.meta.matchId}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    document.getElementById('copyReplayLinkBtn').textContent = '✅ 链接已复制';
    setTimeout(() => { document.getElementById('copyReplayLinkBtn').textContent = '🔗 复制分享战报链接'; }, 1800);
  });
  document.getElementById('downloadReplayJsonBtn').addEventListener('click', () => {
    if (!currentBundle) return;
    const blob = new Blob([JSON.stringify(currentBundle, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `arena-replay-${currentBundle.meta?.matchId || 'latest'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });
  document.getElementById('downloadAllReplaysBtn')?.addEventListener('click', async () => {
    const bundle = await apiGet('/api/reviews/export-all?limit=40');
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `arena-valid-replays-${bundle.platformVersion || 'cur'}-${bundle.matchCount || 0}matches.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });
}

export async function loadReplayListAndRender(preferredMatchId = '') {
  const sel = document.getElementById('replayMatchSel');
  const res = await apiGet('/api/reviews');
  const list = res.reviews || [];
  if (!list.length && !preferredMatchId) {
    sel.innerHTML = '<option value="">本版本暂无有效完赛对局</option>';
    document.getElementById('replayContentBox').innerHTML = '<div class="glass muted">暂无对局战报，完成一局赛车、格斗、AI杀或尸潮后这里会自动生成可视化战报与盲测台！</div>';
    return;
  }
  sel.innerHTML = list.map((r) => `<option value="${r.matchId}">${r.gameId} · ${r.matchId} (胜者:${r.winner})</option>`).join('');
  const target = preferredMatchId || list[0]?.matchId || '';
  if (target) {
    if (!list.some((x) => x.matchId === target)) {
      sel.innerHTML = `<option value="${target}">${target}</option>` + sel.innerHTML;
    }
    sel.value = target;
    await loadReplayDetail(target);
  }
}

export async function loadReplayDetail(matchId) {
  const bundle = await apiGet(`/api/reviews/export?matchId=${encodeURIComponent(matchId)}`);
  currentBundle = bundle;
  const box = document.getElementById('replayContentBox');
  if (!bundle?.ok) { box.innerHTML = '<div class="glass muted">加载战报失败</div>'; return; }

  const mStatsHtml = (bundle.modelStats || []).map((m) => {
    const pctW = Math.min(100, Math.round((m.latencyMs.avg / 4500) * 100));
    return `
      <div style="margin-bottom:9px;">
        <div style="display:flex;justify-content:space-between;font-size:12px;">
          <b>${m.model}</b>
          <span class="muted">均耗 ${m.latencyMs.avg}ms / 首字 ${m.ttftMs.avg}ms · ${m.calls}次 · 均长 ${m.avgChars}字</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, pctW)}%;"></div></div>
      </div>`;
  }).join('') || '<div class="muted">本局暂无模型调用统计</div>';

  const blindHtml = (bundle.blindTest?.transcript || []).slice(0, 12).map((line) => `
    <div style="padding:7px 9px;border-radius:10px;background:rgba(255,255,255,0.04);margin-bottom:6px;font-size:12px;">
      <div style="display:flex;justify-content:space-between;color:var(--muted);font-size:10.5px;">
        <span><b>${line.speaker}</b> · ${line.relativeSec}s (${line.context || ''})</span>
        <span>
          <button class="btn" style="padding:2px 6px;font-size:10px;" data-blind-guess="HUMAN" data-speaker="${line.speaker}">猜真人</button>
          <button class="btn" style="padding:2px 6px;font-size:10px;" data-blind-guess="LLM_MODEL" data-speaker="${line.speaker}">猜大模型</button>
        </span>
      </div>
      <div style="margin-top:3px;color:#fff;">「${line.say}」</div>
    </div>
  `).join('') || '<div class="muted">本局暂无对话记录</div>';

  const timelineHtml = (bundle.causalTimeline || []).slice(-18).map((ev) => `
    <div style="font-size:11.5px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06);">
      <span class="muted">${ev.relativeSec}s</span> · <b style="color:${ev.kind === 'EVENT' ? '#fbbf24' : '#7dd3fc'};">${ev.actor}</b>
      ${ev.kind === 'EVENT' ? `${ev.eventType} ${ev.detail}` : `「${ev.say || '(沉默)'}」`}
    </div>
  `).join('') || '<div class="muted">暂无事件</div>';

  box.innerHTML = `
    <div class="glass">
      <h3 style="font-size:14px;margin-bottom:10px;">🎭 盲测对话流（先盲猜，再点击下方揭晓）</h3>
      <div id="blindVoteFeedback" class="muted" style="margin-bottom:8px;"></div>
      ${blindHtml}
      <button class="btn gold" id="revealBlindKeyBtn" style="margin-top:6px;">🔓 揭晓 Speaker 真实身份与模型</button>
      <div id="blindAnswerBox" style="display:none;margin-top:8px;font-size:11.5px;color:#6ee7b7;"></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:14px;">
      <div class="glass">
        <h3 style="font-size:14px;margin-bottom:8px;">⚡ 分模型延迟与语言表现 (${bundle.meta.gameId} · ${bundle.meta.durationSec}s)</h3>
        ${mStatsHtml}
      </div>
      <div class="glass">
        <h3 style="font-size:14px;margin-bottom:8px;">📜 关键因果时间轴</h3>
        <div style="max-height:280px;overflow-y:auto;">${timelineHtml}</div>
      </div>
    </div>
  `;

  box.querySelectorAll('[data-blind-guess]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sp = btn.getAttribute('data-speaker');
      const guessed = btn.getAttribute('data-blind-guess');
      const actual = bundle.blindTest?.answerKey?.[sp]?.source || 'LLM_MODEL';
      await apiPost('/api/blind-eval', { matchId, speakerAlias: sp, actualSource: actual, guessedSource: guessed, humanScore: guessed === 'HUMAN' ? 5 : 4 });
      document.getElementById('blindVoteFeedback').textContent = `✅ 已记录你对 ${sp} 的盲测判断 (${guessed === 'HUMAN' ? '真人' : '大模型'})`;
    });
  });

  document.getElementById('revealBlindKeyBtn')?.addEventListener('click', () => {
    const ans = document.getElementById('blindAnswerBox');
    const key = bundle.blindTest?.answerKey || {};
    ans.style.display = 'block';
    ans.innerHTML = Object.entries(key).map(([sp, v]) => `<div><b>${sp}</b> → ${v.codename} (${v.mbti} · ${v.persona}) · 驱动: <b>${v.model}</b></div>`).join('');
  });
}
