import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import {
  AtlassianCacheRepo,
  ContextEntriesRepo,
  NotesRepo,
  ProjectsRepo,
  SettingsRepo,
  TodoListsRepo,
  migrate,
} from "@agent-dock/db";
import type { RuntimeSettingsRecord } from "@agent-dock/shared";
import { ContextArtifactService } from "../src/services/contextArtifacts.js";
import { TerminalManager, type PtyAdapter, type PtyProcess } from "../src/terminalManager.js";
import { buildInteractiveClaudeCommand, WorkstationService } from "../src/services/workstation.js";
import type { WorkTasksService } from "../src/services/workTasks.js";

let db: Database.Database | null = null;
let tempDirs: string[] = [];

function openMemoryDb(): Database.Database {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  migrate(db);
  return db;
}

function tempProjectDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "agent-dock-test-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, ".git", "info"), { recursive: true });
  return dir;
}

afterEach(() => {
  db?.close();
  db = null;
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  tempDirs = [];
});

describe("ContextArtifactService", () => {
  it("writes focused context and excludes .agent-dock locally", () => {
    const database = openMemoryDb();
    const projects = new ProjectsRepo(database);
    const atlassianCache = new AtlassianCacheRepo(database);
    const contextEntries = new ContextEntriesRepo(database);
    const notes = new NotesRepo(database);
    const todoLists = new TodoListsRepo(database);
    const rootPath = tempProjectDir();
    const project = projects.create({ rootPath, name: "Workstation" });

    atlassianCache.upsertJiraIssue("PROJ-1", {
      detail: {
        summary: "Refactor workstation",
        status: "In Progress",
        assignee: "Ada",
        descriptionMd: "Use terminal mode.",
      },
      comments: [{ id: "c1", author: "Grace", bodyMd: "Keep context local.", createdAt: "2026-07-07" }],
    });
    contextEntries.create({
      scopeType: "jira",
      scopeId: "PROJ-1",
      author: "claude",
      kind: "investigation",
      title: "Finding",
      bodyMd: "The old planner path is gone.",
    });
    const note = notes.create({ source: "manual", title: "Decision", body: "Claude runs in PTY." });
    notes.addJiraLink(note.id, "PROJ-1");
    const list = todoLists.createList({ name: "Now" });
    const todo = todoLists.createItem({ listId: list.id, body: "Wire MCP tools" });
    todoLists.addJiraLink(todo.id, "PROJ-1");

    const service = new ContextArtifactService({
      projects,
      atlassianCache,
      contextEntries,
      notes,
      todoLists,
    });

    const result = service.writeCurrent({ projectId: project.id, jiraKey: "PROJ-1" });

    expect(readFileSync(result.markdownPath, "utf8")).toContain("Refactor workstation");
    expect(readFileSync(result.markdownPath, "utf8")).toContain("Claude runs in PTY");
    expect(readFileSync(result.jsonPath, "utf8")).toContain('"key": "PROJ-1"');
    expect(readFileSync(join(rootPath, ".git", "info", "exclude"), "utf8")).toContain(".agent-dock/");
  });
});

describe("WorkstationService.installSkill", () => {
  it("writes the skill file into the project directory and excludes it from git", () => {
    const rootPath = tempProjectDir();
    const service = new WorkstationService({
      settings: {} as unknown as SettingsRepo,
      projects: {} as unknown as ProjectsRepo,
      contextArtifacts: {} as unknown as ContextArtifactService,
      workTasks: {} as unknown as WorkTasksService,
      apiBaseUrl: "http://127.0.0.1:8792",
    });

    const skillPath = service.installSkill(rootPath, runtimeSettings());

    expect(skillPath).toBe(join(rootPath, ".claude", "skills", "agent-dock-workstation", "SKILL.md"));
    expect(readFileSync(skillPath, "utf8")).toContain("mcp__agent-dock__create_work_task");
    expect(readFileSync(join(rootPath, ".git", "info", "exclude"), "utf8")).toContain(
      ".claude/skills/agent-dock-workstation/",
    );
  });
});

class FakePtyProcess implements PtyProcess {
  readonly pid = 1234;
  readonly writes: string[] = [];
  readonly resizes: Array<{ cols: number; rows: number }> = [];
  killed = false;
  private dataHandlers: Array<(data: string) => void> = [];
  private exitHandlers: Array<(event: { exitCode: number; signal?: number }) => void> = [];

  onData(cb: (data: string) => void): { dispose(): void } {
    this.dataHandlers.push(cb);
    return { dispose: () => undefined };
  }

  onExit(cb: (event: { exitCode: number; signal?: number }) => void): { dispose(): void } {
    this.exitHandlers.push(cb);
    return { dispose: () => undefined };
  }

  write(data: string): void {
    this.writes.push(data);
  }

  resize(cols: number, rows: number): void {
    this.resizes.push({ cols, rows });
  }

  kill(): void {
    this.killed = true;
  }

  emitData(data: string): void {
    for (const handler of this.dataHandlers) handler(data);
  }
}

function runtimeSettings(): RuntimeSettingsRecord {
  return {
    workspaceDir: null,
    defaultShell: "/bin/zsh",
    claudeExecutable: "claude",
    claudeArgs: [],
    terminalFontSize: 14,
    terminalTheme: "system",
    contextArtifactsEnabled: true,
    mcpToken: "abcdefghijklmnopqrstuvwxyz",
  };
}

class FakeWebSocket extends EventEmitter {
  readyState = WebSocket.OPEN;
  readonly sent: string[] = [];
  closed = false;

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.readyState = WebSocket.CLOSED;
    this.emit("close");
  }

  receive(payload: unknown): void {
    this.emit("message", Buffer.from(JSON.stringify(payload)));
  }

  jsonAt(index: number): unknown {
    return JSON.parse(this.sent[index] ?? "null") as unknown;
  }
}

describe("TerminalManager", () => {
  it("creates a terminal, streams through websocket, starts Claude, and cleans up", async () => {
    const rootPath = tempProjectDir();
    const settings = { getRuntime: () => runtimeSettings() } as unknown as SettingsRepo;
    const projects = {
      get: (id: string) =>
        id === "project-1"
          ? {
              id,
              rootPath,
              name: "Project 1",
              defaultBaseRef: "main",
              archivedAt: null,
              createdAt: "",
              updatedAt: "",
            }
          : null,
    } as unknown as ProjectsRepo;
    const fake = new FakePtyProcess();
    const ptyAdapter: PtyAdapter = {
      spawn: () => fake,
    };
    const workstation = {
      prepareWorkTaskClaude: async () => ({
        settings: runtimeSettings(),
        artifact: null,
        skillPath: "/tmp/SKILL.md",
        mcpConfigured: true,
        mcpError: null,
        command: "AGENT_DOCK_WORK_TASK_ID=task-1 AGENT_DOCK_WORK_SESSION_ID=session-1 claude",
      }),
    } as unknown as WorkstationService;
    const workTasks = {
      require: () => ({
        id: "task-1",
        projects: [{ projectId: "project-1", isPrimary: true, project: projects.get("project-1") }],
      }),
      createSession: () => ({
        id: "session-1",
        workTaskId: "task-1",
        projectId: "project-1",
        terminalId: "terminal",
        status: "active",
        focusJson: "{}",
        handoffMd: "",
        startedAt: "",
        endedAt: null,
        createdAt: "",
        updatedAt: "",
      }),
      getSession: () => null,
      interruptTerminal: () => undefined,
    };
    const manager = new TerminalManager({
      settings,
      projects,
      workstation,
      workTasks: workTasks as never,
      ptyAdapter,
      maxReplayChars: 2000,
    });
    const terminal = manager.create({ projectId: "project-1", cols: 80, rows: 24 });
    const session = (manager as unknown as { sessions: Map<string, unknown> }).sessions.get(terminal.id);
    const ws = new FakeWebSocket();
    (manager as unknown as { attachClient: (session: unknown, ws: WebSocket) => void }).attachClient(
      session,
      ws as unknown as WebSocket,
    );

    const snapshot = ws.jsonAt(0) as { type: string; terminal: { id: string } };
    expect(snapshot.type).toBe("snapshot");
    expect(snapshot.terminal.id).toBe(terminal.id);

    fake.emitData("hello from shell");
    expect(ws.jsonAt(1)).toEqual({ type: "output", data: "hello from shell" });

    ws.receive({ type: "input", data: "pwd\r" });
    ws.receive({ type: "resize", cols: 100, rows: 40 });
    expect(fake.writes).toContain("pwd\r");
    expect(fake.resizes).toEqual([{ cols: 100, rows: 40 }]);

    await manager.startClaude(terminal.id, { workTaskId: "task-1" });
    expect(fake.writes.some((write) => write.includes("AGENT_DOCK_WORK_TASK_ID=task-1"))).toBe(true);

    ws.close();
    manager.delete(terminal.id);
    expect(fake.killed).toBe(true);
  });

  it("keeps workspace shells untracked until the user types a command", async () => {
    const rootPath = tempProjectDir();
    const settings = { getRuntime: () => runtimeSettings() } as unknown as SettingsRepo;
    const projects = { get: () => null } as unknown as ProjectsRepo;
    const fake = new FakePtyProcess();
    const manager = new TerminalManager({
      settings,
      projects,
      workstation: {} as unknown as WorkstationService,
      workTasks: { interruptTerminal: () => undefined } as never,
      ptyAdapter: { spawn: () => fake },
    });

    const terminal = manager.create({ cwd: rootPath, title: "Workspace" });
    expect(terminal.projectId).toBeNull();
    expect(fake.writes).toEqual([]);
  });

  it("rejects foreign WebSocket origins before attaching to a PTY", async () => {
    const rootPath = tempProjectDir();
    const fake = new FakePtyProcess();
    const manager = new TerminalManager({
      settings: { getRuntime: () => runtimeSettings() } as unknown as SettingsRepo,
      projects: { get: () => null } as unknown as ProjectsRepo,
      workstation: {} as unknown as WorkstationService,
      workTasks: { interruptTerminal: () => undefined } as never,
      ptyAdapter: { spawn: () => fake },
    });
    const terminal = manager.create({ cwd: rootPath });
    const server = createServer();
    manager.attach(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const url = `ws://127.0.0.1:${port}/api/terminals/${terminal.id}/socket`;

    const denied = new WebSocket(url, { origin: "http://127.0.0.1:6000" });
    await new Promise<void>((resolve, reject) => {
      denied.once("open", () => reject(new Error("Foreign WebSocket origin was accepted")));
      denied.once("error", () => resolve());
    });

    const allowed = new WebSocket(url, { origin: "http://127.0.0.1:5173" });
    const snapshot = await new Promise<{ type: string }>((resolve, reject) => {
      allowed.once("message", (data) => resolve(JSON.parse(data.toString()) as { type: string }));
      allowed.once("error", reject);
    });
    expect(snapshot.type).toBe("snapshot");
    allowed.close();
    manager.shutdown();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
});

describe("interactive Claude command", () => {
  it("carries task/session IDs and visible additional project access without headless flags", () => {
    const command = buildInteractiveClaudeCommand(
      { ...runtimeSettings(), claudeArgs: ["--model", "sonnet"] },
      {
        workTaskId: "task-1",
        workSessionId: "session-1",
        additionalRoots: ["/tmp/second project"],
      },
    );
    expect(command).toContain("AGENT_DOCK_WORK_TASK_ID=task-1");
    expect(command).toContain("AGENT_DOCK_WORK_SESSION_ID=session-1");
    expect(command).toContain("--add-dir '/tmp/second project'");
    expect(command).not.toMatch(/(?:^|\s)(?:-p|--print|--bg|--background)(?:\s|$)/);
  });

  it("rejects headless and background arguments", () => {
    for (const prohibited of ["-p", "--print", "--bg", "--background"]) {
      expect(() => buildInteractiveClaudeCommand(
        { ...runtimeSettings(), claudeArgs: [prohibited] },
        { workTaskId: "task-1", workSessionId: "session-1", additionalRoots: [] },
      )).toThrow(/only starts interactive sessions/);
    }
  });
});
