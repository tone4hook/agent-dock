import { z } from "zod";

// ---------- Core workstation records ----------

export const contextEntryScopeValues = [
  "workspace",
  "project",
  "jira",
  "note",
  "todo",
  "work_task",
  "work_session",
] as const;
export const contextEntryAuthorValues = ["user", "claude", "system"] as const;
export const contextEntryKindValues = [
  "note",
  "investigation",
  "plan",
  "decision",
  "constraint",
  "handoff",
  "legacy",
] as const;

export type ContextEntryScope = (typeof contextEntryScopeValues)[number];
export type ContextEntryAuthor = (typeof contextEntryAuthorValues)[number];
export type ContextEntryKind = (typeof contextEntryKindValues)[number];

export const projectSchema = z.object({
  id: z.string(),
  rootPath: z.string(),
  name: z.string(),
  defaultBaseRef: z.string(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const jiraIssueSchema = z.object({
  issueKey: z.string(),
  payloadJson: z.string(),
  fetchedAt: z.string(),
  updatedAt: z.string(),
});

export const jiraIssueContextSchema = z.object({
  issueKey: z.string(),
  notesMd: z.string(),
  updatedAt: z.string(),
});

export const confluencePageSchema = z.object({
  pageId: z.string(),
  payloadJson: z.string(),
  fetchedAt: z.string(),
  updatedAt: z.string(),
});

export const confluencePageContextSchema = z.object({
  pageId: z.string(),
  notesMd: z.string(),
  updatedAt: z.string(),
});

export const contextEntrySchema = z.object({
  id: z.string(),
  scopeType: z.enum(contextEntryScopeValues),
  scopeId: z.string(),
  author: z.enum(contextEntryAuthorValues),
  kind: z.enum(contextEntryKindValues),
  title: z.string().nullable(),
  bodyMd: z.string(),
  metadataJson: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type Project = z.infer<typeof projectSchema>;
export type JiraIssue = z.infer<typeof jiraIssueSchema>;
export type JiraIssueContext = z.infer<typeof jiraIssueContextSchema>;
export type ConfluencePage = z.infer<typeof confluencePageSchema>;
export type ConfluencePageContext = z.infer<typeof confluencePageContextSchema>;
export type ContextEntry = z.infer<typeof contextEntrySchema>;

// ---------- Core workstation inputs ----------

export const createProjectInputSchema = z.object({
  rootPath: z.string().min(1),
  name: z.string().min(1),
  defaultBaseRef: z.string().min(1).default("main"),
});

export const updateProjectInputSchema = z.object({
  name: z.string().min(1).optional(),
  defaultBaseRef: z.string().min(1).optional(),
  archived: z.boolean().optional(),
});

export const createContextEntryInputSchema = z.object({
  scopeType: z.enum(contextEntryScopeValues),
  scopeId: z.string().min(1),
  author: z.enum(contextEntryAuthorValues).default("user"),
  kind: z.enum(contextEntryKindValues).default("note"),
  title: z.string().trim().min(1).max(200).nullable().optional(),
  bodyMd: z.string().default(""),
  metadataJson: z.string().default("{}"),
});

export const updateContextEntryInputSchema = z.object({
  author: z.enum(contextEntryAuthorValues).optional(),
  kind: z.enum(contextEntryKindValues).optional(),
  title: z.string().trim().min(1).max(200).nullable().optional(),
  bodyMd: z.string().optional(),
  metadataJson: z.string().optional(),
});

export type CreateProjectInput = z.input<typeof createProjectInputSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectInputSchema>;
export type CreateContextEntryInput = z.input<typeof createContextEntryInputSchema>;
export type UpdateContextEntryInput = z.infer<typeof updateContextEntryInputSchema>;

// ---------- Work tasks ----------

export const workTaskStatusValues = ["open", "in_progress", "blocked", "done", "archived"] as const;
export const workSessionStatusValues = ["active", "completed", "interrupted", "abandoned"] as const;
export const workTaskFileAuthorValues = ["user", "claude"] as const;

export type WorkTaskStatus = (typeof workTaskStatusValues)[number];
export type WorkSessionStatus = (typeof workSessionStatusValues)[number];
export type WorkTaskFileAuthor = (typeof workTaskFileAuthorValues)[number];

export const workTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  descriptionMd: z.string(),
  status: z.enum(workTaskStatusValues),
  metadataJson: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const workTaskProjectLinkSchema = z.object({
  workTaskId: z.string(),
  projectId: z.string(),
  isPrimary: z.boolean(),
  createdAt: z.string(),
});

export const workTaskJiraLinkSchema = z.object({
  workTaskId: z.string(),
  jiraKey: z.string(),
  createdAt: z.string(),
});

export const workTaskNoteLinkSchema = z.object({
  workTaskId: z.string(),
  noteId: z.string(),
  createdAt: z.string(),
});

export const workTaskFileSchema = z.object({
  id: z.string(),
  workTaskId: z.string(),
  projectId: z.string(),
  relativePath: z.string(),
  note: z.string(),
  author: z.enum(workTaskFileAuthorValues),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const workSessionFocusSchema = z.object({
  primaryProjectId: z.string(),
  projectIds: z.array(z.string()),
  jiraKeys: z.array(z.string()),
  noteIds: z.array(z.string()),
  files: z.array(
    z.object({
      projectId: z.string(),
      relativePath: z.string(),
      note: z.string(),
    }),
  ),
});

export const workSessionSchema = z.object({
  id: z.string(),
  workTaskId: z.string(),
  projectId: z.string(),
  terminalId: z.string().nullable(),
  status: z.enum(workSessionStatusValues),
  focusJson: z.string(),
  handoffMd: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type WorkTask = z.infer<typeof workTaskSchema>;
export type WorkTaskProjectLink = z.infer<typeof workTaskProjectLinkSchema>;
export type WorkTaskJiraLink = z.infer<typeof workTaskJiraLinkSchema>;
export type WorkTaskNoteLink = z.infer<typeof workTaskNoteLinkSchema>;
export type WorkTaskFile = z.infer<typeof workTaskFileSchema>;
export type WorkSessionFocus = z.infer<typeof workSessionFocusSchema>;
export type WorkSession = z.infer<typeof workSessionSchema>;

export const createWorkTaskInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  descriptionMd: z.string().default(""),
  primaryProjectId: z.string().min(1),
  status: z.enum(workTaskStatusValues).default("open"),
  metadataJson: z.string().default("{}"),
});

export const updateWorkTaskInputSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  descriptionMd: z.string().optional(),
  status: z.enum(workTaskStatusValues).optional(),
  metadataJson: z.string().optional(),
});

export const createWorkTaskFileInputSchema = z.object({
  projectId: z.string().min(1),
  relativePath: z.string().trim().min(1).max(1200),
  note: z.string().max(1000).default(""),
  author: z.enum(workTaskFileAuthorValues).default("user"),
});

export const finishWorkSessionInputSchema = z.object({
  handoffMd: z.string().max(100_000).default(""),
  status: z.enum(["completed", "abandoned"]).default("completed"),
});

export type CreateWorkTaskInput = z.input<typeof createWorkTaskInputSchema>;
export type UpdateWorkTaskInput = z.infer<typeof updateWorkTaskInputSchema>;
export type CreateWorkTaskFileInput = z.input<typeof createWorkTaskFileInputSchema>;
export type FinishWorkSessionInput = z.input<typeof finishWorkSessionInputSchema>;

// ---------- Notes ----------

// `chat_response` is retained only so old imported notes can still render.
export const noteSourceValues = ["manual", "chat_response"] as const;
export type NoteSource = (typeof noteSourceValues)[number];

export const STICKY_CAP = 3;
export const TODO_LIST_CAP = 3;

export const noteSchema = z.object({
  id: z.string(),
  source: z.enum(noteSourceValues),
  title: z.string(),
  body: z.string(),
  chatMessageId: z.string().nullable(),
  projectId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const stickyNoteSchema = z.object({
  id: z.string(),
  body: z.string(),
  color: z.string(),
  tag: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const todoListSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const todoItemSchema = z.object({
  id: z.string(),
  listId: z.string(),
  body: z.string(),
  done: z.boolean(),
  ord: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const todoJiraLinkSchema = z.object({
  todoItemId: z.string(),
  jiraKey: z.string(),
  createdAt: z.string(),
});

export const todoNoteLinkSchema = z.object({
  todoItemId: z.string(),
  noteId: z.string(),
  createdAt: z.string(),
});

export const todoProjectLinkSchema = z.object({
  todoItemId: z.string(),
  projectId: z.string(),
  createdAt: z.string(),
});

export type Note = z.infer<typeof noteSchema>;
export type StickyNote = z.infer<typeof stickyNoteSchema>;
export type TodoList = z.infer<typeof todoListSchema>;
export type TodoItem = z.infer<typeof todoItemSchema>;
export type TodoJiraLink = z.infer<typeof todoJiraLinkSchema>;
export type TodoNoteLink = z.infer<typeof todoNoteLinkSchema>;
export type TodoProjectLink = z.infer<typeof todoProjectLinkSchema>;

export const createNoteInputSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().default(""),
  projectId: z.string().nullable().optional(),
  tags: z.array(z.string().min(1)).optional(),
  jiraKeys: z.array(z.string()).optional(),
});

export const updateNoteInputSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  body: z.string().optional(),
  projectId: z.string().nullable().optional(),
});

export const createStickyNoteInputSchema = z.object({
  body: z.string().min(1).max(500),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#fff5b8"),
  tag: z.string().nullable().optional(),
});

export const updateStickyNoteInputSchema = createStickyNoteInputSchema.partial();

export const createTodoListInputSchema = z.object({
  name: z.string().min(1).max(120),
});

export const updateTodoListInputSchema = z.object({
  name: z.string().min(1).max(120),
});

export const createTodoItemInputSchema = z.object({
  body: z.string().min(1).max(500),
  done: z.boolean().optional(),
  ord: z.number().int().optional(),
});

export const updateTodoItemInputSchema = z.object({
  body: z.string().min(1).max(500).optional(),
  done: z.boolean().optional(),
  ord: z.number().int().optional(),
});

export type CreateNoteInput = z.input<typeof createNoteInputSchema>;
export type UpdateNoteInput = z.infer<typeof updateNoteInputSchema>;
export type CreateStickyNoteInput = z.input<typeof createStickyNoteInputSchema>;
export type UpdateStickyNoteInput = z.infer<typeof updateStickyNoteInputSchema>;
export type CreateTodoListInput = z.input<typeof createTodoListInputSchema>;
export type UpdateTodoListInput = z.infer<typeof updateTodoListInputSchema>;
export type CreateTodoItemInput = z.input<typeof createTodoItemInputSchema>;
export type UpdateTodoItemInput = z.infer<typeof updateTodoItemInputSchema>;
