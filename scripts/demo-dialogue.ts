import { deriveVoiceProfile, VoicePRNG } from '../packages/shared-dna/src/voice.js';
import { MatchDialogueOrchestrator } from '../packages/agent-runtime/src/dialogue-orchestrator.js';
import { generateDuoCommentary } from '../packages/agent-runtime/src/commentary.js';

function mulberry32(seed: number): VoicePRNG {
  let a = seed >>> 0;
  return {
    next(): number {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

async function main() {
  const rng = mulberry32(20261223);

  const v1 = deriveVoiceProfile(
    {
      persona: { aggression: 68, altruism: -85, risk_tolerance: 80, tilt_resistance: -55 },
      speechStyle: 'sarcastic_street_hustler',
    },
    rng
  );
  const v2 = deriveVoiceProfile(
    {
      persona: { aggression: 25, altruism: 10, risk_tolerance: 45, tilt_resistance: 40 },
      speechStyle: 'chuuni_dramatic',
    },
    rng
  );

  const orchestrator = new MatchDialogueOrchestrator(
    {
      slot: 'P1',
      characterId: 'chr_p1_demo',
      name: '鬼手阿七',
      voice: v1,
      traitName: '贪婪之手',
      preset: 'local_trash_talker',
    },
    {
      slot: 'P2',
      characterId: 'chr_p2_demo',
      name: '霓虹诗客',
      voice: v2,
      traitName: '玻璃大炮',
      preset: 'external_mock_poet',
    }
  );

  console.log('=== 接入 Agent 徽章 ===');
  console.log(orchestrator.getPresentations());

  await orchestrator.runPreMatchBanter(rng);

  await orchestrator.handleInMatchEvent({
    frame: 12,
    actorSlot: 'P1',
    event: 'GUARD_BREAK',
    actorEmotion: 'CONFIDENT',
    opponentEmotion: 'FRUSTRATED',
    actorHpPct: 88,
    opponentHpPct: 62,
    rng,
  });

  await orchestrator.handleInMatchEvent({
    frame: 24,
    actorSlot: 'P2',
    event: 'TRAIT_TRIGGERED',
    actorEmotion: 'CONFIDENT',
    opponentEmotion: 'FRUSTRATED',
    actorHpPct: 58,
    opponentHpPct: 50,
    rng,
  });

  await orchestrator.handleInMatchEvent({
    frame: 39,
    actorSlot: 'P1',
    event: 'LOW_HP_COMEBACK',
    actorEmotion: 'TILTED',
    opponentEmotion: 'CONFIDENT',
    actorHpPct: 18,
    opponentHpPct: 31,
    rng,
  });

  await orchestrator.runPostMatchBanter(54, 'P1', rng);

  const events = orchestrator.bus.getAllEvents();
  console.log('\n=== 全场三段式双 AI 对话实录 ===');
  for (const e of events) {
    const replyTag = e.reply_to_event_id ? ` [↩ 回怼 ${e.reply_to_event_id}]` : '';
    console.log(
      `[F${String(e.frame).padStart(2, '0')}][${e.stage}][${e.channel}] ${e.character_name}(${e.agent_badge}): 「${e.text}」${replyTag}`
    );
  }

  console.log('\n=== 多样性统计 ===');
  const diversity = orchestrator.bus.getDiversityStats();
  console.log(diversity);
  if (diversity.unique_skeleton_ratio !== 1) throw new Error('expected unique_skeleton_ratio 1, got ' + diversity.unique_skeleton_ratio);

  console.log('\n=== AI 双人解说席 ===');
  const commentary = generateDuoCommentary(events, '鬼手阿七', '霓虹诗客', '鬼手阿七');
  for (const c of commentary) {
    console.log(`[F${String(c.frame).padStart(2, '0')}] ${c.speaker}: ${c.text}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});


