#!/usr/bin/env node
/**
 * Agent Arena 轻量 .arena 卡带打包与公网商店上传 CLI (v2.0)
 * 用法：
 *   node scripts/pack-arena-game.mjs external-games/cyber-dice-duel
 *   node scripts/pack-arena-game.mjs external-games/my-web-game --upload=http://127.0.0.1:8788
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const CARTRIDGE_MAGIC = Buffer.from('ARENAPKG\x02', 'utf-8');
const WEB_FORBIDDEN_EXT = new Set(['.exe', '.dll', '.bat', '.cmd', '.ps1', '.sh', '.msi', '.so', '.dylib']);

const args = process.argv.slice(2);
const targetArg = args.find((a) => !a.startsWith('--'));
const uploadFlag = args.find((a) => a.startsWith('--upload='));
const uploadBase = uploadFlag ? uploadFlag.slice('--upload='.length).replace(/\/+$/, '') : null;

if (!targetArg) {
  console.error('❌ 用法: node scripts/pack-arena-game.mjs <游戏目录> [--upload=http://127.0.0.1:8788]');
  process.exit(1);
}

const gameDir = path.resolve(process.cwd(), targetArg);
const manifestPath = path.join(gameDir, 'arena-game.manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.error(`❌ 未找到声明文件: ${manifestPath}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
if (!manifest.gameId || !/^[a-z0-9-]{3,48}$/.test(manifest.gameId) || manifest.protocolVersion !== '2.0.0') {
  console.error('❌ Manifest 校验失败：protocolVersion 必须为 2.0.0 且 gameId 仅允许小写字母/数字/连字符');
  process.exit(1);
}
if (manifest.sandbox?.canMutateCharacterDna !== false || manifest.sandbox?.canReadForeignMindMemory !== false) {
  console.error('❌ 沙箱安全校验失败：第三方游戏禁止篡改角色 DNA 或读取他人私有记忆！');
  process.exit(1);
}

function walkFiles(dir, acc = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', '__pycache__'].includes(ent.name) || ent.name.endsWith('.arena') || ent.name.endsWith('.arena-pkg.json')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, acc);
    else if (ent.isFile()) acc.push(full);
  }
  return acc.sort();
}

const files = [];
let rawBytes = 0;
const hashObj = crypto.createHash('sha256');
hashObj.update(JSON.stringify(manifest));

for (const abs of walkFiles(gameDir)) {
  const relPath = path.relative(gameDir, abs).replace(/\\/g, '/');
  const ext = path.extname(relPath).toLowerCase();
  if (manifest.engine === 'web' && WEB_FORBIDDEN_EXT.has(ext)) {
    console.error(`❌ 安全拦截：Web 卡带禁止包含原生二进制或脚本文件 (${relPath})`);
    process.exit(1);
  }
  const buf = fs.readFileSync(abs);
  rawBytes += buf.length;
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  files.push({ relPath, sizeBytes: buf.length, sha256, contentBase64: buf.toString('base64') });
  hashObj.update(`|${relPath}:${buf.length}:${sha256}`);
}

const bundleSha256 = hashObj.digest('hex');
const payload = {
  format: 'agent-arena-cartridge/2.0',
  packedAt: new Date().toISOString(),
  manifest,
  files,
  bundleSha256,
};

const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf-8'), { level: 9 });
const archiveBuf = Buffer.concat([CARTRIDGE_MAGIC, compressed]);
const archiveSha256 = crypto.createHash('sha256').update(archiveBuf).digest('hex');

const outDir = path.resolve(process.cwd(), 'dist-cartridges');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `${manifest.gameId}-${manifest.version || '1.0.0'}.arena`);
fs.writeFileSync(outFile, archiveBuf);

console.log(`✅ .arena 轻量卡带打包成功！`);
console.log(`   - 输出文件: ${outFile}`);
console.log(`   - 文件数量: ${files.length} ｜ 原始 ${(rawBytes / 1024).toFixed(1)} KB -> 压缩后 ${(archiveBuf.length / 1024).toFixed(1)} KB`);
console.log(`   - SHA-256 : ${archiveSha256}`);

if (uploadBase) {
  console.log(`📤 正在上传卡带至商店：${uploadBase}/api/store/upload ...`);
  const resp = await fetch(`${uploadBase}/api/store/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: path.basename(outFile),
      archiveBase64: archiveBuf.toString('base64'),
    }),
  });
  const data = await resp.json();
  if (!resp.ok || !data.ok) {
    console.error(`❌ 商店上传失败: ${data.error || resp.status}`);
    process.exit(1);
  }
  console.log(`🎉 商店上架成功！gameId=${data.entry.gameId} v${data.entry.version} (${(data.entry.sizeBytes / 1024).toFixed(1)} KB)`);
}
