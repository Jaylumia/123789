#!/usr/bin/env node
/**
 * Milestone 5 (M5.6): Agent Behavior Lab — 5 大对照实验 CLI
 * 验证模型、人格、历史关系、自然语言与直接战术注入是否真正改变了 Agent 的实际行动！
 *
 * 用法：TRIALS=30 node scripts/run-behavior-lab.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { runAgentBehaviorLab } from '../packages/agent-mind/dist/index.js';

const TRIALS = Number(process.env.TRIALS || 30);
console.log(`\n🧪 启动 Agent Arena M5.6 Agent Behavior Lab (${TRIALS} 次对照试验/组)...\n`);

const report = runAgentBehaviorLab(TRIALS);

console.log('【实验一】关闭语言，仅保留动作决策（对比本地基线 vs 不同模型策略风格）:');
for (const g of report.experiment1NoLanguageControl) {
  console.log(`  ${g.group.padEnd(28)} | 均公共建设:${String(g.avgPublicActions).padEnd(5)} | 均升个人枪:${String(g.avgPersonalUpgrades).padEnd(5)} | 均抢空投:${String(g.avgAirdropGrabs).padEnd(5)} | 计划执行率:${(g.planExecutionRate * 100).toFixed(0)}%`);
}

console.log('\n【实验二】同一模型 + 相同6维身体，仅改变人格:');
for (const p of report.experiment2PersonalityImpact) {
  console.log(`  ${p.persona.padEnd(8)} | 公共行为率:${(p.publicActionRate * 100).toFixed(0)}% | 个人升级率:${(p.personalActionRate * 100).toFixed(0)}% | 冒险空投率:${(p.airdropRiskRate * 100).toFixed(0)}% | 主动发言率:${(p.proactiveSpeakRate * 100).toFixed(0)}%`);
}

console.log('\n【实验三】相同角色，不同历史条件下的基地外救援抉择:');
for (const h of report.experiment3HistoryRescueImpact) {
  console.log(`  ${h.condition.padEnd(18)} | 冒死救援率: ${(h.rescueRate * 100).toFixed(0)}%`);
}

console.log('\n【实验四】自然语言提议是否真实改变行动（含发信人可靠性判断）:');
for (const s of report.experiment4LanguageActionImpact) {
  console.log(`  ${s.scenario.padEnd(18)} | 修墙:${(s.repairRate * 100).toFixed(0)}% | 建炮塔:${(s.turretRate * 100).toFixed(0)}% | 升个人枪:${(s.personalGunRate * 100).toFixed(0)}%`);
}

console.log('\n【实验五】直接注入相反战术计划（检验执行器是否真正听从模型）:');
const e5 = report.experiment5DirectInterventionControl;
console.log(`  仅公共建设合规:${(e5.publicPolicyCompliance * 100).toFixed(0)}% | 仅个人升级合规:${(e5.personalPolicyCompliance * 100).toFixed(0)}% | 保留大招合规:${(e5.saveUltCompliance * 100).toFixed(0)}% | 隐式覆盖次数:${e5.overrideCount} | 执行器服从结论:${e5.executorObeysModel ? '✅ PASS' : '❌ FAIL'}`);

const outFile = path.resolve(process.cwd(), '.agent-arena-behavior-lab.json');
fs.writeFileSync(outFile, JSON.stringify({ generatedAt: new Date().toISOString(), trials: TRIALS, ...report }, null, 2), 'utf-8');
console.log(`\n✅ M5.6 行为实验完整报告已写入: ${outFile}\n`);
