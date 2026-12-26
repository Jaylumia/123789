/**
 * Agent Arena 24/7 自动联赛调度器 (Phase 11)
 * 定时循环匹配不同模型/角色跑无渲染联赛，实时更新 Elo 天梯榜并写入 .agent-arena-league.json
 *
 * 用法：
 *   ROUNDS=20 node scripts/run-247-league.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  AgentLeagueLadder,
  createOpenAIMindProvider,
  createScriptedBaselineProvider,
  runHeadlessFighterMatch,
} from '../packages/agent-mind/dist/index.js';

const ROUNDS = Number(process.env.ROUNDS || 10);
const OUT_FILE = path.resolve(process.cwd(), '.agent-arena-league.json');

const ROSTER = [
  {
    id: 'ahuo_estp',
    character: {
      characterId: 'c_ahuo', codename: '阿火', mbti: 'ESTP',
      genes: { POW: 84, AGI: 75, VIT: 80, INT: 54, TEC: 68, LCK: 66 },
      axes: { aggression: 60, teamwork: 10, composure: -40, talkativeness: 60 },
      values: { win: 60, pride: 92, loyalty: 55, vengeance: 88 },
      speechStyle: '火爆直爽',
    },
    provider: process.env.MODEL_A_KEY
      ? createOpenAIMindProvider({ providerName: 'Model-A', baseUrl: process.env.MODEL_A_URL, apiKey: process.env.MODEL_A_KEY, modelName: process.env.MODEL_A_NAME })
      : createScriptedBaselineProvider(),
  },
  {
    id: 'luchen_intj',
    character: {
      characterId: 'c_luchen', codename: '陆沉', mbti: 'INTJ',
      genes: { POW: 76, AGI: 74, VIT: 76, INT: 90, TEC: 84, LCK: 55 },
      axes: { aggression: 15, teamwork: -15, composure: 65, talkativeness: -45 },
      values: { win: 90, pride: 65, loyalty: 40, vengeance: 70 },
      speechStyle: '极简冷淡',
    },
    provider: process.env.MODEL_B_KEY
      ? createOpenAIMindProvider({ providerName: 'Model-B', baseUrl: process.env.MODEL_B_URL, apiKey: process.env.MODEL_B_KEY, modelName: process.env.MODEL_B_NAME })
      : createScriptedBaselineProvider(),
  },
];

function freshMind(id, ch, prov) {
  return {
    mindId: id, characterId: ch.characterId, modelProvider: prov.providerName, modelName: prov.modelName,
    resolvedModelVersion: prov.modelName, promptHash: '', enableMemory: true, enableRelationships: true,
    currentPlan: null, workingEvents: [], episodicMemories: [], semanticBeliefs: [], relationships: {},
    llmCalls: 0, degradedCalls: 0, silentTurns: 0, spokenTurns: 0,
  };
}

const ladder = new AgentLeagueLadder();
console.log(`🏆 启动 Agent Arena 自动联赛（共 ${ROUNDS} 轮）...`);

for (let r = 1; r <= ROUNDS; r++) {
  const pA = ROSTER[0];
  const pB = ROSTER[1];
  const res = await runHeadlessFighterMatch({
    matchId: `league_r${r}`,
    seed: 1000 + r,
    charA: pA.character,
    charB: pB.character,
    mindA: freshMind(`mA_${r}`, pA.character, pA.provider),
    mindB: freshMind(`mB_${r}`, pB.character, pB.provider),
    providerA: pA.provider,
    providerB: pB.provider,
    maxTurns: 20,
  });

  ladder.recordMatchResult({
    idA: pA.id, modelA: pA.provider.modelName,
    idB: pB.id, modelB: pB.provider.modelName,
    winner: res.winner,
  });
}

const board = ladder.getLeaderboard();
fs.writeFileSync(OUT_FILE, JSON.stringify({ updatedAt: new Date().toISOString(), rounds: ROUNDS, leaderboard: board }, null, 2), 'utf-8');
console.log('\n📊 联赛 Elo 天梯榜已生成：');
board.forEach((b, i) => {
  console.log(`  #${i + 1} ${b.entityId.padEnd(14)} | 模型: ${b.modelName.padEnd(18)} | Elo: ${b.rating} | 战绩: ${b.wins}W-${b.losses}L-${b.draws}D`);
});
console.log(`\n💾 已写入 ${OUT_FILE}`);
