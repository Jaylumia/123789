import { portalState, apiGet, apiPost, apiDelete, getAllAvailablePresets } from './api.js';
import { initPlayShell, mountGameSandbox, renderPlaySeats } from './play-shell.js';
import { initReplayView, loadReplayListAndRender } from './replay-view.js';
import { initCreatorStudio } from './creator-studio.js';

let currentCategory = 'ALL';
let authMode = 'login';

function switchView(viewName) {
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-view') === viewName));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `view-${viewName}`));
  if (viewName === 'hall') { loadGames(); loadLiveRooms(); }
  if (viewName === 'plaza') loadCharacters();
  if (viewName === 'replay') loadReplayListAndRender();
}

async function refreshMe() {
  const res = await apiGet('/api/auth/me');
  portalState.user = res.authenticated ? res.user : null;
  portalState.sandboxOrigin = res.sandboxOrigin || '';
  const pill = document.getElementById('userStatusPill');
  const authBtn = document.getElementById('openAuthBtn');
  if (portalState.user) {
    pill.textContent = `👤 ${portalState.user.username} · 额度 ${portalState.user.credits}`;
    authBtn.textContent = '⚙ 账号';
    document.getElementById('authLogoutBtn').style.display = 'inline-block';
  } else {
    pill.textContent = '游客模式 · 支持单次会话BYOK';
    authBtn.textContent = '👤 登录 / 注册';
    document.getElementById('authLogoutBtn').style.display = 'none';
  }
  renderVaultModal();
}

async function importSingleOfficialFile(gameId, file) {
  if (!file) return false;
  const htmlContent = await file.text();
  const res = await apiPost('/api/games/import-official', { gameId, htmlContent });
  if (!res.ok) { alert(`导入失败: ${res.error || '未知错误'}`); return false; }
  return true;
}

async function loadGames() {
  const res = await apiGet(`/api/games?category=${encodeURIComponent(currentCategory)}`);
  portalState.games = res.games || [];
  const allRes = currentCategory === 'ALL' ? res : await apiGet('/api/games?category=ALL');
  const pendingGames = (allRes.games || []).filter((g) => g.isOfficial && !g.ready);
  const banner = document.getElementById('legacyImportBanner');
  if (banner) {
    if (pendingGames.length > 0) {
      banner.style.display = 'flex';
      document.getElementById('legacyImportText').innerHTML = `📦 还有 <b>${pendingGames.length}</b> 款原有游戏待导入本地 HTML 本体（${pendingGames.map((x) => x.sourceFilename || x.gameId).join('、')}）— 可点右侧按钮直接多选导入，或运行 <code>node scripts/import-legacy-games.mjs</code>`;
    } else {
      banner.style.display = 'none';
    }
  }
  const grid = document.getElementById('gamesGrid');
  grid.innerHTML = portalState.games.map((g) => `
    <div class="game-tile" style="${g.ready === false ? 'border-color:rgba(251,191,36,0.35);' : ''}">
      <div class="game-tile-head">
        <div class="game-ico">${g.coverEmoji || '🎮'}</div>
        <div>
          <div style="font-size:15px;font-weight:800;">
            ${g.displayName}
            ${g.ready === false ? '<span class="badge gold" style="margin-left:4px;">待导入本体</span>' : '<span class="badge ok" style="margin-left:4px;">已就绪</span>'}
          </div>
          <div class="muted" style="font-size:11px;margin-top:2px;">v${g.version} · ${g.minSlots}~${g.maxSlots}人 · 在线房 ${g.onlineRooms || 0} · 游玩 ${g.playCount || 0}</div>
        </div>
      </div>
      <div class="muted" style="line-height:1.45;flex:1;">${g.description}</div>
      <div class="tag-row">${(g.tags || []).map((t) => `<span class="badge">${t}</span>`).join('')}</div>
      ${g.ready === false ? `
        <div style="display:flex;gap:8px;margin-top:4px;align-items:center;">
          <button class="btn gold" style="flex:1;" data-import-game="${g.gameId}">📥 选择本地 ${g.sourceFilename || 'HTML'} 导入并启用</button>
        </div>
      ` : `
        <div style="display:flex;gap:8px;margin-top:4px;">
          <button class="btn primary" style="flex:1;" data-quick-play="${g.gameId}">⚡ 快速开黑 (配满AI)</button>
          <button class="btn gold" data-create-room="${g.gameId}">🔗 建房拉人</button>
          ${g.isOfficial ? '' : `<button class="btn danger" data-del-ugc="${g.gameId}" title="删除此社区UGC游戏">🗑</button>`}
        </div>
      `}
    </div>
  `).join('');

  grid.querySelectorAll('[data-quick-play]').forEach((b) => b.addEventListener('click', () => startRoomForGame(b.getAttribute('data-quick-play'), false)));
  grid.querySelectorAll('[data-create-room]').forEach((b) => b.addEventListener('click', () => startRoomForGame(b.getAttribute('data-create-room'), true)));
  grid.querySelectorAll('[data-del-ugc]').forEach((b) => b.addEventListener('click', async () => {
    const gid = b.getAttribute('data-del-ugc');
    if (!confirm(`确定要从平台删除社区游戏 ${gid} 吗？`)) return;
    await apiDelete(`/api/ugc/games/${encodeURIComponent(gid)}`);
    loadGames();
  }));
  grid.querySelectorAll('[data-import-game]').forEach((b) => b.addEventListener('click', () => {
    const gid = b.getAttribute('data-import-game');
    const picker = document.createElement('input');
    picker.type = 'file'; picker.accept = '.html';
    picker.onchange = async () => { if (picker.files?.[0] && await importSingleOfficialFile(gid, picker.files[0])) await loadGames(); };
    picker.click();
  }));
}

async function loadLiveRooms() {
  const res = await apiGet('/api/rooms');
  const list = res.rooms || [];
  const el = document.getElementById('liveRoomsList');
  el.innerHTML = list.length ? list.map((r) => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.04);margin-bottom:6px;">
      <span><b>${r.gameName}</b> · 房主 ${r.ownerName} · 邀请码 <b style="color:#fbbf24;">${r.inviteCode}</b> · 真人 ${r.humanCount}/${r.maxSlots}</span>
      <div style="display:flex;gap:6px;">
        <button class="btn primary" data-join-code="${r.inviteCode}">🎮 入座</button>
        <button class="btn" data-spec-code="${r.inviteCode}">👁 观战</button>
      </div>
    </div>
  `).join('') : '<div class="muted">暂无在线房间，点上方任意游戏「🔗 建房拉人」即可生成邀请链接！</div>';

  el.querySelectorAll('[data-join-code]').forEach((b) => b.addEventListener('click', () => joinByCode(b.getAttribute('data-join-code'), false)));
  el.querySelectorAll('[data-spec-code]').forEach((b) => b.addEventListener('click', () => joinByCode(b.getAttribute('data-spec-code'), true)));
}

async function startRoomForGame(gameId, copyInvite) {
  const game = portalState.games.find((g) => g.gameId === gameId) || (await apiGet('/api/games')).games.find((g) => g.gameId === gameId);
  if (!game) return;
  const res = await apiPost('/api/rooms/create', { gameId: game.gameId, matchMode: (game.gameId === 'drift-kart-3d' || game.gameId === 'legion-td-3d' || game.gameId === 'fighter-2d') ? 'team' : 'ffa' });
  if (!res.ok) return;
  switchView('play');
  mountGameSandbox(game, res.room);
  if (copyInvite) {
    navigator.clipboard?.writeText(`${window.location.origin}/r/${res.room.inviteCode}`).catch(() => {});
  }
}

async function joinByCode(code, asSpectator = false) {
  if (!code) return;
  const res = await apiPost('/api/rooms/join', { inviteCode: code, asSpectator });
  if (!res.ok) { alert(res.error || '加入房间失败'); return; }
  const gamesRes = await apiGet('/api/games');
  const game = (gamesRes.games || []).find((g) => g.gameId === res.room.gameId);
  if (!game) return;
  switchView('play');
  mountGameSandbox(game, res.room);
}

async function loadCharacters() {
  const res = await apiGet('/api/characters');
  portalState.characters = res.characters || [];
  document.getElementById('plazaGrid').innerHTML = portalState.characters.map((c) => `
    <div class="glass" style="border-left:4px solid ${c.colorHex};padding:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span><b style="color:${c.colorHex};font-size:14px;">${c.codename}</b> <span class="badge">${c.mbti}</span></span>
        <span class="badge gold">Elo ${c.eloRating || 1200}</span>
      </div>
      <div class="muted" style="font-size:11px;margin:6px 0;">POW ${c.genes.POW} · AGI ${c.genes.AGI} · VIT ${c.genes.VIT} · INT ${c.genes.INT} · TEC ${c.genes.TEC} · LCK ${c.genes.LCK}</div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:5px;font-size:10px;">
        <span class="badge">⚔好斗 ${c.axes?.aggression ?? 0}</span>
        <span class="badge">🤝团队 ${c.axes?.teamwork ?? 0}</span>
        <span class="badge">🧊冷静 ${c.axes?.composure ?? 0}</span>
        <span class="badge">🎙话痨 ${c.axes?.talkativeness ?? 0}</span>
      </div>
      <div style="font-size:11.5px;color:#e2e8f0;">${c.speechStyle}</div>
      <div style="font-size:11px;color:#fde68a;margin-top:3px;">${c.quirk}</div>
      <div style="display:flex;gap:6px;margin-top:10px;">
        <button class="btn" data-like-char="${c.id}">👍 ${c.likesCount || 0}</button>
        <button class="btn primary" data-clone-char="${c.id}">📋 克隆 (${c.clonesCount || 0})</button>
        ${c.ownerUserId === 'official' ? '' : `<button class="btn danger" style="margin-left:auto;" data-del-char="${c.id}" title="删除此自建/克隆角色">🗑</button>`}
      </div>
    </div>
  `).join('');

  document.querySelectorAll('[data-like-char]').forEach((b) => b.addEventListener('click', async () => {
    await apiPost(`/api/characters/${b.getAttribute('data-like-char')}/like`);
    loadCharacters();
  }));
  document.querySelectorAll('[data-clone-char]').forEach((b) => b.addEventListener('click', async () => {
    await apiPost(`/api/characters/${b.getAttribute('data-clone-char')}/clone`);
    loadCharacters();
  }));
  document.querySelectorAll('[data-del-char]').forEach((b) => b.addEventListener('click', async () => {
    await apiDelete(`/api/characters/${b.getAttribute('data-del-char')}`);
    loadCharacters();
  }));
}

function renderVaultModal() {
  const presets = getAllAvailablePresets();
  const fSel = document.getElementById('vaultFastSel');
  const sSel = document.getElementById('vaultSlowSel');
  const curF = portalState.user?.dualDefaults?.fastPresetId || portalState.sessionDefaults.fastId;
  const curS = portalState.user?.dualDefaults?.slowPresetId || portalState.sessionDefaults.slowId;
  const opts = '<option value="">（未设 · 走平台额度或本地回退）</option>' + presets.map((p) => `<option value="${p.id}">${p.storage === 'session' ? '⚡[会话]' : '☁[云端]'} ${p.presetName} (${p.model})</option>`).join('');
  fSel.innerHTML = opts; sSel.innerHTML = opts;
  fSel.value = curF || ''; sSel.value = curS || '';

  document.getElementById('vaultPresetList').innerHTML = presets.length ? presets.map((p) => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 9px;border-radius:9px;background:rgba(255,255,255,0.04);font-size:11.5px;">
      <span><b>${p.presetName}</b> (${p.model}) <span class="badge ${p.storage === 'session' ? 'gold' : 'ok'}">${p.storage === 'session' ? '仅会话内存' : 'KMS加密云端'}</span></span>
      <button class="btn danger" style="padding:2px 7px;font-size:10px;" data-del-preset="${p.id}" data-storage="${p.storage}">删</button>
    </div>
  `).join('') : '<div class="muted">暂无模型预设，可添加 DeepSeek Flash（快脑）和 GPT（慢脑）。</div>';

  document.querySelectorAll('[data-del-preset]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.getAttribute('data-del-preset');
    if (b.getAttribute('data-storage') === 'session') {
      portalState.sessionByokPresets = portalState.sessionByokPresets.filter((x) => x.id !== id);
    } else {
      await apiDelete(`/api/vault/models?id=${encodeURIComponent(id)}`);
      await refreshMe();
    }
    renderVaultModal(); renderPlaySeats();
  }));
}

// Wire navigation & modals
document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => switchView(b.getAttribute('data-view'))));
document.getElementById('brandHomeBtn').addEventListener('click', () => switchView('hall'));
document.querySelectorAll('#categoryFilterBar [data-cat]').forEach((b) => b.addEventListener('click', () => {
  currentCategory = b.getAttribute('data-cat');
  document.querySelectorAll('#categoryFilterBar [data-cat]').forEach((x) => x.classList.toggle('active', x === b));
  loadGames();
}));
document.getElementById('refreshRoomsBtn').addEventListener('click', loadLiveRooms);
document.getElementById('batchLegacyImportBtn')?.addEventListener('click', () => { document.getElementById('batchLegacyFileInput')?.click(); });
document.getElementById('batchLegacyFileInput')?.addEventListener('change', async (e) => {
  const files = [...(e.target.files || [])];
  if (!files.length) return;
  const allRes = await apiGet('/api/games?category=ALL');
  const officials = (allRes.games || []).filter((g) => g.isOfficial && g.sourceFilename);
  let okCount = 0;
  for (const f of files) {
    const match = officials.find((g) => g.sourceFilename.toLowerCase() === f.name.toLowerCase());
    if (match && await importSingleOfficialFile(match.gameId, f)) okCount++;
  }
  e.target.value = '';
  if (okCount > 0) await loadGames();
  else alert('未匹配到官方文件名（ai-werewolf-arena.html / wuxia-sky-platform-3d-v3-grand.html / legion-td-3d.html / zombie-shelter-3d.html）');
});
document.getElementById('refreshPlazaBtn').addEventListener('click', loadCharacters);
document.getElementById('joinCodeBtn').addEventListener('click', () => joinByCode(document.getElementById('joinCodeInput').value.trim(), false));

// Auth modal handlers
document.getElementById('openAuthBtn').addEventListener('click', () => document.getElementById('authModal').classList.add('show'));
document.getElementById('closeAuthBtn').addEventListener('click', () => document.getElementById('authModal').classList.remove('show'));
document.getElementById('authTabLogin').addEventListener('click', () => { authMode = 'login'; document.getElementById('authTabLogin').classList.add('active'); document.getElementById('authTabReg').classList.remove('active'); document.getElementById('authUserRow').style.display = 'none'; });
document.getElementById('authTabReg').addEventListener('click', () => { authMode = 'register'; document.getElementById('authTabReg').classList.add('active'); document.getElementById('authTabLogin').classList.remove('active'); document.getElementById('authUserRow').style.display = 'block'; });
document.getElementById('authSubmitBtn').addEventListener('click', async () => {
  const msg = document.getElementById('authMsg');
  const url = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
  const res = await apiPost(url, { email: document.getElementById('authEmail').value, username: document.getElementById('authUsername').value, password: document.getElementById('authPass').value });
  if (!res.ok) { msg.style.color = '#ff4560'; msg.textContent = res.error || '操作失败'; return; }
  msg.style.color = '#34d399'; msg.textContent = '✅ 成功！';
  await refreshMe();
  document.getElementById('authModal').classList.remove('show');
});
document.getElementById('authLogoutBtn').addEventListener('click', async () => {
  await apiPost('/api/auth/logout');
  await refreshMe();
  document.getElementById('authModal').classList.remove('show');
});

// Vault modal handlers
document.getElementById('openVaultBtn').addEventListener('click', () => { renderVaultModal(); document.getElementById('vaultModal').classList.add('show'); });
document.getElementById('closeVaultBtn').addEventListener('click', () => { document.getElementById('vaultModal').classList.remove('show'); renderPlaySeats(); });
document.getElementById('vTestBtn').addEventListener('click', async () => {
  const st = document.getElementById('vTestMsg'); st.textContent = '测试中...';
  const r = await apiPost('/api/vault/test-model', { baseUrl: document.getElementById('vUrl').value, apiKey: document.getElementById('vKey').value, model: document.getElementById('vModel').value });
  st.style.color = r.ok ? '#34d399' : '#ff4560';
  st.textContent = r.ok ? `✅ 连通成功 (${r.latencyMs}ms)` : `❌ ${r.error}`;
});
document.getElementById('vSessionSaveBtn').addEventListener('click', () => {
  const id = `sess_${Date.now().toString(36)}`;
  const tier = document.getElementById('vTier').value;
  const rec = { id, presetName: document.getElementById('vName').value.trim() || document.getElementById('vModel').value.trim(), baseUrl: document.getElementById('vUrl').value.trim(), apiKey: document.getElementById('vKey').value.trim(), model: document.getElementById('vModel').value.trim(), tier };
  if (!rec.baseUrl || !rec.model) return;
  portalState.sessionByokPresets.push(rec);
  if (tier === 'fast') portalState.sessionDefaults.fastId = id; else portalState.sessionDefaults.slowId = id;
  document.getElementById('vTestMsg').textContent = '✅ 已在当前会话内存启用（绝不写入服务器硬盘）';
  renderVaultModal(); renderPlaySeats();
});
document.getElementById('vCloudSaveBtn').addEventListener('click', async () => {
  const st = document.getElementById('vTestMsg');
  const r = await apiPost('/api/vault/models', { presetName: document.getElementById('vName').value, baseUrl: document.getElementById('vUrl').value, apiKey: document.getElementById('vKey').value, model: document.getElementById('vModel').value, tier: document.getElementById('vTier').value });
  st.style.color = r.ok ? '#34d399' : '#ff4560';
  st.textContent = r.ok ? '✅ 已通过 KMS 加密保存到云端账号！' : `❌ ${r.error}`;
  if (r.ok) { await refreshMe(); renderPlaySeats(); }
});
const syncDefaultsChange = async () => {
  const f = document.getElementById('vaultFastSel').value;
  const s = document.getElementById('vaultSlowSel').value;
  portalState.sessionDefaults = { fastId: f, slowId: s };
  if (portalState.user) { await apiPost('/api/vault/defaults', { fastPresetId: f, slowPresetId: s }); await refreshMe(); }
  renderPlaySeats();
};
document.getElementById('vaultFastSel').addEventListener('change', syncDefaultsChange);
document.getElementById('vaultSlowSel').addEventListener('change', syncDefaultsChange);

// New Character Forge — Powered by shared window.ArenaPersonality (MBTI locks legal 4-axis bounds!)
const P = window.ArenaPersonality;
const FORGE_NAMES = ['林彻','沈念','江野','许燃','唐霜','周牧','叶知秋','顾凛','程风','温梨','秦墨','宋野','陆昭','谢尘','苏砚','裴青','白夜','夏至'];
const FORGE_COLORS = ['#38bdf8','#ff4560','#34d399','#fbbf24','#a78bfa','#f472b6','#fb923c','#2dd4bf'];
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const bellRand = (center, spread, min, max) => {
  const u = (Math.random() + Math.random() + Math.random()) / 3;
  return Math.max(min, Math.min(max, Math.round(center + (u - 0.5) * 2 * spread)));
};
let draftGenes = { POW: 65, AGI: 65, VIT: 65, INT: 65, TEC: 65, LCK: 65 };

function rollGenes() {
  draftGenes = {
    POW: bellRand(62, 34, 20, 95), AGI: bellRand(64, 34, 20, 95), VIT: bellRand(60, 34, 20, 95),
    INT: bellRand(64, 34, 20, 95), TEC: bellRand(64, 34, 20, 95), LCK: bellRand(60, 38, 20, 95),
  };
  renderDraftGenes();
}
function renderDraftGenes() {
  const el = document.getElementById('ncGenesSummary');
  if (!el) return;
  el.innerHTML = Object.entries(draftGenes).map(([k, v]) => `<span class="badge ${v >= 78 ? 'gold' : ''}">${k} ${v}</span>`).join('');
}
function readAxesSliders() {
  return {
    aggression: Number(document.getElementById('ncAxAgg').value),
    teamwork: Number(document.getElementById('ncAxTeam').value),
    composure: Number(document.getElementById('ncAxComp').value),
    talkativeness: Number(document.getElementById('ncAxTalk').value),
  };
}
function updateCompactAxesSummary() {
  const ax = readAxesSliders();
  const el = document.getElementById('ncAxesCompactSummary');
  if (el) el.textContent = `⚔${ax.aggression} · 🤝${ax.teamwork} · 🧊${ax.composure} · 🎙${ax.talkativeness} ▾`;
}
function applyMbtiBoundsAndSetAxes(mbti, rawAxes = null) {
  const normMbti = P.normalizeMbti(mbti);
  const spec = P.getMbtiSpec(normMbti);
  const clamped = P.clampAxesToMbti(normMbti, rawAxes || readAxesSliders());
  const map = [
    ['aggression', 'ncAxAgg', 'ncAxAggVal', 'ncAxAggRng'],
    ['teamwork', 'ncAxTeam', 'ncAxTeamVal', 'ncAxTeamRng'],
    ['composure', 'ncAxComp', 'ncAxCompVal', 'ncAxCompRng'],
    ['talkativeness', 'ncAxTalk', 'ncAxTalkVal', 'ncAxTalkRng'],
  ];
  for (const [key, sid, vid, rid] of map) {
    const [mn, mx] = spec.bounds[key];
    const slider = document.getElementById(sid);
    slider.min = mn; slider.max = mx; slider.value = clamped[key];
    document.getElementById(vid).textContent = clamped[key];
    const rEl = document.getElementById(rid);
    if (rEl) rEl.textContent = `(${mn}~${mx})`;
  }
  updateCompactAxesSummary();
  return clamped;
}
function buildQuirkFromDraft(axes, genes, mbti) {
  const pool = [];
  if (axes.composure <= -20) pool.push('连挨两次阴招必红温反打', '被超车后极易上头贴身追击');
  else if (axes.composure >= 30) pool.push('大心脏选手，越到残血/终圈越冷静', '挨炸也面不改色，专心憋大招反超');
  if (axes.aggression >= 30) pool.push('见不得别人跑第一，有道具必砸领跑', '天生好战，能硬刚绝不绕路');
  else if (axes.aggression <= -25) pool.push('佛系避战流，专门绕开混战偷偷发育');
  if (axes.teamwork >= 30) pool.push('极其护短，组队宁可掉名次也要帮队友挡道');
  else if (axes.teamwork <= -25) pool.push('纯粹独狼，道具和大招只留给自己');
  if (axes.talkativeness >= 35) pool.push('公屏重度依赖，爱立Flag然后翻车');
  else if (axes.talkativeness <= -30) pool.push('全程少言专心微操，开口就是绝杀时刻');
  if (genes.LCK >= 78) pool.push('极度贪道具箱与补给');
  return pickOne(pool.length ? pool : [P.getMbtiSpec(mbti).archetype]);
}
function randomizeWholeCharForm() {
  const mbti = pickOne(P.ALL_MBTIS);
  const spec = P.getMbtiSpec(mbti);
  rollGenes();
  const ax = P.rollAxesForMbti(mbti);
  document.getElementById('ncName').value = pickOne(FORGE_NAMES);
  document.getElementById('ncMbti').value = mbti;
  document.getElementById('ncColor').value = pickOne(FORGE_COLORS);
  document.getElementById('ncStyle').value = pickOne(spec.styles);
  document.getElementById('ncQuirk').value = buildQuirkFromDraft(ax, draftGenes, mbti);
  applyMbtiBoundsAndSetAxes(mbti, ax);
  document.getElementById('ncForgeStatus').textContent = `🎲 已随机生成 ${spec.label}（4 轴已自动锁定在合法区间内，零冲突）`;
  document.getElementById('ncForgeStatus').style.color = '#7dd3fc';
}

[['ncAxAgg', 'ncAxAggVal'], ['ncAxTeam', 'ncAxTeamVal'], ['ncAxComp', 'ncAxCompVal'], ['ncAxTalk', 'ncAxTalkVal']].forEach(([sid, vid]) => {
  document.getElementById(sid)?.addEventListener('input', (e) => {
    document.getElementById(vid).textContent = e.target.value;
    updateCompactAxesSummary();
  });
});
// Switching MBTI immediately clamps 4-axis sliders to the new MBTI's legal bounds!
document.getElementById('ncMbti')?.addEventListener('change', (e) => {
  const mbti = P.normalizeMbti(e.target.value);
  const spec = P.getMbtiSpec(mbti);
  const clamped = applyMbtiBoundsAndSetAxes(mbti, readAxesSliders());
  document.getElementById('ncStyle').placeholder = spec.styles[0];
  document.getElementById('ncForgeStatus').textContent = `🧭 已切换为 ${spec.label}，4 轴范围已自动对齐（${P.describeAxes(clamped)}）`;
  document.getElementById('ncForgeStatus').style.color = '#a78bfa';
});
document.getElementById('ncRandomBtn')?.addEventListener('click', randomizeWholeCharForm);
document.getElementById('ncRerollGenesBtn')?.addEventListener('click', rollGenes);
document.getElementById('ncSyncAxesByMbtiBtn')?.addEventListener('click', () => {
  const mbti = document.getElementById('ncMbti').value;
  const ax = P.rollAxesForMbti(mbti);
  applyMbtiBoundsAndSetAxes(mbti, ax);
  document.getElementById('ncStyle').value = pickOne(P.getMbtiSpec(mbti).styles);
  document.getElementById('ncQuirk').value = buildQuirkFromDraft(ax, draftGenes, mbti);
});
document.getElementById('ncForgePromptBtn')?.addEventListener('click', async () => {
  const prompt = document.getElementById('ncPromptInput').value.trim();
  const st = document.getElementById('ncForgeStatus');
  if (!prompt) { st.style.color = '#ff4560'; st.textContent = '请先输入角色描述提示词'; return; }
  st.style.color = '#fbbf24'; st.textContent = '✨ 正在按提示词解析/生成角色...';
  try {
    const res = await apiPost('/api/ai/llm-proxy', {
      brainTier: 'fast',
      max_tokens: 240,
      messages: [
        { role: 'system', content: '你是AI游戏角色设计师。根据描述生成合法JSON（mbti必须是16型之一，genes各项20..95，axes各项-95..95且需符合该MBTI性格）：{"codename":"2~4字中文名","mbti":"ENTP","genes":{"POW":65,"AGI":65,"VIT":65,"INT":65,"TEC":65,"LCK":65},"axes":{"aggression":0,"teamwork":0,"composure":0,"talkativeness":0},"speechStyle":"<=20字","quirk":"<=24字"}' },
        { role: 'user', content: prompt },
      ],
    });
    const jm = res?.ok && String(res.content || '').match(/\{[\s\S]*\}/);
    if (jm) {
      const p = JSON.parse(jm[0]);
      const mbti = P.normalizeMbti(p.mbti);
      if (p.genes) { draftGenes = { POW: Number(p.genes.POW) || 65, AGI: Number(p.genes.AGI) || 65, VIT: Number(p.genes.VIT) || 65, INT: Number(p.genes.INT) || 65, TEC: Number(p.genes.TEC) || 65, LCK: Number(p.genes.LCK) || 65 }; renderDraftGenes(); }
      document.getElementById('ncName').value = String(p.codename || pickOne(FORGE_NAMES)).slice(0, 12);
      document.getElementById('ncMbti').value = mbti;
      document.getElementById('ncStyle').value = String(p.speechStyle || pickOne(P.getMbtiSpec(mbti).styles)).slice(0, 36);
      document.getElementById('ncQuirk').value = String(p.quirk || prompt.slice(0, 28)).slice(0, 44);
      applyMbtiBoundsAndSetAxes(mbti, p.axes || P.rollAxesForMbti(mbti));
      st.style.color = '#34d399'; st.textContent = `✅ 大模型已生成 ${mbti} 角色并完成 4 轴一致性校准 (${res.latencyMs || 0}ms)！`;
      return;
    }
  } catch {}
  // Local semantic forge fallback (always strictly aligned with MBTI bounds!)
  rollGenes();
  let mbti = pickOne(P.ALL_MBTIS);
  const rawAx = {};
  if (/红温|暴躁|莽|硬刚|路怒/.test(prompt)) { mbti = 'ESTP'; rawAx.aggression = 78; rawAx.composure = -62; }
  else if (/冷静|老六|算计|大心脏/.test(prompt)) { mbti = 'INTJ'; rawAx.composure = 76; draftGenes.INT = 86; draftGenes.TEC = 84; }
  else if (/沉默|高冷|少言|闭麦/.test(prompt)) { mbti = 'ISTP'; rawAx.talkativeness = -72; }
  else if (/护短|队友|保护|配合/.test(prompt)) { mbti = /话痨|热情|气氛/.test(prompt) ? 'ENFJ' : 'ISFJ'; rawAx.teamwork = 80; }
  else if (/话痨|搞笑|毒舌|整活|接梗/.test(prompt)) { mbti = 'ENTP'; rawAx.talkativeness = 82; }
  if (/独狼|单走|自私/.test(prompt)) rawAx.teamwork = -65;
  if (/重装|肉|坦克/.test(prompt)) { draftGenes.VIT = 88; draftGenes.POW = 84; }
  if (/极速|漂移|刺客|灵巧/.test(prompt)) { draftGenes.AGI = 88; draftGenes.TEC = 84; }
  const spec = P.getMbtiSpec(mbti);
  document.getElementById('ncName').value = pickOne(FORGE_NAMES);
  document.getElementById('ncMbti').value = mbti;
  document.getElementById('ncColor').value = pickOne(FORGE_COLORS);
  document.getElementById('ncStyle').value = pickOne(spec.styles);
  document.getElementById('ncQuirk').value = prompt.slice(0, 36);
  applyMbtiBoundsAndSetAxes(mbti, { ...P.rollAxesForMbti(mbti), ...rawAx });
  renderDraftGenes();
  st.style.color = '#34d399'; st.textContent = `✅ 本地语义引擎已匹配 ${spec.label} 与无冲突 4 轴性格！`;
});

document.getElementById('openNewCharBtn').addEventListener('click', () => {
  randomizeWholeCharForm();
  document.getElementById('newCharModal').classList.add('show');
});
document.getElementById('closeNewCharBtn').addEventListener('click', () => document.getElementById('newCharModal').classList.remove('show'));
document.getElementById('saveNewCharBtn').addEventListener('click', async () => {
  const mbti = P.normalizeMbti(document.getElementById('ncMbti').value);
  await apiPost('/api/characters/create', {
    codename: document.getElementById('ncName').value,
    mbti,
    colorHex: document.getElementById('ncColor').value,
    genes: draftGenes,
    axes: P.clampAxesToMbti(mbti, readAxesSliders()),
    speechStyle: document.getElementById('ncStyle').value,
    quirk: document.getElementById('ncQuirk').value,
  });
  document.getElementById('newCharModal').classList.remove('show');
  loadCharacters();
});

// Boot modules & deep links (/r/:code and /replay/:matchId)
initPlayShell({ onOpenReplay: (mid) => { switchView('replay'); loadReplayListAndRender(mid); } });
initReplayView();
initCreatorStudio({ onPublished: () => loadGames() });

(async function boot() {
  await refreshMe();
  await loadGames();
  await loadLiveRooms();
  loadCharacters().catch(() => {});
  const pathStr = window.location.pathname;
  if (pathStr.startsWith('/r/')) {
    joinByCode(pathStr.slice(3).replace(/\/+$/, ''), false);
  } else if (pathStr.startsWith('/replay/')) {
    const mid = pathStr.slice('/replay/'.length).replace(/\/+$/, '');
    switchView('replay');
    loadReplayListAndRender(mid);
  }
})();
