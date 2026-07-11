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
import { apiGet, apiPatch, apiPost, apiPut, apiUrl } from "./api";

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

export async function listWorkTasks(filter: {
  status?: WorkTaskStatus;
  projectId?: string;
  jiraKey?: string;
  q?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ tasks: WorkTaskSummary[]; total: number; limit: number; offset: number }> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  return apiGet(`/api/work-tasks${query.size ? `?${query}` : ""}`);
}

export async function getWorkTask(id: string): Promise<WorkTaskDetail> {
  return (await apiGet<{ task: WorkTaskDetail }>(`/api/work-tasks/${id}`)).task;
}

export async function createWorkTask(input: CreateWorkTaskInput): Promise<WorkTaskDetail> {
  return (await apiPost<{ task: WorkTaskDetail }>("/api/work-tasks", input)).task;
}

export async function updateWorkTask(id: string, patch: UpdateWorkTaskInput): Promise<WorkTaskDetail> {
  return (await apiPatch<{ task: WorkTaskDetail }>(`/api/work-tasks/${id}`, patch)).task;
}

export async function deleteWorkTask(id: string): Promise<void> {
  const response = await fetch(apiUrl(`/api/work-tasks/${id}`), { method: "DELETE" });
  if (!response.ok) throw new Error(await response.text());
}

export async function addWorkTaskProject(id: string, projectId: string, isPrimary = false): Promise<WorkTaskDetail> {
  return (await apiPost<{ task: WorkTaskDetail }>(`/api/work-tasks/${id}/projects`, { projectId, isPrimary })).task;
}

export async function setWorkTaskPrimaryProject(id: string, projectId: string): Promise<WorkTaskDetail> {
  return (await apiPut<{ task: WorkTaskDetail }>(`/api/work-tasks/${id}/projects/${projectId}/primary`, {})).task;
}

export async function removeWorkTaskProject(id: string, projectId: string): Promise<WorkTaskDetail> {
  const response = await fetch(apiUrl(`/api/work-tasks/${id}/projects/${projectId}`), { method: "DELETE" });
  if (!response.ok) throw new Error(await response.text());
  return ((await response.json()) as { task: WorkTaskDetail }).task;
}

export async function addWorkTaskJira(id: string, jiraKey: string): Promise<WorkTaskDetail> {
  return (await apiPost<{ task: WorkTaskDetail }>(`/api/work-tasks/${id}/jira/${encodeURIComponent(jiraKey)}`, {})).task;
}

export async function removeWorkTaskJira(id: string, jiraKey: string): Promise<WorkTaskDetail> {
  const response = await fetch(apiUrl(`/api/work-tasks/${id}/jira/${encodeURIComponent(jiraKey)}`), { method: "DELETE" });
  if (!response.ok) throw new Error(await response.text());
  return ((await response.json()) as { task: WorkTaskDetail }).task;
}

export async function addWorkTaskNote(id: string, noteId: string): Promise<WorkTaskDetail> {
  return (await apiPost<{ task: WorkTaskDetail }>(`/api/work-tasks/${id}/notes/${noteId}`, {})).task;
}

export async function removeWorkTaskNote(id: string, noteId: string): Promise<WorkTaskDetail> {
  const response = await fetch(apiUrl(`/api/work-tasks/${id}/notes/${noteId}`), { method: "DELETE" });
  if (!response.ok) throw new Error(await response.text());
  return ((await response.json()) as { task: WorkTaskDetail }).task;
}

export async function addWorkTaskFile(id: string, input: CreateWorkTaskFileInput): Promise<WorkTaskDetail> {
  return (await apiPost<{ task: WorkTaskDetail }>(`/api/work-tasks/${id}/files`, input)).task;
}

export async function removeWorkTaskFile(id: string, fileId: string): Promise<WorkTaskDetail> {
  const response = await fetch(apiUrl(`/api/work-tasks/${id}/files/${fileId}`), { method: "DELETE" });
  if (!response.ok) throw new Error(await response.text());
  return ((await response.json()) as { task: WorkTaskDetail }).task;
}

export async function finishWorkSession(id: string, input: FinishWorkSessionInput): Promise<WorkSession> {
  return (await apiPost<{ session: WorkSession }>(`/api/work-sessions/${id}/finish`, input)).session;
}

export async function getWorkSession(id: string): Promise<WorkSession & { focus: WorkSessionFocus; task: WorkTaskDetail }> {
  return (await apiGet<{ session: WorkSession & { focus: WorkSessionFocus; task: WorkTaskDetail } }>(`/api/work-sessions/${id}`)).session;
}
