import { DialogueEvent } from '@agent-arena/engine-core';

export interface CommentaryLine {
  frame: number;
  speaker: '主控解说·阿燃' | '毒舌分析·老K';
  text: string;
  highlight_tag?: 'BANTER_WAR' | 'RAGE_SPIKE' | 'KO_FINISH' | 'OPENING';
}

/**
 * AI 双人解说席（默认零成本动态引擎）：
 * 消费落盘后的 DialogueEvent 与关键战局摘要生成同步解说字幕，回放零 LLM 消耗。
 */
export function generateDuoCommentary(
  dialogueEvents: ReadonlyArray<DialogueEvent>,
  p1Name: string,
  p2Name: string,
  winnerName: string | null
): CommentaryLine[] {
  const lines: CommentaryLine[] = [];

  lines.push({
    frame: 0,
    speaker: '主控解说·阿燃',
    text: `欢迎来到霓虹格斗场！今天对阵双方是 ${p1Name} 对决 ${p2Name}，火药味已经拉满了！`,
    highlight_tag: 'OPENING',
  });

  const banterReplies = dialogueEvents.filter(
    (e) => e.stage === 'in_match' && e.channel === 'reply'
  );
  const rageMoments = dialogueEvents.filter(
    (e) => e.stage === 'in_match' && e.tone === 'rage'
  );

  for (const rep of banterReplies.slice(0, 3)) {
    lines.push({
      frame: rep.frame,
      speaker: '毒舌分析·老K',
      text: `注意看第 ${rep.frame} 回合，${rep.character_name}（${rep.agent_badge}）当场接梗回怼：“${rep.text}”，这波心理博弈比出拳还狠！`,
      highlight_tag: 'BANTER_WAR',
    });
  }

  for (const rage of rageMoments.slice(0, 2)) {
    lines.push({
      frame: rage.frame,
      speaker: '主控解说·阿燃',
      text: `红温警报！${rage.character_name} 心态彻底炸裂，场上随时可能出现不计后果的赌命换血！`,
      highlight_tag: 'RAGE_SPIKE',
    });
  }

  const lastFrame = dialogueEvents.reduce((m, e) => Math.max(m, e.frame), 0);
  lines.push({
    frame: lastFrame,
    speaker: '毒舌分析·老K',
    text: winnerName
      ? `比赛结束！${winnerName} 带走胜利，双方全场共交锋 ${dialogueEvents.length} 句名场面台词，值回票价！`
      : `居然打成平手！全场 ${dialogueEvents.length} 句对喷谁也没占到便宜，建议立刻二番战！`,
    highlight_tag: 'KO_FINISH',
  });

  return lines.sort((a, b) => a.frame - b.frame);
}
