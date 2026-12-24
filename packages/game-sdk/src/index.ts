import { z } from 'zod';
import {
  CharacterSignature,
  Ed25519PublicVerifier,
  SignableCharacterPayload,
} from '@agent-arena/shared-dna';

export const TRUST_TIERS = ['official', 'certified_ugc', 'community_ugc'] as const;
export type TrustTier = (typeof TRUST_TIERS)[number];

export const CONTROL_MODES = ['ai_only', 'human_coop', 'human_mixed'] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];

export const MODERATION_STATUSES = ['active', 'restricted', 'takedown'] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const GAME_GENRES = [
  'arena_fighter',
  'retro_coop',
  'drift_kart',
  'tower_defense',
  'survival_defense',
  'roguelike',
  'custom',
] as const;

export const UgcGameManifestSchema = z
  .object({
    game_id: z.string().regex(/^[a-z0-9][a-z0-9-_]{2,48}$/),
    version: z.string().min(1).max(24),
    display_name: z.string().min(2).max(48),
    developer_id: z.string().min(1).max(64),
    trust_tier: z.enum(TRUST_TIERS),
    genre: z.enum(GAME_GENRES),
    supported_control_modes: z.array(z.enum(CONTROL_MODES)).min(1),
    stat_weights_hint: z.object({
      POW: z.number().min(0).max(1),
      AGI: z.number().min(0).max(1),
      VIT: z.number().min(0).max(1),
      TEC: z.number().min(0).max(1),
      INT: z.number().min(0).max(1),
      LCK: z.number().min(0).max(1),
    }),
    allow_official_career_write: z.boolean(),
    original_content_attested: z.boolean(),
    moderation_status: z.enum(MODERATION_STATUSES).default('active'),
    takedown_reason: z.string().max(200).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    // 社区防刷分铁律：community_ugc 绝不允许写入官方生涯总榜
    if (val.trust_tier === 'community_ugc' && val.allow_official_career_write) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allow_official_career_write'],
        message: 'community_ugc games are strictly forbidden from writing official career records',
      });
    }
    // 版权避风港铁律：未签署原创内容承诺的游戏不得处于 active 状态
    if (val.moderation_status === 'active' && !val.original_content_attested) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['original_content_attested'],
        message: 'Active games must attest original_content_attested = true',
      });
    }
  });

export type UgcGameManifest = z.infer<typeof UgcGameManifestSchema>;

/**
 * 第三方游戏开发者引入的公开 SDK 客户端：
 * 1. 用平台公开 Ed25519 公钥离线验真角色 DNA，防篡改
 * 2. 提供标准三锚点映射器，让 TD/防守/赛车等不同玩法自由定义六维平衡
 * 3. 提供平台级一键下架（takedown）与官方榜单写入隔离检查
 */
export class AgentArenaGameSDK {
  public readonly manifest: UgcGameManifest;
  private readonly verifier: Ed25519PublicVerifier;

  constructor(manifestInput: UgcGameManifest, platformPublicKeyringPem: Record<string, string>) {
    this.manifest = UgcGameManifestSchema.parse(manifestInput);
    this.verifier = new Ed25519PublicVerifier(platformPublicKeyringPem);
  }

  public assertCanAcceptMatch(controlMode: ControlMode): void {
    if (this.manifest.moderation_status !== 'active') {
      throw new Error(`GAME_NOT_ACTIVE:${this.manifest.moderation_status}`);
    }
    if (!this.manifest.supported_control_modes.includes(controlMode)) {
      throw new Error(`CONTROL_MODE_UNSUPPORTED:${controlMode}`);
    }
  }

  public verifyIncomingCharacter(
    payload: SignableCharacterPayload,
    signature: CharacterSignature
  ): boolean {
    return this.verifier.verify(payload, signature);
  }

  public canWriteOfficialCareer(): boolean {
    return (
      this.manifest.moderation_status === 'active' &&
      this.manifest.trust_tier !== 'community_ugc' &&
      this.manifest.allow_official_career_write
    );
  }

  /**
   * 第三方游戏通用三锚点属性映射工具（15 / 50 / 90）
   */
  public static mapStat(
    stat: number,
    minVal: number,
    baseVal: number,
    maxVal: number
  ): number {
    if (!Number.isFinite(stat) || stat < 15 || stat > 90) {
      throw new RangeError(`DNA stat out of [15, 90]: ${stat}`);
    }
    if (stat === 15) return minVal;
    if (stat === 50) return baseVal;
    if (stat === 90) return maxVal;
    return stat < 50
      ? minVal + (baseVal - minVal) * ((stat - 15) / 35)
      : baseVal + (maxVal - baseVal) * ((stat - 50) / 40);
  }
}
