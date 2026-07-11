import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type {
  ContextEntry,
  ContextEntryAuthor,
  ContextEntryKind,
  ContextEntryScope,
} from "@agent-dock/shared";

interface ContextEntryRow {
  id: string;
  scope_type: ContextEntryScope;
  scope_id: string;
  author: ContextEntryAuthor;
  kind: ContextEntryKind;
  title: string | null;
  body_md: string;
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

function mapContextEntry(row: ContextEntryRow): ContextEntry {
  return {
    id: row.id,
    scopeType: row.scope_type,
    scopeId: row.scope_id,
    author: row.author,
    kind: row.kind,
    title: row.title,
    bodyMd: row.body_md,
    metadataJson: row.metadata_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CreateContextEntryRow {
  scopeType: ContextEntryScope;
  scopeId: string;
  author?: ContextEntryAuthor;
  kind?: ContextEntryKind;
  title?: string | null;
  bodyMd?: string;
  metadataJson?: string;
}

export interface UpdateContextEntryRow {
  author?: ContextEntryAuthor;
  kind?: ContextEntryKind;
  title?: string | null;
  bodyMd?: string;
  metadataJson?: string;
}

export interface ContextEntryListFilter {
  scopeType?: ContextEntryScope;
  scopeId?: string;
  author?: ContextEntryAuthor;
  kind?: ContextEntryKind;
  q?: string;
  limit?: number;
}

export class ContextEntriesRepo {
  constructor(private readonly db: Database.Database) {}

  list(filter: ContextEntryListFilter = {}): ContextEntry[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.scopeType) {
      where.push("scope_type = ?");
      params.push(filter.scopeType);
    }
    if (filter.scopeId) {
      where.push("scope_id = ?");
      params.push(filter.scopeId);
    }
    if (filter.author) {
      where.push("author = ?");
      params.push(filter.author);
    }
    if (filter.kind) {
      where.push("kind = ?");
      params.push(filter.kind);
    }
    if (filter.q) {
      where.push("(title LIKE ? OR body_md LIKE ?)");
      const like = `%${filter.q}%`;
      params.push(like, like);
    }
    const limit = Math.max(1, Math.min(filter.limit ?? 100, 500));
    const sql =
      "SELECT * FROM context_entries" +
      (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
      " ORDER BY updated_at DESC, created_at DESC LIMIT ?";
    return (this.db.prepare(sql).all(...params, limit) as ContextEntryRow[]).map(mapContextEntry);
  }

  listForScope(scopeType: ContextEntryScope, scopeId: string, limit = 100): ContextEntry[] {
    return this.list({ scopeType, scopeId, limit });
  }

  get(id: string): ContextEntry | null {
    const row = this.db.prepare("SELECT * FROM context_entries WHERE id = ?").get(id) as
      | ContextEntryRow
      | undefined;
    return row ? mapContextEntry(row) : null;
  }

  create(input: CreateContextEntryRow): ContextEntry {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO context_entries
          (id, scope_type, scope_id, author, kind, title, body_md, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.scopeType,
        input.scopeId,
        input.author ?? "user",
        input.kind ?? "note",
        input.title ?? null,
        input.bodyMd ?? "",
        input.metadataJson ?? "{}",
      );
    const created = this.get(id);
    if (!created) throw new Error("Failed to create context entry");
    return created;
  }

  update(id: string, patch: UpdateContextEntryRow): ContextEntry {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.author !== undefined) {
      sets.push("author = ?");
      values.push(patch.author);
    }
    if (patch.kind !== undefined) {
      sets.push("kind = ?");
      values.push(patch.kind);
    }
    if (patch.title !== undefined) {
      sets.push("title = ?");
      values.push(patch.title);
    }
    if (patch.bodyMd !== undefined) {
      sets.push("body_md = ?");
      values.push(patch.bodyMd);
    }
    if (patch.metadataJson !== undefined) {
      sets.push("metadata_json = ?");
      values.push(patch.metadataJson);
    }
    if (sets.length > 0) {
      sets.push("updated_at = CURRENT_TIMESTAMP");
      values.push(id);
      this.db.prepare(`UPDATE context_entries SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    }
    const updated = this.get(id);
    if (!updated) throw new Error("Context entry not found");
    return updated;
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM context_entries WHERE id = ?").run(id);
  }
}
