import {
  createOpenAIMindProvider,
  createScriptedBaselineProvider,
  runModelComparisonBenchmark,
} from '../packages/agent-mind/dist/index.js';

const matches = Number(process.env.MATCHES || 5);
const seeds = Array.from({ length: matches }, (_, i) => 100 + i);

const character = {
  characterId: 'char_pride_clash',
  codename: '阿火',
  mbti: 'ESTP',
  genes: { POW: 82, AGI: 74, VIT: 78, INT: 56, TEC: 68, LCK: 65 },
  axes: { aggression: 55, teamwork: 10, composure: -35, talkativeness: 60 },
  values: { win: 60, pride: 92, loyalty: 55, vengeance: 88 },
  speechStyle: '火爆直爽、挨挑衅必硬刚',
};

const hasRealA = Boolean(process.env.MODEL_A_URL && process.env.MODEL_A_KEY && process.env.MODEL_A_NAME);
const hasRealB = Boolean(process.env.MODEL_B_URL && process.env.MODEL_B_KEY && process.env.MODEL_B_NAME);

const providerA = hasRealA
  ? createOpenAIMindProvider({
      providerName: 'Model-A',
      baseUrl: process.env.MODEL_A_URL,
      apiKey: process.env.MODEL_A_KEY,
      modelName: process.env.MODEL_A_NAME,
    })
  : createScriptedBaselineProvider();

const providerB = hasRealB
  ? createOpenAIMindProvider({
      providerName: 'Model-B',
      baseUrl: process.env.MODEL_B_URL,
      apiKey: process.env.MODEL_B_KEY,
      modelName: process.env.MODEL_B_NAME,
    })
  : createScriptedBaselineProvider();

console.log(`🚀 启动 Phase 2 多模型 A/B 批量评测 (${matches} 局/组, 角色: ${character.codename})`);
console.log(`   Model A: ${providerA.providerName} (${providerA.modelName})`);
console.log(`   Model B: ${providerB.providerName} (${providerB.modelName})`);

const report = await runModelComparisonBenchmark({
  character,
  providerA,
  providerB,
  seeds,
  maxTurns: 15,
});

console.log('\n================ Phase 2 A/B 评测报告 ================');
console.log(`同模型历史影响 KL 散度 (Model A clean vs grudge): ${report.historyImpactKL_ModelA}`);
console.log(`跨模型行为差异 KL 散度 (Model A vs Model B)     : ${report.crossModelKL_A_vs_B}`);
console.log(`人格偏离最优解 KL 散度 (Baseline vs Model A)    : ${report.personaDeviationFromBaselineKL_A}`);
console.log('\n各对照组汇总：');
for (const [key, m] of Object.entries(report.conditions)) {
  console.log(
    `  - ${key.padEnd(14)} | 胜率:${(m.winRateA * 100).toFixed(1)}% | 沉默率:${(m.silenceRateA * 100).toFixed(1)}% | 降级率:${(m.degradedRateA * 100).toFixed(1)}% | 版本:${m.resolvedModelVersions.join(',')}`
  );
}
console.log('======================================================\n');
