import type {
  ContextEntry,
  ContextEntryAuthor,
  ContextEntryKind,
  ContextEntryScope,
  CreateContextEntryInput,
  CreateNoteInput,
  CreateStickyNoteInput,
  CreateTodoItemInput,
  CreateTodoListInput,
  JiraIssue,
  Note,
  NoteSource,
  Project,
  PublicRuntimeSettings,
  StickyNote,
  TodoItem,
  TodoList,
  WorkSession,
  UpdateContextEntryInput,
  UpdateNoteInput,
  UpdateStickyNoteInput,
  UpdateTodoItemInput,
  UpdateTodoListInput,
} from "@agent-dock/shared";

export interface WorkspaceState {
  workspaceDir: string | null;
  projects: Project[];
}

const API_BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8792";

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function socketUrl(path: string): string {
  const url = new URL(apiUrl(path));
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(apiUrl(path));
  if (!res.ok) throw new Error(await errorText(res));
  return res.json() as Promise<T>;
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorText(res));
  return res.json() as Promise<T>;
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorText(res));
  return res.json() as Promise<T>;
}

export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorText(res));
  return res.json() as Promise<T>;
}

export async function getWorkspaceState(): Promise<WorkspaceState> {
  return apiGet<WorkspaceState>("/api/workspace");
}

export async function setWorkspaceDir(dir: string): Promise<WorkspaceState> {
  return apiPut<WorkspaceState>("/api/workspace", { workspaceDir: dir });
}

export async function rescanProjects(): Promise<WorkspaceState> {
  return apiPost<WorkspaceState>("/api/workspace/rescan", {});
}

export async function pickWorkspaceFolder(): Promise<string | null> {
  const result = await apiPost<{ path: string | null }>("/api/workspace/pick-folder", {});
  return result.path;
}

export async function getRuntimeSettings(): Promise<PublicRuntimeSettings> {
  return (await apiGet<{ settings: PublicRuntimeSettings }>("/api/settings/runtime")).settings;
}

export async function updateRuntimeSettings(
  patch: PublicRuntimeSettings,
): Promise<PublicRuntimeSettings> {
  return (await apiPut<{ settings: PublicRuntimeSettings }>("/api/settings/runtime", patch)).settings;
}

export async function listProjects(includeArchived = false): Promise<Project[]> {
  const r = await apiGet<{ projects: Project[] }>(
    `/api/projects${includeArchived ? "?includeArchived=true" : ""}`,
  );
  return r.projects;
}

// ----- terminal -----

export interface TerminalSessionSummary {
  id: string;
  title: string;
  projectId: string | null;
  cwd: string;
  shell: string;
  status: "running" | "exited";
  createdAt: string;
  updatedAt: string;
  exitCode: number | null;
  workTaskId: string | null;
  workSessionId: string | null;
}

export async function listTerminals(): Promise<TerminalSessionSummary[]> {
  return (await apiGet<{ terminals: TerminalSessionSummary[] }>("/api/terminals")).terminals;
}

export async function createTerminal(input: {
  projectId?: string | null;
  cwd?: string | null;
  title?: string | null;
  cols?: number;
  rows?: number;
}): Promise<TerminalSessionSummary> {
  return (await apiPost<{ terminal: TerminalSessionSummary }>("/api/terminals", input)).terminal;
}

export async function deleteTerminal(id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/terminals/${id}`), { method: "DELETE" });
  if (!res.ok) throw new Error(await errorText(res));
}

export async function startClaude(
  id: string,
  input: { workTaskId: string },
): Promise<{
  terminal: TerminalSessionSummary;
  workSession: WorkSession;
  mcpConfigured: boolean;
  mcpError: string | null;
  artifactPath: string | null;
}> {
  return apiPost(`/api/terminals/${id}/start-claude`, input);
}

export function terminalSocketUrl(id: string): string {
  return socketUrl(`/api/terminals/${id}/socket`);
}

// ----- Atlassian -----

export interface AtlassianStatus {
  connected: boolean;
  email: string | null;
  siteUrl: string | null;
  boardId: string | null;
}

export interface AtlassianCredsInput {
  siteUrl: string;
  email: string;
  apiToken: string;
  boardId?: string | null;
}

export async function getAtlassianStatus(): Promise<AtlassianStatus> {
  return apiGet<AtlassianStatus>("/api/atlassian/status");
}

export async function saveAtlassianCreds(creds: AtlassianCredsInput): Promise<AtlassianStatus> {
  return apiPut<AtlassianStatus>("/api/atlassian/creds", creds);
}

export async function clearAtlassianCreds(): Promise<AtlassianStatus> {
  const res = await fetch(apiUrl("/api/atlassian/creds"), { method: "DELETE" });
  if (!res.ok) throw new Error(await errorText(res));
  return res.json() as Promise<AtlassianStatus>;
}

export interface JiraSearchHit {
  key: string;
  summary: string;
  status: string;
  assignee: string | null;
  updated: string;
}

export interface JiraIssueDetail {
  key: string;
  summary: string;
  status: string;
  assignee: string | null;
  reporter: string | null;
  updated: string;
  descriptionMd: string;
  comments: Array<{ id: string; author: string | null; bodyMd: string; createdAt: string }>;
  saved: boolean;
  freshness: "fresh" | "stale";
  fetchedAt: string;
  refreshError: string | null;
}

export interface JiraSearchResponse {
  issues: JiraSearchHit[];
  nextPageToken: string | null;
  isLast: boolean;
}

export type JiraChipKind = "project" | "status" | "assignee" | "updated" | "type";
export interface JiraSearchChip {
  kind: JiraChipKind;
  value: string;
}

export async function searchJira(
  jql: string,
  opts: { nextPageToken?: string; maxResults?: number } = {},
): Promise<JiraSearchResponse> {
  const u = new URLSearchParams({ jql });
  if (opts.nextPageToken) u.set("nextPageToken", opts.nextPageToken);
  if (opts.maxResults !== undefined) u.set("maxResults", String(opts.maxResults));
  return apiGet<JiraSearchResponse>(`/api/atlassian/jira/search?${u}`);
}

export async function searchJiraChips(
  q: string,
  filters: JiraSearchChip[],
  opts: { nextPageToken?: string; maxResults?: number } = {},
): Promise<JiraSearchResponse> {
  const u = new URLSearchParams();
  if (q) u.set("q", q);
  if (filters.length > 0) u.set("filters", JSON.stringify(filters));
  if (opts.nextPageToken) u.set("nextPageToken", opts.nextPageToken);
  if (opts.maxResults !== undefined) u.set("maxResults", String(opts.maxResults));
  return apiGet<JiraSearchResponse>(`/api/atlassian/jira/search?${u}`);
}

export async function listMyJiraIssues(
  opts: { nextPageToken?: string; maxResults?: number } = {},
): Promise<JiraSearchResponse> {
  const u = new URLSearchParams();
  if (opts.nextPageToken) u.set("nextPageToken", opts.nextPageToken);
  if (opts.maxResults !== undefined) u.set("maxResults", String(opts.maxResults));
  const qs = u.toString();
  return apiGet<JiraSearchResponse>(`/api/atlassian/jira/my-issues${qs ? `?${qs}` : ""}`);
}

export interface JiraSprintSummary {
  id: number;
  name: string;
  startDate: string | null;
  endDate: string | null;
}

export interface JiraSprintIssue extends JiraSearchHit {
  priority: string | null;
  storyPoints: number | null;
  statusCategory: "todo" | "indeterminate" | "done" | null;
}

export interface JiraSprintResponse {
  sprint: JiraSprintSummary | null;
  issues: JiraSprintIssue[];
}

export async function getJiraSprint(): Promise<JiraSprintResponse> {
  return apiGet<JiraSprintResponse>("/api/atlassian/jira/sprint");
}

export async function getJiraIssue(key: string): Promise<JiraIssueDetail> {
  return apiGet<JiraIssueDetail>(`/api/atlassian/jira/issues/${encodeURIComponent(key)}`);
}

export async function listSavedJira(): Promise<string[]> {
  return (await apiGet<{ keys: string[] }>("/api/atlassian/jira/saved")).keys;
}

export interface SavedJiraSummary {
  key: string;
  summary: string;
  status: string;
  assignee: string | null;
  updated: string;
  fetchedAt: string;
  updatedAt: string;
}

export async function listSavedJiraDetails(): Promise<SavedJiraSummary[]> {
  return (await apiGet<{ issues: SavedJiraSummary[] }>("/api/atlassian/jira/saved-details")).issues;
}

export async function saveJiraIssue(key: string): Promise<void> {
  await apiPost<{ saved: boolean }>(`/api/atlassian/jira/issues/${encodeURIComponent(key)}/save`, {});
}

export async function unsaveJiraIssue(key: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/atlassian/jira/issues/${encodeURIComponent(key)}/save`), {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await errorText(res));
}

// ----- context -----

export async function listContextEntries(filter: {
  scopeType?: ContextEntryScope;
  scopeId?: string;
  author?: ContextEntryAuthor;
  kind?: ContextEntryKind;
  q?: string;
  limit?: number;
} = {}): Promise<ContextEntry[]> {
  const u = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== null && value !== "") u.set(key, String(value));
  }
  const qs = u.toString();
  return (await apiGet<{ entries: ContextEntry[] }>(`/api/context/entries${qs ? `?${qs}` : ""}`)).entries;
}

export async function createContextEntry(input: CreateContextEntryInput): Promise<ContextEntry> {
  return (await apiPost<{ entry: ContextEntry }>("/api/context/entries", input)).entry;
}

export async function updateContextEntry(
  id: string,
  patch: UpdateContextEntryInput,
): Promise<ContextEntry> {
  return (await apiPatch<{ entry: ContextEntry }>(`/api/context/entries/${id}`, patch)).entry;
}

export async function deleteContextEntry(id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/context/entries/${id}`), { method: "DELETE" });
  if (!res.ok) throw new Error(await errorText(res));
}

export async function writeCurrentContext(input: {
  projectId: string;
  jiraKey?: string | null;
}): Promise<{ markdownPath: string; jsonPath: string }> {
  const r = await apiPost<{ artifact: { markdownPath: string; jsonPath: string } }>(
    "/api/context/artifacts/current",
    input,
  );
  return { markdownPath: r.artifact.markdownPath, jsonPath: r.artifact.jsonPath };
}

export async function writeWorkTaskContext(input: {
  workTaskId: string;
  workSessionId?: string | null;
}): Promise<{ artifacts: Array<{ projectId: string; markdownPath: string; jsonPath: string }> }> {
  return (
    await apiPost<{ artifact: { artifacts: Array<{ projectId: string; markdownPath: string; jsonPath: string }> } }>(
      "/api/context/artifacts/work-task",
      input,
    )
  ).artifact;
}

// ----- notes / todos -----

export interface NoteWithRelations extends Note {
  tags: string[];
  jiraKeys: string[];
}

export interface TodoListWithItems extends TodoList {
  items: TodoItem[];
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function expectOk(res: Response): Promise<void> {
  if (res.ok) return;
  let body: { error?: string } | null = null;
  try {
    body = (await res.json()) as { error?: string };
  } catch {
    /* ignore */
  }
  throw new ApiError(body?.error ?? res.statusText, res.status);
}

export async function listNotes(
  filter: { source?: NoteSource; projectId?: string; q?: string; tag?: string } = {},
): Promise<NoteWithRelations[]> {
  const u = new URLSearchParams();
  if (filter.source) u.set("source", filter.source);
  if (filter.projectId) u.set("projectId", filter.projectId);
  if (filter.q) u.set("q", filter.q);
  if (filter.tag) u.set("tag", filter.tag);
  const qs = u.toString();
  return (await apiGet<{ notes: NoteWithRelations[] }>(`/api/notes${qs ? `?${qs}` : ""}`)).notes;
}

export async function getNote(id: string): Promise<NoteWithRelations> {
  return (await apiGet<{ note: NoteWithRelations }>(`/api/notes/${id}`)).note;
}

export async function createNote(input: CreateNoteInput): Promise<NoteWithRelations> {
  return (await apiPost<{ note: NoteWithRelations }>("/api/notes", input)).note;
}

export async function updateNote(id: string, patch: UpdateNoteInput): Promise<NoteWithRelations> {
  return (await apiPatch<{ note: NoteWithRelations }>(`/api/notes/${id}`, patch)).note;
}

export async function deleteNote(id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/notes/${id}`), { method: "DELETE" });
  await expectOk(res);
}

export async function addNoteJiraLink(id: string, key: string): Promise<NoteWithRelations> {
  return (await apiPost<{ note: NoteWithRelations }>(`/api/notes/${id}/jira-links/${encodeURIComponent(key)}`, {})).note;
}

export async function removeNoteJiraLink(id: string, key: string): Promise<NoteWithRelations> {
  const res = await fetch(apiUrl(`/api/notes/${id}/jira-links/${encodeURIComponent(key)}`), { method: "DELETE" });
  await expectOk(res);
  return ((await res.json()) as { note: NoteWithRelations }).note;
}

export async function addNoteTag(id: string, tag: string): Promise<NoteWithRelations> {
  return (await apiPost<{ note: NoteWithRelations }>(`/api/notes/${id}/tags`, { tag })).note;
}

export async function removeNoteTag(id: string, tag: string): Promise<NoteWithRelations> {
  const res = await fetch(apiUrl(`/api/notes/${id}/tags/${encodeURIComponent(tag)}`), { method: "DELETE" });
  await expectOk(res);
  return ((await res.json()) as { note: NoteWithRelations }).note;
}

export async function listStickies(): Promise<StickyNote[]> {
  return (await apiGet<{ stickies: StickyNote[] }>("/api/sticky-notes")).stickies;
}

export async function createSticky(input: CreateStickyNoteInput): Promise<StickyNote> {
  return (await apiPost<{ sticky: StickyNote }>("/api/sticky-notes", input)).sticky;
}

export async function updateSticky(id: string, patch: UpdateStickyNoteInput): Promise<StickyNote> {
  return (await apiPatch<{ sticky: StickyNote }>(`/api/sticky-notes/${id}`, patch)).sticky;
}

export async function deleteSticky(id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/sticky-notes/${id}`), { method: "DELETE" });
  await expectOk(res);
}

export async function listTodoLists(): Promise<TodoListWithItems[]> {
  return (await apiGet<{ lists: TodoListWithItems[] }>("/api/todo-lists")).lists;
}

export async function listTodoItemsForJira(jiraKey: string): Promise<TodoItem[]> {
  return (await apiGet<{ items: TodoItem[] }>(`/api/todo-lists/by-jira/${encodeURIComponent(jiraKey)}`)).items;
}

export async function createTodoList(input: CreateTodoListInput): Promise<TodoListWithItems> {
  return (await apiPost<{ list: TodoListWithItems }>("/api/todo-lists", input)).list;
}

export async function updateTodoList(id: string, patch: UpdateTodoListInput): Promise<TodoListWithItems> {
  return (await apiPatch<{ list: TodoListWithItems }>(`/api/todo-lists/${id}`, patch)).list;
}

export async function deleteTodoList(id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/todo-lists/${id}`), { method: "DELETE" });
  await expectOk(res);
}

export async function createTodoItem(listId: string, input: CreateTodoItemInput): Promise<TodoItem> {
  return (await apiPost<{ item: TodoItem }>(`/api/todo-lists/${listId}/items`, input)).item;
}

export async function updateTodoItem(
  listId: string,
  itemId: string,
  patch: UpdateTodoItemInput,
): Promise<TodoItem> {
  return (await apiPatch<{ item: TodoItem }>(`/api/todo-lists/${listId}/items/${itemId}`, patch)).item;
}

export async function deleteTodoItem(listId: string, itemId: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/todo-lists/${listId}/items/${itemId}`), { method: "DELETE" });
  await expectOk(res);
}

export async function addTodoJiraLink(listId: string, itemId: string, jiraKey: string): Promise<void> {
  await apiPost(`/api/todo-lists/${listId}/items/${itemId}/jira-links/${encodeURIComponent(jiraKey)}`, {});
}

export async function removeTodoJiraLink(listId: string, itemId: string, jiraKey: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/todo-lists/${listId}/items/${itemId}/jira-links/${encodeURIComponent(jiraKey)}`), {
    method: "DELETE",
  });
  await expectOk(res);
}

async function errorText(res: Response): Promise<string> {
  try {
    const json = await res.json();
    return json.error ?? res.statusText;
  } catch {
    return res.statusText;
  }
}

export type { JiraIssue };
