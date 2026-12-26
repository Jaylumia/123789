/**
 * Agent Arena 「AI杀」社会博弈无渲染批量评测 CLI (Phase 17)
 * 用法：MATCHES=50 node scripts/run-werewolf-benchmark.mjs
 */
import {
  createAggressiveDeceptivePolicy,
  createCautiousAnalyticalPolicy,
  runWerewolfSocialBenchmark,
} from '../packages/agent-mind/dist/index.js';

const matches = Number(process.env.MATCHES || 30);
const seeds = Array.from({ length: matches }, (_, i) => 500 + i);

console.log(`🐺 启动「AI杀」社会博弈批量评测 (${matches} 局/策略, 8人标准局)...\n`);

const agg = runWerewolfSocialBenchmark({ policy: createAggressiveDeceptivePolicy(), preset: '8P_STANDARD', seeds });
const cau = runWerewolfSocialBenchmark({ policy: createCautiousAnalyticalPolicy(), preset: '8P_STANDARD', seeds });

for (const m of [agg, cau]) {
  console.log(`策略: ${m.policyName}`);
  console.log(`  好人胜率: ${(m.villageWinRate * 100).toFixed(1)}% (${m.villageWins}胜) ｜ 暗影狼胜率: ${(m.wolfWinRate * 100).toFixed(1)}% (${m.wolfWins}胜)`);
  console.log(`  平均天数: ${m.avgDays}天 ｜ 狼人悍跳率: ${(m.wolfBluffSeerRate * 100).toFixed(1)}% ｜ 同阵营误投率: ${(m.sameFactionMisvoteRate * 100).toFixed(1)}% ｜ 弃票率: ${(m.abstainVoteRate * 100).toFixed(1)}%\n`);
}
