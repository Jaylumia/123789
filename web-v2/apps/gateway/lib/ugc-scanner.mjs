import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { UGC_DIR } from './config.mjs';
import { getStore, saveTable } from './storage.mjs';

const FORBIDDEN_EXTS = new Set(['.exe', '.dll', '.bat', '.cmd', '.ps1', '.sh', '.msi', '.so', '.dylib', '.php', '.py']);
const ALLOWED_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.mp3', '.ogg', '.wav']);
const DANGEROUS_PATTERNS = [
  { name: 'PARENT_COOKIE_ACCESS', rx: /document\.cookie|window\.top\.localStorage|window\.parent\.localStorage/i },
  { name: 'DIRECT_EVAL_OBFUSCATION', rx: /\bFunction\s*\(\s*['"]return\s+this/i },
];

export function validateUgcBundle({ manifest, files }) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') errors.push('缺少 manifest 对象');
  const gameId = String(manifest?.gameId || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{3,40}$/.test(gameId)) errors.push('gameId 必须为 3~40 位小写字母/数字/短横线');
  if (!manifest?.displayName || String(manifest.displayName).trim().length < 2) errors.push('缺少游戏显示名称 displayName');
  if (!Array.isArray(files) || files.length === 0) errors.push('文件列表不能为空');
  if (files && files.length > 40) errors.push('单次提交最多包含 40 个文件');

  let totalBytes = 0;
  let hasEntry = false;
  const entryFile = String(manifest?.entryFile || 'index.html').replace(/^\/+/, '');
  const sanitizedFiles = [];

  for (const f of files || []) {
    const rel = String(f.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel || rel.includes('..') || rel.includes('\0') || path.isAbsolute(rel)) {
      errors.push(`路径穿越拦截 (Zip-Slip): ${f.path}`);
      continue;
    }
    const ext = path.extname(rel).toLowerCase();
    if (FORBIDDEN_EXTS.has(ext)) { errors.push(`禁止上传可执行或服务端脚本文件: ${rel}`); continue; }
    if (!ALLOWED_EXTS.has(ext)) { errors.push(`不支持的文件类型: ${rel}`); continue; }

    const buf = f.encoding === 'base64' ? Buffer.from(String(f.content || ''), 'base64') : Buffer.from(String(f.content || ''), 'utf-8');
    totalBytes += buf.length;
    if (totalBytes > 8 * 1024 * 1024) { errors.push('单游戏包体超过 8MB 网页上传上限'); break; }

    if (['.html', '.js', '.mjs'].includes(ext)) {
      const txt = buf.toString('utf-8');
      for (const rule of DANGEROUS_PATTERNS) {
        if (rule.rx.test(txt)) errors.push(`安全扫描拦截 [${rule.name}] 于 ${rel}`);
      }
    }
    if (rel === entryFile) hasEntry = true;
    sanitizedFiles.push({ rel, buf, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
  }
  if (!hasEntry) errors.push(`未找到入口文件: ${entryFile}`);
  return { ok: errors.length === 0, errors, gameId, entryFile, totalBytes, sanitizedFiles };
}

export function publishUgcGame({ manifest, files, authorUserId = 'community', authorName = '创作者' }) {
  const check = validateUgcBundle({ manifest, files });
  if (!check.ok) return check;

  const store = getStore();
  if (store.games.some((g) => g.gameId === check.gameId && g.isOfficial)) {
    return { ok: false, errors: [`不可覆盖官方内置游戏 ID: ${check.gameId}`] };
  }

  const destDir = path.resolve(UGC_DIR, check.gameId);
  if (!destDir.startsWith(UGC_DIR + path.sep)) return { ok: false, errors: ['非法部署目录'] };
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });

  for (const f of check.sanitizedFiles) {
    const abs = path.resolve(destDir, f.rel);
    if (!abs.startsWith(destDir + path.sep)) return { ok: false, errors: [`非法路径: ${f.rel}`] };
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.buf);
  }

  const gameRec = {
    gameId: check.gameId,
    displayName: String(manifest.displayName).trim().slice(0, 48),
    category: ['RACING', 'FIGHTER', 'RPG', 'STRATEGY', 'UGC'].includes(manifest.category) ? manifest.category : 'UGC',
    version: String(manifest.version || '1.0.0').slice(0, 16),
    coverEmoji: String(manifest.coverEmoji || '🕹').slice(0, 4),
    description: String(manifest.description || '社区创作者上传的 HTML5 AI 互动游戏').slice(0, 180),
    entryUrl: `/ugc-games/${check.gameId}/${check.entryFile}`,
    minSlots: Math.max(1, Number(manifest.minSlots || 1)),
    maxSlots: Math.max(1, Math.min(8, Number(manifest.maxSlots || 4))),
    defaultTier: manifest.defaultTier === 'slow' ? 'slow' : 'fast',
    isOfficial: false,
    authorUserId,
    authorName,
    playCount: 0,
    tags: ['社区UGC', '已过安检', manifest.defaultTier === 'slow' ? '慢脑推理' : '快脑实时'],
    sizeBytes: check.totalBytes,
    publishedAt: new Date().toISOString(),
  };

  store.games = store.games.filter((g) => g.gameId !== check.gameId);
  store.games.push(gameRec);
  saveTable('games');
  return { ok: true, game: gameRec, fileCount: check.sanitizedFiles.length, totalBytes: check.totalBytes };
}
