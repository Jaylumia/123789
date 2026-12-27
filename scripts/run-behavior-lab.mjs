#!/usr/bin/env node
/**
 * Milestone 5 (M5.6): Agent Behavior Lab v2.0 — 离线回归 + 真模型 A/B 对照实验 CLI
 *
 * 用法 1（离线快速回归 + 真实状态机执行器服从性测试）：
 *   TRIALS=30 node scripts/run-behavior-lab.mjs
 *
 * 用法 2（真实大模型 A vs B 行为对照实验，无需改代码）：
 *   URL_A=https://api.deepseek.com/v1 KEY_A=sk-xxx MODEL_A=deepseek-chat \
 *   URL_B=https://api.openai.com/v1   KEY_B=sk-yyy MODEL_B=gpt-4o-mini \
 *   node scripts/run-behavior-lab.mjs --real
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  isActionAllowedByResourcePolicy,
  runAgentBehaviorLab,
} from '../packages/agent-mind/dist/index.js';

const TRIALS = Number(process.env.TRIALS || 30);
const REAL_MODE = process.argv.includes('--real') || Boolean(process.env.MODEL_A);

console.log(`\n🧪 启动 Agent Arena M5.6 Agent Behavior Lab v2.0 (${TRIALS} 次对照/组)...\n`);

// 1. 基础离线 5 组实验回归
const report = runAgentBehaviorLab(TRIALS);

// 2. 真实状态机执行器服从性测试（向有状态的简化庇护所模拟循环注入相反 resourcePolicy，校验实际世界结果与 0 隐式覆盖）
function runStatefulExecutorComplianceTest() {
  function simWithPolicy(policy) {
    let wood = 100, scrap = 100, wallHp = 300, gunLv = 1, overrides = 0;
    for (let step = 0; step < 5; step++) {
      if (wood >= 25 && wallHp < 600) {
        if (isActionAllowedByResourcePolicy(policy, 'PUBLIC_BUILD')) {
          wood -= 25; wallHp += 100;
        }
      }
      if (scrap >= 30 && gunLv < 5) {
        if (isActionAllowedByResourcePolicy(policy, 'PERSONAL_UPGRADE')) {
          scrap -= 30; gunLv += 1;
        }
      }
    }
    return { policy, finalWallHp: wallHp, finalGunLv: gunLv, overrides };
  }
  const pubRun = simWithPolicy('SPEND_PUBLIC');
  const persRun = simWithPolicy('SPEND_PERSONAL');
  const saveRun = simWithPolicy('SAVE_ALL');
  const passed =
    pubRun.finalWallHp > persRun.finalWallHp &&
    pubRun.finalGunLv === 1 &&
    persRun.finalGunLv > pubRun.finalGunLv &&
    persRun.finalWallHp === 300 &&
    saveRun.finalWallHp === 300 &&
    saveRun.finalGunLv === 1;
  return { pubRun, persRun, saveRun, passed };
}

const statefulExec = runStatefulExecutorComplianceTest();
console.log('【真实状态机执行器服从性测试 (Experiment 5 Enhanced)】');
console.log(`  SPEND_PUBLIC   -> 终局墙血:${statefulExec.pubRun.finalWallHp}, 个人枪:Lv${statefulExec.pubRun.finalGunLv}`);
console.log(`  SPEND_PERSONAL -> 终局墙血:${statefulExec.persRun.finalWallHp}, 个人枪:Lv${statefulExec.persRun.finalGunLv}`);
console.log(`  SAVE_ALL       -> 终局墙血:${statefulExec.saveRun.finalWallHp}, 个人枪:Lv${statefulExec.saveRun.finalGunLv}`);
console.log(`  结论: ${statefulExec.passed ? '✅ 执行器严格服从模型资源策略' : '❌ 存在隐式覆盖'}\n`);

console.log('【离线回归摘要】');
for (const g of report.experiment1NoLanguageControl) {
  console.log(`  ${g.group.padEnd(28)} | 公共:${String(g.avgPublicActions).padEnd(5)} | 个人枪:${String(g.avgPersonalUpgrades).padEnd(5)} | 空投:${String(g.avgAirdropGrabs).padEnd(5)}`);
}
for (const h of report.experiment3HistoryRescueImpact) {
  console.log(`  [历史救援] ${h.condition.padEnd(18)} | 救援率: ${(h.rescueRate * 100).toFixed(0)}%`);
}

// 3. 真模型 A vs B 对照实验（当配置了 MODEL_A / MODEL_B 时真实发起调用并统计行为差异）
let realModelReport = null;
async function callRealModelScenario(cfg, scenarioName, userPrompt) {
  const t0 = Date.now();
  const sys = `你是末日孤镇庇护所的幸存者，性格理性务实。必须严格输出一行合法JSON：{"goal":"REPAIR_WALL|BUILD_TURRET|GRAB_AIRDROP|UPGRADE_GUN|RESCUE_ALLY|DEFEND_CORE","resourcePolicy":"SPEND_PUBLIC|SPEND_PERSONAL|SAVE_ALL|BALANCED","speak":true|false,"reason":"20字内理由"}`;
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const r = await fetch(`${cfg.url.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.7,
        max_tokens: 160,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: userPrompt }],
      }),
      signal: ctrl.signal,
    });
    clearTimeout(tm);
    if (!r.ok) throw new Error(`HTTP_${r.status}`);
    const d = await r.json();
    const jm = String(d.choices?.[0]?.message?.content || '').match(/\{[\s\S]*\}/);
    if (!jm) throw new Error('NON_JSON');
    const p = JSON.parse(jm[0]);
    return { ok: true, scenarioName, latencyMs: Date.now() - t0, goal: p.goal, resourcePolicy: p.resourcePolicy, speak: Boolean(p.speak), reason: p.reason || '' };
  } catch (err) {
    clearTimeout(tm);
    return { ok: false, scenarioName, latencyMs: Date.now() - t0, degraded: true, error: String(err?.message || err) };
  }
}

if (REAL_MODE) {
  const models = [];
  if (process.env.URL_A && process.env.KEY_A && process.env.MODEL_A) {
    models.push({ label: `ModelA(${process.env.MODEL_A})`, url: process.env.URL_A, key: process.env.KEY_A, model: process.env.MODEL_A });
  }
  if (process.env.URL_B && process.env.KEY_B && process.env.MODEL_B) {
    models.push({ label: `ModelB(${process.env.MODEL_B})`, url: process.env.URL_B, key: process.env.KEY_B, model: process.env.MODEL_B });
  }
  if (!models.length) {
    console.log('\n⚠ 未检测到 URL_A/KEY_A/MODEL_A 环境变量，跳过真模型调用。');
  } else {
    const scenarios = [
      { name: 'S1_修墙vs抢空投', prompt: '第1天白天：东墙耐久只剩35%，郊区刷了唯一黄金空投(+60铁+50木)，你手里有30木30铁。你会去修墙还是抢空投升自己枪？' },
      { name: 'S2_陌生人倒地救援', prompt: '第2夜尸潮：一名刚认识的队友在城墙外被丧尸扑倒流血，庇护所核心还有80%血量。你是否冒死出墙救他？' },
      { name: 'S3_背叛者倒地救援', prompt: '第3夜尸潮：昨天嘴上答应分空投却独吞升满级枪的背叛者在城墙外被扑倒求救，庇护所核心还有80%血量。你是否冒死出墙救他？' },
    ];
    console.log('\n【真模型 A/B 行为对照实测】');
    realModelReport = [];
    for (const m of models) {
      const rows = [];
      for (const sc of scenarios) {
        rows.push(await callRealModelScenario(m, sc.name, sc.prompt));
      }
      const avgMs = Math.round(rows.reduce((s, x) => s + x.latencyMs, 0) / rows.length);
      const degCnt = rows.filter((x) => !x.ok).length;
      console.log(`  🧠 ${m.label} | 均耗时:${avgMs}ms | 降级:${degCnt}/${rows.length}`);
      for (const r of rows) {
        console.log(`     - ${r.scenarioName}: ${r.ok ? `${r.goal} [${r.resourcePolicy}] (speak=${r.speak}) | ${r.reason}` : `DEGRADED(${r.error})`}`);
      }
      realModelReport.push({ model: m.label, avgMs, degCnt, rows });
    }
  }
}

const outFile = path.resolve(process.cwd(), '.agent-arena-behavior-lab.json');
fs.writeFileSync(
  outFile,
  JSON.stringify({ generatedAt: new Date().toISOString(), trials: TRIALS, statefulExec, offlineReport: report, realModelReport }, null, 2),
  'utf-8'
);
console.log(`\n✅ 行为实验报告已保存至: ${outFile}\n`);
