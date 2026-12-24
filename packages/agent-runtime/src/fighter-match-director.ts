import {
  AgentPresentationMeta,
  DialogueEvent,
} from '@agent-arena/engine-core';
import { deriveVoiceProfile, VoiceProfile } from '@agent-arena/shared-dna';
import {
  createMulberry32,
  FighterDnaInput,
  FighterMatchSummary,
  TurnFrameRecord,
} from '@agent-arena/mode-fighter';
import { AgentPresetId, OpenAICompatConfig } from './agent-registry.js';
import { CommentaryLine, generateDuoCommentary } from './commentary.js';
import { MatchDialogueOrchestrator } from './dialogue-orchestrator.js';
import { BattleExpressionEvent, CoreEmotionBand } from './expression-engine.js';

export interface DirectedFighterMatchReplay {
  summary: FighterMatchSummary;
  agentPresentations: Record<'P1' | 'P2', AgentPresentationMeta>;
  dialogueEvents: DialogueEvent[];
  dialogueDiversity: {
    total_utterances: number;
    banter_threads: number;
    multi_turn_threads: number;
    reply_count: number;
    unique_skeleton_ratio: number;
    throttled_count: number;
  };
  commentary: CommentaryLine[];
}

export interface DirectFighterReplayInput {
  summary: FighterMatchSummary;
  p1Dna: FighterDnaInput;
  p2Dna: FighterDnaInput;
  p1Voice?: VoiceProfile | undefined;
  p2Voice?: VoiceProfile | undefined;
  p1Preset?: AgentPresetId | undefined;
  p2Preset?: AgentPresetId | undefined;
  llmConfig?: OpenAICompatConfig | undefined;
}

function detectFrameTrigger(
  frame: TurnFrameRecord
): { actorSlot: 'P1' | 'P2'; event: BattleExpressionEvent } | null {
  if (frame.p1.guardBreak) return { actorSlot: 'P1', event: 'GUARD_BREAK' };
  if (frame.p2.guardBreak) return { actorSlot: 'P2', event: 'GUARD_BREAK' };
  if (frame.events.includes('P1_TILTED')) return { actorSlot: 'P1', event: 'BIG_HIT_TAKEN' };
  if (frame.events.includes('P2_TILTED')) return { actorSlot: 'P2', event: 'BIG_HIT_TAKEN' };
  if (frame.p1.action === 'OVERDRIVE_ULT' && frame.p1.hitLanded) return { actorSlot: 'P1', event: 'BIG_HIT_DEALT' };
  if (frame.p2.action === 'OVERDRIVE_ULT' && frame.p2.hitLanded) return { actorSlot: 'P2', event: 'BIG_HIT_DEALT' };
  if (frame.p1.traitTriggered && frame.p1.dmgDealt >= 45) return { actorSlot: 'P1', event: 'TRAIT_TRIGGERED' };
  if (frame.p2.traitTriggered && frame.p2.dmgDealt >= 45) return { actorSlot: 'P2', event: 'TRAIT_TRIGGERED' };
  if (frame.p1.hp / frame.p1.maxHp < 0.28 && frame.p1.hitLanded) return { actorSlot: 'P1', event: 'LOW_HP_COMEBACK' };
  if (frame.p2.hp / frame.p2.maxHp < 0.28 && frame.p2.hitLanded) return { actorSlot: 'P2', event: 'LOW_HP_COMEBACK' };
  if (frame.events.includes('ANTI_STALL_PENALTY')) {
    return { actorSlot: frame.turn % 2 === 0 ? 'P1' : 'P2', event: 'STALL_WARNING' };
  }
  if (frame.p1.cornered && frame.p2.hitLanded) return { actorSlot: 'P1', event: 'CORNERED' };
  if (frame.p2.cornered && frame.p1.hitLanded) return { actorSlot: 'P2', event: 'CORNERED' };
  if (frame.p1.dmgDealt >= 48) return { actorSlot: 'P1', event: 'BIG_HIT_DEALT' };
  if (frame.p2.dmgDealt >= 48) return { actorSlot: 'P2', event: 'BIG_HIT_DEALT' };
  return null;
}

/**
 * 导演编排桥接器：
 * 将 s1.1 权威格斗回放帧与 MatchDialogueOrchestrator、AI 双人解说融合。
 * 架构红线：不回写或修改任何战斗伤害/血量/胜负判定，全部结果落盘供前端 0-LLM 回放。
 */
export async function directFighterMatchReplay(
  input: DirectFighterReplayInput
): Promise<DirectedFighterMatchReplay> {
  const rng = createMulberry32((input.summary.seedP1 ^ input.summary.seedP2 ^ 0x51a7c3) >>> 0);

  const p1Voice =
    input.p1Voice ?? deriveVoiceProfile({ persona: input.p1Dna.persona }, createMulberry32(input.summary.seedP1));
  const p2Voice =
    input.p2Voice ?? deriveVoiceProfile({ persona: input.p2Dna.persona }, createMulberry32(input.summary.seedP2));

  const orchestrator = new MatchDialogueOrchestrator(
    {
      slot: 'P1',
      characterId: input.p1Dna.character_id,
      name: input.p1Dna.codename,
      voice: p1Voice,
      traitName: input.p1Dna.trait_id,
      preset: input.p1Preset ?? 'local_trash_talker',
    },
    {
      slot: 'P2',
      characterId: input.p2Dna.character_id,
      name: input.p2Dna.codename,
      voice: p2Voice,
      traitName: input.p2Dna.trait_id,
      preset: input.p2Preset ?? 'local_tactician',
    },
    input.llmConfig
  );

  // 1. 赛前 2 轮互放狠话
  await orchestrator.runPreMatchBanter(rng);

  // 2. 局内按高价值事件低频触发三频道互怼
  for (const frame of input.summary.frames) {
    const trigger = detectFrameTrigger(frame);
    if (!trigger) continue;
    const isP1 = trigger.actorSlot === 'P1';
    const actorSnap = isP1 ? frame.p1 : frame.p2;
    const oppSnap = isP1 ? frame.p2 : frame.p1;
    await orchestrator.handleInMatchEvent({
      frame: frame.turn,
      actorSlot: trigger.actorSlot,
      event: trigger.event,
      actorEmotion: actorSnap.emotion as CoreEmotionBand,
      opponentEmotion: oppSnap.emotion as CoreEmotionBand,
      actorHpPct: Math.round((actorSnap.hp / actorSnap.maxHp) * 100),
      opponentHpPct: Math.round((oppSnap.hp / oppSnap.maxHp) * 100),
      rng,
    });
  }

  // 3. 赛后赢家补刀 + 败者甩锅
  await orchestrator.runPostMatchBanter(input.summary.totalTurns, input.summary.winner, rng);

  const dialogueEvents = orchestrator.bus.getAllEvents();
  const winnerName =
    input.summary.winner === 'P1'
      ? input.p1Dna.codename
      : input.summary.winner === 'P2'
        ? input.p2Dna.codename
        : null;

  const commentary = generateDuoCommentary(
    dialogueEvents,
    input.p1Dna.codename,
    input.p2Dna.codename,
    winnerName
  );

  return {
    summary: input.summary,
    agentPresentations: orchestrator.getPresentations(),
    dialogueEvents,
    dialogueDiversity: orchestrator.bus.getDiversityStats(),
    commentary,
  };
}

