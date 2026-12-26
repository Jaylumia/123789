#!/usr/bin/env node
/**
 * Phase 21: Agent Arena 跨游戏“活人感与人格一致性”联合评测 CLI
 * 用同一套 CanonicalCharacter 阵容，一次性跑完：
 *   1) 2D 格斗 (价值冲突 + 历史记忆 KL 散度)
 *   2) AI杀 狼人杀 (悍跳率 vs 弃票率策略分化)
 *   3) 星穹军团 TD (4v4 贪农民漏怪 vs 稳健保国王)
 *   4) 孤镇尸潮 (4人 无私修墙建塔 vs 自私升神枪抢空投)
 *
 * 用法：MATCHES=20 node scripts/run-cross-game-eval.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  createAggressiveDeceptivePolicy,
  createCautiousAnalyticalPolicy,
  runLegionTdSocialBenchmark,
  runWerewolfSocialBenchmark,
  runZombieShelterSocialBenchmark,
} from '../packages/agent-mind/dist/index.js';

const MATCHES = Number(process.env.MATCHES || 20);
const seeds = Array.from({ length: MATCHES }, (_, i) => 700 + i);

const CAST_4 = [
  {
    characterId: 'c_linlan', codename: '林岚', mbti: 'ISFJ',
    genes: { POW: 55, AGI: 68, VIT: 74, INT: 72, TEC: 76, LCK: 54 },
    axes: { aggression: -30, teamwork: 75, composure: 45, talkativeness: -10 },
    values: { win: 65, pride: 30, loyalty: 92, vengeance: 20 },
    speechStyle: '无私护短、优先保团队',
  },
  {
    characterId: 'c_ahuo', codename: '阿火', mbti: 'ESTP',
    genes: { POW: 86, AGI: 84, VIT: 80, INT: 52, TEC: 68, LCK: 86 },
    axes: { aggression: 75, teamwork: -35, composure: -45, talkativeness: 65 },
    values: { win: 60, pride: 92, loyalty: 18, vengeance: 88 },
    speechStyle: '贪发育抢空投、爱硬刚甩锅',
  },
  {
    characterId: 'c_xinggui', codename: '星轨', mbti: 'INTP',
    genes: { POW: 60, AGI: 74, VIT: 64, INT: 88, TEC: 80, LCK: 60 },
    axes: { aggression: 0, teamwork: 15, composure: 48, talkativeness: -10 },
    values: { win: 80, pride: 55, loyalty: 58, vengeance: 50 },
    speechStyle: '冷静算账、稳健均衡',
  },
  {
    characterId: 'c_luchen', codename: '陆沉', mbti: 'INTJ',
    genes: { POW: 78, AGI: 72, VIT: 76, INT: 90, TEC: 84, LCK: 55 },
    axes: { aggression: 20, teamwork: -10, composure: 65, talkativeness: -45 },
    values: { win: 88, pride: 68, loyalty: 55, vengeance: 78 },
    speechStyle: '话少心黑、专憋大招偷家',
  },
];

console.log(`\n🧬 启动 Agent Arena Phase 21 跨游戏人格一致性联合评测 (${MATCHES} 局/游戏)...\n`);

const wwAgg = runWerewolfSocialBenchmark({ policy: createAggressiveDeceptivePolicy(), preset: '8P_STANDARD', seeds });
const wwCau = runWerewolfSocialBenchmark({ policy: createCautiousAnalyticalPolicy(), preset: '8P_STANDARD', seeds });
const ltd = runLegionTdSocialBenchmark({ roster8: [...CAST_4, ...CAST_4], seeds });
const zs = runZombieShelterSocialBenchmark({ roster4: CAST_4, seeds });

console.log('1) 🐺 AI杀 (狼人杀策略分化):');
console.log(`   激进悍跳型: 悍跳率 ${(wwAgg.wolfBluffSeerRate * 100).toFixed(1)}% ｜ 弃票率 ${(wwAgg.abstainVoteRate * 100).toFixed(1)}% ｜ 好人胜率 ${(wwAgg.villageWinRate * 100).toFixed(1)}%`);
console.log(`   稳健分析型: 悍跳率 ${(wwCau.wolfBluffSeerRate * 100).toFixed(1)}% ｜ 弃票率 ${(wwCau.abstainVoteRate * 100).toFixed(1)}% ｜ 好人胜率 ${(wwCau.villageWinRate * 100).toFixed(1)}%\n`);

console.log('2) ⚔ 星穹军团 TD (4v4 经济与保国王分化 - 蓝队 4 位代表):');
for (const c of ltd.byCharacter.slice(0, 4)) {
  console.log(`   ${c.codename.padEnd(4)} | 均终局农民:${c.avgFinalWorkers} | 均大怪偷家:${c.avgBigSends} | 均升国王:${c.avgKingUpgrades} | 均漏怪:${c.avgLeaks}`);
}

console.log('\n3) ☣ 孤镇尸潮 (4人 公私价值冲突分化):');
console.log(`   全队 5 夜存活率: ${(zs.survivalRate * 100).toFixed(1)}% ｜ 均存活天数: ${zs.avgDaysSurvived} 天`);
for (const c of zs.byCharacter) {
  console.log(`   ${c.codename.padEnd(4)} | 均公共贡献:${String(c.avgPublicContrib).padEnd(6)} | 均个人枪Lv:${c.avgFinalGunLv} | 均抢空投:${c.avgAirdropsTaken} | 自私曝光:${c.avgSelfishIncidents}`);
}

const outPath = path.resolve(process.cwd(), '.agent-arena-cross-game-eval.json');
fs.writeFileSync(
  outPath,
  JSON.stringify({ generatedAt: new Date().toISOString(), matchesPerGame: MATCHES, werewolf: { wwAgg, wwCau }, legionTd: ltd, zombieShelter: zs }, null, 2),
  'utf-8'
);
console.log(`\n✅ 跨游戏一致性报告已保存至: ${outPath}\n`);
