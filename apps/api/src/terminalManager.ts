import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, platform } from "node:os";
import { dirname, join } from "node:path";
import * as pty from "node-pty";
import { WebSocket, WebSocketServer } from "ws";
import type { ProjectsRepo, SettingsRepo } from "@agent-dock/db";
import type { WorkSession } from "@agent-dock/shared";
import type { WorkstationService } from "./services/workstation.js";
import type { WorkTasksService } from "./services/workTasks.js";
import { isAllowedLocalOrigin } from "./security.js";

export interface TerminalSessionSummary {
  id: string;
  title: string;
  projectId: string | null;
  cwd: string;
  shell: string;
  status: "running" | "exited";
  createdAt: string;
  updatedAt: string;
  exitCode: number | null;
  workTaskId: string | null;
  workSessionId: string | null;
}

export interface TerminalCreateInput {
  projectId?: string | null;
  cwd?: string | null;
  title?: string | null;
  cols?: number;
  rows?: number;
}

export interface StartClaudeInput {
  workTaskId: string;
}

export interface PtyProcess {
  readonly pid: number;
  onData(cb: (data: string) => void): { dispose(): void };
  onExit(cb: (event: { exitCode: number; signal?: number }) => void): { dispose(): void };
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
}

export interface PtyAdapter {
  spawn(shell: string, args: string[], options: pty.IPtyForkOptions): PtyProcess;
}

interface TerminalSession {
  summary: TerminalSessionSummary;
  process: PtyProcess;
  clients: Set<WebSocket>;
  buffer: string[];
  bufferedChars: number;
}

export interface TerminalManagerDeps {
  settings: SettingsRepo;
  projects: ProjectsRepo;
  workstation: WorkstationService;
  workTasks: WorkTasksService;
  ptyAdapter?: PtyAdapter;
  maxReplayChars?: number;
}

type ClientMessage =
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "ping" };

export class TerminalManager {
  private readonly sessions = new Map<string, TerminalSession>();
  private readonly ptyAdapter: PtyAdapter;
  private readonly maxReplayChars: number;
  private wss: WebSocketServer | null = null;

  constructor(private readonly deps: TerminalManagerDeps) {
    ensureNodePtyHelperExecutable();
    this.ptyAdapter = deps.ptyAdapter ?? {
      spawn: (shell, args, options) => pty.spawn(shell, args, options),
    };
    this.maxReplayChars = deps.maxReplayChars ?? 160_000;
  }

  list(): TerminalSessionSummary[] {
    return [...this.sessions.values()].map((session) => this.refreshWorkSession(session.summary));
  }

  create(input: TerminalCreateInput = {}): TerminalSessionSummary {
    const cwd = this.resolveCwd(input);
    const shell = this.deps.settings.getRuntime().defaultShell || defaultShell();
    const id = cryptoRandomId();
    const now = new Date().toISOString();
    const proc = this.ptyAdapter.spawn(shell, [], {
      name: "xterm-256color",
      cols: input.cols ?? 100,
      rows: input.rows ?? 30,
      cwd,
      env: terminalEnv(),
    });
    const session: TerminalSession = {
      summary: {
        id,
        title: input.title?.trim() || this.defaultTitle(input.projectId ?? null, cwd),
        projectId: input.projectId ?? null,
        cwd,
        shell,
        status: "running",
        createdAt: now,
        updatedAt: now,
        exitCode: null,
        workTaskId: null,
        workSessionId: null,
      },
      process: proc,
      clients: new Set(),
      buffer: [],
      bufferedChars: 0,
    };
    proc.onData((data) => this.broadcastOutput(session, data));
    proc.onExit((event) => {
      session.summary.status = "exited";
      session.summary.exitCode = event.exitCode;
      session.summary.updatedAt = new Date().toISOString();
      this.deps.workTasks.interruptTerminal(session.summary.id);
      this.broadcast(session, { type: "status", status: "exited", exitCode: event.exitCode });
    });
    this.sessions.set(id, session);
    return session.summary;
  }

  get(id: string): TerminalSessionSummary | null {
    const summary = this.sessions.get(id)?.summary;
    return summary ? this.refreshWorkSession(summary) : null;
  }

  delete(id: string): boolean {
    const session = this.sessions.get(id);
    if (!session) return false;
    for (const client of session.clients) client.close(1000, "terminal deleted");
    if (session.summary.status === "running") session.process.kill();
    this.deps.workTasks.interruptTerminal(id);
    this.sessions.delete(id);
    return true;
  }

  async startClaude(id: string, input: StartClaudeInput): Promise<{
    terminal: TerminalSessionSummary;
    workSession: WorkSession;
    mcpConfigured: boolean;
    mcpError: string | null;
    artifactPath: string | null;
  }> {
    const session = this.sessions.get(id);
    if (!session) throw new Error("Terminal not found");
    if (session.summary.workSessionId) {
      const existing = this.deps.workTasks.getSession(session.summary.workSessionId);
      if (existing?.status === "active") throw new Error("This terminal already has an active Claude work session");
    }
    const task = this.deps.workTasks.require(input.workTaskId);
    const primary = task.projects.find((project) => project.isPrimary);
    if (!primary) throw new Error("Work task has no primary project");
    if (session.summary.projectId !== primary.projectId) {
      throw new Error("Terminal must be opened in the work task's primary project");
    }
    const workSession = this.deps.workTasks.createSession(task.id, session.summary.id);
    let prepared;
    try {
      prepared = await this.deps.workstation.prepareWorkTaskClaude({
        workTaskId: task.id,
        workSessionId: workSession.id,
      });
    } catch (err) {
      this.deps.workTasks.interruptTerminal(session.summary.id);
      throw err;
    }
    session.summary.workTaskId = task.id;
    session.summary.workSessionId = workSession.id;
    if (prepared.artifact) {
      const primaryArtifact = prepared.artifact.artifacts.find((artifact) => artifact.projectId === primary.projectId);
      this.broadcastOutput(
        session,
        `\r\n[AgentDock] Context written to ${primaryArtifact?.markdownPath ?? "task artifacts"}\r\n`,
      );
    }
    if (!prepared.mcpConfigured && prepared.mcpError) {
      this.broadcastOutput(
        session,
        `[AgentDock] MCP auto-config failed; Claude may ask you to run /mcp. ${prepared.mcpError}\r\n`,
      );
    }
    this.broadcastOutput(session, `[AgentDock] Work task ${task.id}; session ${workSession.id}\r\n`);
    session.process.write(`${prepared.command}\r`);
    session.summary.updatedAt = new Date().toISOString();
    return {
      terminal: session.summary,
      workSession,
      mcpConfigured: prepared.mcpConfigured,
      mcpError: prepared.mcpError,
      artifactPath:
        prepared.artifact?.artifacts.find((artifact) => artifact.projectId === primary.projectId)?.markdownPath ?? null,
    };
  }

  attach(server: Server): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ noServer: true });
    server.on("upgrade", (req, socket, head) => {
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      const match = /^\/api\/terminals\/([^/]+)\/socket$/.exec(pathname);
      if (!match) return;
      if (!isAllowedLocalOrigin(typeof req.headers.origin === "string" ? req.headers.origin : undefined)) {
        socket.destroy();
        return;
      }
      const session = this.sessions.get(decodeURIComponent(match[1]));
      if (!session) {
        socket.destroy();
        return;
      }
      this.wss?.handleUpgrade(req, socket, head, (ws) => this.attachClient(session, ws));
    });
  }

  shutdown(): void {
    for (const id of [...this.sessions.keys()]) this.delete(id);
    this.wss?.close();
    this.wss = null;
  }

  private attachClient(session: TerminalSession, ws: WebSocket): void {
    session.clients.add(ws);
    ws.send(JSON.stringify({ type: "snapshot", terminal: session.summary }));
    for (const data of session.buffer) ws.send(JSON.stringify({ type: "output", data }));
    ws.on("message", (raw) => {
      const msg = parseClientMessage(raw.toString());
      if (!msg) return;
      if (msg.type === "input") {
        session.process.write(msg.data);
      } else if (msg.type === "resize") {
        session.process.resize(Math.max(20, msg.cols), Math.max(5, msg.rows));
      } else if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
      }
      session.summary.updatedAt = new Date().toISOString();
    });
    ws.on("close", () => {
      session.clients.delete(ws);
    });
  }

  private broadcastOutput(session: TerminalSession, data: string): void {
    session.buffer.push(data);
    session.bufferedChars += data.length;
    while (session.bufferedChars > this.maxReplayChars && session.buffer.length > 1) {
      const removed = session.buffer.shift() ?? "";
      session.bufferedChars -= removed.length;
    }
    session.summary.updatedAt = new Date().toISOString();
    this.broadcast(session, { type: "output", data });
  }

  private broadcast(session: TerminalSession, payload: unknown): void {
    const text = JSON.stringify(payload);
    for (const client of session.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(text);
    }
  }

  private resolveCwd(input: TerminalCreateInput): string {
    if (input.cwd?.trim()) return input.cwd.trim();
    if (input.projectId) {
      const project = this.deps.projects.get(input.projectId);
      if (!project) throw new Error("Project not found");
      return project.rootPath;
    }
    return this.deps.settings.getRuntime().workspaceDir ?? homedir();
  }

  private defaultTitle(projectId: string | null, cwd: string): string {
    if (projectId) return this.deps.projects.get(projectId)?.name ?? "Project";
    return cwd;
  }

  private refreshWorkSession(summary: TerminalSessionSummary): TerminalSessionSummary {
    if (!summary.workSessionId) return summary;
    const session = this.deps.workTasks.getSession(summary.workSessionId);
    if (!session || session.status !== "active") {
      summary.workSessionId = null;
      summary.workTaskId = null;
    }
    return summary;
  }
}

function parseClientMessage(raw: string): ClientMessage | null {
  try {
    const parsed = JSON.parse(raw) as Partial<ClientMessage>;
    if (parsed.type === "input" && typeof parsed.data === "string") return parsed as ClientMessage;
    if (
      parsed.type === "resize" &&
      typeof parsed.cols === "number" &&
      typeof parsed.rows === "number"
    ) {
      return parsed as ClientMessage;
    }
    if (parsed.type === "ping") return { type: "ping" };
    return null;
  } catch {
    return null;
  }
}

function defaultShell(): string {
  if (platform() === "win32") return "powershell.exe";
  return process.env.SHELL || "/bin/zsh";
}

function terminalEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.AGENT_DOCK = "1";
  env.TERM = env.TERM || "xterm-256color";
  delete env.AGENT_DOCK_LOCAL_API_TOKEN;
  delete env.AGENT_DOCK_MCP_TOKEN;
  delete env.AGENT_DOCK_WORK_TASK_ID;
  delete env.AGENT_DOCK_WORK_SESSION_ID;
  return env;
}

function ensureNodePtyHelperExecutable(): void {
  if (platform() !== "darwin") return;
  try {
    const require = createRequire(import.meta.url);
    const pkgPath = require.resolve("node-pty/package.json");
    const helperPath = join(dirname(pkgPath), "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper");
    if (existsSync(helperPath)) chmodSync(helperPath, 0o755);
  } catch {
    /* If this repair cannot run, node-pty will surface the spawn error. */
  }
}

function cryptoRandomId(): string {
  return randomUUID();
}
