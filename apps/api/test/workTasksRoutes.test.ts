import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import request from "supertest";
import type { Response } from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { buildContainer, type AppContainer } from "../src/buildContainer.js";

let container: AppContainer;
let tempDir: string;
let oldDataDir: string | undefined;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), "agent-dock-routes-"));
  oldDataDir = process.env.AGENT_DOCK_DATA_DIR;
  process.env.AGENT_DOCK_DATA_DIR = join(tempDir, "data");
  container = buildContainer();
});

afterEach(() => {
  vi.restoreAllMocks();
  container.terminals.shutdown();
  container.close();
  if (oldDataDir === undefined) delete process.env.AGENT_DOCK_DATA_DIR;
  else process.env.AGENT_DOCK_DATA_DIR = oldDataDir;
  rmSync(tempDir, { recursive: true, force: true });
});

describe("saved Jira local-first refresh", () => {
  it("replaces cached source fields and preserves local context", async () => {
    container.repos.atlassianCache.upsertJiraIssue("PROJ-7", {
      detail: { key: "PROJ-7", summary: "Old summary", descriptionMd: "Old source" },
      comments: [{ id: "old", bodyMd: "Old comment" }],
    });
    container.repos.atlassianCache.setJiraIssueContext("PROJ-7", "Private local Jira notes");
    const finding = container.repos.contextEntries.create({
      scopeType: "jira",
      scopeId: "PROJ-7",
      author: "claude",
      kind: "investigation",
      bodyMd: "Local finding must survive refresh.",
    });
    const externalDb = new Database(join(tempDir, "data", "agent-dock.sqlite"));
    externalDb.prepare("UPDATE jira_issues SET fetched_at = ? WHERE issue_key = ?").run(
      "2000-01-01 00:00:00",
      "PROJ-7",
    );
    externalDb.close();

    vi.spyOn(container.atlassian, "getJira").mockResolvedValue({
      getIssue: async () => ({
        key: "PROJ-7",
        summary: "Fresh summary",
        status: "In Progress",
        assignee: null,
        reporter: null,
        updated: "2026-07-10T00:00:00.000Z",
        descriptionMd: "Fresh Atlassian source",
        raw: {},
      }),
      getIssueComments: async () => [{
        id: "new",
        author: "Ada",
        bodyMd: "Fresh comment",
        createdAt: "2026-07-10T00:00:00.000Z",
      }],
    } as never);

    const response = await request(createApp(container))
      .get("/api/atlassian/jira/issues/PROJ-7")
      .expect(200);
    expect(response.body).toMatchObject({
      summary: "Fresh summary",
      descriptionMd: "Fresh Atlassian source",
      freshness: "fresh",
      saved: true,
      refreshError: null,
    });
    expect(response.body.comments).toEqual([
      expect.objectContaining({ id: "new", bodyMd: "Fresh comment" }),
    ]);
    expect(response.body.fetchedAt).not.toBe("2000-01-01 00:00:00");

    const cached = container.repos.atlassianCache.getJiraIssue("PROJ-7");
    expect(cached && JSON.parse(cached.payloadJson)).toMatchObject({
      detail: { descriptionMd: "Fresh Atlassian source" },
      comments: [{ id: "new" }],
    });
    expect(container.repos.atlassianCache.getJiraIssueContext("PROJ-7")?.notesMd)
      .toBe("Private local Jira notes");
    expect(container.repos.contextEntries.get(finding.id)?.bodyMd)
      .toBe("Local finding must survive refresh.");
  });

  it("returns a stale cached issue on refresh failure and propagates failure without a cache", async () => {
    container.repos.atlassianCache.upsertJiraIssue("PROJ-8", {
      detail: { key: "PROJ-8", summary: "Cached summary", descriptionMd: "Cached source" },
      comments: [{ id: "cached", bodyMd: "Cached comment" }],
    });
    vi.spyOn(container.atlassian, "getJira").mockResolvedValue({
      getIssue: async () => { throw new Error("Atlassian unavailable"); },
      getIssueComments: async () => [],
    } as never);
    const app = createApp(container);

    const stale = await request(app).get("/api/atlassian/jira/issues/PROJ-8").expect(200);
    expect(stale.body).toMatchObject({
      summary: "Cached summary",
      descriptionMd: "Cached source",
      freshness: "stale",
      saved: true,
      refreshError: "Atlassian unavailable",
    });

    const missing = await request(app).get("/api/atlassian/jira/issues/PROJ-9").expect(400);
    expect(missing.body.error).toContain("Atlassian unavailable");
  });
});

function seedProject(): { id: string; rootPath: string } {
  const rootPath = join(tempDir, "project");
  mkdirSync(join(rootPath, ".git", "info"), { recursive: true });
  const project = container.repos.projects.create({ rootPath, name: "Project" });
  return { id: project.id, rootPath };
}

function rpcBody(response: Response): Record<string, any> {
  if (response.body && Object.keys(response.body).length > 0) return response.body as Record<string, any>;
  const dataLine = response.text.split(/\r?\n/).find((line) => line.startsWith("data: "));
  if (!dataLine) throw new Error(`Missing MCP JSON response: ${response.text}`);
  return JSON.parse(dataLine.slice("data: ".length)) as Record<string, any>;
}

describe("local browser boundary and public settings", () => {
  it("rejects foreign/null/unrecognized loopback origins and allows AgentDock or originless clients", async () => {
    const app = createApp(container);
    await request(app).get("/api/health").set("Origin", "https://evil.example").expect(403);
    await request(app).get("/api/health").set("Origin", "null").expect(403);
    await request(app).get("/api/health").set("Origin", "http://127.0.0.1:6000").expect(403);
    await request(app).get("/api/health").set("Origin", "http://127.0.0.1:5173").expect(200);
    await request(app).get("/api/health").set("Origin", "http://127.0.0.1:5174").expect(200);
    await request(app).get("/api/health").expect(200);
  });

  it("never returns or accepts the MCP token through public settings", async () => {
    const current = container.repos.settings.setRuntime({
      workspaceDir: null,
      defaultShell: "/bin/zsh",
      claudeExecutable: "claude",
      claudeArgs: [],
      terminalFontSize: 14,
      terminalTheme: "system",
      contextArtifactsEnabled: true,
      mcpToken: "abcdefghijklmnopqrstuvwxyz123456",
    });
    expect(current.mcpToken).not.toBeNull();
    const app = createApp(container);
    const getResponse = await request(app).get("/api/settings/runtime").expect(200);
    expect(getResponse.body.settings).not.toHaveProperty("mcpToken");

    const updateResponse = await request(app)
      .put("/api/settings/runtime")
      .send({ ...getResponse.body.settings, mcpToken: "replaced-token-abcdefghijklmnopqrstuvwxyz" })
      .expect(200);
    expect(updateResponse.body.settings).not.toHaveProperty("mcpToken");
    expect(container.repos.settings.getRuntime().mcpToken).toBe("abcdefghijklmnopqrstuvwxyz123456");
  });
});

describe("work task routes", () => {
  it("creates an aggregate, validates links/paths, and finishes with artifacts", async () => {
    const project = seedProject();
    container.repos.atlassianCache.upsertJiraIssue("PROJ-1", {
      detail: { key: "PROJ-1", summary: "Investigate", status: "Open", descriptionMd: "Source" },
      comments: [],
    });
    const note = container.repos.notes.create({ source: "manual", title: "Background", body: "Context" });
    const app = createApp(container);

    const created = await request(app)
      .post("/api/work-tasks")
      .send({ title: "Investigate", primaryProjectId: project.id })
      .expect(201);
    const taskId = created.body.task.id as string;

    await request(app).post(`/api/work-tasks/${taskId}/jira/PROJ-1`).send({}).expect(200);
    await request(app).post(`/api/work-tasks/${taskId}/notes/${note.id}`).send({}).expect(200);
    await request(app)
      .post(`/api/work-tasks/${taskId}/files`)
      .send({ projectId: project.id, relativePath: "src/planned.ts", note: "Likely implementation" })
      .expect(200);
    await request(app)
      .post(`/api/work-tasks/${taskId}/files`)
      .send({ projectId: project.id, relativePath: "../escape.txt" })
      .expect(400);
    const outside = join(tempDir, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(project.rootPath, "linked-outside"), "dir");
    await request(app)
      .post(`/api/work-tasks/${taskId}/files`)
      .send({ projectId: project.id, relativePath: "linked-outside/planned.txt" })
      .expect(400);

    const session = container.workTasks.createSession(taskId, "terminal-test");
    await request(app)
      .post(`/api/work-sessions/${session.id}/finish`)
      .send({ handoffMd: "Investigation complete.", status: "completed" })
      .expect(200);

    const detail = await request(app).get(`/api/work-tasks/${taskId}`).expect(200);
    expect(detail.body.task.jira).toHaveLength(1);
    expect(detail.body.task.notes).toHaveLength(1);
    expect(detail.body.task.files).toHaveLength(1);
    expect(detail.body.task.sessions[0].handoffMd).toContain("complete");
    expect(readFileSync(join(project.rootPath, ".agent-dock", "context", "work-tasks", `${taskId}.md`), "utf8")).toContain("Investigate");
  });
});

describe("MCP route", () => {
  it("authenticates and exposes validated work-task tools through the official transport", async () => {
    const project = seedProject();
    container.repos.settings.setRuntime({
      ...container.repos.settings.getRuntime(),
      mcpToken: "abcdefghijklmnopqrstuvwxyz123456",
    });
    const trackedTask = container.workTasks.create({
      title: "MCP task",
      descriptionMd: "x".repeat(2000),
      primaryProjectId: project.id,
    });
    container.workTasks.create({
      title: "Second MCP task",
      descriptionMd: "y".repeat(2000),
      primaryProjectId: project.id,
    });
    const workSession = container.workTasks.createSession(trackedTask.id, "mcp-terminal");
    const app = createApp(container);
    const headers = {
      Authorization: "Bearer abcdefghijklmnopqrstuvwxyz123456",
      Accept: "application/json, text/event-stream",
    };

    await request(app)
      .post("/mcp")
      .set("Accept", headers.Accept)
      .send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } })
      .expect(401);

    const initialized = await request(app)
      .post("/mcp")
      .set(headers)
      .send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } })
      .expect(200);
    expect(rpcBody(initialized).result.serverInfo.name).toBe("agent-dock");
    const sessionId = initialized.headers["mcp-session-id"] as string;
    expect(sessionId).toBeTruthy();

    const tools = await request(app)
      .post("/mcp")
      .set(headers)
      .set("mcp-session-id", sessionId)
      .send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    if (tools.status !== 200) throw new Error(`MCP tools/list failed: ${tools.status} ${tools.text}`);
    expect(rpcBody(tools).result.tools.map((tool: { name: string }) => tool.name)).toContain("get_work_task");

    const called = await request(app)
      .post("/mcp")
      .set(headers)
      .set("mcp-session-id", sessionId)
      .send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_work_tasks", arguments: { limit: 1, offset: 0 } } })
      .expect(200);
    const text = rpcBody(called).result.content[0].text as string;
    expect(() => JSON.parse(text)).not.toThrow();
    const page = JSON.parse(text);
    expect(page).toMatchObject({ total: 2, limit: 1, nextOffset: 1 });
    expect(page.tasks[0].descriptionTruncated).toBe(true);

    const invalidRelationship = await request(app)
      .post("/mcp")
      .set(headers)
      .set("mcp-session-id", sessionId)
      .send({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "create_todo", arguments: { body: "Must not persist", jiraKey: "MISSING-1" } },
      })
      .expect(200);
    expect(rpcBody(invalidRelationship).result.isError).toBe(true);
    expect(container.repos.todoLists.countLists()).toBe(0);

    const finished = await request(app)
      .post("/mcp")
      .set(headers)
      .set("mcp-session-id", sessionId)
      .send({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "finish_work_session",
          arguments: { workSessionId: workSession.id, handoffMd: "MCP durable handoff", status: "completed" },
        },
      })
      .expect(200);
    expect(JSON.parse(rpcBody(finished).result.content[0].text)).toMatchObject({
      id: workSession.id,
      status: "completed",
      handoffMd: "MCP durable handoff",
    });
    expect(container.repos.contextEntries.listForScope("work_session", workSession.id)[0])
      .toMatchObject({ kind: "handoff", author: "claude", bodyMd: "MCP durable handoff" });
    expect(readFileSync(join(project.rootPath, ".agent-dock", "context", "sessions", `${workSession.id}.md`), "utf8"))
      .toContain("MCP durable handoff");
  });
});
