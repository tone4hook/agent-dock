import { Router } from "express";
import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { createAgentDockMcpServer } from "../mcp/server.js";
import type { AgentDockMcpDeps } from "../mcp/types.js";

export function createMcpRouter(deps: AgentDockMcpDeps): Router {
  const router = Router();
  const transports = new Map<string, StreamableHTTPServerTransport>();

  router.use((req, res, next) => {
    const token = deps.settings.getRuntime().mcpToken;
    if (!token || req.header("authorization") !== `Bearer ${token}`) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  });

  router.post("/", async (req, res, next) => {
    try {
      const requestedSession = headerValue(req.headers["mcp-session-id"]);
      let transport = requestedSession ? transports.get(requestedSession) : undefined;
      if (!transport && isInitializeRequest(req.body)) {
        transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
        transport.onclose = () => {
          if (transport?.sessionId) transports.delete(transport.sessionId);
        };
        const server = createAgentDockMcpServer(deps);
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
        if (transport.sessionId) transports.set(transport.sessionId, transport);
        return;
      }
      if (!transport) {
        res.status(400).json({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32000, message: "Invalid or missing MCP session ID" },
        });
        return;
      }
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      next(err);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      const transport = transports.get(headerValue(req.headers["mcp-session-id"]) ?? "");
      if (!transport) {
        res.status(400).send("Invalid or missing MCP session ID");
        return;
      }
      await transport.handleRequest(req, res);
    } catch (err) {
      next(err);
    }
  });

  router.delete("/", async (req, res, next) => {
    try {
      const transport = transports.get(headerValue(req.headers["mcp-session-id"]) ?? "");
      if (!transport) {
        res.status(400).send("Invalid or missing MCP session ID");
        return;
      }
      await transport.handleRequest(req, res);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
