import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dir, '..', '..', '..');
export const DATA_DIR = process.env.ARENA_DATA_DIR ? path.resolve(process.env.ARENA_DATA_DIR) : path.resolve(PROJECT_ROOT, '.arena-data');
export const UGC_DIR = path.join(DATA_DIR, 'ugc-games');
fs.mkdirSync(UGC_DIR, { recursive: true });

// Zero hardcoded secret salt: use env ARENA_VAULT_SECRET or auto-generate per-install 32-byte key file
function loadOrCreateVaultSecret() {
  if (process.env.ARENA_VAULT_SECRET && process.env.ARENA_VAULT_SECRET.length >= 16) {
    return process.env.ARENA_VAULT_SECRET;
  }
  const keyFile = path.join(DATA_DIR, '.vault.key');
  try {
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const fresh = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyFile, fresh, { encoding: 'utf-8', mode: 0o600 });
    return fresh;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

export const CONFIG = {
  PORT: Number(process.env.PORT || 8788),
  HOST: process.env.HOST || '0.0.0.0',
  VERSION: '2.2.14-web',
  CORS_ORIGIN: process.env.ARENA_CORS_ORIGIN || '*',
  SANDBOX_ORIGIN: (process.env.ARENA_SANDBOX_ORIGIN || '').replace(/\/+$/, ''),
  DATABASE_URL: process.env.DATABASE_URL || '',
  REDIS_URL: process.env.REDIS_URL || '',
  VAULT_SECRET: loadOrCreateVaultSecret(),
  MAX_BODY_BYTES: Number(process.env.ARENA_MAX_BODY_BYTES || 4 * 1024 * 1024),
  AI_MAX_CALLS_PER_MIN: Number(process.env.ARENA_AI_MAX_CALLS_PER_MIN || 180),
  ROOM_RECONNECT_GRACE_MS: Number(process.env.ARENA_RECONNECT_GRACE_MS || 60_000),
  ROOM_IDLE_TTL_MS: Number(process.env.ARENA_ROOM_IDLE_TTL_MS || 300_000),
  DEFAULT_SIGNUP_CREDITS: Number(process.env.ARENA_SIGNUP_CREDITS || 500),
  PLATFORM_FAST_MODEL: {
    baseUrl: process.env.ARENA_FAST_API_URL || '',
    apiKey: process.env.ARENA_FAST_API_KEY || '',
    model: process.env.ARENA_FAST_MODEL || 'deepseek-flash',
    backupBaseUrl: process.env.ARENA_FAST_BACKUP_URL || '',
    backupApiKey: process.env.ARENA_FAST_BACKUP_KEY || '',
    backupModel: process.env.ARENA_FAST_BACKUP_MODEL || '',
  },
  PLATFORM_SLOW_MODEL: {
    baseUrl: process.env.ARENA_SLOW_API_URL || '',
    apiKey: process.env.ARENA_SLOW_API_KEY || '',
    model: process.env.ARENA_SLOW_MODEL || 'gpt-6.2-sol',
    backupBaseUrl: process.env.ARENA_SLOW_BACKUP_URL || '',
    backupApiKey: process.env.ARENA_SLOW_BACKUP_KEY || '',
    backupModel: process.env.ARENA_SLOW_BACKUP_MODEL || '',
  },
};
