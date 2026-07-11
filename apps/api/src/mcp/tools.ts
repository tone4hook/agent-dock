import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  contextEntryAuthorValues,
  contextEntryKindValues,
  createWorkTaskFileInputSchema,
  updateWorkTaskInputSchema,
  workTaskStatusValues,
} from "@agent-dock/shared";
import type { ContextEntry, WorkTaskStatus } from "@agent-dock/shared";
import type { WorkTaskDetail } from "../services/workTasks.js";
import { boundedText, jsonToolResult } from "./result.js";
import type { AgentDockMcpDeps } from "./types.js";

const paginationShape = {
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).default(0),
};

export function registerAgentDockTools(server: McpServer, deps: AgentDockMcpDeps): void {
  server.registerTool(
    "list_work_tasks",
    {
      description: "List AgentDock work tasks with bounded pagination and optional filters.",
      inputSchema: {
        query: z.string().optional(),
        status: z.enum(workTaskStatusValues).optional(),
        projectId: z.string().optional(),
        jiraKey: z.string().optional(),
        ...paginationShape,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, status, projectId, jiraKey, limit, offset }) => {
      const page = deps.workTasks.list({ q: query, status, projectId, jiraKey, limit, offset });
      return jsonToolResult({
        ...page,
        tasks: page.tasks.map((task) => {
          const description = boundedText(task.descriptionMd, 1000);
          return { ...task, descriptionMd: description.text, descriptionTruncated: description.truncated };
        }),
        nextOffset: offset + limit < page.total ? offset + limit : null,
      });
    },
  );

  server.registerTool(
    "get_work_task",
    {
      description: "Get a work task with linked projects, saved Jira, notes, relevant files, context, and sessions.",
      inputSchema: { workTaskId: z.string().min(1) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ workTaskId }) => jsonToolResult(boundWorkTask(deps.workTasks.require(workTaskId))),
  );

  server.registerTool(
    "create_work_task",
    {
      description: "Create a tracked work task with a primary project.",
      inputSchema: {
        title: z.string().min(1).max(200),
        descriptionMd: z.string().default(""),
        primaryProjectId: z.string().min(1),
        status: z.enum(workTaskStatusValues).default("open"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) => jsonToolResult(boundWorkTask(deps.workTasks.create({ ...input, metadataJson: "{}" }))),
  );

  server.registerTool(
    "update_work_task",
    {
      description: "Update the title, description, status, or metadata of an existing work task.",
      inputSchema: {
        workTaskId: z.string().min(1),
        title: z.string().min(1).max(200).optional(),
        descriptionMd: z.string().optional(),
        status: z.enum(workTaskStatusValues).optional(),
        metadataJson: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ workTaskId, ...patch }) => {
      const parsed = updateWorkTaskInputSchema.parse(patch);
      return jsonToolResult(boundWorkTask(deps.workTasks.update(workTaskId, parsed)));
    },
  );

  server.registerTool(
    "link_work_task",
    {
      description: "Link a project, locally saved Jira issue, or note to a work task.",
      inputSchema: {
        workTaskId: z.string().min(1),
        targetType: z.enum(["project", "jira", "note"]),
        targetId: z.string().min(1),
        makePrimary: z.boolean().default(false),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ workTaskId, targetType, targetId, makePrimary }) => {
      const task =
        targetType === "project"
          ? deps.workTasks.addProject(workTaskId, targetId, makePrimary)
          : targetType === "jira"
            ? deps.workTasks.addJira(workTaskId, targetId)
            : deps.workTasks.addNote(workTaskId, targetId);
      return jsonToolResult(boundWorkTask(task));
    },
  );

  server.registerTool(
    "unlink_work_task",
    {
      description: "Remove a project, Jira issue, or note link from a work task.",
      inputSchema: {
        workTaskId: z.string().min(1),
        targetType: z.enum(["project", "jira", "note"]),
        targetId: z.string().min(1),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ workTaskId, targetType, targetId }) => {
      const task =
        targetType === "project"
          ? deps.workTasks.removeProject(workTaskId, targetId)
          : targetType === "jira"
            ? deps.workTasks.removeJira(workTaskId, targetId)
            : deps.workTasks.removeNote(workTaskId, targetId);
      return jsonToolResult(boundWorkTask(task));
    },
  );

  server.registerTool(
    "add_relevant_file",
    {
      description: "Add or update a safe project-relative path as relevant to a work task.",
      inputSchema: {
        workTaskId: z.string().min(1),
        projectId: z.string().min(1),
        relativePath: z.string().min(1).max(1200),
        note: z.string().max(1000).default(""),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ workTaskId, ...input }) =>
      jsonToolResult(
        boundWorkTask(
          deps.workTasks.addFile(
            workTaskId,
            createWorkTaskFileInputSchema.parse({ ...input, author: "claude" }),
          ),
        ),
      ),
  );

  server.registerTool(
    "remove_relevant_file",
    {
      description: "Remove a relevant-file reference from a work task; this never deletes the actual file.",
      inputSchema: { workTaskId: z.string().min(1), fileId: z.string().min(1) },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ workTaskId, fileId }) =>
      jsonToolResult(boundWorkTask(deps.workTasks.removeFile(workTaskId, fileId))),
  );

  server.registerTool(
    "get_work_session",
    {
      description: "Load a tracked work session, its immutable focus snapshot, and current task context.",
      inputSchema: { workSessionId: z.string().min(1) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ workSessionId }) => {
      const session = deps.workTasks.getSession(workSessionId);
      if (!session) throw new Error("Work session not found");
      const handoff = boundedText(session.handoffMd, 6000);
      return jsonToolResult({
        ...session,
        handoffMd: handoff.text,
        handoffTruncated: handoff.truncated,
        task: boundWorkTask(session.task),
      });
    },
  );

  server.registerTool(
    "add_context_entry",
    {
      description: "Persist a durable finding, decision, plan, constraint, note, or handoff in AgentDock.",
      inputSchema: {
        scopeType: z.enum(["work_task", "work_session", "jira", "note", "todo", "project"]),
        scopeId: z.string().min(1),
        kind: z.enum(contextEntryKindValues).default("investigation"),
        title: z.string().min(1).max(200).optional(),
        bodyMd: z.string().max(100_000),
        metadata: z.record(z.string(), z.unknown()).default({}),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ scopeType, scopeId, kind, title, bodyMd, metadata }) => {
      validateContextTarget(deps, scopeType, scopeId);
      return jsonToolResult(
        deps.contextEntries.create({
          scopeType,
          scopeId,
          author: "claude",
          kind,
          title: title ?? null,
          bodyMd,
          metadataJson: JSON.stringify(metadata),
        }),
      );
    },
  );

  server.registerTool(
    "update_context_entry",
    {
      description: "Update a context entry previously saved in AgentDock.",
      inputSchema: {
        entryId: z.string().min(1),
        kind: z.enum(contextEntryKindValues).optional(),
        title: z.string().min(1).max(200).nullable().optional(),
        bodyMd: z.string().max(100_000).optional(),
        metadata: z.record(z.string(), z.unknown()).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ entryId, metadata, ...patch }) =>
      jsonToolResult(
        deps.contextEntries.update(entryId, {
          ...patch,
          author: "claude",
          metadataJson: metadata ? JSON.stringify(metadata) : undefined,
        }),
      ),
  );

  server.registerTool(
    "finish_work_session",
    {
      description: "Finish or abandon a tracked work session with a durable handoff summary.",
      inputSchema: {
        workSessionId: z.string().min(1),
        handoffMd: z.string().max(100_000),
        status: z.enum(["completed", "abandoned"]).default("completed"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ workSessionId, handoffMd, status }) => {
      const session = deps.workTasks.finishSession(workSessionId, { handoffMd, status }, "claude");
      deps.contextArtifacts.writeWorkTask({ workTaskId: session.workTaskId, workSessionId: session.id });
      return jsonToolResult(session);
    },
  );

  registerJiraTools(server, deps);
  registerNoteTools(server, deps);
  registerTodoTools(server, deps);

  server.registerTool(
    "get_work_context",
    {
      description: "Return aggregate work-task/session context without writing project files.",
      inputSchema: {
        workTaskId: z.string().min(1),
        workSessionId: z.string().optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (input) => jsonToolResult(boundWorkContext(deps.contextArtifacts.buildWorkTaskJson(input))),
  );

  server.registerTool(
    "write_context_artifacts",
    {
      description: "Refresh stable task/session artifacts in every project linked to a work task.",
      inputSchema: {
        workTaskId: z.string().min(1),
        workSessionId: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) => {
      const result = deps.contextArtifacts.writeWorkTask(input);
      return jsonToolResult({
        workTaskId: result.workTaskId,
        workSessionId: result.workSessionId,
        artifacts: result.artifacts,
      });
    },
  );
}

function registerJiraTools(server: McpServer, deps: AgentDockMcpDeps): void {
  server.registerTool(
    "list_saved_jira",
    {
      description: "List Jira source snapshots saved in AgentDock's local SQLite database.",
      inputSchema: { query: z.string().optional(), ...paginationShape },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, limit, offset }) => {
      const normalized = query?.toLowerCase() ?? "";
      const matches = deps.atlassianCache.listJiraIssues().flatMap((row) => {
        const detail = parseJira(row.payloadJson);
        if (!detail) return [];
        if (normalized && !row.issueKey.toLowerCase().includes(normalized) && !detail.summary.toLowerCase().includes(normalized)) {
          return [];
        }
        const summary = boundedText(detail.summary, 500);
        return [{ key: row.issueKey, summary: summary.text, summaryTruncated: summary.truncated, status: detail.status, fetchedAt: row.fetchedAt }];
      });
      return jsonToolResult({
        issues: matches.slice(offset, offset + limit),
        total: matches.length,
        offset,
        limit,
        nextOffset: offset + limit < matches.length ? offset + limit : null,
      });
    },
  );

  server.registerTool(
    "get_jira_issue",
    {
      description: "Get a locally saved Jira source snapshot plus local context, linked notes, and todos. Never calls Atlassian.",
      inputSchema: { key: z.string().min(1) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ key }) => {
      const normalized = key.toUpperCase();
      const cached = deps.atlassianCache.getJiraIssue(normalized);
      if (!cached) throw new Error(`Jira issue ${normalized} is not saved locally`);
      const issue = parseJira(cached.payloadJson);
      if (!issue) throw new Error(`Jira issue ${normalized} has an invalid saved payload`);
      const description = boundedText(issue.descriptionMd, 8000);
      const comments = issue.comments.slice(-20).map((comment) => {
        const body = boundedText(comment.bodyMd, 2000);
        return { ...comment, bodyMd: body.text, bodyTruncated: body.truncated };
      });
      const context = deps.contextEntries.listForScope("jira", normalized, 101);
      const notes = notesForJira(deps, normalized);
      const todos = deps.todoLists.listItemsForJira(normalized, { limit: 101 });
      return jsonToolResult({
        key: normalized,
        issue: { ...issue, descriptionMd: description.text, comments },
        fetchedAt: cached.fetchedAt,
        truncated: {
          description: description.truncated,
          comments: issue.comments.length > 20,
          context: context.length > 100,
          notes: notes.truncated,
          todos: todos.length > 100,
        },
        context: context.slice(0, 100).map(boundContextEntry),
        notes: notes.items,
        todos: todos.slice(0, 100),
      });
    },
  );
}

function registerNoteTools(server: McpServer, deps: AgentDockMcpDeps): void {
  server.registerTool(
    "list_notes",
    {
      description: "List bounded local AgentDock notes.",
      inputSchema: {
        query: z.string().optional(),
        projectId: z.string().optional(),
        tag: z.string().optional(),
        ...paginationShape,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, projectId, tag, limit, offset }) => {
      const filter = { q: query, projectId, tag };
      const total = deps.notes.count(filter);
      const matches = deps.notes.list({ ...filter, limit, offset });
      return jsonToolResult({
        notes: matches.map((note) => {
          const body = boundedText(note.body, 4000);
          return {
            ...note,
            body: body.text,
            bodyTruncated: body.truncated,
            tags: deps.notes.listTags(note.id),
            jiraKeys: deps.notes.listJiraLinks(note.id),
          };
        }),
        total,
        offset,
        limit,
        nextOffset: offset + limit < total ? offset + limit : null,
      });
    },
  );

  server.registerTool(
    "create_note",
    {
      description: "Create a local note and optionally link it to a saved Jira issue and tags.",
      inputSchema: {
        title: z.string().min(1).max(200),
        body: z.string().max(100_000),
        projectId: z.string().optional(),
        jiraKey: z.string().optional(),
        tags: z.array(z.string().min(1)).default([]),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ title, body, projectId, jiraKey, tags }) => {
      if (projectId && !deps.projects.get(projectId)) throw new Error("Project not found");
      if (jiraKey && !deps.atlassianCache.getJiraIssue(jiraKey.toUpperCase())) {
        throw new Error("Jira issue must be saved locally before linking");
      }
      const note = deps.notes.createWithRelations(
        { source: "manual", title, body, projectId: projectId ?? null },
        { jiraKeys: jiraKey ? [jiraKey.toUpperCase()] : [], tags },
      );
      return jsonToolResult({ ...note, tags: deps.notes.listTags(note.id), jiraKeys: deps.notes.listJiraLinks(note.id) });
    },
  );

  server.registerTool(
    "link_note_to_jira",
    {
      description: "Link an existing note to a locally saved Jira issue.",
      inputSchema: { noteId: z.string().min(1), jiraKey: z.string().min(1) },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ noteId, jiraKey }) => {
      if (!deps.notes.get(noteId)) throw new Error("Note not found");
      const key = jiraKey.toUpperCase();
      if (!deps.atlassianCache.getJiraIssue(key)) throw new Error("Jira issue must be saved locally before linking");
      deps.notes.addJiraLink(noteId, key);
      return jsonToolResult({ ok: true });
    },
  );
}

function registerTodoTools(server: McpServer, deps: AgentDockMcpDeps): void {
  server.registerTool(
    "list_todos",
    {
      description: "List local AgentDock todo lists and bounded items.",
      inputSchema: {
        jiraKey: z.string().optional(),
        includeDone: z.boolean().default(false),
        ...paginationShape,
        itemsPerList: z.number().int().min(1).max(100).default(50),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ jiraKey, includeDone, limit, offset, itemsPerList }) => {
      if (jiraKey) {
        const key = jiraKey.toUpperCase();
        const total = deps.todoLists.countItemsForJira(key, { includeDone });
        const matches = deps.todoLists.listItemsForJira(key, { includeDone, limit, offset });
        return jsonToolResult({
          items: matches,
          total,
          offset,
          limit,
          nextOffset: offset + limit < total ? offset + limit : null,
        });
      }
      const total = deps.todoLists.countLists();
      const lists = deps.todoLists.listLists({ limit, offset }).map((list) => {
        const itemTotal = deps.todoLists.countItems(list.id, { includeDone });
        const allItems = deps.todoLists.listItems(list.id, { includeDone, limit: itemsPerList });
        return {
          ...list,
          items: allItems.slice(0, itemsPerList).map((item) => ({
            ...item,
            jiraLinks: deps.todoLists.listJiraLinks(item.id),
            noteLinks: deps.todoLists.listNoteLinks(item.id),
            projectLinks: deps.todoLists.listProjectLinks(item.id),
          })),
          itemTotal,
          itemsTruncated: itemTotal > itemsPerList,
        };
      });
      return jsonToolResult({
        lists,
        total,
        offset,
        limit,
        nextOffset: offset + limit < total ? offset + limit : null,
      });
    },
  );

  server.registerTool(
    "create_todo",
    {
      description: "Create a todo item and optionally link it to Jira, a project, or a note.",
      inputSchema: {
        body: z.string().min(1).max(500),
        listId: z.string().optional(),
        listName: z.string().optional(),
        jiraKey: z.string().optional(),
        projectId: z.string().optional(),
        noteId: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ body, listId, listName, jiraKey, projectId, noteId }) => {
      const key = jiraKey?.toUpperCase();
      if (key && !deps.atlassianCache.getJiraIssue(key)) {
        throw new Error("Jira issue must be saved locally before linking");
      }
      if (projectId && !deps.projects.get(projectId)) throw new Error("Project not found");
      if (noteId && !deps.notes.get(noteId)) throw new Error("Note not found");
      const resolvedListId = ensureTodoList(deps, listId, listName);
      const item = deps.todoLists.createItemWithLinks(
        { listId: resolvedListId, body },
        {
          jiraKeys: key ? [key] : [],
          projectIds: projectId ? [projectId] : [],
          noteIds: noteId ? [noteId] : [],
        },
      );
      return jsonToolResult(item);
    },
  );

  server.registerTool(
    "update_todo",
    {
      description: "Update the body, completion state, or order of a todo item.",
      inputSchema: {
        itemId: z.string().min(1),
        body: z.string().min(1).max(500).optional(),
        done: z.boolean().optional(),
        ord: z.number().int().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ itemId, ...patch }) => jsonToolResult(deps.todoLists.updateItem(itemId, patch)),
  );

  server.registerTool(
    "link_todo_to_jira",
    {
      description: "Link an existing todo to a locally saved Jira issue.",
      inputSchema: { itemId: z.string().min(1), jiraKey: z.string().min(1) },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ itemId, jiraKey }) => {
      const key = jiraKey.toUpperCase();
      if (!deps.todoLists.getItem(itemId)) throw new Error("Todo item not found");
      if (!deps.atlassianCache.getJiraIssue(key)) throw new Error("Jira issue must be saved locally before linking");
      return jsonToolResult(deps.todoLists.addJiraLink(itemId, key));
    },
  );
}

function validateContextTarget(
  deps: AgentDockMcpDeps,
  scopeType: "work_task" | "work_session" | "jira" | "note" | "todo" | "project",
  scopeId: string,
): void {
  const exists =
    scopeType === "work_task"
      ? deps.workTasks.get(scopeId) !== null
      : scopeType === "work_session"
        ? deps.workTasks.getSession(scopeId) !== null
        : scopeType === "jira"
          ? deps.atlassianCache.getJiraIssue(scopeId.toUpperCase()) !== null
          : scopeType === "note"
            ? deps.notes.get(scopeId) !== null
            : scopeType === "todo"
              ? deps.todoLists.getItem(scopeId) !== null
              : deps.projects.get(scopeId) !== null;
  if (!exists) throw new Error(`Context target does not exist: ${scopeType}/${scopeId}`);
}

function boundWorkTask(task: WorkTaskDetail): unknown {
  const description = boundedText(task.descriptionMd, 8000);
  return {
    ...task,
    descriptionMd: description.text,
    notes: task.notes.map((entry) => {
      const body = boundedText(entry.note.body, 4000);
      return { ...entry, note: { ...entry.note, body: body.text, bodyTruncated: body.truncated } };
    }),
    context: task.context.slice(0, 100).map(boundContextEntry),
    sessions: task.sessions.slice(0, 50).map((session) => {
      const handoff = boundedText(session.handoffMd, 6000);
      return { ...session, handoffMd: handoff.text, handoffTruncated: handoff.truncated };
    }),
    truncated: {
      description: description.truncated,
      context: task.context.length > 100,
      sessions: task.sessions.length > 50,
    },
  };
}

function boundWorkContext(context: ReturnType<AgentDockMcpDeps["contextArtifacts"]["buildWorkTaskJson"]>): unknown {
  const taskDescription = boundedText(context.task.descriptionMd, 8000);
  const latestHandoff = context.latestHandoff ? boundedText(context.latestHandoff, 6000) : null;
  return {
    ...context,
    task: { ...context.task, descriptionMd: taskDescription.text, descriptionTruncated: taskDescription.truncated },
    jira: context.jira.map((issue) => {
      const description = boundedText(issue.descriptionMd, 8000);
      return {
        ...issue,
        descriptionMd: description.text,
        descriptionTruncated: description.truncated,
        comments: issue.comments.slice(-20).map((comment) => {
          const body = boundedText(comment.bodyMd, 2000);
          return { ...comment, bodyMd: body.text, bodyTruncated: body.truncated };
        }),
        commentsTruncated: issue.comments.length > 20,
      };
    }),
    linkedNotes: context.linkedNotes.map((note) => {
      const body = boundedText(note.body, 4000);
      return { ...note, body: body.text, bodyTruncated: body.truncated };
    }),
    taskContext: context.taskContext.slice(0, 100).map(boundContextEntry),
    sessionContext: context.sessionContext.slice(0, 100).map(boundContextEntry),
    latestHandoff: latestHandoff?.text ?? null,
    truncated: {
      taskDescription: taskDescription.truncated,
      taskContext: context.taskContext.length > 100,
      sessionContext: context.sessionContext.length > 100,
      latestHandoff: latestHandoff?.truncated ?? false,
    },
  };
}

function boundContextEntry(entry: ContextEntry): ContextEntry & { bodyTruncated: boolean } {
  const body = boundedText(entry.bodyMd, 4000);
  return { ...entry, bodyMd: body.text, bodyTruncated: body.truncated };
}

function parseJira(payloadJson: string): {
  summary: string;
  status: string | null;
  assignee: string | null;
  updated: string | null;
  descriptionMd: string;
  comments: Array<{ id: string; author: string | null; bodyMd: string; createdAt: string }>;
} | null {
  try {
    const payload = JSON.parse(payloadJson) as { detail?: Record<string, unknown>; comments?: unknown };
    const detail = payload.detail ?? {};
    const comments = Array.isArray(payload.comments)
      ? payload.comments.flatMap((value) => {
          if (!value || typeof value !== "object") return [];
          const row = value as Record<string, unknown>;
          return [{
            id: typeof row.id === "string" ? row.id : "",
            author: typeof row.author === "string" ? row.author : null,
            bodyMd: typeof row.bodyMd === "string" ? row.bodyMd : "",
            createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
          }];
        })
      : [];
    return {
      summary: typeof detail.summary === "string" ? detail.summary : "",
      status: typeof detail.status === "string" ? detail.status : null,
      assignee: typeof detail.assignee === "string" ? detail.assignee : null,
      updated: typeof detail.updated === "string" ? detail.updated : null,
      descriptionMd: typeof detail.descriptionMd === "string" ? detail.descriptionMd : "",
      comments,
    };
  } catch {
    return null;
  }
}

function notesForJira(deps: AgentDockMcpDeps, jiraKey: string): { items: unknown[]; truncated: boolean } {
  const notes = deps.notes.listForJira(jiraKey, 51);
  return {
    items: notes.slice(0, 50).map((note) => {
      const body = boundedText(note.body, 4000);
      return {
        ...note,
        body: body.text,
        bodyTruncated: body.truncated,
        tags: deps.notes.listTags(note.id),
      };
    }),
    truncated: notes.length > 50,
  };
}

function ensureTodoList(deps: AgentDockMcpDeps, listId?: string, listName?: string): string {
  if (listId) {
    if (deps.todoLists.getList(listId)) return listId;
    throw new Error("Todo list not found");
  }
  const existing = deps.todoLists.listLists();
  if (listName?.trim()) return deps.todoLists.createList({ name: listName.trim() }).id;
  return existing[0]?.id ?? deps.todoLists.createList({ name: "AgentDock" }).id;
}
