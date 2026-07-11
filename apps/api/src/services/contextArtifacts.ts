import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type {
  AtlassianCacheRepo,
  ContextEntriesRepo,
  NotesRepo,
  ProjectsRepo,
  TodoListsRepo,
  WorkSessionsRepo,
  WorkTasksRepo,
} from "@agent-dock/db";
import type { ContextEntry, Project, TodoItem, WorkSession, WorkTask, WorkTaskFile } from "@agent-dock/shared";

export interface ContextArtifactInput {
  projectId: string;
  jiraKey?: string | null;
}

export interface ContextArtifactResult {
  project: Project;
  jiraKey: string | null;
  markdownPath: string;
  jsonPath: string;
  markdown: string;
  json: WorkstationContextJson;
}

export interface WorkstationContextJson {
  generatedAt: string;
  project: {
    id: string;
    name: string;
    rootPath: string;
    defaultBaseRef: string;
  };
  jira: JiraContext | null;
  projectContext: ContextEntry[];
  jiraContext: ContextEntry[];
  linkedNotes: Array<{
    id: string;
    title: string;
    body: string;
    tags: string[];
  }>;
  linkedTodos: TodoItem[];
}

export interface WorkTaskContextInput {
  workTaskId: string;
  workSessionId?: string | null;
}

export interface WorkTaskContextJson {
  generatedAt: string;
  task: WorkTask;
  projects: Project[];
  jira: JiraContext[];
  linkedNotes: Array<{
    id: string;
    title: string;
    body: string;
    tags: string[];
  }>;
  relevantFiles: WorkTaskFile[];
  taskContext: ContextEntry[];
  session: WorkSession | null;
  sessionContext: ContextEntry[];
  latestHandoff: string | null;
}

export interface WorkTaskArtifactResult {
  workTaskId: string;
  workSessionId: string | null;
  json: WorkTaskContextJson;
  markdown: string;
  artifacts: Array<{
    projectId: string;
    markdownPath: string;
    jsonPath: string;
    currentMarkdownPath: string;
    currentJsonPath: string;
  }>;
}

interface JiraContext {
  key: string;
  summary: string;
  status: string | null;
  assignee: string | null;
  updated: string | null;
  descriptionMd: string;
  comments: Array<{ id: string; author: string | null; bodyMd: string; createdAt: string }>;
}

export interface ContextArtifactServiceDeps {
  projects: ProjectsRepo;
  atlassianCache: AtlassianCacheRepo;
  contextEntries: ContextEntriesRepo;
  notes: NotesRepo;
  todoLists: TodoListsRepo;
  workTasks: WorkTasksRepo;
  workSessions: WorkSessionsRepo;
}

export class ContextArtifactService {
  constructor(private readonly deps: ContextArtifactServiceDeps) {}

  writeCurrent(input: ContextArtifactInput): ContextArtifactResult {
    const project = this.deps.projects.get(input.projectId);
    if (!project) throw new Error("Project not found");
    const jiraKey = input.jiraKey?.trim() || null;
    const json = this.buildJson(project, jiraKey);
    const markdown = renderContextMarkdown(json);
    const baseDir = join(project.rootPath, ".agent-dock", "context");
    const markdownPath = join(baseDir, "current.md");
    const jsonPath = join(baseDir, "current.json");
    mkdirSync(dirname(markdownPath), { recursive: true });
    writeFileSync(markdownPath, markdown, "utf8");
    writeFileSync(jsonPath, `${JSON.stringify(json, null, 2)}\n`, "utf8");
    ensureGitInfoExclude(project.rootPath);
    return { project, jiraKey, markdownPath, jsonPath, markdown, json };
  }

  buildJson(project: Project, jiraKey: string | null): WorkstationContextJson {
    const projectContext = this.deps.contextEntries.listForScope("project", project.id, 50);
    const jiraContext = jiraKey ? this.deps.contextEntries.listForScope("jira", jiraKey, 100) : [];
    const linkedNotes = jiraKey ? this.notesForJira(jiraKey) : [];
    const linkedTodos = jiraKey ? this.deps.todoLists.listItemsForJira(jiraKey) : [];
    return {
      generatedAt: new Date().toISOString(),
      project: {
        id: project.id,
        name: project.name,
        rootPath: project.rootPath,
        defaultBaseRef: project.defaultBaseRef,
      },
      jira: jiraKey ? this.jiraContext(jiraKey) : null,
      projectContext,
      jiraContext,
      linkedNotes,
      linkedTodos,
    };
  }

  buildWorkTaskJson(input: WorkTaskContextInput): WorkTaskContextJson {
    const task = this.deps.workTasks.get(input.workTaskId);
    if (!task) throw new Error("Work task not found");
    const projects = this.deps.workTasks
      .listProjects(task.id)
      .map((link) => this.deps.projects.get(link.projectId))
      .filter((project): project is Project => project !== null);
    const jira = this.deps.workTasks
      .listJira(task.id)
      .map((link) => this.jiraContext(link.jiraKey))
      .filter((issue): issue is JiraContext => issue !== null);
    const linkedNotes = this.deps.workTasks.listNotes(task.id).flatMap((link) => {
      const note = this.deps.notes.get(link.noteId);
      return note
        ? [{ id: note.id, title: note.title, body: note.body, tags: this.deps.notes.listTags(note.id) }]
        : [];
    });
    const session = input.workSessionId ? this.deps.workSessions.get(input.workSessionId) : null;
    if (session && session.workTaskId !== task.id) throw new Error("Work session does not belong to work task");
    const sessions = this.deps.workSessions.listForTask(task.id, 100);
    return {
      generatedAt: new Date().toISOString(),
      task,
      projects,
      jira,
      linkedNotes,
      relevantFiles: this.deps.workTasks.listFiles(task.id),
      taskContext: this.deps.contextEntries.listForScope("work_task", task.id, 200),
      session,
      sessionContext: session
        ? this.deps.contextEntries.listForScope("work_session", session.id, 200)
        : [],
      latestHandoff: sessions.find((row) => row.handoffMd.trim())?.handoffMd ?? null,
    };
  }

  writeWorkTask(input: WorkTaskContextInput): WorkTaskArtifactResult {
    const json = this.buildWorkTaskJson(input);
    if (json.projects.length === 0) throw new Error("Work task has no linked projects");
    const markdown = renderWorkTaskMarkdown(json);
    const artifacts = json.projects.map((project) => {
      const baseDir = join(project.rootPath, ".agent-dock", "context");
      const taskDir = join(baseDir, "work-tasks");
      const taskMarkdownPath = join(taskDir, `${json.task.id}.md`);
      const taskJsonPath = join(taskDir, `${json.task.id}.json`);
      const currentMarkdownPath = join(baseDir, "current.md");
      const currentJsonPath = join(baseDir, "current.json");
      writeArtifactPair(taskMarkdownPath, taskJsonPath, markdown, json);
      writeArtifactPair(currentMarkdownPath, currentJsonPath, markdown, json);
      if (json.session) {
        writeArtifactPair(
          join(baseDir, "sessions", `${json.session.id}.md`),
          join(baseDir, "sessions", `${json.session.id}.json`),
          markdown,
          json,
        );
      }
      ensureGitInfoExclude(project.rootPath);
      return {
        projectId: project.id,
        markdownPath: taskMarkdownPath,
        jsonPath: taskJsonPath,
        currentMarkdownPath,
        currentJsonPath,
      };
    });
    return {
      workTaskId: json.task.id,
      workSessionId: json.session?.id ?? null,
      json,
      markdown,
      artifacts,
    };
  }

  private jiraContext(jiraKey: string): JiraContext | null {
    const cached = this.deps.atlassianCache.getJiraIssue(jiraKey);
    if (!cached) return null;
    const parsed = safeParse<{ detail?: Partial<JiraContext>; comments?: JiraContext["comments"] }>(
      cached.payloadJson,
    );
    const detail = parsed?.detail ?? {};
    return {
      key: jiraKey,
      summary: stringValue(detail.summary),
      status: stringOrNull(detail.status),
      assignee: stringOrNull(detail.assignee),
      updated: stringOrNull(detail.updated),
      descriptionMd: stringValue(detail.descriptionMd),
      comments: Array.isArray(parsed?.comments) ? parsed.comments : [],
    };
  }

  private notesForJira(jiraKey: string): WorkstationContextJson["linkedNotes"] {
    return this.deps.notes
      .list()
      .filter((note) => this.deps.notes.listJiraLinks(note.id).includes(jiraKey))
      .map((note) => ({
        id: note.id,
        title: note.title,
        body: note.body,
        tags: this.deps.notes.listTags(note.id),
      }));
  }
}

export function renderContextMarkdown(context: WorkstationContextJson): string {
  const lines: string[] = [
    "# AgentDock Context",
    "",
    `Generated: ${context.generatedAt}`,
    "",
    "## Project",
    "",
    `- Name: ${context.project.name}`,
    `- Root: ${context.project.rootPath}`,
    `- Default base ref: ${context.project.defaultBaseRef}`,
  ];

  if (context.jira) {
    lines.push("", "## Jira", "", `- Key: ${context.jira.key}`);
    if (context.jira.summary) lines.push(`- Summary: ${context.jira.summary}`);
    if (context.jira.status) lines.push(`- Status: ${context.jira.status}`);
    if (context.jira.assignee) lines.push(`- Assignee: ${context.jira.assignee}`);
    if (context.jira.updated) lines.push(`- Updated: ${context.jira.updated}`);
    if (context.jira.descriptionMd.trim()) {
      lines.push("", "### Description", "", truncate(context.jira.descriptionMd, 6000));
    }
    if (context.jira.comments.length > 0) {
      lines.push("", "### Recent Comments", "");
      for (const comment of context.jira.comments.slice(-8)) {
        lines.push(`#### ${comment.author ?? "unknown"} · ${comment.createdAt}`, "");
        lines.push(truncate(comment.bodyMd, 1600), "");
      }
    }
  }

  renderEntries(lines, "Project Context", context.projectContext);
  renderEntries(lines, "Jira Context", context.jiraContext);

  if (context.linkedNotes.length > 0) {
    lines.push("", "## Linked Notes", "");
    for (const note of context.linkedNotes) {
      lines.push(`### ${note.title}`, "");
      if (note.tags.length > 0) lines.push(`Tags: ${note.tags.join(", ")}`, "");
      lines.push(truncate(note.body, 2400), "");
    }
  }

  if (context.linkedTodos.length > 0) {
    lines.push("", "## Linked Todos", "");
    for (const todo of context.linkedTodos) {
      lines.push(`- [${todo.done ? "x" : " "}] ${todo.body}`);
    }
  }

  lines.push("", "## For Claude Code", "");
  lines.push(
    "Use AgentDock MCP tools to read or update Jira context, notes, and todos instead of relying only on this snapshot.",
  );
  return `${lines.join("\n").trimEnd()}\n`;
}

export function renderWorkTaskMarkdown(context: WorkTaskContextJson): string {
  const lines: string[] = [
    "# AgentDock Work Context",
    "",
    `Generated: ${context.generatedAt}`,
    "",
    "## Work Task",
    "",
    `- ID: ${context.task.id}`,
    `- Title: ${context.task.title}`,
    `- Status: ${context.task.status}`,
  ];
  if (context.task.descriptionMd.trim()) {
    lines.push("", "### Description", "", truncate(context.task.descriptionMd, 6000));
  }
  lines.push("", "## Projects", "");
  for (const project of context.projects) {
    lines.push(`- ${project.name}: ${project.rootPath}`);
  }
  if (context.jira.length) {
    lines.push("", "## Jira", "");
    for (const issue of context.jira) {
      lines.push(`### ${issue.key}${issue.summary ? ` — ${issue.summary}` : ""}`, "");
      if (issue.status) lines.push(`Status: ${issue.status}`, "");
      if (issue.descriptionMd.trim()) lines.push(truncate(issue.descriptionMd, 5000), "");
      if (issue.comments.length) {
        lines.push("#### Recent comments", "");
        for (const comment of issue.comments.slice(-8)) {
          lines.push(`- **${comment.author ?? "unknown"}** (${comment.createdAt}): ${truncate(comment.bodyMd, 1200)}`);
        }
        lines.push("");
      }
    }
  }
  if (context.linkedNotes.length) {
    lines.push("", "## Linked Notes", "");
    for (const note of context.linkedNotes) {
      lines.push(`### ${note.title}`, "", truncate(note.body, 2400), "");
    }
  }
  if (context.relevantFiles.length) {
    lines.push("", "## Relevant Files", "");
    for (const file of context.relevantFiles) {
      const project = context.projects.find((candidate) => candidate.id === file.projectId);
      lines.push(`- ${project?.name ?? file.projectId}: ${file.relativePath}${file.note ? ` — ${file.note}` : ""}`);
    }
  }
  renderEntries(lines, "Task Findings and Context", context.taskContext);
  if (context.session) {
    lines.push(
      "",
      "## Work Session",
      "",
      `- ID: ${context.session.id}`,
      `- Status: ${context.session.status}`,
      `- Started: ${context.session.startedAt}`,
    );
    renderEntries(lines, "Session Context", context.sessionContext);
  }
  if (context.latestHandoff) {
    lines.push("", "## Latest Handoff", "", truncate(context.latestHandoff, 6000));
  }
  lines.push(
    "",
    "## For Claude Code",
    "",
    "Use AGENT_DOCK_WORK_TASK_ID and AGENT_DOCK_WORK_SESSION_ID with AgentDock MCP tools. MCP is the source of truth; these files are local snapshots.",
  );
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderEntries(lines: string[], title: string, entries: ContextEntry[]): void {
  if (entries.length === 0) return;
  lines.push("", `## ${title}`, "");
  for (const entry of entries) {
    lines.push(`### ${entry.title ?? entry.kind}`);
    lines.push(`- Author: ${entry.author}`);
    lines.push(`- Kind: ${entry.kind}`, "");
    lines.push(truncate(entry.bodyMd, 2400), "");
  }
}

function ensureGitInfoExclude(projectRoot: string): void {
  const excludePath = resolveGitExclude(projectRoot);
  if (!excludePath) return;
  mkdirSync(dirname(excludePath), { recursive: true });
  const current = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
  if (current.split(/\r?\n/).some((line) => line.trim() === ".agent-dock/")) return;
  appendFileSync(excludePath, `${current.endsWith("\n") || current.length === 0 ? "" : "\n"}.agent-dock/\n`, "utf8");
}

function resolveGitExclude(projectRoot: string): string | null {
  const dotGit = join(projectRoot, ".git");
  if (!existsSync(dotGit)) return null;
  let gitDir = dotGit;
  if (!statSync(dotGit).isDirectory()) {
    const marker = readFileSync(dotGit, "utf8").trim();
    if (!marker.startsWith("gitdir:")) return null;
    const value = marker.slice("gitdir:".length).trim();
    gitDir = isAbsolute(value) ? value : resolve(projectRoot, value);
  }
  const commonDirMarker = join(gitDir, "commondir");
  if (existsSync(commonDirMarker)) {
    const value = readFileSync(commonDirMarker, "utf8").trim();
    gitDir = isAbsolute(value) ? value : resolve(gitDir, value);
  }
  return join(gitDir, "info", "exclude");
}

function writeArtifactPair(markdownPath: string, jsonPath: string, markdown: string, json: unknown): void {
  mkdirSync(dirname(markdownPath), { recursive: true });
  writeFileSync(markdownPath, markdown, "utf8");
  writeFileSync(jsonPath, `${JSON.stringify(json, null, 2)}\n`, "utf8");
}

function safeParse<T>(json: string): T | null {
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max).trimEnd()}\n\n[truncated]`;
}
