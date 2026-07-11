import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { migrate } from "../src/migrate.js";
import { ContextEntriesRepo } from "../src/repos/contextEntries.js";
import { TodoListsRepo } from "../src/repos/todoLists.js";
import { WorkSessionsRepo, WorkTasksRepo } from "../src/repos/workTasks.js";

let db: Database.Database | null = null;

function openMemoryDb(): Database.Database {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  return db;
}

afterEach(() => {
  db?.close();
  db = null;
});

describe("workstation context migration", () => {
  it("creates context entries and todo link tables", () => {
    const database = openMemoryDb();
    migrate(database);

    const tables = database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;

    expect(tables.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "context_entries",
        "todo_jira_links",
        "todo_note_links",
        "todo_project_links",
        "work_tasks",
        "work_task_projects",
        "work_task_jira_links",
        "work_task_note_links",
        "work_task_files",
        "work_sessions",
      ]),
    );
  });

  it("migrates legacy meta contexts into unified context entries", () => {
    const database = openMemoryDb();
    migrate(database);
    database.exec(`
      INSERT INTO meta_contexts (id, scope_type, scope_id, kind, body_md)
      VALUES ('legacy-1', 'jira', 'PROJ-123', 'review_feedback', 'Remember auth edge cases.');
      DELETE FROM schema_migrations WHERE id = '007_workstation_context';
    `);

    migrate(database);

    const entry = database
      .prepare("SELECT * FROM context_entries WHERE id = ?")
      .get("legacy-1") as Record<string, string>;

    expect(entry.scope_type).toBe("jira");
    expect(entry.scope_id).toBe("PROJ-123");
    expect(entry.author).toBe("claude");
    expect(entry.kind).toBe("decision");
    expect(entry.body_md).toContain("auth edge cases");
    expect(entry.metadata_json).toBe('{"legacy":true}');
  });

  it("imports historical tasks as archived work tasks without importing pipeline sessions", () => {
    const database = openMemoryDb();
    migrate(database);
    database.exec(`
      INSERT INTO projects (id, root_path, name) VALUES ('legacy-project', '/tmp/legacy-project', 'Legacy');
      INSERT INTO notes (id, source, title, body) VALUES ('legacy-note', 'manual', 'Legacy note', 'body');
      INSERT INTO tasks (id, project_id, title, description_md, status)
        VALUES ('legacy-task', 'legacy-project', 'Old task', 'Old description', 'in_progress');
      INSERT INTO task_jira_links (task_id, jira_key) VALUES ('legacy-task', 'OLD-1');
      INSERT INTO note_task_links (note_id, task_id) VALUES ('legacy-note', 'legacy-task');
      INSERT INTO meta_contexts (id, scope_type, scope_id, kind, body_md)
        VALUES ('legacy-task-context', 'task', 'legacy-task', 'manual', 'Historical finding');
      DELETE FROM schema_migrations WHERE id IN ('007_workstation_context', '008_work_tasks');
    `);

    migrate(database);

    const task = database.prepare("SELECT * FROM work_tasks WHERE id = 'legacy-task'").get() as Record<string, string>;
    expect(task.status).toBe("archived");
    expect(JSON.parse(task.metadata_json)).toMatchObject({ legacy: 1, legacyStatus: "in_progress" });
    expect(database.prepare("SELECT COUNT(*) AS n FROM work_task_projects WHERE work_task_id = 'legacy-task' AND is_primary = 1").get()).toEqual({ n: 1 });
    expect(database.prepare("SELECT COUNT(*) AS n FROM work_task_jira_links WHERE work_task_id = 'legacy-task'").get()).toEqual({ n: 1 });
    expect(database.prepare("SELECT COUNT(*) AS n FROM work_task_note_links WHERE work_task_id = 'legacy-task'").get()).toEqual({ n: 1 });
    expect(database.prepare("SELECT scope_type, scope_id FROM context_entries WHERE id = 'legacy-task-context'").get()).toEqual({
      scope_type: "work_task",
      scope_id: "legacy-task",
    });
    expect(database.prepare("SELECT COUNT(*) AS n FROM work_sessions").get()).toEqual({ n: 0 });
  });
});

describe("ContextEntriesRepo", () => {
  it("creates, lists, updates, and deletes scoped context", () => {
    const database = openMemoryDb();
    migrate(database);
    const repo = new ContextEntriesRepo(database);

    const created = repo.create({
      scopeType: "jira",
      scopeId: "PROJ-7",
      author: "user",
      kind: "investigation",
      title: "Finding",
      bodyMd: "The retry path is brittle.",
    });

    expect(repo.listForScope("jira", "PROJ-7")).toHaveLength(1);
    expect(repo.list({ q: "retry" })[0]?.id).toBe(created.id);

    const updated = repo.update(created.id, {
      kind: "decision",
      bodyMd: "Use the shared retry helper.",
      metadataJson: '{"source":"test"}',
    });

    expect(updated.kind).toBe("decision");
    expect(updated.metadataJson).toBe('{"source":"test"}');

    repo.delete(created.id);
    expect(repo.get(created.id)).toBeNull();
  });
});

describe("TodoListsRepo links", () => {
  it("links todo items to Jira, notes, and projects", () => {
    const database = openMemoryDb();
    migrate(database);
    const todos = new TodoListsRepo(database);

    database
      .prepare("INSERT INTO projects (id, root_path, name) VALUES ('project-1', '/tmp/project-1', 'Project 1')")
      .run();
    database
      .prepare("INSERT INTO notes (id, source, title, body) VALUES ('note-1', 'manual', 'Note 1', 'body')")
      .run();

    const list = todos.createList({ name: "Follow ups" });
    const item = todos.createItem({ listId: list.id, body: "Check Jira state" });

    expect(todos.addJiraLink(item.id, "PROJ-9").jiraKey).toBe("PROJ-9");
    expect(todos.listItemsForJira("PROJ-9")[0]?.id).toBe(item.id);

    expect(todos.addNoteLink(item.id, "note-1").noteId).toBe("note-1");
    expect(todos.listNoteLinks(item.id)).toHaveLength(1);

    expect(todos.addProjectLink(item.id, "project-1").projectId).toBe("project-1");
    expect(todos.listProjectLinks(item.id)).toHaveLength(1);
  });
});

describe("work task repositories", () => {
  it("creates task relationships, relevant files, and interruptible sessions", () => {
    const database = openMemoryDb();
    migrate(database);
    database.exec(`
      INSERT INTO projects (id, root_path, name) VALUES
        ('project-a', '/tmp/project-a', 'Project A'),
        ('project-b', '/tmp/project-b', 'Project B');
    `);
    const tasks = new WorkTasksRepo(database);
    const sessions = new WorkSessionsRepo(database);
    const task = tasks.create({ title: "Investigate", primaryProjectId: "project-a" });

    tasks.addProject(task.id, "project-a");
    expect(tasks.listProjects(task.id).find((link) => link.isPrimary)?.projectId).toBe("project-a");
    tasks.addProject(task.id, "project-b");
    tasks.setPrimaryProject(task.id, "project-b");
    expect(tasks.listProjects(task.id).find((link) => link.isPrimary)?.projectId).toBe("project-b");

    const file = tasks.addFile({
      workTaskId: task.id,
      projectId: "project-b",
      relativePath: "src/index.ts",
      note: "entry point",
      author: "claude",
    });
    expect(tasks.listFiles(task.id)[0]?.id).toBe(file.id);

    const session = sessions.create({
      workTaskId: task.id,
      projectId: "project-b",
      terminalId: "terminal-1",
      focusJson: '{"primaryProjectId":"project-b","projectIds":["project-a","project-b"],"jiraKeys":[],"noteIds":[],"files":[]}',
    });
    expect(session.status).toBe("active");
    expect(tasks.listSummaries()[0]).toMatchObject({
      primaryProject: { id: "project-b" },
      projectCount: 2,
      fileCount: 1,
      activeSession: { id: session.id },
    });
    sessions.interruptByTerminal("terminal-1");
    expect(sessions.get(session.id)?.status).toBe("interrupted");
    sessions.finish(session.id, "completed", "Durable handoff");
    expect(sessions.get(session.id)).toMatchObject({ status: "completed", handoffMd: "Durable handoff" });
  });
});
