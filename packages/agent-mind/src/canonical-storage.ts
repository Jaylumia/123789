import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  AgentMindState,
  CanonicalCharacter,
  MatchEvent,
  SemanticBelief,
} from './types.js';

export const CanonicalCharacterSchema = z
  .object({
    characterId: z.string().min(1).max(64),
    codename: z.string().min(1).max(20),
    mbti: z.string().length(4),
    genes: z.object({
      POW: z.number().int().min(15).max(95),
      AGI: z.number().int().min(15).max(95),
      VIT: z.number().int().min(15).max(95),
      INT: z.number().int().min(15).max(95),
      TEC: z.number().int().min(15).max(95),
      LCK: z.number().int().min(15).max(95),
    }),
    axes: z.object({
      aggression: z.number().int().min(-100).max(100),
      teamwork: z.number().int().min(-100).max(100),
      composure: z.number().int().min(-100).max(100),
      talkativeness: z.number().int().min(-100).max(100),
    }),
    values: z.object({
      win: z.number().int().min(0).max(100),
      pride: z.number().int().min(0).max(100),
      loyalty: z.number().int().min(0).max(100),
      vengeance: z.number().int().min(0).max(100),
    }),
    speechStyle: z.string().min(1).max(60),
  })
  .strict();

function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * 协议大一统转换器：将旧版 shared-dna (15..90, altruism/tilt_resistance) 或 platform-core 角色
 * 无损归一为 CanonicalCharacter (15..95, 含冲突价值层级 ValueHierarchy)
 */
export function normalizeToCanonicalCharacter(input: Record<string, unknown>): CanonicalCharacter {
  const genesRaw = (input.genes ?? input.stats ?? {}) as Record<string, number>;
  const axesRaw = (input.axes ?? input.personality ?? {}) as Record<string, number>;
  const valuesRaw = (input.values ?? {}) as Record<string, number>;

  const agg = clampInt(Number(axesRaw.aggression ?? 0), -100, 100);
  const team = clampInt(Number(axesRaw.teamwork ?? axesRaw.altruism ?? 0), -100, 100);
  const comp = clampInt(Number(axesRaw.composure ?? axesRaw.tilt_resistance ?? 0), -100, 100);
  const talk = clampInt(Number(axesRaw.talkativeness ?? 0), -100, 100);

  const normalized: CanonicalCharacter = {
    characterId: String(input.characterId ?? input.id ?? `char_${Date.now().toString(36)}`),
    codename: String(input.codename ?? input.name ?? '无名客').slice(0, 20),
    mbti: String(input.mbti ?? 'INTP').slice(0, 4).toUpperCase(),
    genes: {
      POW: clampInt(Number(genesRaw.POW ?? 60), 15, 95),
      AGI: clampInt(Number(genesRaw.AGI ?? 60), 15, 95),
      VIT: clampInt(Number(genesRaw.VIT ?? 60), 15, 95),
      INT: clampInt(Number(genesRaw.INT ?? 60), 15, 95),
      TEC: clampInt(Number(genesRaw.TEC ?? 60), 15, 95),
      LCK: clampInt(Number(genesRaw.LCK ?? 60), 15, 95),
    },
    axes: { aggression: agg, teamwork: team, composure: comp, talkativeness: talk },
    values: {
      win: clampInt(Number(valuesRaw.win ?? 65), 0, 100),
      pride: clampInt(Number(valuesRaw.pride ?? 55 + Math.max(0, agg) * 0.35), 0, 100),
      loyalty: clampInt(Number(valuesRaw.loyalty ?? 50 + team * 0.4), 0, 100),
      vengeance: clampInt(Number(valuesRaw.vengeance ?? 50 - comp * 0.4), 0, 100),
    },
    speechStyle: String(input.speechStyle ?? '自然真人口语').slice(0, 60),
  };

  return CanonicalCharacterSchema.parse(normalized);
}

/**
 * 深思层（Deep-Think Layer）：赛后从可验证的 MatchEvent 流提炼长期语义记忆 (SemanticBelief)
 * 每条语义记忆均附带 supportingEventIds 证据链与置信度，杜绝模型幻觉
 */
export function distillSemanticBeliefsFromMatch(params: {
  selfEntityId: string;
  events: MatchEvent[];
  existingBeliefs?: SemanticBelief[];
}): SemanticBelief[] {
  const { selfEntityId, events } = params;
  const beliefs = new Map<string, SemanticBelief>();
  for (const b of params.existingBeliefs ?? []) {
    beliefs.set(b.beliefId, { ...b, supportingEventIds: [...b.supportingEventIds] });
  }

  const byActor = new Map<string, MatchEvent[]>();
  for (const ev of events) {
    if (ev.actorId === selfEntityId) continue;
    const list = byActor.get(ev.actorId) ?? [];
    list.push(ev);
    byActor.set(ev.actorId, list);
  }

  for (const [actorId, actorEvents] of byActor.entries()) {
    const parries = actorEvents.filter((e) => e.type === 'PARRY_SUCCESS' && e.targetId === selfEntityId);
    if (parries.length >= 2) {
      const id = `belief_parry_${actorId}`;
      beliefs.set(id, {
        beliefId: id,
        targetEntityId: actorId,
        statement: `${actorId} 擅长精准弹反，正面强攻容易被反打`,
        confidence: Math.min(0.95, 0.55 + parries.length * 0.15),
        supportingEventIds: parries.map((e) => e.eventId).slice(-8),
        lastVerifiedFrame: parries[parries.length - 1]!.frame,
      });
    }

    const tauntsOrHits = actorEvents.filter(
      (e) => (e.type === 'TAUNT_RECEIVED' || e.type === 'ALLY_BETRAYED') && e.targetId === selfEntityId
    );
    if (tauntsOrHits.length >= 1) {
      const id = `belief_hostile_${actorId}`;
      const betrayed = tauntsOrHits.some((e) => e.type === 'ALLY_BETRAYED');
      beliefs.set(id, {
        beliefId: id,
        targetEntityId: actorId,
        statement: betrayed
          ? `${actorId} 曾在关键时刻背叛过我，绝对不可轻信`
          : `${actorId} 喜欢当面挑衅搞心态，必须重点提防`,
        confidence: betrayed ? 0.92 : Math.min(0.88, 0.5 + tauntsOrHits.length * 0.18),
        supportingEventIds: tauntsOrHits.map((e) => e.eventId).slice(-8),
        lastVerifiedFrame: tauntsOrHits[tauntsOrHits.length - 1]!.frame,
      });
    }

    const assists = actorEvents.filter((e) => e.type === 'ALLY_ASSISTED' && e.targetId === selfEntityId);
    if (assists.length >= 1) {
      const id = `belief_reliable_${actorId}`;
      beliefs.set(id, {
        beliefId: id,
        targetEntityId: actorId,
        statement: `${actorId} 愿意在危急时支援队友，配合可靠`,
        confidence: Math.min(0.92, 0.6 + assists.length * 0.12),
        supportingEventIds: assists.map((e) => e.eventId).slice(-8),
        lastVerifiedFrame: assists[assists.length - 1]!.frame,
      });
    }
  }

  return [...beliefs.values()];
}

export interface PersistentArenaSnapshot {
  version: '2.0.0';
  characters: Record<string, CanonicalCharacter>;
  minds: Record<string, AgentMindState>;
  eventLog: MatchEvent[];
  updatedAt: string;
}

/**
 * 持久化数据底座（原子落盘 + 防损坏临时文件替换，DAO 接口对齐 SQLite 便于无缝切换）
 */
export class PersistentArenaStore {
  private snapshot: PersistentArenaSnapshot;

  constructor(private readonly filePath: string) {
    this.snapshot = this.loadFromDisk();
  }

  private loadFromDisk(): PersistentArenaSnapshot {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as PersistentArenaSnapshot;
        if (parsed && typeof parsed === 'object' && parsed.characters && parsed.minds) {
          return parsed;
        }
      }
    } catch {
      // 文件损坏或首次启动，初始化空库
    }
    return {
      version: '2.0.0',
      characters: {},
      minds: {},
      eventLog: [],
      updatedAt: new Date().toISOString(),
    };
  }

  save(): void {
    this.snapshot.updatedAt = new Date().toISOString();
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.snapshot, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.filePath);
  }

  upsertCharacter(char: CanonicalCharacter): CanonicalCharacter {
    const valid = CanonicalCharacterSchema.parse(char);
    this.snapshot.characters[valid.characterId] = valid;
    this.save();
    return valid;
  }

  listCharacters(): CanonicalCharacter[] {
    return Object.values(this.snapshot.characters);
  }

  upsertMind(mind: AgentMindState): void {
    this.snapshot.minds[mind.mindId] = mind;
    this.save();
  }

  getMind(mindId: string): AgentMindState | undefined {
    return this.snapshot.minds[mindId];
  }

  appendEvent(ev: MatchEvent): void {
    this.snapshot.eventLog.push(ev);
    if (this.snapshot.eventLog.length > 2000) this.snapshot.eventLog.shift();
    this.save();
  }

  getEvents(matchId?: string): MatchEvent[] {
    return matchId
      ? this.snapshot.eventLog.filter((e) => e.matchId === matchId)
      : [...this.snapshot.eventLog];
  }
}
