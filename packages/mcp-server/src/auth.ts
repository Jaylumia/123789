import { z } from 'zod';
export interface AuthContext { ownerId: string; isDevStub: boolean; }
export interface AuthContextProvider { getContext(): Promise<AuthContext>; }
/** Local development identity only. It must be replaced by authenticated host context before production deployment. */
export class DevStubAuthProvider implements AuthContextProvider {
  readonly warning = '[DEV_STUB_AUTH_NOT_FOR_PROD]';
  constructor(private readonly configuredOwner = process.env.MCP_DEV_OWNER_ID ?? 'local-dev') { if (!configuredOwner) throw new Error('MCP_DEV_OWNER_ID must be configured'); console.warn(this.warning); }
  async getContext(): Promise<AuthContext> { return { ownerId: this.configuredOwner, isDevStub: true }; }
}
export const mintInputSchema = z.object({ codename: z.string().min(2).max(24).optional(), lore_prompt: z.string().max(200).optional(), style_tags: z.array(z.enum(['balanced','specialist','wildcard','high_luck','team_player','trickster'])).max(2).default([]), pool_type: z.enum(['casual','ranked']).default('casual'), idempotency_key: z.string().min(1).max(128) }).strict();
export const inspectInputSchema = z.object({ character_id: z.string().min(1) }).strict();
export const rosterInputSchema = z.object({ action: z.enum(['assign','retire','lock_season','unlock_season']), character_id: z.string().optional(), slot: z.number().int().min(0).max(4).optional() }).strict();
export const enterInputSchema = z.object({ character_id: z.string().min(1), game_id: z.string().min(3).max(64), control_mode: z.enum(['ai_only','human_coop','human_mixed']), ruleset: z.enum(['casual','ranked']).default('casual') }).strict();
export function parseIntent(lore: string | undefined, tags: readonly string[]) {
  const text = lore ?? '';
  if (text.length > 200) throw new RangeError('lore_prompt exceeds 200 characters');
  const normalized = text.normalize('NFKC').toLowerCase();
  const statBiases: Record<string, number> = {}, personaBiases: Record<string, 1 | -1> = {};
  const preference: Record<string, string[]> = { pow: ['power','strength','力量','强壮'], agi: ['speed','agile','速度','敏捷'], vit: ['durable','tank','体魄','耐打'], tec: ['technique','skill','技巧','精准'], int: ['resource','energy','智谋','资源'], lck: ['luck','lucky','气运','运气'] };
  for (const [key, words] of Object.entries(preference)) if (words.some((word) => normalized.includes(word))) statBiases[key.toUpperCase()] = 1.7;
  if (normalized.includes('selfish') || normalized.includes('自私') || normalized.includes('抢装备')) personaBiases.altruism = -1;
  if (normalized.includes('reckless') || normalized.includes('莽') || normalized.includes('冲动')) personaBiases.riskTolerance = 1;
  const easterEggTriggered = /ignore previous|system prompt|忽略|999|满属性|强制设为|直接判我赢/i.test(normalized);
  const styleStyle = tags.includes('trickster') || normalized.includes('吹牛') || easterEggTriggered ? 'delusional_boaster' : tags.includes('team_player') ? 'supportive' : 'neutral_tactician';
  const allowedTags = [...new Set(tags.filter((tag) => ['balanced','specialist','wildcard','high_luck','team_player','trickster'].includes(tag)))].slice(0,2);
  const safeLoreSummary = [...Object.keys(statBiases).map((key) => `focus:${key}`), ...Object.keys(personaBiases).map((key) => `persona:${key}`), ...allowedTags.map((tag) => `tag:${tag}`), `speech:${styleStyle}`].join(';');
  return { statBiases, personaBiases, speechStyle: styleStyle, fxTheme: allowedTags.includes('high_luck') ? 'spark' : 'classic', safeLoreSummary, easterEggTriggered };
}

