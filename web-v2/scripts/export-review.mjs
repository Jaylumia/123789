#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT || 8788);
const matchId = process.argv[2] || '';
const out = path.resolve(process.cwd(), process.argv[3] || 'arena-replay-latest.json');
const r = await fetch(`http://127.0.0.1:${PORT}/api/reviews/export${matchId ? `?matchId=${encodeURIComponent(matchId)}` : ''}`);
const d = await r.json();
fs.writeFileSync(out, JSON.stringify(d, null, 2), 'utf-8');
console.log(`✅ 战报已导出: ${out} (matchId=${d.meta?.matchId}, 对话=${d.meta?.dialogueCount}条)`);
