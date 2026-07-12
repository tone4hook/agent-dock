import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { ProjectsRepo, SettingsRepo } from "@agent-dock/db";
import type { RuntimeSettingsRecord } from "@agent-dock/shared";
import type { ContextArtifactInput, ContextArtifactResult, ContextArtifactService } from "./contextArtifacts.js";
import type { WorkTaskArtifactResult } from "./contextArtifacts.js";
import { ensureGitInfoExclude } from "./gitExclude.js";
import type { WorkTasksService } from "./workTasks.js";

const execFileAsync = promisify(execFile);

export interface WorkstationPrepareInput extends ContextArtifactInput {}

export interface WorkstationPrepareResult {
  settings: RuntimeSettingsRecord;
  artifact: ContextArtifactResult | null;
  skillPath: string;
  mcpConfigured: boolean;
  mcpError: string | null;
}

export interface WorkTaskPrepareResult {
  settings: RuntimeSettingsRecord;
  artifact: WorkTaskArtifactResult | null;
  skillPath: string;
  mcpConfigured: boolean;
  mcpError: string | null;
  command: string;
}

export interface WorkstationServiceDeps {
  settings: SettingsRepo;
  projects: ProjectsRepo;
  contextArtifacts: ContextArtifactService;
  workTasks: WorkTasksService;
  apiBaseUrl: string;
}

export class WorkstationService {
  constructor(private readonly deps: WorkstationServiceDeps) {}

  async prepareClaude(input: WorkstationPrepareInput): Promise<WorkstationPrepareResult> {
    const project = this.deps.projects.get(input.projectId);
    if (!project) throw new Error("Project not found");
    const settings = this.ensureMcpToken();
    const skillPath = this.installSkill(project.rootPath, settings);
    const artifact = settings.contextArtifactsEnabled
      ? this.deps.contextArtifacts.writeCurrent(input)
      : null;
    const mcp = await this.configureProjectMcp(project.rootPath, settings);
    return {
      settings,
      artifact,
      skillPath,
      mcpConfigured: mcp.ok,
      mcpError: mcp.error,
    };
  }

  async prepareWorkTaskClaude(input: {
    workTaskId: string;
    workSessionId: string;
  }): Promise<WorkTaskPrepareResult> {
    const task = this.deps.workTasks.require(input.workTaskId);
    const primary = task.projects.find((project) => project.isPrimary);
    if (!primary) throw new Error("Work task has no primary project");
    const settings = this.ensureMcpToken();
    assertInteractiveClaudeSettings(settings);
    const skillPath = this.installSkill(primary.project.rootPath, settings);
    const artifact = settings.contextArtifactsEnabled
      ? this.deps.contextArtifacts.writeWorkTask({
          workTaskId: task.id,
          workSessionId: input.workSessionId,
        })
      : null;
    const mcp = await this.configureProjectMcp(primary.project.rootPath, settings);
    const additionalRoots = task.projects
      .filter((project) => !project.isPrimary)
      .map((project) => project.project.rootPath);
    return {
      settings,
      artifact,
      skillPath,
      mcpConfigured: mcp.ok,
      mcpError: mcp.error,
      command: buildInteractiveClaudeCommand(settings, {
        workTaskId: task.id,
        workSessionId: input.workSessionId,
        additionalRoots,
      }),
    };
  }

  ensureMcpToken(): RuntimeSettingsRecord {
    const settings = this.deps.settings.getRuntime();
    if (settings.mcpToken) return settings;
    return this.deps.settings.setRuntime({
      ...settings,
      mcpToken: randomBytes(24).toString("hex"),
    });
  }

  installSkill(rootPath: string, settings = this.ensureMcpToken()): string {
    const skillPath = join(rootPath, ".claude", "skills", "agent-dock-workstation", "SKILL.md");
    mkdirSync(dirname(skillPath), { recursive: true });
    writeFileSync(skillPath, skillMarkdown(settings), "utf8");
    ensureGitInfoExclude(rootPath, ".claude/skills/agent-dock-workstation/");
    return skillPath;
  }

  private async configureProjectMcp(
    cwd: string,
    settings: RuntimeSettingsRecord,
  ): Promise<{ ok: true; error: null } | { ok: false; error: string }> {
    const config = JSON.stringify({
      type: "http",
      url: `${this.deps.apiBaseUrl}/mcp`,
      headers: { Authorization: `Bearer ${settings.mcpToken ?? ""}` },
    });
    try {
      await execFileAsync(
        settings.claudeExecutable,
        ["mcp", "add-json", "agent-dock", config, "--scope", "local"],
        { cwd, timeout: 15000 },
      );
      return { ok: true, error: null };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

export function assertInteractiveClaudeSettings(settings: RuntimeSettingsRecord): void {
  const prohibited = new Set(["-p", "--print", "--bg", "--background"]);
  const found = settings.claudeArgs.find((arg) => prohibited.has(arg));
  if (found) throw new Error(`Claude argument ${found} is not allowed; AgentDock only starts interactive sessions`);
  if (!settings.claudeExecutable.trim() || /[\r\n]/.test(settings.claudeExecutable)) {
    throw new Error("Claude executable is invalid");
  }
}

export function buildInteractiveClaudeCommand(
  settings: RuntimeSettingsRecord,
  input: { workTaskId: string; workSessionId: string; additionalRoots: string[] },
): string {
  assertInteractiveClaudeSettings(settings);
  const argv = [settings.claudeExecutable, ...settings.claudeArgs];
  for (const root of input.additionalRoots) argv.push("--add-dir", root);
  const env = [
    `AGENT_DOCK_WORK_TASK_ID=${shellQuote(input.workTaskId)}`,
    `AGENT_DOCK_WORK_SESSION_ID=${shellQuote(input.workSessionId)}`,
  ];
  return `${env.join(" ")} ${argv.map(shellQuote).join(" ")}`;
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

function skillMarkdown(settings: RuntimeSettingsRecord): string {
  return `---
name: agent-dock-workstation
description: Use AgentDock when working from a tracked work task, saved Jira issue, local note, todo, investigation, or handoff in this workstation.
allowed-tools: mcp__agent-dock__list_work_tasks, mcp__agent-dock__get_work_task, mcp__agent-dock__get_work_session, mcp__agent-dock__create_work_task, mcp__agent-dock__update_work_task, mcp__agent-dock__link_work_task, mcp__agent-dock__unlink_work_task, mcp__agent-dock__add_relevant_file, mcp__agent-dock__remove_relevant_file, mcp__agent-dock__add_context_entry, mcp__agent-dock__update_context_entry, mcp__agent-dock__finish_work_session, mcp__agent-dock__list_saved_jira, mcp__agent-dock__get_jira_issue, mcp__agent-dock__list_notes, mcp__agent-dock__create_note, mcp__agent-dock__list_todos, mcp__agent-dock__create_todo, mcp__agent-dock__update_todo, mcp__agent-dock__get_work_context, mcp__agent-dock__write_context_artifacts, Read, Bash
---

# AgentDock Workstation

AgentDock is the user's local workstation context layer. Use its MCP tools to read and update work tasks, saved Jira context, notes, relevant files, todos, and session handoffs.

## Workstation Loop

1. Read \`AGENT_DOCK_WORK_TASK_ID\` and \`AGENT_DOCK_WORK_SESSION_ID\` from the environment.
2. Call \`get_work_session\` before planning or investigating.
3. Persist findings with \`add_context_entry\` and relevant paths with \`add_relevant_file\` rather than relying on terminal scrollback.
4. Use linked Jira issues and notes as supporting context; Jira description/comments are source snapshots and must not be edited remotely.
5. Before handing work off, call \`finish_work_session\` with a concise durable handoff.
6. When context changes materially, call \`write_context_artifacts\` so local snapshots stay fresh.

## Local Snapshot

When present, read \`.agent-dock/context/current.md\` for a fast local snapshot. Treat it as a cache; MCP tools are the source of truth.

## MCP

AgentDock is configured as the \`agent-dock\` MCP server at ${settings.mcpToken ? "the local API" : "the local API once setup finishes"}.
`;
}
