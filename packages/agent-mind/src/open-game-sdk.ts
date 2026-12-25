import { z } from 'zod';
import { ActivePlan, FighterIntent, SeatConfig } from './types.js';

export const SUPPORTED_PROTOCOL_VERSION = '1.0.0';

export const GameAdapterManifestSchema = z
  .object({
    gameId: z.string().regex(/^[a-z0-9-]+$/).min(3).max(40),
    displayName: z.string().min(2).max(40),
    protocolVersion: z.literal(SUPPORTED_PROTOCOL_VERSION),
    minSlots: z.number().int().min(2).max(16),
    maxSlots: z.number().int().min(2).max(16),
    supportsTeams: z.boolean(),
    supportsHumanCoPlay: z.boolean(),
    /** 第三方游戏声明的合法意图白名单，沙箱拒绝任何越界输出 */
    allowedIntents: z.array(
      z.enum([
        'PRESSURE_MIX',
        'BAIT_PARRY',
        'GUARD_BREAK_THROW',
        'SPACE_ZONING',
        'RECKLESS_ALL_IN',
        'RETREAT_RESET',
      ])
    ).min(1),
    /** 沙箱权限声明：第三方游戏绝不允许直接篡改角色 DNA 或读取其他 Agent 私有记忆/API Key */
    sandbox: z.object({
      canMutateCharacterDna: z.literal(false),
      canReadForeignMindMemory: z.literal(false),
      maxEventNoteLength: z.number().int().min(16).max(80),
    }),
  })
  .strict();

export type GameAdapterManifest = z.infer<typeof GameAdapterManifestSchema>;

export interface ExternalGameAdapter {
  manifest: GameAdapterManifest;
  translateIntent(plan: ActivePlan): { actionCode: string; meta?: Record<string, unknown> };
}

/**
 * 开放游戏平台注册表与沙箱校验器：
 * - 新游戏只需提供符合 Manifest 协议的 Adapter，无需修改 MCP 或 MindRuntime
 * - 强制校验协议版本与沙箱安全边界（禁止篡改 DNA / 禁止窥探他人私有记忆）
 */
export class OpenGameRegistry {
  private readonly adapters = new Map<string, ExternalGameAdapter>();

  register(adapter: ExternalGameAdapter): GameAdapterManifest {
    const validated = GameAdapterManifestSchema.parse(adapter.manifest);
    if (validated.minSlots > validated.maxSlots) {
      throw new Error(`Invalid slot range for ${validated.gameId}: minSlots > maxSlots`);
    }
    this.adapters.set(validated.gameId, { ...adapter, manifest: validated });
    return validated;
  }

  get(gameId: string): ExternalGameAdapter | undefined {
    return this.adapters.get(gameId);
  }

  listManifests(): GameAdapterManifest[] {
    return [...this.adapters.values()].map((a) => a.manifest);
  }

  /**
   * 沙箱化执行意图翻译：若意图不在游戏白名单内，自动安全降级到白名单第一项并标记 clamped
   */
  dispatchSandboxed(
    gameId: string,
    plan: ActivePlan
  ): { actionCode: string; clamped: boolean; meta?: Record<string, unknown> } {
    const adapter = this.adapters.get(gameId);
    if (!adapter) {
      throw new Error(`Unknown game adapter: ${gameId}`);
    }
    const allowed = adapter.manifest.allowedIntents;
    const isAllowed = allowed.includes(plan.intent as FighterIntent);
    const safePlan: ActivePlan = isAllowed ? plan : { ...plan, intent: allowed[0]!, degraded: true };
    const translated = adapter.translateIntent(safePlan);
    return { ...translated, clamped: !isAllowed };
  }
}

/**
 * 人机同台公平约束器（FairnessRateLimiter）：
 * - 强制执行人类式反应延迟（reactionDelayFrames）与每分钟最大操作数（maxActionsPerMinute）
 * - 防止 AI 以帧级反应压制人类玩家，同时保留人类操作与 AI 长期关系/判断的真实博弈感
 */
export class FairnessRateLimiter {
  private readonly actionFramesBySeat = new Map<string, number[]>();

  canExecuteAction(params: {
    seat: SeatConfig;
    triggerFrame: number;
    currentFrame: number;
    fps?: number;
  }): { allowed: boolean; reason?: 'REACTION_DELAY' | 'APM_LIMIT' } {
    const { seat, triggerFrame, currentFrame } = params;
    const fps = params.fps ?? 60;

    // 人类座位不受 AI 拟人限速约束
    if (seat.controller === 'HUMAN') {
      return { allowed: true };
    }

    if (currentFrame - triggerFrame < seat.reactionDelayFrames) {
      return { allowed: false, reason: 'REACTION_DELAY' };
    }

    const windowFrames = fps * 60;
    const history = (this.actionFramesBySeat.get(seat.seatId) ?? []).filter(
      (f) => currentFrame - f < windowFrames
    );

    if (history.length >= seat.maxActionsPerMinute) {
      this.actionFramesBySeat.set(seat.seatId, history);
      return { allowed: false, reason: 'APM_LIMIT' };
    }

    history.push(currentFrame);
    this.actionFramesBySeat.set(seat.seatId, history);
    return { allowed: true };
  }
}
