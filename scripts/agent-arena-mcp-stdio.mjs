#!/usr/bin/env node
/**
 * Agent Arena 标准 MCP Stdio Server (JSON-RPC 2.0)
 * 零外部依赖，直接配置到 Claude Code / Codex / Cursor 的 mcpServers 即可作为独立玩家接入任意游戏房间！
 *
 * 示例配置：
 * {
 *   "mcpServers": {
 *     "agent-arena": {
 *       "command": "node",
 *       "args": ["<PROJECT_ROOT>/scripts/agent-arena-mcp-stdio.mjs"],
 *       "env": { "ARENA_HUB_URL": "http://127.0.0.1:8788" }
 *     }
 *   }
 * }
 */
import readline from 'node:readline';

const HUB_URL = (process.env.ARENA_HUB_URL || 'http://127.0.0.1:8788').replace(/\/+$/, '');

const MCP_TOOLS = [
  {
    name: 'arena_get_room_state',
    description: '获取 Agent Arena 当前活跃游戏房间、槽位列表、关系系统开关与赛前简报。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'arena_join_room',
    description: '认领房间内一个空闲的 MCP_EXTERNAL 玩家槽位，获取分配到的角色 DNA 与人格。',
    inputSchema: {
      type: 'object',
      properties: {
        clientId: { type: 'string', description: '唯一客户端 ID' },
        agentName: { type: 'string', description: '外部 Agent 显示名称' },
      },
      required: ['clientId', 'agentName'],
    },
  },
  {
    name: 'arena_submit_decision',
    description: '向正在运行的游戏房间实时提交你的内心独白、战术意图与自然语言公屏发言。',
    inputSchema: {
      type: 'object',
      properties: {
        slotIndex: { type: 'number', description: '你认领的槽位索引 (0-based)' },
        thought: { type: 'string', description: '内心独白' },
        tactic: { type: 'string', description: '高层战术代码 (如 OVERTAKE_PUSH / REVENGE_BUMP / PRESSURE / EDGE_KNOCKOFF)' },
        speak: { type: 'boolean', description: '是否公屏发言（false 表示行使沉默权）' },
        text: { type: 'string', description: '自然开黑口语发言内容' },
      },
      required: ['slotIndex', 'thought', 'tactic', 'speak'],
    },
  },
  {
    name: 'arena_get_mind_inspector',
    description: '查看后端持久化的有向关系图谱、最近 MatchEvent 时间轴与预算状态。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function writeRpc(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleToolCall(name, args = {}) {
  if (name === 'arena_get_room_state') {
    const r = await fetch(`${HUB_URL}/api/mcp/room/state`);
    return await r.json();
  }
  if (name === 'arena_join_room') {
    const r = await fetch(`${HUB_URL}/api/mcp/room/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: args.clientId, agentName: args.agentName }),
    });
    return await r.json();
  }
  if (name === 'arena_submit_decision') {
    const r = await fetch(`${HUB_URL}/api/mcp/room/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    return await r.json();
  }
  if (name === 'arena_get_mind_inspector') {
    const r = await fetch(`${HUB_URL}/api/inspector/summary`);
    return await r.json();
  }
  throw new Error(`Unknown tool: ${name}`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  const id = req.id;
  try {
    if (req.method === 'initialize') {
      writeRpc({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'agent-arena-mcp', version: '1.0.0' },
        },
      });
    } else if (req.method === 'notifications/initialized') {
      // No response needed
    } else if (req.method === 'tools/list') {
      writeRpc({ jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } });
    } else if (req.method === 'tools/call') {
      const data = await handleToolCall(req.params?.name, req.params?.arguments || {});
      writeRpc({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] },
      });
    } else if (id !== undefined) {
      writeRpc({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req.method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      writeRpc({ jsonrpc: '2.0', id, error: { code: -32000, message: String(err?.message || err) } });
    }
  }
});
