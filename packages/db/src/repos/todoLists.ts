import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type { TodoItem, TodoJiraLink, TodoList, TodoNoteLink, TodoProjectLink } from "@agent-dock/shared";

interface TodoListRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface TodoItemRow {
  id: string;
  list_id: string;
  body: string;
  done: number;
  ord: number;
  created_at: string;
  updated_at: string;
}

interface TodoJiraLinkRow {
  todo_item_id: string;
  jira_key: string;
  created_at: string;
}

interface TodoNoteLinkRow {
  todo_item_id: string;
  note_id: string;
  created_at: string;
}

interface TodoProjectLinkRow {
  todo_item_id: string;
  project_id: string;
  created_at: string;
}

function mapList(row: TodoListRow): TodoList {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapItem(row: TodoItemRow): TodoItem {
  return {
    id: row.id,
    listId: row.list_id,
    body: row.body,
    done: row.done === 1,
    ord: row.ord,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapJiraLink(row: TodoJiraLinkRow): TodoJiraLink {
  return { todoItemId: row.todo_item_id, jiraKey: row.jira_key, createdAt: row.created_at };
}

function mapNoteLink(row: TodoNoteLinkRow): TodoNoteLink {
  return { todoItemId: row.todo_item_id, noteId: row.note_id, createdAt: row.created_at };
}

function mapProjectLink(row: TodoProjectLinkRow): TodoProjectLink {
  return { todoItemId: row.todo_item_id, projectId: row.project_id, createdAt: row.created_at };
}

export interface CreateTodoListRow {
  name: string;
}
export interface UpdateTodoListRow {
  name?: string;
}
export interface CreateTodoItemRow {
  listId: string;
  body: string;
  done?: boolean;
  ord?: number;
}
export interface UpdateTodoItemRow {
  body?: string;
  done?: boolean;
  ord?: number;
}

export class TodoListsRepo {
  constructor(private readonly db: Database.Database) {}

  countLists(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM todo_lists").get() as { n: number }).n;
  }

  listLists(options: { limit?: number; offset?: number } = {}): TodoList[] {
    const limit = Math.max(1, Math.min(options.limit ?? 500, 500));
    const offset = Math.max(0, options.offset ?? 0);
    return (
      this.db
        .prepare("SELECT * FROM todo_lists ORDER BY created_at ASC LIMIT ? OFFSET ?")
        .all(limit, offset) as TodoListRow[]
    ).map(mapList);
  }

  getList(id: string): TodoList | null {
    const row = this.db.prepare("SELECT * FROM todo_lists WHERE id = ?").get(id) as
      | TodoListRow
      | undefined;
    return row ? mapList(row) : null;
  }

  createList(input: CreateTodoListRow): TodoList {
    const id = randomUUID();
    this.db.prepare("INSERT INTO todo_lists (id, name) VALUES (?, ?)").run(id, input.name);
    const created = this.getList(id);
    if (!created) throw new Error("Failed to create todo list");
    return created;
  }

  updateList(id: string, patch: UpdateTodoListRow): TodoList {
    if (patch.name !== undefined) {
      this.db
        .prepare(
          "UPDATE todo_lists SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        )
        .run(patch.name, id);
    }
    const updated = this.getList(id);
    if (!updated) throw new Error("Todo list not found");
    return updated;
  }

  deleteList(id: string): void {
    this.db.prepare("DELETE FROM todo_lists WHERE id = ?").run(id);
  }

  // ----- Items -----

  countItems(listId: string, options: { includeDone?: boolean } = {}): number {
    const includeDone = options.includeDone ?? true;
    return (
      this.db
        .prepare(`SELECT COUNT(*) AS n FROM todo_items WHERE list_id = ?${includeDone ? "" : " AND done = 0"}`)
        .get(listId) as { n: number }
    ).n;
  }

  listItems(
    listId: string,
    options: { includeDone?: boolean; limit?: number; offset?: number } = {},
  ): TodoItem[] {
    const limit = Math.max(1, Math.min(options.limit ?? 500, 500));
    const offset = Math.max(0, options.offset ?? 0);
    return (
      this.db
        .prepare(
          `SELECT * FROM todo_items WHERE list_id = ?${options.includeDone === false ? " AND done = 0" : ""}
           ORDER BY ord ASC, created_at ASC LIMIT ? OFFSET ?`,
        )
        .all(listId, limit, offset) as TodoItemRow[]
    ).map(mapItem);
  }

  getItem(id: string): TodoItem | null {
    const row = this.db.prepare("SELECT * FROM todo_items WHERE id = ?").get(id) as
      | TodoItemRow
      | undefined;
    return row ? mapItem(row) : null;
  }

  createItem(input: CreateTodoItemRow): TodoItem {
    const id = randomUUID();
    const next = (
      this.db
        .prepare("SELECT COALESCE(MAX(ord), -1) AS m FROM todo_items WHERE list_id = ?")
        .get(input.listId) as { m: number }
    ).m + 1;
    this.db
      .prepare(
        "INSERT INTO todo_items (id, list_id, body, done, ord) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        id,
        input.listId,
        input.body,
        input.done ? 1 : 0,
        input.ord ?? next,
      );
    const created = this.getItem(id);
    if (!created) throw new Error("Failed to create todo item");
    return created;
  }

  createItemWithLinks(
    input: CreateTodoItemRow,
    links: { jiraKeys?: string[]; projectIds?: string[]; noteIds?: string[] } = {},
  ): TodoItem {
    return this.db.transaction(() => {
      const item = this.createItem(input);
      for (const jiraKey of links.jiraKeys ?? []) this.addJiraLink(item.id, jiraKey);
      for (const projectId of links.projectIds ?? []) this.addProjectLink(item.id, projectId);
      for (const noteId of links.noteIds ?? []) this.addNoteLink(item.id, noteId);
      return item;
    })();
  }

  updateItem(id: string, patch: UpdateTodoItemRow): TodoItem {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.body !== undefined) {
      sets.push("body = ?");
      values.push(patch.body);
    }
    if (patch.done !== undefined) {
      sets.push("done = ?");
      values.push(patch.done ? 1 : 0);
    }
    if (patch.ord !== undefined) {
      sets.push("ord = ?");
      values.push(patch.ord);
    }
    if (sets.length > 0) {
      sets.push("updated_at = CURRENT_TIMESTAMP");
      values.push(id);
      this.db.prepare(`UPDATE todo_items SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    }
    const updated = this.getItem(id);
    if (!updated) throw new Error("Todo item not found");
    return updated;
  }

  deleteItem(id: string): void {
    this.db.prepare("DELETE FROM todo_items WHERE id = ?").run(id);
  }

  // ----- Links -----

  listJiraLinks(itemId: string): TodoJiraLink[] {
    return (
      this.db
        .prepare("SELECT * FROM todo_jira_links WHERE todo_item_id = ? ORDER BY created_at ASC")
        .all(itemId) as TodoJiraLinkRow[]
    ).map(mapJiraLink);
  }

  countItemsForJira(jiraKey: string, options: { includeDone?: boolean } = {}): number {
    const includeDone = options.includeDone ?? true;
    return (
      this.db.prepare(
        `SELECT COUNT(*) AS n FROM todo_items i
         JOIN todo_jira_links l ON l.todo_item_id = i.id
         WHERE l.jira_key = ?${includeDone ? "" : " AND i.done = 0"}`,
      ).get(jiraKey) as { n: number }
    ).n;
  }

  listItemsForJira(
    jiraKey: string,
    options: { includeDone?: boolean; limit?: number; offset?: number } = {},
  ): TodoItem[] {
    const limit = Math.max(1, Math.min(options.limit ?? 500, 500));
    const offset = Math.max(0, options.offset ?? 0);
    return (
      this.db
        .prepare(
          `SELECT i.* FROM todo_items i
           JOIN todo_jira_links l ON l.todo_item_id = i.id
           WHERE l.jira_key = ?${options.includeDone === false ? " AND i.done = 0" : ""}
           ORDER BY i.done ASC, i.ord ASC, i.created_at ASC LIMIT ? OFFSET ?`,
        )
        .all(jiraKey, limit, offset) as TodoItemRow[]
    ).map(mapItem);
  }

  addJiraLink(itemId: string, jiraKey: string): TodoJiraLink {
    this.db
      .prepare("INSERT OR IGNORE INTO todo_jira_links (todo_item_id, jira_key) VALUES (?, ?)")
      .run(itemId, jiraKey);
    const row = this.db
      .prepare("SELECT * FROM todo_jira_links WHERE todo_item_id = ? AND jira_key = ?")
      .get(itemId, jiraKey) as TodoJiraLinkRow | undefined;
    if (!row) throw new Error("Failed to link todo to Jira issue");
    return mapJiraLink(row);
  }

  removeJiraLink(itemId: string, jiraKey: string): void {
    this.db
      .prepare("DELETE FROM todo_jira_links WHERE todo_item_id = ? AND jira_key = ?")
      .run(itemId, jiraKey);
  }

  listNoteLinks(itemId: string): TodoNoteLink[] {
    return (
      this.db
        .prepare("SELECT * FROM todo_note_links WHERE todo_item_id = ? ORDER BY created_at ASC")
        .all(itemId) as TodoNoteLinkRow[]
    ).map(mapNoteLink);
  }

  addNoteLink(itemId: string, noteId: string): TodoNoteLink {
    this.db
      .prepare("INSERT OR IGNORE INTO todo_note_links (todo_item_id, note_id) VALUES (?, ?)")
      .run(itemId, noteId);
    const row = this.db
      .prepare("SELECT * FROM todo_note_links WHERE todo_item_id = ? AND note_id = ?")
      .get(itemId, noteId) as TodoNoteLinkRow | undefined;
    if (!row) throw new Error("Failed to link todo to note");
    return mapNoteLink(row);
  }

  removeNoteLink(itemId: string, noteId: string): void {
    this.db
      .prepare("DELETE FROM todo_note_links WHERE todo_item_id = ? AND note_id = ?")
      .run(itemId, noteId);
  }

  listProjectLinks(itemId: string): TodoProjectLink[] {
    return (
      this.db
        .prepare("SELECT * FROM todo_project_links WHERE todo_item_id = ? ORDER BY created_at ASC")
        .all(itemId) as TodoProjectLinkRow[]
    ).map(mapProjectLink);
  }

  addProjectLink(itemId: string, projectId: string): TodoProjectLink {
    this.db
      .prepare("INSERT OR IGNORE INTO todo_project_links (todo_item_id, project_id) VALUES (?, ?)")
      .run(itemId, projectId);
    const row = this.db
      .prepare("SELECT * FROM todo_project_links WHERE todo_item_id = ? AND project_id = ?")
      .get(itemId, projectId) as TodoProjectLinkRow | undefined;
    if (!row) throw new Error("Failed to link todo to project");
    return mapProjectLink(row);
  }

  removeProjectLink(itemId: string, projectId: string): void {
    this.db
      .prepare("DELETE FROM todo_project_links WHERE todo_item_id = ? AND project_id = ?")
      .run(itemId, projectId);
  }
}
