/**
 * Stage 2: Production Auth, Scrypt Password Hashing, HttpOnly Cookie + HS256 JWT,
 * and Dual-Track Key Vault (BYOK Session-Only OR KMS-Encrypted Cloud Vault)
 */
import crypto from 'node:crypto';
import { CONFIG } from './config.mjs';
import { getStore, saveTable } from './storage.mjs';

const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [alg, salt, hex] = String(storedHash || '').split(':');
  if (alg !== 'scrypt' || !salt || !hex) return false;
  const derived = crypto.scryptSync(String(password), salt, 32);
  const target = Buffer.from(hex, 'hex');
  return derived.length === target.length && crypto.timingSafeEqual(derived, target);
}

export function encryptSecret(plain) {
  const key = crypto.createHash('sha256').update(CONFIG.VAULT_SECRET).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf-8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(cipherText) {
  const [ivHex, tagHex, encHex] = String(cipherText || '').split(':');
  if (!ivHex || !tagHex || !encHex) return '';
  const key = crypto.createHash('sha256').update(CONFIG.VAULT_SECRET).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]).toString('utf-8');
}

export function issueJwt(user, ttlSec = 86400 * 7) {
  const now = Math.floor(Date.now() / 1000);
  const hdr = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const pay = b64u(JSON.stringify({ sub: user.id, email: user.email, username: user.username, role: user.role, iat: now, exp: now + ttlSec }));
  const sig = b64u(crypto.createHmac('sha256', CONFIG.VAULT_SECRET).update(`${hdr}.${pay}`).digest());
  return `${hdr}.${pay}.${sig}`;
}

export function verifyJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const expected = b64u(crypto.createHmac('sha256', CONFIG.VAULT_SECRET).update(`${parts[0]}.${parts[1]}`).digest());
  if (parts[2] !== expected) return null;
  try {
    const pad = '='.repeat((4 - (parts[1].length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf-8'));
    return payload.exp > Math.floor(Date.now() / 1000) ? payload : null;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const out = {};
  const raw = String(req.headers?.cookie || '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function setAuthCookieHeader(token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `arena_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${86400 * 7}${secure}`;
}

export function clearAuthCookieHeader() {
  return 'arena_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

export function getRequestUser(req) {
  const auth = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const cookies = parseCookies(req);
  const tok = auth || cookies.arena_token || '';
  if (!tok) return null;
  const payload = verifyJwt(tok);
  if (!payload) return null;
  const user = getStore().users.find((u) => u.id === payload.sub);
  return user || null;
}

export function sanitizeUser(u) {
  if (!u) return null;
  const vaultPresets = (u.modelPresets || []).map(({ id, presetName, baseUrl, model, tier, maskedKey }) => ({
    id, presetName, baseUrl, model, tier: tier || 'auto', maskedKey,
  }));
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    role: u.role,
    credits: u.credits,
    dualDefaults: u.dualDefaults || { fastPresetId: '', slowPresetId: '' },
    modelPresets: vaultPresets,
    createdAt: u.createdAt,
  };
}

export function registerUser({ email, username, password }) {
  const normEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(username || '').trim().slice(0, 24);
  const pwd = String(password || '');
  if (!normEmail || !normEmail.includes('@')) throw new Error('请输入有效邮箱');
  if (!cleanName || cleanName.length < 2) throw new Error('昵称至少需要 2 个字符');
  if (pwd.length < 6) throw new Error('密码至少需要 6 位');

  const store = getStore();
  if (store.users.some((u) => u.email === normEmail)) throw new Error('该邮箱已注册，请直接登录');
  const user = {
    id: `u_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    email: normEmail,
    username: cleanName,
    passwordHash: hashPassword(pwd),
    role: store.users.length === 0 ? 'ADMIN' : 'PLAYER',
    credits: CONFIG.DEFAULT_SIGNUP_CREDITS,
    modelPresets: [],
    dualDefaults: { fastPresetId: '', slowPresetId: '' },
    createdAt: new Date().toISOString(),
  };
  store.users.push(user);
  saveTable('users');
  return user;
}

export function loginUser({ email, password }) {
  const normEmail = String(email || '').trim().toLowerCase();
  const user = getStore().users.find((u) => u.email === normEmail);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new Error('邮箱或密码错误');
  }
  return user;
}

export function saveUserModelPreset(user, body) {
  if (!body.baseUrl || !body.model) throw new Error('缺少 Base URL 或 Model');
  const rawKey = String(body.apiKey || '').trim();
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost|192\.168\.|10\.)/i.test(String(body.baseUrl));
  if (!rawKey && !isLocal) throw new Error('云端模型必须提供 API Key');
  const finalKey = rawKey || 'local-edge-key';
  const masked = finalKey.length <= 8 ? '****' : `${finalKey.slice(0, 4)}****${finalKey.slice(-4)}`;
  const tier = ['fast', 'slow', 'auto'].includes(body.tier) ? body.tier : 'auto';
  const rec = {
    id: body.id || `mp_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
    presetName: String(body.presetName || body.model).slice(0, 40),
    baseUrl: String(body.baseUrl).trim(),
    model: String(body.model).trim(),
    tier,
    encApiKey: encryptSecret(finalKey),
    maskedKey: masked,
  };
  user.modelPresets = (user.modelPresets || []).filter((p) => p.id !== rec.id);
  user.modelPresets.push(rec);
  if (!user.dualDefaults) user.dualDefaults = { fastPresetId: '', slowPresetId: '' };
  if (tier === 'fast' && !user.dualDefaults.fastPresetId) user.dualDefaults.fastPresetId = rec.id;
  if (tier === 'slow' && !user.dualDefaults.slowPresetId) user.dualDefaults.slowPresetId = rec.id;
  saveTable('users');
  return { id: rec.id, presetName: rec.presetName, baseUrl: rec.baseUrl, model: rec.model, tier: rec.tier, maskedKey: rec.maskedKey };
}

export function resolveUserPreset(user, presetId) {
  if (!user || !presetId) return null;
  const p = (user.modelPresets || []).find((x) => x.id === presetId);
  if (!p) return null;
  return { baseUrl: p.baseUrl, model: p.model, apiKey: decryptSecret(p.encApiKey), tier: p.tier };
}
