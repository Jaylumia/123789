import crypto from 'node:crypto';
import { z } from 'zod';

export const RELEASE_VERSION = '1.0.0';

export const BackupBundleSchema = z
  .object({
    releaseVersion: z.string().min(1),
    createdAt: z.string().min(1),
    checksumSha256: z.string().length(64),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();

export type ArenaBackupBundle = z.infer<typeof BackupBundleSchema>;

/**
 * 创建带 SHA-256 完整性校验和的平台数据备份包（支持全量角色、Mind、关系账本与天梯榜）
 */
export function createSignedBackupBundle(payload: Record<string, unknown>): ArenaBackupBundle {
  const canonical = JSON.stringify(payload);
  const checksumSha256 = crypto.createHash('sha256').update(canonical).digest('hex');
  return {
    releaseVersion: RELEASE_VERSION,
    createdAt: new Date().toISOString(),
    checksumSha256,
    payload,
  };
}

/**
 * 校验备份包结构与 SHA-256 防篡改完整性，校验失败拒绝恢复
 */
export function verifyBackupBundle(raw: unknown): {
  valid: boolean;
  bundle?: ArenaBackupBundle;
  error?: string;
} {
  const parsed = BackupBundleSchema.safeParse(raw);
  if (!parsed.success) {
    return { valid: false, error: 'INVALID_BACKUP_SCHEMA' };
  }
  const canonical = JSON.stringify(parsed.data.payload);
  const expected = crypto.createHash('sha256').update(canonical).digest('hex');
  const a = Buffer.from(parsed.data.checksumSha256, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, error: 'CHECKSUM_MISMATCH' };
  }
  return { valid: true, bundle: parsed.data };
}

export interface HealthProbeStatus {
  status: 'ok' | 'degraded';
  version: string;
  storageDriver: string;
  uptimeSec: number;
  activeRooms: number;
  openCircuits: number;
  memoryRssMb: number;
}

export function buildHealthProbe(params: {
  storageDriver: string;
  startedAtMs: number;
  activeRooms: number;
  openCircuits: number;
  nowMs?: number;
}): HealthProbeStatus {
  const now = params.nowMs ?? Date.now();
  const rssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
  return {
    status: params.openCircuits > 0 ? 'degraded' : 'ok',
    version: RELEASE_VERSION,
    storageDriver: params.storageDriver,
    uptimeSec: Math.max(0, Math.floor((now - params.startedAtMs) / 1000)),
    activeRooms: params.activeRooms,
    openCircuits: params.openCircuits,
    memoryRssMb: rssMb,
  };
}
