import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { TOOL_DEFINITIONS, callTool, type ToolDependencies } from './tools.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
export function createMcpServer(deps: ToolDependencies) {
  const server = new Server({name:'agent-arena',version:'0.1.0'},{capabilities:{tools:{}}});
  server.setRequestHandler(ListToolsRequestSchema, async () => ({tools:[...TOOL_DEFINITIONS]}));
  server.setRequestHandler(CallToolRequestSchema, async (request) => callTool(request.params.name,request.params.arguments,deps));
  return server;
}
export async function runMcpServer(deps: ToolDependencies): Promise<Server> { const server=createMcpServer(deps); await server.connect(new StdioServerTransport()); return server; }
