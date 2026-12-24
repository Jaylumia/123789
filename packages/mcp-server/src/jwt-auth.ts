import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export interface VerifiedAuthContext {
  owner_id: string;
  scopes: string[];
  token_id: string;
  issued_at: number;
  expires_at: number;
  is_dev_stub: false;
}

const JwtPayloadSchema = z.object({
  sub: z.string().min(1).max(64),
  scopes: z.array(z.string()).default(['mint', 'roster', 'match']),
  jti: z.string().min(1).max(64),
  iat: z.number().int(),
  exp: z.number().int(),
});

function b64urlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function b64urlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

/**
 * 生产级 JWT AuthContextProvider（零外部依赖 HS256 实现）：
 * 严格贯彻红线：调用者身份只能来自可信 Authorization Token，绝不信任 MCP 工具参数自报 owner_id。
 */
export class JwtAuthProvider {
  private readonly secret: string;
  private readonly clockNowSec: () => number;

  constructor(secret: string, clockNowSec: () => number = () => Math.floor(Date.now() / 1000)) {
    if (secret.length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters in production');
    }
    this.secret = secret;
    this.clockNowSec = clockNowSec;
  }

  public issueToken(
    ownerId: string,
    scopes: string[] = ['mint', 'roster', 'match'],
    ttlSeconds = 3600,
    tokenId = `tok_${Date.now()}`
  ): string {
    const now = this.clockNowSec();
    const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = b64urlEncode(
      JSON.stringify({
        sub: ownerId,
        scopes,
        jti: tokenId,
        iat: now,
        exp: now + ttlSeconds,
      })
    );
    const sig = createHmac('sha256', this.secret).update(`${header}.${payload}`).digest('base64url');
    return `${header}.${payload}.${sig}`;
  }

  public verifyBearerHeader(authHeader: string | undefined): VerifiedAuthContext {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new Error('AUTH_MISSING_BEARER_TOKEN');
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new Error('AUTH_MALFORMED_JWT');
    }
    const [headerB64, payloadB64, sigB64] = parts;
    if (!headerB64 || !payloadB64 || !sigB64) {
      throw new Error('AUTH_MALFORMED_JWT');
    }

    const expectedSig = createHmac('sha256', this.secret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new Error('AUTH_INVALID_SIGNATURE');
    }

    const decoded = JwtPayloadSchema.parse(JSON.parse(b64urlDecode(payloadB64)));
    const now = this.clockNowSec();
    if (decoded.exp <= now) {
      throw new Error('AUTH_TOKEN_EXPIRED');
    }

    return {
      owner_id: decoded.sub,
      scopes: decoded.scopes,
      token_id: decoded.jti,
      issued_at: decoded.iat,
      expires_at: decoded.exp,
      is_dev_stub: false,
    };
  }
}
