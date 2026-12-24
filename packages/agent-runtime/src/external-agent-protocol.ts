import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { MAX_EXPRESSION_LENGTH } from '@agent-arena/engine-core';
import { sanitizeOpponentUtterance } from './dialogue-sanitizer.js';

// ============================================================================
// 第二层 AI：MCP 赛前自然语言战术锦囊（结构化白名单隔离，防 Prompt 注入）
// ============================================================================
export const PLAYBOOK_FOCUS_TAGS = [
  'ANTI_TURTLE_THROW',   // 针对防御流多用投技破防
  'CORNER_PRESSURE',     // 积极压墙
  'CONSERVE_METER',      // 前期蓄气留大招
  'EARLY_AGGRESSION',    // 开局抢节奏
  'COUNTER_BAIT',        // 稳健防反抓破绽
  'TEAM_PROTECT_HUMAN',  // 赛车/合作：优先掩护人类队友
  'TARGET_LEADER',       // 赛车：道具优先集火第一名
] as const;

export type PlaybookFocusTag = (typeof PLAYBOOK_FOCUS_TAGS)[number];

export const TacticalPlaybookSchema = z
  .object({
    playbook_id: z.string().min(1),
    character_id: z.string().min(1),
    game_id: z.string().min(1),
    focus_tags: z.array(z.enum(PLAYBOOK_FOCUS_TAGS)).min(1).max(3),
    opening_turns: z.number().int().min(5).max(40).default(20),
    safe_summary: z.string().min(1).max(120),
    injection_stripped: z.boolean(),
  })
  .strict();

export type TacticalPlaybook = z.infer<typeof TacticalPlaybookSchema>;

/**
 * 将玩家通过 MCP 输入的自然语言战术锦囊，安全洗净为严格白名单战术标签。
 * 原始文本绝不直接拼接进高权限系统指令！
 */
export function compileSafeTacticalPlaybook(input: {
  playbookId: string;
  characterId: string;
  gameId: string;
  rawCoachNote: string;
}): TacticalPlaybook {
  const sanitized = sanitizeOpponentUtterance(input.rawCoachNote);
  const text = input.rawCoachNote.toLowerCase();
  const tags: PlaybookFocusTag[] = [];

  if (text.includes('投') || text.includes('破防') || text.includes('乌龟')) {
    tags.push('ANTI_TURTLE_THROW');
  }
  if (text.includes('墙角') || text.includes('压制') || text.includes('压墙')) {
    tags.push('CORNER_PRESSURE');
  }
  if (text.includes('蓄气') || text.includes('留大') || text.includes('攒气')) {
    tags.push('CONSERVE_METER');
  }
  if (text.includes('抢攻') || text.includes('开局莽') || text.includes('快攻')) {
    tags.push('EARLY_AGGRESSION');
  }
  if (text.includes('防反') || text.includes('稳健') || text.includes('抓破绽')) {
    tags.push('COUNTER_BAIT');
  }
  if (text.includes('掩护') || text.includes('保护队友') || text.includes('保我')) {
    tags.push('TEAM_PROTECT_HUMAN');
  }
  if (text.includes('第一名') || text.includes('集火') || text.includes('领跑')) {
    tags.push('TARGET_LEADER');
  }

  if (tags.length === 0) {
    tags.push('COUNTER_BAIT');
  }

  const finalTags = tags.slice(0, 3);
  const safeSummary = `已启用战术锦囊：[${finalTags.join(' + ')}]`;

  return TacticalPlaybookSchema.parse({
    playbook_id: input.playbookId,
    character_id: input.characterId,
    game_id: input.gameId,
    focus_tags: finalTags,
    opening_turns: 20,
    safe_summary: safeSummary,
    injection_stripped: sanitized.injectionStripped,
  });
}

// ============================================================================
// 第三层 AI：外部自带 Agent（BYO-Agent）实时接入协议
// - 支持格斗：并发异步思考 + 1.5s 硬超时熔断 + 同步汇合结算
// - 支持 8 人赛车：彻底异步独立思考，绝不阻塞 60Hz 物理帧
// ============================================================================
export const ExternalAgentDecisionResponseSchema = z
  .object({
    action: z.string().min(1).max(48),
    expression: z
      .object({
        channel: z.enum(['thought', 'taunt', 'reply', 'bark']),
        text: z.string().min(1).max(MAX_EXPRESSION_LENGTH),
        tone: z.enum(['cold', 'smug', 'panicked', 'rage', 'sarcastic', 'hyped']).default('sarcastic'),
      })
      .optional(),
  })
  .strict();

export type ExternalAgentDecisionResponse = z.infer<typeof ExternalAgentDecisionResponseSchema>;

export interface ExternalAgentObservation {
  match_id: string;
  game_id: string;
  frame: number;
  actor_slot: string;
  legal_actions: readonly string[];
  public_state: Record<string, unknown>;
  untrusted_recent_dialogue: ReadonlyArray<{
    frame: number;
    actor_slot: string;
    text: string;
  }>;
  playbook_tags?: readonly PlaybookFocusTag[] | undefined;
}

export interface ExternalAgentEndpointConfig {
  endpointId: string;
  displayBadge: string;
  webhookUrl: string;
  signingSecret: string;
  timeoutMs?: number | undefined; // 默认 1500ms
  fetchImpl?: typeof fetch | undefined;
}

export interface GatewayDecisionResult {
  action: string;
  expression?: {
    channel: 'thought' | 'taunt' | 'reply' | 'bark';
    text: string;
    tone: 'cold' | 'smug' | 'panicked' | 'rage' | 'sarcastic' | 'hyped';
  } | undefined;
  source: 'external_agent' | 'local_fallback';
  latencyMs: number;
  fallbackReason?: string | undefined;
}

/**
 * 外部自带 Agent 网关（BYO-Agent Gateway）：
 * - 对推送给外部 Webhook 的载荷做 HMAC-SHA256 防伪造签名
 * - 严格执行 1500ms 超时熔断 + 合法动作白名单校验 + 台词防注入消毒
 */
export class ExternalAgentGateway {
  public async requestDecision(
    endpoint: ExternalAgentEndpointConfig,
    observation: ExternalAgentObservation,
    fallbackActionProvider: () => string
  ): Promise<GatewayDecisionResult> {
    const started = Date.now();
    const timeoutMs = endpoint.timeoutMs ?? 1500;
    const fetchImpl = endpoint.fetchImpl ?? fetch;

    // 推送给外部 Agent 前，先对对手公屏台词消毒
    const safeDialogue = observation.untrusted_recent_dialogue.map((d) => ({
      frame: d.frame,
      actor_slot: d.actor_slot,
      text: d.actor_slot === observation.actor_slot ? d.text : sanitizeOpponentUtterance(d.text).safeText,
    }));

    const bodyStr = JSON.stringify({
      ...observation,
      untrusted_recent_dialogue: safeDialogue,
    });
    const sig = createHmac('sha256', endpoint.signingSecret).update(bodyStr).digest('hex');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetchImpl(endpoint.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Agent-Arena-Signature': `sha256=${sig}`,
          'X-Agent-Arena-Endpoint': endpoint.endpointId,
        },
        body: bodyStr,
        signal: controller.signal,
      });

      if (!resp.ok) {
        throw new Error(`HTTP_${resp.status}`);
      }

      const rawJson = await resp.json();
      const parsed = ExternalAgentDecisionResponseSchema.parse(rawJson);

      if (!observation.legal_actions.includes(parsed.action)) {
        return {
          action: fallbackActionProvider(),
          source: 'local_fallback',
          latencyMs: Date.now() - started,
          fallbackReason: `ILLEGAL_ACTION:${parsed.action}`,
        };
      }

      const safeExpression = parsed.expression
        ? {
            channel: parsed.expression.channel,
            text: sanitizeOpponentUtterance(parsed.expression.text).safeText,
            tone: parsed.expression.tone,
          }
        : undefined;

      return {
        action: parsed.action,
        expression: safeExpression,
        source: 'external_agent',
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      const reason =
        err instanceof Error && err.name === 'AbortError'
          ? `TIMEOUT_${timeoutMs}MS`
          : `EXTERNAL_ERROR:${err instanceof Error ? err.message : 'UNKNOWN'}`;
      return {
        action: fallbackActionProvider(),
        source: 'local_fallback',
        latencyMs: Date.now() - started,
        fallbackReason: reason,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 格斗模式专用的「并发异步思考 + 同步汇合」入口：
   * P1 与 P2 同时发请求，共用同一个 1500ms 窗口，绝不串行排队。
   */
  public async collectSimultaneousTurn(
    p1: { endpoint: ExternalAgentEndpointConfig; obs: ExternalAgentObservation; fallback: () => string },
    p2: { endpoint: ExternalAgentEndpointConfig; obs: ExternalAgentObservation; fallback: () => string }
  ): Promise<{ p1: GatewayDecisionResult; p2: GatewayDecisionResult }> {
    const [r1, r2] = await Promise.all([
      this.requestDecision(p1.endpoint, p1.obs, p1.fallback),
      this.requestDecision(p2.endpoint, p2.obs, p2.fallback),
    ]);
    return { p1: r1, p2: r2 };
  }
}

/**
 * 8 人道具赛车专用「非阻塞异步意图缓冲区」：
 * - 60Hz 物理帧绝对不等外部 Agent，直接读 drainIntent(slot)
 * - 外部 Agent 后台思考完毕后写入缓冲，于下一 16.6ms 物理帧统一结算
 */
export class RealtimeAsyncIntentBuffer {
  private readonly pending = new Map<string, GatewayDecisionResult>();
  private readonly inFlight = new Set<string>();

  public isThinking(slot: string): boolean {
    return this.inFlight.has(slot);
  }

  public triggerAsyncDecision(
    gateway: ExternalAgentGateway,
    slot: string,
    endpoint: ExternalAgentEndpointConfig,
    obs: ExternalAgentObservation,
    fallback: () => string
  ): boolean {
    if (this.inFlight.has(slot)) return false;
    this.inFlight.add(slot);
    void gateway
      .requestDecision(endpoint, obs, fallback)
      .then((res) => {
        this.pending.set(slot, res);
      })
      .finally(() => {
        this.inFlight.delete(slot);
      });
    return true;
  }

  public drainIntent(slot: string): GatewayDecisionResult | null {
    const res = this.pending.get(slot) ?? null;
    if (res) this.pending.delete(slot);
    return res;
  }
}
