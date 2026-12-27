#!/usr/bin/env node
/**
 * Agent Arena — 一键导出完整复盘数据包 CLI
 * 导出内容：对话实录 + 盲测脱敏对话流与答案 + 分模型耗时统计 + 分性格行为检验 + 完整因果时间轴
 *
 * 用法：
 *   node scripts/export-review.mjs                    # 自动导出最近一局，保存至 review-export-latest.json
 *   node scripts/export-review.mjs race_xxx out.json  # 指定 matchId 与输出文件
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const PORT = Number(process.env.PORT || 8788);
const matchIdArg = process.argv[2] && !process.argv[2].endsWith('.json') ? process.argv[2] : '';
const outFileArg = process.argv[3] || (process.argv[2]?.endsWith('.json') ? process.argv[2] : 'review-export-latest.json');
const outPath = path.resolve(process.cwd(), outFileArg);

async function tryLiveGateway() {
  const url = `http://127.0.0.1:${PORT}/api/m5/review-export${matchIdArg ? `?matchId=${encodeURIComponent(matchIdArg)}` : ''}`;
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(tm);
    if (!r.ok) return null;
    const d = await r.json();
    return d?.ok ? d : null;
  } catch {
    clearTimeout(tm);
    return null;
  }
}

function readOfflineState() {
  const sqlitePath = path.resolve(process.cwd(), '.agent-arena.sqlite');
  const jsonPath = path.resolve(process.cwd(), '.agent-arena-db.json');
  try {
    const req = createRequire(import.meta.url);
    const mod = req('node:sqlite');
    if (fs.existsSync(sqlitePath) && mod?.DatabaseSync) {
      const sdb = new mod.DatabaseSync(sqlitePath);
      const row = sdb.prepare(`SELECT value FROM kv_store WHERE key = 'state'`).get();
      if (row?.value) return JSON.parse(String(row.value));
    }
  } catch {}
  if (fs.existsSync(jsonPath)) return JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
  throw new Error('未找到 .agent-arena.sqlite 或 .agent-arena-db.json');
}

function buildOfflineBundle(db) {
  const decs = Array.isArray(db.m5DecisionLogs) ? db.m5DecisionLogs : [];
  const evs = Array.isArray(db.m5RaceEvents) ? db.m5RaceEvents : [];
  const revs = Array.isArray(db.m5MatchReviews) ? db.m5MatchReviews : [];
  const mid = matchIdArg || revs[revs.length - 1]?.matchId || decs[decs.length - 1]?.matchId || evs[evs.length - 1]?.matchId || 'none';
  const mDecs = decs.filter((d) => d.matchId === mid || d.roomId === mid);
  const mEvs = evs.filter((e) => e.matchId === mid || e.roomId === mid);
  const mRev = [...revs].reverse().find((r) => r.matchId === mid || r.roomId === mid) || null;
  const spoken = mDecs.filter((d) => d.say && d.say.trim());
  return {
    ok: true,
    exportedAt: new Date().toISOString(),
    source: 'offline-sqlite-direct',
    meta: { matchId: mid, decisionCount: mDecs.length, dialogueCount: spoken.length, raceEventCount: mEvs.length },
    seatAnalytics: mRev?.seats || [],
    dialogueLog: spoken,
    allDecisions: mDecs,
    raceEvents: mEvs,
    matchSummary: mRev,
  };
}

const live = await tryLiveGateway();
const bundle = live || buildOfflineBundle(readOfflineState());
fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2), 'utf-8');
console.log(`✅ 完整复盘包已导出 (${live ? '在线网关' : '离线SQLite'}): ${outPath}`);
console.log(`   matchId: ${bundle.meta?.matchId} | 决策: ${bundle.meta?.decisionCount} 条 | 对话: ${bundle.meta?.dialogueCount} 条 | 赛道事件: ${bundle.meta?.raceEventCount} 条`);
