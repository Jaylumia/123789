/**
 * 外部 MCP Agent 实机联调客户端
 * 用法：
 *   1. 先运行 node platform-hub-server.mjs，在大厅把任意 1 个槽位设为「🔌 外部 MCP 接入」并点启动/同步房间
 *   2. 运行 node scripts/mcp-external-agent-demo.mjs
 */
const HUB_URL = (process.env.HUB_URL || 'http://127.0.0.1:8788').replace(/\/+$/, '');
const CLIENT_ID = process.env.MCP_CLIENT_ID || `ext_agent_${Date.now().toString(36)}`;
const AGENT_NAME = process.env.MCP_AGENT_NAME || 'External-MCP-Player';

async function main() {
  console.log(`🔌 正在连接 Agent Arena 统一 MCP 网关: ${HUB_URL}`);

  // 1. 发现 MCP 工具清单
  const toolsResp = await fetch(`${HUB_URL}/api/mcp/tools`);
  if (!toolsResp.ok) throw new Error(`网关未启动或不可达 (HTTP ${toolsResp.status})`);
  const toolsData = await toolsResp.json();
  console.log(`✅ 协议 ${toolsData.protocol} 已握手，可用工具: ${toolsData.tools.map((t) => t.name).join(', ')}`);

  // 2. 认领房间内空闲的 MCP_EXTERNAL 槽位
  const joinResp = await fetch(`${HUB_URL}/api/mcp/room/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: CLIENT_ID, agentName: AGENT_NAME }),
  });
  const joinData = await joinResp.json();
  if (!joinResp.ok || !joinData.ok) {
    console.error(`❌ 加入房间失败: ${joinData.error}`);
    console.error('提示：请先在大厅 http://127.0.0.1:8788/platform-lobby.html 将某个槽位设为「🔌 外部 MCP 接入」并点击启动游戏。');
    process.exit(1);
  }

  console.log(`🎮 成功认领房间 ${joinData.roomId} 的槽位 #${joinData.slotIndex + 1}！`);
  console.log(`🧬 分配角色: ${joinData.character?.codename} (${joinData.character?.mbti}) | 关系系统: ${joinData.enableRelationships ? '已启用' : '已关闭'}`);

  // 3. 提交一轮外部 Agent 决策与自然发言
  const decResp = await fetch(`${HUB_URL}/api/mcp/room/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: CLIENT_ID,
      slotIndex: joinData.slotIndex,
      thought: '外部 MCP Agent 已接管本槽位，先观察场上第一梯队动向再伺机发力。',
      tactic: 'OVERTAKE_PUSH',
      speak: true,
      text: `大家好，我是外部接入的 ${AGENT_NAME}，这局请多指教！`,
    }),
  });
  const decData = await decResp.json();
  console.log(`🚀 已向房间决策队列推送决策 (当前队列数: ${decData.queued})`);
}

main().catch((err) => {
  console.error('❌ 运行异常:', err.message);
  process.exit(1);
});
