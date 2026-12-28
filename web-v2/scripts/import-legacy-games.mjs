/**
 * One-Click Importer for the 4 Original Games into Browser Sandbox Platform
 * Usage:
 *   node scripts/import-legacy-games.mjs "C:\Users\jay02\Documents\Codex\2026-12-22\agent-mcp-kof97-agent\work\123789"
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const DEFAULT_SRC = 'C:\\Users\\jay02\\Documents\\Codex\\2026-12-22\\agent-mcp-kof97-agent\\work\\123789';
const srcDir = path.resolve(process.argv[2] || DEFAULT_SRC);

const TARGETS = [
  { gameId: 'ai-werewolf',       file: 'ai-werewolf-arena.html' },
  { gameId: 'wuxia-3d',          file: 'wuxia-sky-platform-3d-v3-grand.html' },
  { gameId: 'legion-td-3d',      file: 'legion-td-3d.html' },
  { gameId: 'zombie-shelter-3d', file: 'zombie-shelter-3d.html' },
];

console.log(`📂 源目录: ${srcDir}`);
if (!fs.existsSync(srcDir)) {
  console.error(`❌ 未找到源目录: ${srcDir}`);
  console.error('请传入存放原有 4 款游戏 HTML 的文件夹路径，例如：');
  console.error('  node scripts/import-legacy-games.mjs "D:\\path\\to\\your\\games"');
  process.exit(1);
}

let imported = 0;
const missing = [];
for (const t of TARGETS) {
  const srcPath = path.join(srcDir, t.file);
  if (!fs.existsSync(srcPath)) {
    missing.push(t.file);
    console.log(`  ⚠ 跳过 ${t.gameId}：未找到 ${t.file}`);
    continue;
  }
  let html = fs.readFileSync(srcPath, 'utf-8');
  html = html.replace(/<script[^>]*src=["']\/?platform-(?:voice-engine|m5-client|session-bridge)\.js["'][^>]*><\/script>/gi, '');
  const inj = [];
  if (!html.includes('/sdk/personality-core.js')) inj.push('<script src="/sdk/personality-core.js"></script>');
  if (!html.includes('/sdk/arena-web-sdk.js')) inj.push('<script src="/sdk/arena-web-sdk.js"></script>');
  if (!html.includes('/sdk/legacy-game-adapter.js')) inj.push('<script src="/sdk/legacy-game-adapter.js"></script>');
  if (inj.length) {
    html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${inj.join('\n')}`);
  }
  const cdns = [...new Set((html.match(/https?:\/\/[^"'\s>]+/g) || []).map((u) => { try { return new URL(u).origin; } catch { return ''; } }).filter(Boolean))];
  if (cdns.length) console.log(`    🌐 外部依赖源: ${cdns.join(', ')}`);
  const rx = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m; let idx = 0;
  while ((m = rx.exec(html)) !== null) {
    idx++;
    new vm.Script(m[1], { filename: `${t.file}#script${idx}` });
  }
  const destDir = path.join(ROOT, 'games', t.gameId);
  fs.mkdirSync(destDir, { recursive: true });
  fs.writeFileSync(path.join(destDir, t.file), html, 'utf-8');
  imported++;
  console.log(`  ✅ 已导入并完成浏览器沙箱适配: ${t.gameId} -> games/${t.gameId}/${t.file} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
}
console.log(`\n🎉 导入完成：成功 ${imported}/4 款。${missing.length ? `缺失: ${missing.join(', ')}` : '全部 6 款原版游戏均已就绪！'}`);
