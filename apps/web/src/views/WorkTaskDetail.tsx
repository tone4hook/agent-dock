import * as React from "react";
import { ArrowLeft, ExternalLink, FilePlus2, Link2, Play, Save, Trash2 } from "lucide-react";
import type { Project, WorkTaskStatus } from "@agent-dock/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Markdown } from "@/components/Markdown";
import { TopBar } from "@/components/TopBar";
import { createContextEntry, listNotes, writeWorkTaskContext, type NoteWithRelations } from "@/lib/api";
import type { Navigate } from "@/lib/router";
import {
  addWorkTaskFile,
  addWorkTaskJira,
  addWorkTaskNote,
  addWorkTaskProject,
  deleteWorkTask,
  finishWorkSession,
  getWorkTask,
  removeWorkTaskFile,
  removeWorkTaskJira,
  removeWorkTaskNote,
  removeWorkTaskProject,
  setWorkTaskPrimaryProject,
  updateWorkTask,
  type WorkTaskDetail,
} from "@/lib/workTasksApi";

const STATUSES: WorkTaskStatus[] = ["open", "in_progress", "blocked", "done", "archived"];

export function WorkTaskDetailView({
  workTaskId,
  projects,
  navigate,
}: {
  workTaskId: string;
  projects: Project[];
  navigate: Navigate;
}) {
  const [task, setTask] = React.useState<WorkTaskDetail | null>(null);
  const [allNotes, setAllNotes] = React.useState<NoteWithRelations[]>([]);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [status, setStatus] = React.useState<WorkTaskStatus>("open");
  const [jiraKey, setJiraKey] = React.useState("");
  const [projectId, setProjectId] = React.useState("");
  const [noteId, setNoteId] = React.useState("");
  const [fileProjectId, setFileProjectId] = React.useState("");
  const [filePath, setFilePath] = React.useState("");
  const [fileNote, setFileNote] = React.useState("");
  const [findingTitle, setFindingTitle] = React.useState("");
  const [findingBody, setFindingBody] = React.useState("");
  const [handoffs, setHandoffs] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const [next, notes] = await Promise.all([getWorkTask(workTaskId), listNotes()]);
      setTask(next);
      setAllNotes(notes);
      setTitle(next.title);
      setDescription(next.descriptionMd);
      setStatus(next.status);
      const availableProject = projects.find((project) => !next.projects.some((link) => link.projectId === project.id));
      setProjectId(availableProject?.id ?? "");
      setFileProjectId(next.projects[0]?.projectId ?? "");
      const availableNote = notes.find((note) => !next.notes.some((link) => link.noteId === note.id));
      setNoteId(availableNote?.id ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [projects, workTaskId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<WorkTaskDetail | void>, message?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await action();
      if (next) setTask(next);
      if (message) setNotice(message);
      if (!next) await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (!task) {
    return <div className="p-8 text-sm text-muted-foreground">{error ?? "Loading task…"}</div>;
  }

  const availableProjects = projects.filter((project) => !task.projects.some((link) => link.projectId === project.id));
  const availableNotes = allNotes.filter((note) => !task.notes.some((link) => link.noteId === note.id));

  return (
    <>
      <TopBar
        title={<span className="flex items-center gap-2"><span>{task.title}</span><Badge>{task.status}</Badge></span>}
        sub={`Work task · ${task.id}`}
        right={
          <>
            <Button variant="outline" size="sm" onClick={() => navigate({ view: "notes" })}>
              <ArrowLeft className="h-4 w-4" /> Work
            </Button>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(async () => {
              const result = await writeWorkTaskContext({ workTaskId: task.id });
              setNotice(`Wrote ${result.artifacts.length} project context snapshot(s)`);
            })}>
              <Save className="h-4 w-4" /> Write context
            </Button>
            <Button size="sm" disabled={task.status === "archived"} onClick={() => navigate({ view: "claude-code", workTaskId: task.id })}>
              <Play className="h-4 w-4" /> Open in Claude
            </Button>
          </>
        }
      />
      <div className="flex-1 overflow-auto">
        <main className="mx-auto max-w-6xl space-y-4 p-5">
          {error ? <Notice tone="error">{error}</Notice> : null}
          {notice ? <Notice tone="success">{notice}</Notice> : null}

          <Card>
            <CardHeader><h2 className="text-sm font-semibold">Task details</h2></CardHeader>
            <CardContent className="space-y-3">
              <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Task title" />
              <Textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={6} placeholder="Task description and success criteria" />
              <div className="flex flex-wrap items-center gap-2">
                <select className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={status} onChange={(event) => setStatus(event.target.value as WorkTaskStatus)}>
                  {STATUSES.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
                <Button disabled={busy || !title.trim()} onClick={() => void run(() => updateWorkTask(task.id, { title: title.trim(), descriptionMd: description, status }), "Task saved")}>Save task</Button>
                <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
                  if (!confirm(`Delete task “${task.title}”?`)) return task;
                  await deleteWorkTask(task.id);
                  navigate({ view: "notes" });
                })}>
                  <Trash2 className="h-4 w-4" /> Delete
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><h2 className="text-sm font-semibold">Projects</h2></CardHeader>
              <CardContent className="space-y-3">
                {task.projects.map((link) => (
                  <div key={link.projectId} className="flex items-center gap-2 rounded-md border p-2">
                    <div className="min-w-0 flex-1"><div className="text-sm font-medium">{link.project.name}</div><div className="truncate text-xs text-muted-foreground">{link.project.rootPath}</div></div>
                    {link.isPrimary ? <Badge>primary</Badge> : (
                      <>
                        <Button size="sm" variant="outline" onClick={() => void run(() => setWorkTaskPrimaryProject(task.id, link.projectId))}>Make primary</Button>
                        <Button size="sm" variant="ghost" onClick={() => void run(() => removeWorkTaskProject(task.id, link.projectId))}><Trash2 className="h-4 w-4" /></Button>
                      </>
                    )}
                  </div>
                ))}
                {availableProjects.length ? (
                  <div className="flex gap-2">
                    <select className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                      <option value="">Add project…</option>
                      {availableProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                    </select>
                    <Button variant="outline" disabled={!projectId} onClick={() => void run(() => addWorkTaskProject(task.id, projectId))}>Add</Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><h2 className="text-sm font-semibold">Saved Jira issues</h2></CardHeader>
              <CardContent className="space-y-3">
                {task.jira.map((link) => (
                  <div key={link.jiraKey} className="flex items-center gap-2 rounded-md border p-2">
                    <button className="min-w-0 flex-1 text-left" onClick={() => navigate({ view: "jira-detail", key: link.jiraKey })}>
                      <div className="font-mono text-sm">{link.jiraKey}</div><div className="truncate text-xs text-muted-foreground">{link.summary}</div>
                    </button>
                    {link.status ? <Badge>{link.status}</Badge> : null}
                    <Button size="sm" variant="ghost" onClick={() => void run(() => removeWorkTaskJira(task.id, link.jiraKey))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <Input value={jiraKey} onChange={(event) => setJiraKey(event.target.value.toUpperCase())} placeholder="Saved Jira key" />
                  <Button variant="outline" disabled={!jiraKey.trim()} onClick={() => void run(async () => {
                    const next = await addWorkTaskJira(task.id, jiraKey.trim());
                    setJiraKey("");
                    return next;
                  })}><Link2 className="h-4 w-4" /> Link</Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><h2 className="text-sm font-semibold">Linked notes</h2></CardHeader>
              <CardContent className="space-y-3">
                {task.notes.map((link) => (
                  <div key={link.noteId} className="flex items-center gap-2 rounded-md border p-2">
                    <button className="min-w-0 flex-1 text-left" onClick={() => navigate({ view: "note-detail", noteId: link.noteId })}>
                      <div className="text-sm font-medium">{link.note.title}</div><div className="truncate text-xs text-muted-foreground">{link.note.body}</div>
                    </button>
                    <Button size="sm" variant="ghost" onClick={() => void run(() => removeWorkTaskNote(task.id, link.noteId))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
                {availableNotes.length ? (
                  <div className="flex gap-2">
                    <select className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm" value={noteId} onChange={(event) => setNoteId(event.target.value)}>
                      <option value="">Link note…</option>
                      {availableNotes.map((note) => <option key={note.id} value={note.id}>{note.title}</option>)}
                    </select>
                    <Button variant="outline" disabled={!noteId} onClick={() => void run(() => addWorkTaskNote(task.id, noteId))}>Link</Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><h2 className="text-sm font-semibold">Relevant files</h2></CardHeader>
              <CardContent className="space-y-3">
                {task.files.map((file) => (
                  <div key={file.id} className="flex items-start gap-2 rounded-md border p-2">
                    <div className="min-w-0 flex-1"><div className="break-all font-mono text-xs">{file.relativePath}</div><div className="text-xs text-muted-foreground">{file.note || file.pathKind}</div></div>
                    {!file.exists ? <Badge>missing</Badge> : null}
                    <Button size="sm" variant="ghost" onClick={() => void run(() => removeWorkTaskFile(task.id, file.id))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
                <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
                  <select className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={fileProjectId} onChange={(event) => setFileProjectId(event.target.value)}>
                    {task.projects.map((link) => <option key={link.projectId} value={link.projectId}>{link.project.name}</option>)}
                  </select>
                  <Input value={filePath} onChange={(event) => setFilePath(event.target.value)} placeholder="src/path/to/file.ts" />
                  <Input className="sm:col-span-2" value={fileNote} onChange={(event) => setFileNote(event.target.value)} placeholder="Why this path is relevant" />
                </div>
                <Button variant="outline" disabled={!fileProjectId || !filePath.trim()} onClick={() => void run(async () => {
                  const next = await addWorkTaskFile(task.id, { projectId: fileProjectId, relativePath: filePath.trim(), note: fileNote, author: "user" });
                  setFilePath(""); setFileNote(""); return next;
                })}><FilePlus2 className="h-4 w-4" /> Add path</Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><h2 className="text-sm font-semibold">Findings and context</h2></CardHeader>
            <CardContent className="space-y-3">
              {task.context.map((entry) => (
                <div key={entry.id} className="rounded-md border p-3">
                  <div className="mb-2 flex items-center gap-2"><span className="text-sm font-medium">{entry.title ?? entry.kind}</span><Badge>{entry.kind}</Badge><span className="text-xs text-muted-foreground">{entry.author}</span></div>
                  <Markdown content={entry.bodyMd} />
                </div>
              ))}
              <Input value={findingTitle} onChange={(event) => setFindingTitle(event.target.value)} placeholder="Finding title" />
              <Textarea value={findingBody} onChange={(event) => setFindingBody(event.target.value)} placeholder="Durable investigation, decision, or constraint" />
              <Button disabled={!findingBody.trim()} onClick={() => void run(async () => {
                await createContextEntry({ scopeType: "work_task", scopeId: task.id, author: "user", kind: "investigation", title: findingTitle.trim() || null, bodyMd: findingBody.trim() });
                setFindingTitle(""); setFindingBody("");
              })}>Add finding</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><h2 className="text-sm font-semibold">Sessions</h2></CardHeader>
            <CardContent className="space-y-3">
              {task.sessions.length === 0 ? <p className="text-sm text-muted-foreground">No tracked sessions yet.</p> : null}
              {task.sessions.map((session) => (
                <div key={session.id} className="rounded-md border p-3">
                  <div className="flex items-center gap-2"><Badge>{session.status}</Badge><span className="font-mono text-xs">{session.id}</span><span className="text-xs text-muted-foreground">{new Date(session.startedAt).toLocaleString()}</span></div>
                  {session.handoffMd ? <div className="mt-3"><Markdown content={session.handoffMd} /></div> : null}
                  {session.status === "active" || session.status === "interrupted" ? (
                    <div className="mt-3 space-y-2">
                      <Textarea value={handoffs[session.id] ?? ""} onChange={(event) => setHandoffs((current) => ({ ...current, [session.id]: event.target.value }))} placeholder={session.status === "interrupted" ? "Complete this interrupted session with a durable handoff" : "Handoff summary"} />
                      <Button disabled={!handoffs[session.id]?.trim()} onClick={() => void run(async () => {
                        await finishWorkSession(session.id, { handoffMd: handoffs[session.id].trim(), status: "completed" });
                      })}>Finish session</Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </CardContent>
          </Card>
        </main>
      </div>
    </>
  );
}

function Notice({ tone, children }: { tone: "error" | "success"; children: React.ReactNode }) {
  return <div className={tone === "error" ? "rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive" : "rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700"}>{children}</div>;
}
