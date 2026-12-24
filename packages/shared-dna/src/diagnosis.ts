import type { StatKey } from './schema.js';
export type ModeAffinity = Record<'arena-fighter' | 'retro-coop' | 'drift-kart', 'S' | 'A' | 'B' | 'C' | 'D'>;
export function diagnose(stats: Record<StatKey, number>, traitId: string): { archetypeTags: string[]; modeAffinity: ModeAffinity } {
  const order = Object.entries(stats).sort((a, b) => b[1] - a[1]);
  const top = order.slice(0, 2).map(([key]) => key);
  const tags = [`${top[0]!.toLowerCase()}_specialist`, ...(stats.LCK >= 75 ? ['high_luck'] : []), ...(stats.VIT >= 70 ? ['durable'] : []), ...(traitId === 'GREEDY_HANDS' ? ['resource_seeker'] : [])];
  const grade = (v: number): 'S' | 'A' | 'B' | 'C' | 'D' => v >= 72 ? 'S' : v >= 62 ? 'A' : v >= 52 ? 'B' : v >= 42 ? 'C' : 'D';
  return { archetypeTags: tags, modeAffinity: { 'arena-fighter': grade((stats.POW + stats.AGI + stats.TEC) / 3), 'retro-coop': grade((stats.VIT + stats.TEC + stats.INT) / 3), 'drift-kart': grade((stats.AGI + stats.TEC + stats.LCK) / 3) } };
}

