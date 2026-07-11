import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type {
  Project,
  WorkSession,
  WorkSessionStatus,
  WorkTask,
  WorkTaskFile,
  WorkTaskFileAuthor,
  WorkTaskJiraLink,
  WorkTaskNoteLink,
  WorkTaskProjectLink,
  WorkTaskStatus,
} from "@agent-dock/shared";

interface WorkTaskRow {
  id: string;
  title: string;
  description_md: string;
  status: WorkTaskStatus;
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

interface ProjectLinkRow {
  work_task_id: string;
  project_id: string;
  is_primary: number;
  created_at: string;
}

interface JiraLinkRow {
  work_task_id: string;
  jira_key: string;
  created_at: string;
}

interface NoteLinkRow {
  work_task_id: string;
  note_id: string;
  created_at: string;
}

interface FileRow {
  id: string;
  work_task_id: string;
  project_id: string;
  relative_path: string;
  note: string;
  author: WorkTaskFileAuthor;
  created_at: string;
  updated_at: string;
}

interface WorkSessionRow {
  id: string;
  work_task_id: string;
  project_id: string;
  terminal_id: string | null;
  status: WorkSessionStatus;
  focus_json: string;
  handoff_md: string;
  started_at: string;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
}

interface WorkTaskSummaryRow extends WorkTaskRow {
  primary_project_id: string | null;
  primary_root_path: string | null;
  primary_name: string | null;
  primary_default_base_ref: string | null;
  primary_archived_at: string | null;
  primary_created_at: string | null;
  primary_updated_at: string | null;
  project_count: number;
  jira_count: number;
  note_count: number;
  file_count: number;
  active_session_id: string | null;
  active_session_work_task_id: string | null;
  active_session_project_id: string | null;
  active_session_terminal_id: string | null;
  active_session_status: WorkSessionStatus | null;
  active_session_focus_json: string | null;
  active_session_handoff_md: string | null;
  active_session_started_at: string | null;
  active_session_ended_at: string | null;
  active_session_created_at: string | null;
  active_session_updated_at: string | null;
}

function mapTask(row: WorkTaskRow): WorkTask {
  return {
    id: row.id,
    title: row.title,
    descriptionMd: row.description_md,
    status: row.status,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProjectLink(row: ProjectLinkRow): WorkTaskProjectLink {
  return {
    workTaskId: row.work_task_id,
    projectId: row.project_id,
    isPrimary: row.is_primary === 1,
    createdAt: row.created_at,
  };
}

function mapJiraLink(row: JiraLinkRow): WorkTaskJiraLink {
  return { workTaskId: row.work_task_id, jiraKey: row.jira_key, createdAt: row.created_at };
}

function mapNoteLink(row: NoteLinkRow): WorkTaskNoteLink {
  return { workTaskId: row.work_task_id, noteId: row.note_id, createdAt: row.created_at };
}

function mapFile(row: FileRow): WorkTaskFile {
  return {
    id: row.id,
    workTaskId: row.work_task_id,
    projectId: row.project_id,
    relativePath: row.relative_path,
    note: row.note,
    author: row.author,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSession(row: WorkSessionRow): WorkSession {
  return {
    id: row.id,
    workTaskId: row.work_task_id,
    projectId: row.project_id,
    terminalId: row.terminal_id,
    status: row.status,
    focusJson: row.focus_json,
    handoffMd: row.handoff_md,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface WorkTaskListFilter {
  status?: WorkTaskStatus;
  projectId?: string;
  jiraKey?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface WorkTaskSummaryRecord {
  task: WorkTask;
  primaryProject: Project | null;
  projectCount: number;
  jiraCount: number;
  noteCount: number;
  fileCount: number;
  activeSession: WorkSession | null;
}

export class WorkTasksRepo {
  constructor(private readonly db: Database.Database) {}

  list(filter: WorkTaskListFilter = {}): WorkTask[] {
    const where: string[] = [];
    const values: unknown[] = [];
    if (filter.status) {
      where.push("status = ?");
      values.push(filter.status);
    }
    if (filter.projectId) {
      where.push("id IN (SELECT work_task_id FROM work_task_projects WHERE project_id = ?)");
      values.push(filter.projectId);
    }
    if (filter.jiraKey) {
      where.push("id IN (SELECT work_task_id FROM work_task_jira_links WHERE jira_key = ?)");
      values.push(filter.jiraKey);
    }
    if (filter.q) {
      where.push("(title LIKE ? OR description_md LIKE ?)");
      const like = `%${filter.q}%`;
      values.push(like, like);
    }
    values.push(Math.max(1, Math.min(filter.limit ?? 100, 500)));
    values.push(Math.max(0, filter.offset ?? 0));
    const sql = `SELECT * FROM work_tasks${where.length ? ` WHERE ${where.join(" AND ")}` : ""}
      ORDER BY updated_at DESC LIMIT ? OFFSET ?`;
    return (this.db.prepare(sql).all(...values) as WorkTaskRow[]).map(mapTask);
  }

  listSummaries(filter: WorkTaskListFilter = {}): WorkTaskSummaryRecord[] {
    const where: string[] = [];
    const values: unknown[] = [];
    if (filter.status) {
      where.push("t.status = ?");
      values.push(filter.status);
    }
    if (filter.projectId) {
      where.push("EXISTS (SELECT 1 FROM work_task_projects fp WHERE fp.work_task_id = t.id AND fp.project_id = ?)");
      values.push(filter.projectId);
    }
    if (filter.jiraKey) {
      where.push("EXISTS (SELECT 1 FROM work_task_jira_links fj WHERE fj.work_task_id = t.id AND fj.jira_key = ?)");
      values.push(filter.jiraKey);
    }
    if (filter.q) {
      where.push("(t.title LIKE ? OR t.description_md LIKE ?)");
      const like = `%${filter.q}%`;
      values.push(like, like);
    }
    values.push(Math.max(1, Math.min(filter.limit ?? 100, 500)));
    values.push(Math.max(0, filter.offset ?? 0));
    const rows = this.db.prepare(`
      SELECT t.*,
        p.id AS primary_project_id,
        p.root_path AS primary_root_path,
        p.name AS primary_name,
        p.default_base_ref AS primary_default_base_ref,
        p.archived_at AS primary_archived_at,
        p.created_at AS primary_created_at,
        p.updated_at AS primary_updated_at,
        (SELECT COUNT(*) FROM work_task_projects pc WHERE pc.work_task_id = t.id) AS project_count,
        (SELECT COUNT(*) FROM work_task_jira_links jc WHERE jc.work_task_id = t.id) AS jira_count,
        (SELECT COUNT(*) FROM work_task_note_links nc WHERE nc.work_task_id = t.id) AS note_count,
        (SELECT COUNT(*) FROM work_task_files fc WHERE fc.work_task_id = t.id) AS file_count,
        s.id AS active_session_id,
        s.work_task_id AS active_session_work_task_id,
        s.project_id AS active_session_project_id,
        s.terminal_id AS active_session_terminal_id,
        s.status AS active_session_status,
        s.focus_json AS active_session_focus_json,
        s.handoff_md AS active_session_handoff_md,
        s.started_at AS active_session_started_at,
        s.ended_at AS active_session_ended_at,
        s.created_at AS active_session_created_at,
        s.updated_at AS active_session_updated_at
      FROM work_tasks t
      LEFT JOIN work_task_projects primary_link
        ON primary_link.work_task_id = t.id AND primary_link.is_primary = 1
      LEFT JOIN projects p ON p.id = primary_link.project_id
      LEFT JOIN work_sessions s ON s.id = (
        SELECT active.id FROM work_sessions active
        WHERE active.work_task_id = t.id AND active.status = 'active'
        ORDER BY active.created_at DESC LIMIT 1
      )
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY t.updated_at DESC LIMIT ? OFFSET ?
    `).all(...values) as WorkTaskSummaryRow[];
    return rows.map((row) => ({
      task: mapTask(row),
      primaryProject: row.primary_project_id ? {
        id: row.primary_project_id,
        rootPath: row.primary_root_path ?? "",
        name: row.primary_name ?? "",
        defaultBaseRef: row.primary_default_base_ref ?? "main",
        archivedAt: row.primary_archived_at,
        createdAt: row.primary_created_at ?? "",
        updatedAt: row.primary_updated_at ?? "",
      } : null,
      projectCount: row.project_count,
      jiraCount: row.jira_count,
      noteCount: row.note_count,
      fileCount: row.file_count,
      activeSession: row.active_session_id ? mapSession({
        id: row.active_session_id,
        work_task_id: row.active_session_work_task_id ?? row.id,
        project_id: row.active_session_project_id ?? "",
        terminal_id: row.active_session_terminal_id,
        status: row.active_session_status ?? "active",
        focus_json: row.active_session_focus_json ?? "{}",
        handoff_md: row.active_session_handoff_md ?? "",
        started_at: row.active_session_started_at ?? "",
        ended_at: row.active_session_ended_at,
        created_at: row.active_session_created_at ?? "",
        updated_at: row.active_session_updated_at ?? "",
      }) : null,
    }));
  }

  count(filter: Omit<WorkTaskListFilter, "limit" | "offset"> = {}): number {
    const where: string[] = [];
    const values: unknown[] = [];
    if (filter.status) {
      where.push("status = ?");
      values.push(filter.status);
    }
    if (filter.projectId) {
      where.push("id IN (SELECT work_task_id FROM work_task_projects WHERE project_id = ?)");
      values.push(filter.projectId);
    }
    if (filter.jiraKey) {
      where.push("id IN (SELECT work_task_id FROM work_task_jira_links WHERE jira_key = ?)");
      values.push(filter.jiraKey);
    }
    if (filter.q) {
      where.push("(title LIKE ? OR description_md LIKE ?)");
      const like = `%${filter.q}%`;
      values.push(like, like);
    }
    const row = this.db
      .prepare(`SELECT COUNT(*) AS n FROM work_tasks${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`)
      .get(...values) as { n: number };
    return row.n;
  }

  get(id: string): WorkTask | null {
    const row = this.db.prepare("SELECT * FROM work_tasks WHERE id = ?").get(id) as WorkTaskRow | undefined;
    return row ? mapTask(row) : null;
  }

  create(input: {
    title: string;
    descriptionMd?: string;
    primaryProjectId: string;
    status?: WorkTaskStatus;
    metadataJson?: string;
  }): WorkTask {
    const id = randomUUID();
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO work_tasks (id, title, description_md, status, metadata_json)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(id, input.title, input.descriptionMd ?? "", input.status ?? "open", input.metadataJson ?? "{}");
      this.db
        .prepare("INSERT INTO work_task_projects (work_task_id, project_id, is_primary) VALUES (?, ?, 1)")
        .run(id, input.primaryProjectId);
    })();
    const task = this.get(id);
    if (!task) throw new Error("Failed to create work task");
    return task;
  }

  update(
    id: string,
    patch: { title?: string; descriptionMd?: string; status?: WorkTaskStatus; metadataJson?: string },
  ): WorkTask {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.title !== undefined) {
      sets.push("title = ?");
      values.push(patch.title);
    }
    if (patch.descriptionMd !== undefined) {
      sets.push("description_md = ?");
      values.push(patch.descriptionMd);
    }
    if (patch.status !== undefined) {
      sets.push("status = ?");
      values.push(patch.status);
    }
    if (patch.metadataJson !== undefined) {
      sets.push("metadata_json = ?");
      values.push(patch.metadataJson);
    }
    if (sets.length) {
      sets.push("updated_at = CURRENT_TIMESTAMP");
      values.push(id);
      this.db.prepare(`UPDATE work_tasks SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    }
    const task = this.get(id);
    if (!task) throw new Error("Work task not found");
    return task;
  }

  delete(id: string): void {
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM context_entries WHERE scope_type = 'work_session' AND scope_id IN (SELECT id FROM work_sessions WHERE work_task_id = ?)").run(id);
      this.db.prepare("DELETE FROM context_entries WHERE scope_type = 'work_task' AND scope_id = ?").run(id);
      this.db.prepare("DELETE FROM work_tasks WHERE id = ?").run(id);
    })();
  }

  listProjects(taskId: string): WorkTaskProjectLink[] {
    return (
      this.db
        .prepare("SELECT * FROM work_task_projects WHERE work_task_id = ? ORDER BY is_primary DESC, created_at ASC")
        .all(taskId) as ProjectLinkRow[]
    ).map(mapProjectLink);
  }

  addProject(taskId: string, projectId: string, makePrimary = false): WorkTaskProjectLink {
    this.db.transaction(() => {
      if (makePrimary) {
        this.db.prepare("UPDATE work_task_projects SET is_primary = 0 WHERE work_task_id = ?").run(taskId);
      }
      this.db
        .prepare(
          `INSERT INTO work_task_projects (work_task_id, project_id, is_primary) VALUES (?, ?, ?)
           ON CONFLICT(work_task_id, project_id) DO UPDATE SET is_primary =
             CASE WHEN excluded.is_primary = 1 THEN 1 ELSE work_task_projects.is_primary END`,
        )
        .run(taskId, projectId, makePrimary ? 1 : 0);
    })();
    const row = this.db
      .prepare("SELECT * FROM work_task_projects WHERE work_task_id = ? AND project_id = ?")
      .get(taskId, projectId) as ProjectLinkRow;
    return mapProjectLink(row);
  }

  setPrimaryProject(taskId: string, projectId: string): WorkTaskProjectLink {
    return this.addProject(taskId, projectId, true);
  }

  removeProject(taskId: string, projectId: string): void {
    this.db
      .prepare("DELETE FROM work_task_projects WHERE work_task_id = ? AND project_id = ?")
      .run(taskId, projectId);
  }

  removeProjectAndFiles(taskId: string, projectId: string): void {
    this.db.transaction(() => {
      this.db
        .prepare("DELETE FROM work_task_files WHERE work_task_id = ? AND project_id = ?")
        .run(taskId, projectId);
      this.db
        .prepare("DELETE FROM work_task_projects WHERE work_task_id = ? AND project_id = ?")
        .run(taskId, projectId);
    })();
  }

  listJira(taskId: string): WorkTaskJiraLink[] {
    return (
      this.db.prepare("SELECT * FROM work_task_jira_links WHERE work_task_id = ? ORDER BY created_at ASC").all(taskId) as JiraLinkRow[]
    ).map(mapJiraLink);
  }

  addJira(taskId: string, jiraKey: string): WorkTaskJiraLink {
    this.db.prepare("INSERT OR IGNORE INTO work_task_jira_links (work_task_id, jira_key) VALUES (?, ?)").run(taskId, jiraKey);
    const row = this.db
      .prepare("SELECT * FROM work_task_jira_links WHERE work_task_id = ? AND jira_key = ?")
      .get(taskId, jiraKey) as JiraLinkRow;
    return mapJiraLink(row);
  }

  removeJira(taskId: string, jiraKey: string): void {
    this.db.prepare("DELETE FROM work_task_jira_links WHERE work_task_id = ? AND jira_key = ?").run(taskId, jiraKey);
  }

  listNotes(taskId: string): WorkTaskNoteLink[] {
    return (
      this.db.prepare("SELECT * FROM work_task_note_links WHERE work_task_id = ? ORDER BY created_at ASC").all(taskId) as NoteLinkRow[]
    ).map(mapNoteLink);
  }

  addNote(taskId: string, noteId: string): WorkTaskNoteLink {
    this.db.prepare("INSERT OR IGNORE INTO work_task_note_links (work_task_id, note_id) VALUES (?, ?)").run(taskId, noteId);
    const row = this.db
      .prepare("SELECT * FROM work_task_note_links WHERE work_task_id = ? AND note_id = ?")
      .get(taskId, noteId) as NoteLinkRow;
    return mapNoteLink(row);
  }

  removeNote(taskId: string, noteId: string): void {
    this.db.prepare("DELETE FROM work_task_note_links WHERE work_task_id = ? AND note_id = ?").run(taskId, noteId);
  }

  listFiles(taskId: string): WorkTaskFile[] {
    return (
      this.db.prepare("SELECT * FROM work_task_files WHERE work_task_id = ? ORDER BY updated_at DESC").all(taskId) as FileRow[]
    ).map(mapFile);
  }

  getFile(id: string): WorkTaskFile | null {
    const row = this.db.prepare("SELECT * FROM work_task_files WHERE id = ?").get(id) as FileRow | undefined;
    return row ? mapFile(row) : null;
  }

  addFile(input: {
    workTaskId: string;
    projectId: string;
    relativePath: string;
    note?: string;
    author?: WorkTaskFileAuthor;
  }): WorkTaskFile {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO work_task_files (id, work_task_id, project_id, relative_path, note, author)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(work_task_id, project_id, relative_path) DO UPDATE SET
           note = excluded.note, author = excluded.author, updated_at = CURRENT_TIMESTAMP`,
      )
      .run(id, input.workTaskId, input.projectId, input.relativePath, input.note ?? "", input.author ?? "user");
    const row = this.db
      .prepare("SELECT * FROM work_task_files WHERE work_task_id = ? AND project_id = ? AND relative_path = ?")
      .get(input.workTaskId, input.projectId, input.relativePath) as FileRow;
    return mapFile(row);
  }

  removeFile(taskId: string, fileId: string): void {
    this.db.prepare("DELETE FROM work_task_files WHERE id = ? AND work_task_id = ?").run(fileId, taskId);
  }
}

export class WorkSessionsRepo {
  constructor(private readonly db: Database.Database) {}

  listForTask(taskId: string, limit = 100): WorkSession[] {
    return (
      this.db
        .prepare("SELECT * FROM work_sessions WHERE work_task_id = ? ORDER BY created_at DESC LIMIT ?")
        .all(taskId, Math.max(1, Math.min(limit, 500))) as WorkSessionRow[]
    ).map(mapSession);
  }

  get(id: string): WorkSession | null {
    const row = this.db.prepare("SELECT * FROM work_sessions WHERE id = ?").get(id) as WorkSessionRow | undefined;
    return row ? mapSession(row) : null;
  }

  findByTerminal(terminalId: string): WorkSession | null {
    const row = this.db
      .prepare("SELECT * FROM work_sessions WHERE terminal_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1")
      .get(terminalId) as WorkSessionRow | undefined;
    return row ? mapSession(row) : null;
  }

  create(input: { workTaskId: string; projectId: string; terminalId: string; focusJson: string }): WorkSession {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO work_sessions (id, work_task_id, project_id, terminal_id, focus_json)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, input.workTaskId, input.projectId, input.terminalId, input.focusJson);
    const session = this.get(id);
    if (!session) throw new Error("Failed to create work session");
    return session;
  }

  createAndStartTask(input: { workTaskId: string; projectId: string; terminalId: string; focusJson: string }): WorkSession {
    const id = randomUUID();
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO work_sessions (id, work_task_id, project_id, terminal_id, focus_json)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(id, input.workTaskId, input.projectId, input.terminalId, input.focusJson);
      this.db
        .prepare("UPDATE work_tasks SET status = 'in_progress', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('open', 'blocked')")
        .run(input.workTaskId);
    })();
    const session = this.get(id);
    if (!session) throw new Error("Failed to create work session");
    return session;
  }

  finish(id: string, status: "completed" | "abandoned", handoffMd: string): WorkSession {
    const result = this.db
      .prepare(
        `UPDATE work_sessions SET status = ?, handoff_md = ?, ended_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('active', 'interrupted')`,
      )
      .run(status, handoffMd, id);
    const session = this.get(id);
    if (!session) throw new Error("Work session not found");
    if (result.changes === 0) throw new Error("Work session is already finished");
    return session;
  }

  interrupt(id: string, handoffMd?: string): WorkSession {
    this.db
      .prepare(
        `UPDATE work_sessions SET status = 'interrupted',
          handoff_md = CASE WHEN ? <> '' THEN ? ELSE handoff_md END,
          ended_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'active'`,
      )
      .run(handoffMd ?? "", handoffMd ?? "", id);
    const session = this.get(id);
    if (!session) throw new Error("Work session not found");
    return session;
  }

  interruptByTerminal(terminalId: string): void {
    this.db
      .prepare(
        `UPDATE work_sessions SET status = 'interrupted', ended_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP WHERE terminal_id = ? AND status = 'active'`,
      )
      .run(terminalId);
  }

  interruptAllActive(): number {
    return this.db
      .prepare(
        `UPDATE work_sessions SET status = 'interrupted', ended_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP WHERE status = 'active'`,
      )
      .run().changes;
  }
}
