import type { NotesRepo, StickyNotesRepo, TodoListsRepo } from "@agent-dock/db";
import {
  STICKY_CAP,
  TODO_LIST_CAP,
  type CreateNoteInput,
  type CreateStickyNoteInput,
  type CreateTodoItemInput,
  type CreateTodoListInput,
  type Note,
  type NoteSource,
  type StickyNote,
  type TodoItem,
  type TodoJiraLink,
  type TodoList,
  type UpdateNoteInput,
  type UpdateStickyNoteInput,
  type UpdateTodoItemInput,
  type UpdateTodoListInput,
} from "@agent-dock/shared";

/**
 * Thrown when the workspace would exceed a UX-level cap (sticky notes
 * or todo lists). The Express error funnel converts to HTTP 409.
 */
export class LimitExceededError extends Error {
  status = 409;
  constructor(message: string) {
    super(message);
    this.name = "LimitExceededError";
  }
}

export interface NoteWithRelations extends Note {
  tags: string[];
  jiraKeys: string[];
}

export interface NotesServiceDeps {
  notes: NotesRepo;
  stickies: StickyNotesRepo;
  todoLists: TodoListsRepo;
}

export class NotesService {
  constructor(private readonly deps: NotesServiceDeps) {}

  // ---------- Notes ----------

  list(filter: { source?: NoteSource; projectId?: string; q?: string; tag?: string } = {}): NoteWithRelations[] {
    return this.deps.notes.list(filter).map((n) => this.augment(n));
  }

  get(id: string): NoteWithRelations | null {
    const note = this.deps.notes.get(id);
    return note ? this.augment(note) : null;
  }

  create(input: CreateNoteInput): NoteWithRelations {
    const note = this.deps.notes.create({
      source: "manual",
      title: input.title,
      body: input.body,
      chatMessageId: null,
      projectId: input.projectId ?? null,
    });
    this.applyRelations(note.id, input);
    return this.requireDetail(note.id);
  }

  update(id: string, patch: UpdateNoteInput): NoteWithRelations {
    this.deps.notes.update(id, patch);
    return this.requireDetail(id);
  }

  delete(id: string): void {
    this.deps.notes.delete(id);
  }

  addJiraLink(noteId: string, jiraKey: string): NoteWithRelations {
    this.deps.notes.addJiraLink(noteId, jiraKey);
    return this.requireDetail(noteId);
  }
  removeJiraLink(noteId: string, jiraKey: string): NoteWithRelations {
    this.deps.notes.removeJiraLink(noteId, jiraKey);
    return this.requireDetail(noteId);
  }
  addTag(noteId: string, tag: string): NoteWithRelations {
    this.deps.notes.addTag(noteId, tag);
    return this.requireDetail(noteId);
  }
  removeTag(noteId: string, tag: string): NoteWithRelations {
    this.deps.notes.removeTag(noteId, tag);
    return this.requireDetail(noteId);
  }

  // ---------- Sticky notes (cap 3) ----------

  listStickies(): StickyNote[] {
    return this.deps.stickies.list();
  }

  createSticky(input: CreateStickyNoteInput): StickyNote {
    if (this.deps.stickies.count() >= STICKY_CAP) {
      throw new LimitExceededError(`Sticky note cap reached (${STICKY_CAP}/${STICKY_CAP}). Delete one to free a slot.`);
    }
    return this.deps.stickies.create({
      body: input.body,
      color: input.color,
      tag: input.tag ?? null,
    });
  }

  updateSticky(id: string, patch: UpdateStickyNoteInput): StickyNote {
    return this.deps.stickies.update(id, patch);
  }

  deleteSticky(id: string): void {
    this.deps.stickies.delete(id);
  }

  // ---------- Todo lists (cap 3) ----------

  listTodoLists(): Array<TodoList & { items: TodoItem[] }> {
    return this.deps.todoLists.listLists().map((l) => ({
      ...l,
      items: this.deps.todoLists.listItems(l.id),
    }));
  }

  getTodoList(id: string): (TodoList & { items: TodoItem[] }) | null {
    const list = this.deps.todoLists.getList(id);
    if (!list) return null;
    return { ...list, items: this.deps.todoLists.listItems(id) };
  }

  listTodoItemsForJira(jiraKey: string): TodoItem[] {
    return this.deps.todoLists.listItemsForJira(jiraKey);
  }

  createTodoList(input: CreateTodoListInput): TodoList & { items: TodoItem[] } {
    if (this.deps.todoLists.countLists() >= TODO_LIST_CAP) {
      throw new LimitExceededError(
        `ToDo list cap reached (${TODO_LIST_CAP}/${TODO_LIST_CAP}). Delete one to free a slot.`,
      );
    }
    const list = this.deps.todoLists.createList({ name: input.name });
    return { ...list, items: [] };
  }

  updateTodoList(id: string, patch: UpdateTodoListInput): TodoList & { items: TodoItem[] } {
    const list = this.deps.todoLists.updateList(id, patch);
    return { ...list, items: this.deps.todoLists.listItems(id) };
  }

  deleteTodoList(id: string): void {
    this.deps.todoLists.deleteList(id);
  }

  createTodoItem(listId: string, input: CreateTodoItemInput): TodoItem {
    return this.deps.todoLists.createItem({ listId, ...input });
  }

  updateTodoItem(id: string, patch: UpdateTodoItemInput): TodoItem {
    return this.deps.todoLists.updateItem(id, patch);
  }

  deleteTodoItem(id: string): void {
    this.deps.todoLists.deleteItem(id);
  }

  addTodoJiraLink(itemId: string, jiraKey: string): TodoJiraLink {
    return this.deps.todoLists.addJiraLink(itemId, jiraKey);
  }

  removeTodoJiraLink(itemId: string, jiraKey: string): void {
    this.deps.todoLists.removeJiraLink(itemId, jiraKey);
  }

  // ---------- internals ----------

  private requireDetail(id: string): NoteWithRelations {
    const detail = this.get(id);
    if (!detail) throw new Error("Note not found");
    return detail;
  }

  private augment(note: Note): NoteWithRelations {
    return {
      ...note,
      tags: this.deps.notes.listTags(note.id),
      jiraKeys: this.deps.notes.listJiraLinks(note.id),
    };
  }

  private applyRelations(
    noteId: string,
    input: { tags?: string[]; jiraKeys?: string[] },
  ): void {
    for (const t of input.tags ?? []) this.deps.notes.addTag(noteId, t);
    for (const k of input.jiraKeys ?? []) this.deps.notes.addJiraLink(noteId, k);
  }
}
