import { existsSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type {
  AtlassianCacheRepo,
  ContextEntriesRepo,
  NotesRepo,
  ProjectsRepo,
  WorkSessionsRepo,
  WorkTasksRepo,
} from "@agent-dock/db";
import type {
  ContextEntry,
  CreateWorkTaskFileInput,
  CreateWorkTaskInput,
  FinishWorkSessionInput,
  Note,
  Project,
  UpdateWorkTaskInput,
  WorkSession,
  WorkSessionFocus,
  WorkTask,
  WorkTaskFile,
  WorkTaskJiraLink,
  WorkTaskNoteLink,
  WorkTaskProjectLink,
  WorkTaskStatus,
} from "@agent-dock/shared";
import { workSessionFocusSchema } from "@agent-dock/shared";

export interface WorkTaskProjectDetail extends WorkTaskProjectLink {
  project: Project;
}

export interface WorkTaskJiraDetail extends WorkTaskJiraLink {
  summary: string;
  status: string | null;
  fetchedAt: string | null;
}

export interface WorkTaskNoteDetail extends WorkTaskNoteLink {
  note: Note;
}

export interface WorkTaskFileDetail extends WorkTaskFile {
  absolutePath: string;
  exists: boolean;
  pathKind: "file" | "directory" | "missing";
}

export interface WorkTaskDetail extends WorkTask {
  projects: WorkTaskProjectDetail[];
  jira: WorkTaskJiraDetail[];
  notes: WorkTaskNoteDetail[];
  files: WorkTaskFileDetail[];
  sessions: WorkSession[];
  context: ContextEntry[];
  latestHandoff: string | null;
}

export interface WorkTaskSummary extends WorkTask {
  primaryProject: Project | null;
  projectCount: number;
  jiraCount: number;
  noteCount: number;
  fileCount: number;
  activeSession: WorkSession | null;
}

export interface WorkTasksServiceDeps {
  workTasks: WorkTasksRepo;
  workSessions: WorkSessionsRepo;
  projects: ProjectsRepo;
  atlassianCache: AtlassianCacheRepo;
  notes: NotesRepo;
  contextEntries: ContextEntriesRepo;
}

export class WorkTasksService {
  constructor(private readonly deps: WorkTasksServiceDeps) {}

  list(filter: {
    status?: WorkTaskStatus;
    projectId?: string;
    jiraKey?: string;
    q?: string;
    limit?: number;
    offset?: number;
  } = {}): { tasks: WorkTaskSummary[]; total: number; offset: number; limit: number } {
    const limit = Math.max(1, Math.min(filter.limit ?? 100, 500));
    const offset = Math.max(0, filter.offset ?? 0);
    const baseFilter = { ...filter, limit, offset };
    return {
      tasks: this.deps.workTasks.listSummaries(baseFilter).map(({ task, ...aggregate }) => ({
        ...task,
        ...aggregate,
      })),
      total: this.deps.workTasks.count(filter),
      offset,
      limit,
    };
  }

  get(id: string): WorkTaskDetail | null {
    const task = this.deps.workTasks.get(id);
    if (!task) return null;
    const projectLinks = this.deps.workTasks.listProjects(id);
    const projectsById = new Map(
      this.deps.projects.getMany(projectLinks.map((link) => link.projectId)).map((project) => [project.id, project]),
    );
    const projects = projectLinks.flatMap((link) => {
      const project = projectsById.get(link.projectId);
      return project ? [{ ...link, project }] : [];
    });
    const jiraLinks = this.deps.workTasks.listJira(id);
    const jiraByKey = new Map(
      this.deps.atlassianCache.getJiraIssues(jiraLinks.map((link) => link.jiraKey))
        .map((issue) => [issue.issueKey, issue]),
    );
    const jira = jiraLinks.map((link) => {
      const cached = jiraByKey.get(link.jiraKey);
      const detail = cached ? parseJira(cached.payloadJson) : null;
      return {
        ...link,
        summary: detail?.summary ?? "",
        status: detail?.status ?? null,
        fetchedAt: cached?.fetchedAt ?? null,
      };
    });
    const noteLinks = this.deps.workTasks.listNotes(id);
    const notesById = new Map(
      this.deps.notes.getMany(noteLinks.map((link) => link.noteId)).map((note) => [note.id, note]),
    );
    const notes = noteLinks.flatMap((link) => {
      const note = notesById.get(link.noteId);
      return note ? [{ ...link, note }] : [];
    });
    const files = this.deps.workTasks.listFiles(id).flatMap((file) => {
      const project = this.deps.projects.get(file.projectId);
      if (!project) return [];
      const absolutePath = safeTaskPath(project.rootPath, file.relativePath).absolutePath;
      let pathKind: WorkTaskFileDetail["pathKind"] = "missing";
      if (existsSync(absolutePath)) pathKind = statSync(absolutePath).isDirectory() ? "directory" : "file";
      return [{ ...file, absolutePath, exists: pathKind !== "missing", pathKind }];
    });
    const sessions = this.deps.workSessions.listForTask(id, 100);
    return {
      ...task,
      projects,
      jira,
      notes,
      files,
      sessions,
      context: this.deps.contextEntries.listForScope("work_task", id, 200),
      latestHandoff: sessions.find((session) => session.handoffMd.trim())?.handoffMd ?? null,
    };
  }

  require(id: string): WorkTaskDetail {
    const task = this.get(id);
    if (!task) throw notFound("Work task not found");
    return task;
  }

  create(input: CreateWorkTaskInput): WorkTaskDetail {
    if (!this.deps.projects.get(input.primaryProjectId)) throw notFound("Primary project not found");
    assertJson(input.metadataJson ?? "{}", "metadataJson");
    const task = this.deps.workTasks.create({
      title: input.title,
      descriptionMd: input.descriptionMd,
      primaryProjectId: input.primaryProjectId,
      status: input.status,
      metadataJson: input.metadataJson,
    });
    return this.require(task.id);
  }

  update(id: string, patch: UpdateWorkTaskInput): WorkTaskDetail {
    if (patch.metadataJson !== undefined) assertJson(patch.metadataJson, "metadataJson");
    this.deps.workTasks.update(id, patch);
    return this.require(id);
  }

  delete(id: string): void {
    const task = this.deps.workTasks.get(id);
    if (!task) return;
    for (const session of this.deps.workSessions.listForTask(id, 500)) {
      if (session.status === "active") this.deps.workSessions.interrupt(session.id);
    }
    this.deps.workTasks.delete(id);
  }

  addProject(taskId: string, projectId: string, makePrimary = false): WorkTaskDetail {
    this.require(taskId);
    if (!this.deps.projects.get(projectId)) throw notFound("Project not found");
    this.deps.workTasks.addProject(taskId, projectId, makePrimary);
    return this.require(taskId);
  }

  setPrimaryProject(taskId: string, projectId: string): WorkTaskDetail {
    this.require(taskId);
    if (!this.deps.projects.get(projectId)) throw notFound("Project not found");
    this.deps.workTasks.setPrimaryProject(taskId, projectId);
    return this.require(taskId);
  }

  removeProject(taskId: string, projectId: string): WorkTaskDetail {
    const task = this.require(taskId);
    const link = task.projects.find((project) => project.projectId === projectId);
    if (!link) return task;
    if (link.isPrimary) throw badRequest("Choose another primary project before removing this project");
    this.deps.workTasks.removeProjectAndFiles(taskId, projectId);
    return this.require(taskId);
  }

  addJira(taskId: string, jiraKey: string): WorkTaskDetail {
    this.require(taskId);
    const key = jiraKey.trim().toUpperCase();
    if (!this.deps.atlassianCache.getJiraIssue(key)) {
      throw badRequest(`Jira issue ${key} must be saved locally before linking`);
    }
    this.deps.workTasks.addJira(taskId, key);
    return this.require(taskId);
  }

  removeJira(taskId: string, jiraKey: string): WorkTaskDetail {
    this.deps.workTasks.removeJira(taskId, jiraKey.trim().toUpperCase());
    return this.require(taskId);
  }

  addNote(taskId: string, noteId: string): WorkTaskDetail {
    this.require(taskId);
    if (!this.deps.notes.get(noteId)) throw notFound("Note not found");
    this.deps.workTasks.addNote(taskId, noteId);
    return this.require(taskId);
  }

  removeNote(taskId: string, noteId: string): WorkTaskDetail {
    this.deps.workTasks.removeNote(taskId, noteId);
    return this.require(taskId);
  }

  addFile(taskId: string, input: CreateWorkTaskFileInput): WorkTaskDetail {
    const task = this.require(taskId);
    const projectLink = task.projects.find((project) => project.projectId === input.projectId);
    if (!projectLink) throw badRequest("Relevant files must belong to a project linked to the work task");
    const safe = safeTaskPath(projectLink.project.rootPath, input.relativePath);
    this.deps.workTasks.addFile({
      workTaskId: taskId,
      projectId: input.projectId,
      relativePath: safe.relativePath,
      note: input.note,
      author: input.author,
    });
    return this.require(taskId);
  }

  removeFile(taskId: string, fileId: string): WorkTaskDetail {
    this.deps.workTasks.removeFile(taskId, fileId);
    return this.require(taskId);
  }

  createSession(taskId: string, terminalId: string): WorkSession {
    const task = this.require(taskId);
    if (task.status === "archived") throw badRequest("Archived tasks cannot start Claude sessions");
    const primary = task.projects.find((project) => project.isPrimary);
    if (!primary) throw badRequest("Work task has no primary project");
    const focus: WorkSessionFocus = {
      primaryProjectId: primary.projectId,
      projectIds: task.projects.map((project) => project.projectId),
      jiraKeys: task.jira.map((link) => link.jiraKey),
      noteIds: task.notes.map((link) => link.noteId),
      files: task.files.map((file) => ({
        projectId: file.projectId,
        relativePath: file.relativePath,
        note: file.note,
      })),
    };
    workSessionFocusSchema.parse(focus);
    return this.deps.workSessions.createAndStartTask({
      workTaskId: taskId,
      projectId: primary.projectId,
      terminalId,
      focusJson: JSON.stringify(focus),
    });
  }

  getSession(id: string): (WorkSession & { focus: WorkSessionFocus; task: WorkTaskDetail }) | null {
    const session = this.deps.workSessions.get(id);
    if (!session) return null;
    return {
      ...session,
      focus: workSessionFocusSchema.parse(JSON.parse(session.focusJson)),
      task: this.require(session.workTaskId),
    };
  }

  finishSession(
    id: string,
    input: FinishWorkSessionInput,
    author: "user" | "claude" = "user",
  ): WorkSession {
    const current = this.deps.workSessions.get(id);
    if (!current) throw notFound("Work session not found");
    const session = this.deps.workSessions.finish(id, input.status ?? "completed", input.handoffMd ?? "");
    if (input.handoffMd?.trim()) {
      this.deps.contextEntries.create({
        scopeType: "work_session",
        scopeId: session.id,
        author,
        kind: "handoff",
        title: "Session handoff",
        bodyMd: input.handoffMd.trim(),
        metadataJson: JSON.stringify({ workTaskId: session.workTaskId, status: session.status }),
      });
    }
    return session;
  }

  interruptTerminal(terminalId: string): void {
    this.deps.workSessions.interruptByTerminal(terminalId);
  }

  interruptAllActive(): number {
    return this.deps.workSessions.interruptAllActive();
  }

}

function safeTaskPath(projectRoot: string, rawRelativePath: string): { relativePath: string; absolutePath: string } {
  const candidate = rawRelativePath.trim();
  if (!candidate || isAbsolute(candidate)) throw badRequest("Relevant file path must be relative to its project");
  const absolutePath = resolve(projectRoot, candidate);
  const root = resolve(projectRoot);
  if (absolutePath !== root && !absolutePath.startsWith(`${root}${sep}`)) {
    throw badRequest("Relevant file path escapes its linked project");
  }
  const physicalRoot = realpathSync(root);
  let existingAncestor = absolutePath;
  while (!existsSync(existingAncestor)) {
    const parent = dirname(existingAncestor);
    if (parent === existingAncestor) throw badRequest("Relevant file path cannot be resolved safely");
    existingAncestor = parent;
  }
  const physicalCandidate = resolve(
    realpathSync(existingAncestor),
    relative(existingAncestor, absolutePath),
  );
  if (physicalCandidate !== physicalRoot && !physicalCandidate.startsWith(`${physicalRoot}${sep}`)) {
    throw badRequest("Relevant file path escapes its linked project through a symbolic link");
  }
  const normalized = relative(root, absolutePath);
  if (!normalized || normalized === ".") throw badRequest("Relevant file path must identify a file or directory");
  return { relativePath: normalized.split(sep).join("/"), absolutePath };
}

function parseJira(payloadJson: string): { summary: string; status: string | null } | null {
  try {
    const payload = JSON.parse(payloadJson) as { detail?: { summary?: unknown; status?: unknown } };
    return {
      summary: typeof payload.detail?.summary === "string" ? payload.detail.summary : "",
      status: typeof payload.detail?.status === "string" ? payload.detail.status : null,
    };
  } catch {
    return null;
  }
}

function assertJson(value: string, field: string): void {
  try {
    JSON.parse(value);
  } catch {
    throw badRequest(`${field} must contain valid JSON`);
  }
}

function badRequest(message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status: 400 });
}

function notFound(message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status: 404 });
}
