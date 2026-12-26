import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  UniversalGameManifest,
  UniversalGameManifestSchema,
} from './dynamic-protocol.js';

export const CARTRIDGE_MAGIC = Buffer.from('ARENAPKG\x02', 'utf-8'); // 9 bytes magic header
export const MAX_CARTRIDGE_BYTES = 25 * 1024 * 1024; // 25MB limit for lightweight cartridges

const WEB_FORBIDDEN_EXTENSIONS = new Set([
  '.exe', '.dll', '.bat', '.cmd', '.ps1', '.sh', '.msi', '.so', '.dylib', '.com',
]);

export interface CartridgeFileEntry {
  relPath: string;
  sizeBytes: number;
  sha256: string;
  contentBase64: string;
}

export interface CartridgePayload {
  format: 'agent-arena-cartridge/2.0';
  packedAt: string;
  manifest: UniversalGameManifest;
  files: CartridgeFileEntry[];
  bundleSha256: string;
}

export interface PackedCartridgeSummary {
  gameId: string;
  displayName: string;
  version: string;
  engine: UniversalGameManifest['engine'];
  fileCount: number;
  rawBytes: number;
  compressedBytes: number;
  bundleSha256: string;
  archiveSha256: string;
  buffer: Buffer;
}

export function normalizeSafeRelativePath(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (
    !normalized ||
    normalized.includes('\0') ||
    path.isAbsolute(normalized) ||
    normalized.split('/').some((seg) => seg === '..' || seg === '.')
  ) {
    throw new Error(`UNSAFE_CARTRIDGE_PATH:${relPath}`);
  }
  return normalized;
}

function collectDirectoryFiles(rootDir: string, curDir = rootDir, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
    if (
      entry.name === '.git' ||
      entry.name === 'node_modules' ||
      entry.name === '__pycache__' ||
      entry.name.endsWith('.arena') ||
      entry.name.endsWith('.arena-pkg.json')
    ) {
      continue;
    }
    const full = path.join(curDir, entry.name);
    if (entry.isDirectory()) {
      collectDirectoryFiles(rootDir, full, acc);
    } else if (entry.isFile()) {
      acc.push(full);
    }
  }
  return acc.sort();
}

function computeBundleDigest(manifest: UniversalGameManifest, files: CartridgeFileEntry[]): string {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(manifest));
  for (const f of files) {
    hash.update(`|${f.relPath}:${f.sizeBytes}:${f.sha256}`);
  }
  return hash.digest('hex');
}

/**
 * 将本地游戏目录打包为单个二进制 .arena 卡带（内置 Manifest v2.0 沙箱校验 + 逐文件 SHA-256 + gzip 压缩）
 */
export function packCartridgeDirectory(gameDir: string, outFilePath?: string): PackedCartridgeSummary {
  const absDir = path.resolve(gameDir);
  const manifestPath = path.join(absDir, 'arena-game.manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`MISSING_MANIFEST:${manifestPath}`);
  }

  const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as unknown;
  const manifest = UniversalGameManifestSchema.parse(rawManifest);

  const absFiles = collectDirectoryFiles(absDir);
  const entries: CartridgeFileEntry[] = [];
  let rawBytes = 0;

  for (const absFile of absFiles) {
    const relPath = normalizeSafeRelativePath(path.relative(absDir, absFile));
    const ext = path.extname(relPath).toLowerCase();
    if (manifest.engine === 'web' && WEB_FORBIDDEN_EXTENSIONS.has(ext)) {
      throw new Error(`WEB_CARTRIDGE_FORBIDDEN_BINARY:${relPath}`);
    }
    const data = fs.readFileSync(absFile);
    rawBytes += data.length;
    if (rawBytes > MAX_CARTRIDGE_BYTES) {
      throw new Error(`CARTRIDGE_TOO_LARGE:${rawBytes}`);
    }
    entries.push({
      relPath,
      sizeBytes: data.length,
      sha256: crypto.createHash('sha256').update(data).digest('hex'),
      contentBase64: data.toString('base64'),
    });
  }

  const bundleSha256 = computeBundleDigest(manifest, entries);
  const payload: CartridgePayload = {
    format: 'agent-arena-cartridge/2.0',
    packedAt: new Date().toISOString(),
    manifest,
    files: entries,
    bundleSha256,
  };

  const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf-8'), { level: 9 });
  const buffer = Buffer.concat([CARTRIDGE_MAGIC, compressed]);
  const archiveSha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  if (outFilePath) {
    const absOut = path.resolve(outFilePath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, buffer);
  }

  return {
    gameId: manifest.gameId,
    displayName: manifest.displayName,
    version: manifest.version,
    engine: manifest.engine,
    fileCount: entries.length,
    rawBytes,
    compressedBytes: buffer.length,
    bundleSha256,
    archiveSha256,
    buffer,
  };
}

/**
 * 解析并深度校验 .arena 卡带（魔数 + gzip + Manifest v2.0 沙箱 + 逐文件 SHA-256 + 路径安全）
 */
export function inspectAndVerifyCartridge(archiveBuffer: Buffer): {
  manifest: UniversalGameManifest;
  files: CartridgeFileEntry[];
  bundleSha256: string;
  archiveSha256: string;
  packedAt: string;
} {
  if (archiveBuffer.length < CARTRIDGE_MAGIC.length + 10) {
    throw new Error('INVALID_CARTRIDGE_TOO_SHORT');
  }
  const head = archiveBuffer.subarray(0, CARTRIDGE_MAGIC.length);
  if (!head.equals(CARTRIDGE_MAGIC)) {
    throw new Error('INVALID_CARTRIDGE_MAGIC');
  }

  const jsonBytes = zlib.gunzipSync(archiveBuffer.subarray(CARTRIDGE_MAGIC.length));
  const payload = JSON.parse(jsonBytes.toString('utf-8')) as CartridgePayload;
  if (payload.format !== 'agent-arena-cartridge/2.0' || !Array.isArray(payload.files)) {
    throw new Error('UNSUPPORTED_CARTRIDGE_FORMAT');
  }

  const manifest = UniversalGameManifestSchema.parse(payload.manifest);
  const verifiedFiles: CartridgeFileEntry[] = [];

  for (const f of payload.files) {
    const safeRel = normalizeSafeRelativePath(f.relPath);
    const ext = path.extname(safeRel).toLowerCase();
    if (manifest.engine === 'web' && WEB_FORBIDDEN_EXTENSIONS.has(ext)) {
      throw new Error(`WEB_CARTRIDGE_FORBIDDEN_BINARY:${safeRel}`);
    }
    const data = Buffer.from(f.contentBase64, 'base64');
    const actualHash = crypto.createHash('sha256').update(data).digest('hex');
    if (actualHash !== f.sha256 || data.length !== f.sizeBytes) {
      throw new Error(`FILE_CHECKSUM_MISMATCH:${safeRel}`);
    }
    verifiedFiles.push({ ...f, relPath: safeRel });
  }

  const expectedBundleHash = computeBundleDigest(manifest, verifiedFiles);
  if (expectedBundleHash !== payload.bundleSha256) {
    throw new Error('BUNDLE_CHECKSUM_MISMATCH');
  }

  return {
    manifest,
    files: verifiedFiles,
    bundleSha256: payload.bundleSha256,
    archiveSha256: crypto.createHash('sha256').update(archiveBuffer).digest('hex'),
    packedAt: payload.packedAt,
  };
}

/**
 * 安全解包安装 .arena 卡带至目标目录（原子替换，防止旧版本残留与路径穿越）
 */
export function unpackCartridgeToDir(
  archiveBuffer: Buffer,
  installBaseDir: string
): {
  manifest: UniversalGameManifest;
  installDir: string;
  fileCount: number;
  bundleSha256: string;
  archiveSha256: string;
} {
  const verified = inspectAndVerifyCartridge(archiveBuffer);
  const baseAbs = path.resolve(installBaseDir);
  const finalDir = path.resolve(baseAbs, verified.manifest.gameId);
  if (!finalDir.startsWith(baseAbs + path.sep) && finalDir !== baseAbs) {
    throw new Error('UNSAFE_INSTALL_DIR');
  }

  const stageDir = `${finalDir}.staging_${Date.now().toString(36)}`;
  fs.mkdirSync(stageDir, { recursive: true });
  try {
    for (const f of verified.files) {
      const dest = path.resolve(stageDir, f.relPath);
      if (!dest.startsWith(stageDir + path.sep)) {
        throw new Error(`PATH_TRAVERSAL_BLOCKED:${f.relPath}`);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.from(f.contentBase64, 'base64'));
    }
    if (fs.existsSync(finalDir)) {
      fs.rmSync(finalDir, { recursive: true, force: true });
    }
    fs.renameSync(stageDir, finalDir);
  } catch (err) {
    fs.rmSync(stageDir, { recursive: true, force: true });
    throw err;
  }

  return {
    manifest: verified.manifest,
    installDir: finalDir,
    fileCount: verified.files.length,
    bundleSha256: verified.bundleSha256,
    archiveSha256: verified.archiveSha256,
  };
}

/**
 * 简单 SemVer 比较：若 remote > installed 返回 1，相等返回 0，否则 -1
 */
export function compareSemver(remoteVer: string, installedVer: string): 1 | 0 | -1 {
  const parse = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('.')
      .map((x) => Number.parseInt(x, 10) || 0);
  const r = parse(remoteVer);
  const i = parse(installedVer);
  for (let k = 0; k < 3; k++) {
    const rv = r[k] ?? 0;
    const iv = i[k] ?? 0;
    if (rv > iv) return 1;
    if (rv < iv) return -1;
  }
  return 0;
}
