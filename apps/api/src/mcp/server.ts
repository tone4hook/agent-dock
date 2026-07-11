import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAgentDockTools } from "./tools.js";
import type { AgentDockMcpDeps } from "./types.js";

export function createAgentDockMcpServer(deps: AgentDockMcpDeps): McpServer {
  const server = new McpServer(
    { name: "agent-dock", version: "0.2.0" },
    { capabilities: { tools: {} } },
  );
  registerAgentDockTools(server, deps);
  return server;
}
