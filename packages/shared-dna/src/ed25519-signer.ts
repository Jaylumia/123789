import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  KeyObject,
  sign as cryptoSign,
  verify as cryptoVerify,
} from 'node:crypto';

export const ED25519_ALG = 'ED25519-V1' as const;

export const SIGNED_WHITELIST_FIELDS = [
  'character_id',
  'schema_version',
  'generator_version',
  'char_seed',
  'dna',
] as const;

export interface CharacterSignature {
  alg: string;
  key_id: string;
  value: string;
}

export interface SignableCharacterPayload {
  character_id: string;
  schema_version: string;
  generator_version: string;
  char_seed: string;
  dna: Record<string, unknown>;
}

export interface CharacterSignerPort {
  sign(payload: SignableCharacterPayload): CharacterSignature;
  verify(payload: SignableCharacterPayload, signature: CharacterSignature): boolean;
}

export interface Ed25519KeyPairPem {
  keyId: string;
  publicKeyPem: string;
  privateKeyPem: string;
}

/**
 * 递归字典序规范化 JSON 序列化（确保跨语言/跨节点字节级一致）
 */
export function canonicalizeForSignature(payload: SignableCharacterPayload): Buffer {
  const whitelisted: Record<string, unknown> = {
    character_id: payload.character_id,
    schema_version: payload.schema_version,
    generator_version: payload.generator_version,
    char_seed: payload.char_seed,
    dna: payload.dna,
  };

  const sortRec = (val: unknown): unknown => {
    if (Array.isArray(val)) return val.map(sortRec);
    if (val !== null && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(obj).sort()) {
        sorted[k] = sortRec(obj[k]);
      }
      return sorted;
    }
    return val;
  };

  return Buffer.from(JSON.stringify(sortRec(whitelisted)), 'utf-8');
}

/**
 * 生成一组新的 Ed25519 平台签发密钥对（私钥仅留平台服务端，公钥可公开发布给所有第三方 UGC 游戏）
 */
export function generateEd25519KeyPair(keyId: string): Ed25519KeyPairPem {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    keyId,
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

/**
 * 平台服务端 Ed25519 非对称签名器：
 * - 支持多 key_id 轮换（activeKeyId 签发，publicKeyring 验证历史与当前角色）
 * - 第三方 UGC 游戏绝对不需要持有私钥，只需公钥即可离线验真
 */
export class Ed25519CharacterSigner implements CharacterSignerPort {
  private readonly activeKeyId: string;
  private readonly activePrivateKey: KeyObject;
  private readonly publicKeyring = new Map<string, KeyObject>();

  constructor(options: {
    activeKeyId: string;
    activePrivateKeyPem: string;
    publicKeyringPem: Record<string, string>;
  }) {
    this.activeKeyId = options.activeKeyId;
    this.activePrivateKey = createPrivateKey(options.activePrivateKeyPem);
    for (const [kid, pem] of Object.entries(options.publicKeyringPem)) {
      this.publicKeyring.set(kid, createPublicKey(pem));
    }
    if (!this.publicKeyring.has(this.activeKeyId)) {
      this.publicKeyring.set(this.activeKeyId, createPublicKey(this.activePrivateKey));
    }
  }

  public sign(payload: SignableCharacterPayload): CharacterSignature {
    const data = canonicalizeForSignature(payload);
    const sigBuf = cryptoSign(null, data, this.activePrivateKey);
    return {
      alg: ED25519_ALG,
      key_id: this.activeKeyId,
      value: sigBuf.toString('base64url'),
    };
  }

  public verify(payload: SignableCharacterPayload, signature: CharacterSignature): boolean {
    if (signature.alg !== ED25519_ALG) return false;
    const pubKey = this.publicKeyring.get(signature.key_id);
    if (!pubKey) return false;
    try {
      const data = canonicalizeForSignature(payload);
      const sigBuf = Buffer.from(signature.value, 'base64url');
      return cryptoVerify(null, data, pubKey, sigBuf);
    } catch {
      return false;
    }
  }

  /**
   * 导出公开 JWKS / PEM 公钥环，供第三方游戏 SDK 拉取缓存
   */
  public exportPublicKeyringPem(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [kid, keyObj] of this.publicKeyring.entries()) {
      out[kid] = keyObj.export({ type: 'spki', format: 'pem' }).toString();
    }
    return out;
  }
}

/**
 * 第三方 UGC 游戏专用只读验签器（仅需公钥环，无私钥泄露风险）
 */
export class Ed25519PublicVerifier {
  private readonly publicKeyring = new Map<string, KeyObject>();

  constructor(publicKeyringPem: Record<string, string>) {
    for (const [kid, pem] of Object.entries(publicKeyringPem)) {
      this.publicKeyring.set(kid, createPublicKey(pem));
    }
  }

  public verify(payload: SignableCharacterPayload, signature: CharacterSignature): boolean {
    if (signature.alg !== ED25519_ALG) return false;
    const pubKey = this.publicKeyring.get(signature.key_id);
    if (!pubKey) return false;
    try {
      const data = canonicalizeForSignature(payload);
      const sigBuf = Buffer.from(signature.value, 'base64url');
      return cryptoVerify(null, data, pubKey, sigBuf);
    } catch {
      return false;
    }
  }
}
