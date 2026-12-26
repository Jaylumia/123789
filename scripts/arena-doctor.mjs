#!/usr/bin/env node
/**
 * Agent Arena v1.0 一键环境体检与发布门禁脚本 (Phase 22)
 * 用法：node scripts/arena-doctor.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
let failures = 0;
let warnings = 0;

function pass(msg) { console.log(`  ✅ [PASS] ${msg}`); }
function warn(msg) { warnings++; console.log(`  ⚠  [WARN] ${msg}`); }
function fail(msg) { failures++; console.log(`  ❌ [FAIL] ${msg}`); }

console.log('\n🩺 Agent Arena v1.0 Doctor — 全仓环境与发布完整性体检\n');

// 1. Node 版本与原生 SQLite 检测
const major = Number(process.versions.node.split('.')[0] || 0);
if (major >= 22) pass(`Node.js v${process.versions.node} (支持原生高性能运行)`);
else if (major >= 18) warn(`Node.js v${process.versions.node} (建议升级 Node 22+ 以启用原生 node:sqlite)`);
else fail(`Node.js v${process.versions.node} 版本过低，需 >= 18`);

try {
  const req = createRequire(import.meta.url);
  const sq = req('node:sqlite');
  if (sq && typeof sq.DatabaseSync === 'function') pass('原生 node:sqlite (WAL) 持久化引擎可用');
  else warn('node:sqlite 不可用，将自动使用原子 JSON 存储底座');
} catch {
  warn('node:sqlite 不可用，将自动使用原子 JSON 存储底座');
}

// 2. 核心编译产物检测
const distIndex = path.join(ROOT, 'packages', 'agent-mind', 'dist', 'index.js');
if (fs.existsSync(distIndex)) pass('packages/agent-mind/dist/index.js 编译产物就绪');
else warn('尚未编译 @agent-arena/agent-mind，请运行: pnpm --filter @agent-arena/agent-mind build');

// 3. 全部主力前端页面存在性与内联 JS 语法校验
const REQUIRED_HTML = [
  'platform-lobby.html',
  'desktop-overlay.html',
  'ai-werewolf-arena.html',
  'drift-kart-3d-v5-physics.html',
  'wuxia-sky-platform-3d-v3-grand.html',
  'fighter-arcade-v4-physics-llm.html',
  'legion-td-3d.html',
  'zombie-shelter-3d.html',
];
for (const fn of REQUIRED_HTML) {
  const p = path.join(ROOT, fn);
  if (!fs.existsSync(p)) {
    fail(`缺失核心页面: ${fn}`);
    continue;
  }
  try {
    const html = fs.readFileSync(p, 'utf-8');
    const regex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    let cnt = 0;
    while ((m = regex.exec(html)) !== null) {
      cnt++;
      new vm.Script(m[1], { filename: `${fn}#${cnt}` });
    }
    pass(`${fn} 存在且 ${cnt} 段内联 JS 语法合法`);
  } catch (err) {
    fail(`${fn} 内联脚本语法报错: ${err.message}`);
  }
}

// 4. 外部开放游戏 Manifest 沙箱规范检测
const extDir = path.join(ROOT, 'external-games');
if (fs.existsSync(extDir)) {
  for (const ent of fs.readdirSync(extDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const mp = path.join(extDir, ent.name, 'arena-game.manifest.json');
    if (!fs.existsSync(mp)) { warn(`external-games/${ent.name} 缺少 arena-game.manifest.json`); continue; }
    try {
      const mf = JSON.parse(fs.readFileSync(mp, 'utf-8'));
      if (mf.protocolVersion === '2.0.0' && mf.sandbox?.canMutateCharacterDna === false && mf.sandbox?.canReadForeignMindMemory === false) {
        pass(`外部游戏 ${mf.gameId} (${mf.engine}) 通过协议 v2.0 与沙箱校验`);
      } else {
        fail(`外部游戏 ${ent.name} Manifest 未满足协议 v2.0 或沙箱禁令`);
      }
    } catch (err) {
      fail(`外部游戏 ${ent.name} Manifest JSON 解析失败: ${err.message}`);
    }
  }
} else {
  warn('未发现 external-games/ 目录');
}

// 5. 部署与 CI 关键文件检测
for (const rel of ['platform-hub-server.mjs', 'platform-session-bridge.js', 'platform-voice-engine.js', 'deploy/Dockerfile', 'deploy/nginx.conf', '.github/workflows/ci.yml']) {
  if (fs.existsSync(path.join(ROOT, rel))) pass(`核心运行/部署文件就绪: ${rel}`);
  else warn(`缺少可选部署文件: ${rel}`);
}

console.log('\n---------------------------------------------------------------');
console.log(`体检结果：失败 ${failures} 项 ｜ 警告 ${warnings} 项`);
console.log('---------------------------------------------------------------\n');
if (failures > 0) process.exit(1);
