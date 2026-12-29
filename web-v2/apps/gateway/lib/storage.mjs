/**
 * Unified Storage Layer:
 *  - Normalized SQLite WAL tables (zero external deps, instant dev/small-prod)
 *  - Production PostgreSQL + Redis config hooks exposed cleanly via storageInfo
 *    (schema provided in infra/schema.sql; set DATABASE_URL & REDIS_URL in docker-compose.yml)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CONFIG, DATA_DIR, UGC_DIR } from './config.mjs';
import { normalizeMbti, clampAxesToMbti } from './personality.mjs';

const SQLITE_PATH = path.join(DATA_DIR, 'arena-web.sqlite');
const JSON_FALLBACK_PATH = path.join(DATA_DIR, 'arena-web-db.json');

let driver = 'json-atomic';
let sqlite = null;

try {
  const req = createRequire(import.meta.url);
  const mod = req('node:sqlite');
  if (mod && typeof mod.DatabaseSync === 'function') {
    sqlite = new mod.DatabaseSync(SQLITE_PATH);
    sqlite.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS kv_tables (
        table_name TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    driver = CONFIG.DATABASE_URL ? 'sqlite-wal(pg-ready)' : 'node:sqlite-wal';
  }
} catch {
  sqlite = null;
}

export const DEFAULT_CHARACTERS = [
  { id: 'c_xinggui', ownerUserId: 'official', codename: '星轨', mbti: 'INTP', genes: { POW: 58, AGI: 74, VIT: 64, INT: 86, TEC: 78, LCK: 60 }, axes: { aggression: -10, teamwork: 15, composure: 48, talkativeness: -12 }, speechStyle: '冷静理性、爱一针见血吐槽走线', quirk: '逆风局喜欢算计反打', colorHex: '#38bdf8', isPublic: true, clonesCount: 12, likesCount: 28, eloRating: 1240 },
  { id: 'c_linlan',  ownerUserId: 'official', codename: '林岚', mbti: 'ISFJ', genes: { POW: 55, AGI: 70, VIT: 72, INT: 70, TEC: 75, LCK: 58 }, axes: { aggression: -28, teamwork: 68, composure: 42, talkativeness: -8 }, speechStyle: '温和护短、组队优先保队友', quirk: '被连续针对两次也会反击', colorHex: '#34d399', isPublic: true, clonesCount: 9, likesCount: 24, eloRating: 1215 },
  { id: 'c_ahuo',    ownerUserId: 'official', codename: '阿火', mbti: 'ESTP', genes: { POW: 86, AGI: 76, VIT: 88, INT: 48, TEC: 64, LCK: 72 }, axes: { aggression: 66, teamwork: 5, composure: -52, talkativeness: 55 }, speechStyle: '火爆直爽、挨打必指名道姓开喷', quirk: '爱贴身硬刚和抢宝箱', colorHex: '#ff4560', isPublic: true, clonesCount: 19, likesCount: 41, eloRating: 1260 },
  { id: 'c_subai',   ownerUserId: 'official', codename: '苏白', mbti: 'ENTP', genes: { POW: 62, AGI: 78, VIT: 60, INT: 80, TEC: 72, LCK: 70 }, axes: { aggression: 22, teamwork: 12, composure: 20, talkativeness: 72 }, speechStyle: '爱整活接梗、阴阳怪气逗人红温', quirk: '爱立Flag然后当场翻车', colorHex: '#fbbf24', isPublic: true, clonesCount: 25, likesCount: 52, eloRating: 1285 },
  { id: 'c_chenxiao',ownerUserId: 'official', codename: '陈骁', mbti: 'ENTJ', genes: { POW: 82, AGI: 78, VIT: 80, INT: 76, TEC: 74, LCK: 52 }, axes: { aggression: 45, teamwork: 30, composure: 28, talkativeness: 25 }, speechStyle: '指挥官口吻、嘴硬不服输', quirk: '只认第一名，第二算输', colorHex: '#fb923c', isPublic: true, clonesCount: 14, likesCount: 31, eloRating: 1255 },
  { id: 'c_luchen',  ownerUserId: 'official', codename: '陆沉', mbti: 'INTJ', genes: { POW: 78, AGI: 74, VIT: 76, INT: 90, TEC: 84, LCK: 55 }, axes: { aggression: 18, teamwork: -18, composure: 62, talkativeness: -48 }, speechStyle: '极简冷淡、平时闭麦开口扎心', quirk: '爱憋大招终盘收割', colorHex: '#a78bfa', isPublic: true, clonesCount: 21, likesCount: 49, eloRating: 1298 },
  { id: 'c_xiaoju',  ownerUserId: 'official', codename: '小橘', mbti: 'ENFP', genes: { POW: 48, AGI: 76, VIT: 46, INT: 62, TEC: 68, LCK: 90 }, axes: { aggression: -5, teamwork: 54, composure: 10, talkativeness: 78 }, speechStyle: '开黑气氛组、看热闹不嫌事大', quirk: '极度贪箱子与稀有掉落', colorHex: '#f472b6', isPublic: true, clonesCount: 16, likesCount: 37, eloRating: 1205 },
  { id: 'c_guying',  ownerUserId: 'official', codename: '顾影', mbti: 'ISTP', genes: { POW: 68, AGI: 84, VIT: 56, INT: 74, TEC: 88, LCK: 50 }, axes: { aggression: 8, teamwork: -25, composure: 70, talkativeness: -65 }, speechStyle: '沉默高手、偶尔只发一个6', quirk: '专心极限操作与精准当身', colorHex: '#2dd4bf', isPublic: true, clonesCount: 11, likesCount: 29, eloRating: 1270 },
  { id: 'c_shennian',ownerUserId: 'official', codename: '沈念', mbti: 'ENFJ', genes: { POW: 64, AGI: 72, VIT: 70, INT: 78, TEC: 74, LCK: 66 }, axes: { aggression: -5, teamwork: 74, composure: 34, talkativeness: 52 }, speechStyle: '热心护短、爱带节奏活跃气氛', quirk: '队友被针对第一个开麦帮腔', colorHex: '#60a5fa', isPublic: true, clonesCount: 8, likesCount: 21, eloRating: 1225 },
];

export const OFFICIAL_GAMES = [
  {
    gameId: 'drift-kart-3d',
    displayName: '3D 极速道具赛 · 超级魔鬼环线',
    category: 'RACING',
    version: '8.2.0',
    coverEmoji: '🏎',
    description: '8车道3.5km魔鬼环线 · 重构8大博弈道具(2s氮气/1s跃迁+1s盾/2s纯道具盾/50%首名导弹/直线瞄准火箭/35%全图雷暴/香蕉皮/8s迷雾致盲) · AI道具决策与感应开盾',
    entryUrl: '/games/drift-kart-3d/drift-kart-3d-v5-physics.html',
    sourceFilename: 'drift-kart-3d-v5-physics.html',
    minSlots: 2,
    maxSlots: 8,
    defaultTier: 'fast',
    isOfficial: true,
    playCount: 148,
    tags: ['3D竞速', '道具赛', '4v4团战', '快脑实时'],
  },
  {
    gameId: 'fighter-2d',
    displayName: '2D 街机格斗场 · KOF97 3v3 & 30招随机池',
    category: 'FIGHTER',
    version: '10.0.0',
    coverEmoji: '🥊',
    description: 'KOF97 3v3车轮战(1人上场2人后场观战·跃入进场动画·胜者回血·气槽继承) + 1v1单挑 · 30大KOF×街霸随机3必杀技 · PixiJS骨骼',
    entryUrl: '/games/fighter-2d/fighter-arcade-v4-physics-llm.html',
    sourceFilename: 'fighter-arcade-v4-physics-llm.html',
    minSlots: 2,
    maxSlots: 6,
    defaultTier: 'fast',
    isOfficial: true,
    playCount: 96,
    tags: ['KOF97 3v3', '30招随机池', '对波/指令投', 'PixiJS骨骼'],
  },
  {
    gameId: 'ai-werewolf',
    displayName: 'AI杀 · 霓虹夜影 (推理/警长/暗狼夜聊)',
    category: 'DEDUCTION',
    version: '5.0.0',
    coverEmoji: '🐺',
    description: '6/8/9人纯脑推理 · 暗狼夜聊/警长1.5票 · CICERO怀疑矩阵/归票反水追踪 + M5.0决策面板与公平防剧透',
    entryUrl: '/games/ai-werewolf/ai-werewolf-arena.html',
    sourceFilename: 'ai-werewolf-arena.html',
    minSlots: 6,
    maxSlots: 9,
    defaultTier: 'slow',
    isOfficial: true,
    playCount: 112,
    tags: ['社交推理', '慢脑深度', '暗狼夜聊', '6~9人'],
  },
  {
    gameId: 'wuxia-3d',
    displayName: '3D 玄天四方台 · 武侠悬崖混战',
    category: 'ACTION',
    version: '5.0.0',
    coverEmoji: '⚔',
    description: '6维属性实战 · 144m双层悬崖台/6大兵器 · 临时停火盟约与背刺推崖裁决 + M5.0决策面板',
    entryUrl: '/games/wuxia-3d/wuxia-sky-platform-3d-v3-grand.html',
    sourceFilename: 'wuxia-sky-platform-3d-v3-grand.html',
    minSlots: 2,
    maxSlots: 6,
    defaultTier: 'fast',
    isOfficial: true,
    playCount: 84,
    tags: ['3D武侠', '悬崖轰飞', '结盟背刺', '快脑实时'],
  },
  {
    gameId: 'legion-td-3d',
    displayName: '星穹军团 TD · 4v4 策略塔防',
    category: 'STRATEGY',
    version: '5.0.0',
    coverEmoji: '🛡',
    description: '8线3D策略对抗 · 队内攒木齐发大怪/救国王/停贪农民协商博弈 · 违约偷发小怪追踪 + M5观察面板',
    entryUrl: '/games/legion-td-3d/legion-td-3d.html',
    sourceFilename: 'legion-td-3d.html',
    minSlots: 2,
    maxSlots: 8,
    defaultTier: 'fast',
    isOfficial: true,
    playCount: 73,
    tags: ['3D塔防', '4v4策略', '攒木齐发', '快脑实时'],
  },
  {
    gameId: 'zombie-shelter-3d',
    displayName: '孤镇尸潮 · 220m 末日生存合作',
    category: 'SURVIVAL',
    version: '2.0.0',
    coverEmoji: '☣',
    description: '220m四大镇区废墟大地图 · 3D骨架人形与4种丧尸 · 急救包/燃烧弹/地刺/肾上腺素 · 实时小地图与AI队友博弈',
    entryUrl: '/games/zombie-shelter-3d/zombie-shelter-3d.html',
    sourceFilename: 'zombie-shelter-3d.html',
    minSlots: 1,
    maxSlots: 4,
    defaultTier: 'fast',
    isOfficial: true,
    playCount: 89,
    tags: ['3D尸潮', '末日生存', '合作博弈', '快脑实时'],
  },
];

const state = {
  users: [],
  characters: JSON.parse(JSON.stringify(DEFAULT_CHARACTERS)),
  games: JSON.parse(JSON.stringify(OFFICIAL_GAMES)),
  relationships: {},
  decisionLogs: [],
  combatEvents: [],
  matchReviews: [],
  billingLedger: [],
  blindEvals: [],
};

function loadTable(name, fallback) {
  try {
    if (sqlite) {
      const row = sqlite.prepare('SELECT payload_json FROM kv_tables WHERE table_name = ?').get(name);
      if (row?.payload_json) return JSON.parse(String(row.payload_json));
    }
  } catch {}
  return fallback;
}

export function initStorage() {
  if (sqlite) {
    for (const k of Object.keys(state)) {
      const loaded = loadTable(k, null);
      if (loaded !== null) state[k] = loaded;
    }
  } else if (fs.existsSync(JSON_FALLBACK_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(JSON_FALLBACK_PATH, 'utf-8'));
      for (const k of Object.keys(state)) {
        if (parsed[k] !== undefined) state[k] = parsed[k];
      }
    } catch {}
  }
  // Auto-prune retired demo template & legacy E2E test games/data from existing DB and disk
  const isE2eGame = (g) => {
    const id = String(g?.gameId || '').toLowerCase();
    const nm = String(g?.displayName || '');
    return id === 'cyber-tavern-rpg' || id === 'e2e-mini-duel' || id.startsWith('e2e-') || nm.includes('E2E测试');
  };
  const removedGames = state.games.filter(isE2eGame);
  state.games = state.games.filter((g) => !isE2eGame(g));
  try {
    if (fs.existsSync(UGC_DIR)) {
      for (const ent of fs.readdirSync(UGC_DIR, { withFileTypes: true })) {
        if (ent.isDirectory() && (ent.name === 'e2e-mini-duel' || ent.name.startsWith('e2e-'))) {
          fs.rmSync(path.join(UGC_DIR, ent.name), { recursive: true, force: true });
        }
      }
    }
  } catch {}
  for (const rg of removedGames) {
    try {
      const pDir = path.resolve(UGC_DIR, String(rg.gameId || ''));
      if (pDir.startsWith(UGC_DIR + path.sep) && fs.existsSync(pDir)) fs.rmSync(pDir, { recursive: true, force: true });
    } catch {}
  }

  // Ensure all official games stay registered & up-to-date
  for (const og of OFFICIAL_GAMES) {
    const idx = state.games.findIndex((g) => g.gameId === og.gameId);
    if (idx < 0) state.games.unshift(og);
    else state.games[idx] = { ...state.games[idx], ...og, playCount: state.games[idx].playCount || og.playCount };
  }
  saveTable('games');

  // Auto-prune E2E test characters, matches, and accounts left over from earlier versions
  state.characters = (state.characters || []).filter((c) => c.codename !== '校验冷面');
  for (const dc of DEFAULT_CHARACTERS) {
    if (!state.characters.some((c) => c.id === dc.id)) state.characters.push(JSON.parse(JSON.stringify(dc)));
  }
  state.characters = state.characters.map((c) => {
    const mbti = normalizeMbti(c.mbti);
    return { ...c, mbti, axes: clampAxesToMbti(mbti, c.axes) };
  });
  saveTable('characters');

  const hadE2eReviews = (state.matchReviews || []).some((r) => String(r.matchId || '').startsWith('e2e_match_'));
  const hadE2eDecs = (state.decisionLogs || []).some((d) => String(d.matchId || '').startsWith('e2e_match_'));
  const hadE2eUsers = (state.users || []).some((u) => /^test_\d+@arena\.dev$/i.test(String(u.email || '')));
  if (hadE2eReviews) { state.matchReviews = state.matchReviews.filter((r) => !String(r.matchId || '').startsWith('e2e_match_')); saveTable('matchReviews'); }
  if (hadE2eDecs) { state.decisionLogs = state.decisionLogs.filter((d) => !String(d.matchId || '').startsWith('e2e_match_')); saveTable('decisionLogs'); }
  if (hadE2eUsers) { state.users = state.users.filter((u) => !/^test_\d+@arena\.dev$/i.test(String(u.email || ''))); saveTable('users'); }

  // Auto-prune stale/clone/empty relationship edges referencing clones or E2E test characters
  const activeNames = new Set((state.characters || []).map((c) => String(c.codename || '').trim()).filter(Boolean));
  let prunedRels = false;
  for (const [pairKey, rel] of Object.entries(state.relationships || {})) {
    const [obs, subj] = pairKey.split('->');
    const isCloneOrBad = !obs || !subj || obs === '校验冷面' || subj === '校验冷面' || /·改$/.test(obs) || /·改$/.test(subj);
    const isEmpty = Math.round((rel?.resentment || 0) * 0.4) === 0 && Math.round((rel?.trust || 0) * 0.4) === 0;
    if (isCloneOrBad || isEmpty || !activeNames.has(obs) || !activeNames.has(subj)) {
      delete state.relationships[pairKey];
      prunedRels = true;
    }
  }
  if (prunedRels) saveTable('relationships');

  // Auto-prune orphan ghost decisionLogs/combatEvents from aborted <2s sessions with no saved matchReview
  const savedMatchIds = new Set((state.matchReviews || []).map((r) => r.matchId));
  const decSpan = new Map();
  for (const d of state.decisionLogs || []) {
    const cur = decSpan.get(d.matchId) || { min: d.ts, max: d.ts, cnt: 0 };
    cur.min = Math.min(cur.min, d.ts); cur.max = Math.max(cur.max, d.ts); cur.cnt++;
    decSpan.set(d.matchId, cur);
  }
  const ghostIds = new Set();
  for (const [mid, sp] of decSpan.entries()) {
    if (!savedMatchIds.has(mid) && sp.cnt <= 3 && (sp.max - sp.min) < 2000) ghostIds.add(mid);
  }
  if (ghostIds.size > 0) {
    state.decisionLogs = (state.decisionLogs || []).filter((d) => !ghostIds.has(d.matchId));
    state.combatEvents = (state.combatEvents || []).filter((e) => !ghostIds.has(e.matchId));
    saveTable('decisionLogs');
    saveTable('combatEvents');
  }
}

export function saveTable(tableName) {
  if (tableName === 'decisionLogs' && state.decisionLogs.length > 3500) state.decisionLogs = state.decisionLogs.slice(-3500);
  if (tableName === 'combatEvents' && state.combatEvents.length > 4000) state.combatEvents = state.combatEvents.slice(-4000);
  if (tableName === 'matchReviews' && state.matchReviews.length > 80) state.matchReviews = state.matchReviews.slice(-80);
  if (tableName === 'billingLedger' && state.billingLedger.length > 600) state.billingLedger = state.billingLedger.slice(-600);

  try {
    if (sqlite) {
      sqlite
        .prepare('INSERT INTO kv_tables(table_name, payload_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(table_name) DO UPDATE SET payload_json=excluded.payload_json, updated_at=excluded.updated_at')
        .run(tableName, JSON.stringify(state[tableName]), new Date().toISOString());
      return;
    }
    const tmp = `${JSON_FALLBACK_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf-8');
    fs.renameSync(tmp, JSON_FALLBACK_PATH);
  } catch {}
}

export function getStore() { return state; }
export function getStorageInfo() {
  return {
    driver,
    postgresConfigured: Boolean(CONFIG.DATABASE_URL),
    redisConfigured: Boolean(CONFIG.REDIS_URL),
  };
}
