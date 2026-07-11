import React from "react";
import { ArrowLeft, Plus, RotateCcw, Star, StarOff, Trash2 } from "lucide-react";
import type { ContextEntry, TodoItem } from "@agent-dock/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Markdown } from "@/components/Markdown";
import { TopBar } from "@/components/TopBar";
import {
  createContextEntry,
  deleteContextEntry,
  type JiraIssueDetail,
  getJiraIssue,
  listContextEntries,
  listNotes,
  listTodoItemsForJira,
  saveJiraIssue,
  unsaveJiraIssue,
  writeCurrentContext,
  type NoteWithRelations,
} from "@/lib/api";
import type { Navigate } from "@/lib/router";
import { addWorkTaskJira, createWorkTask, listWorkTasks, type WorkTaskSummary } from "@/lib/workTasksApi";

interface Props {
  navigate: Navigate;
  issueKey: string;
  activeProjectId?: string | null;
}

export function JiraDetailView({ navigate, issueKey, activeProjectId = null }: Props) {
  const [detail, setDetail] = React.useState<JiraIssueDetail | null>(null);
  const [contextEntries, setContextEntries] = React.useState<ContextEntry[]>([]);
  const [notes, setNotes] = React.useState<NoteWithRelations[]>([]);
  const [todos, setTodos] = React.useState<TodoItem[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [draftTitle, setDraftTitle] = React.useState("");
  const [draftBody, setDraftBody] = React.useState("");
  const [notice, setNotice] = React.useState<string | null>(null);
  const [workTasks, setWorkTasks] = React.useState<WorkTaskSummary[]>([]);
  const [workTaskId, setWorkTaskId] = React.useState("");

  React.useEffect(() => {
    void load();
  }, [issueKey]);

  async function load() {
    setError(null);
    try {
      const [nextDetail, entries, noteRows, todoRows, taskRows] = await Promise.all([
        getJiraIssue(issueKey),
        listContextEntries({ scopeType: "jira", scopeId: issueKey, limit: 100 }),
        listNotes(),
        listTodoItemsForJira(issueKey),
        listWorkTasks({ limit: 200 }),
      ]);
      setDetail(nextDetail);
      setContextEntries(entries);
      setNotes(noteRows.filter((note) => note.jiraKeys.includes(issueKey)));
      setTodos(todoRows);
      const activeTasks = taskRows.tasks.filter((task) => task.status !== "archived");
      setWorkTasks(activeTasks);
      if (!workTaskId && activeTasks[0]) setWorkTaskId(activeTasks[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function toggleSave() {
    if (!detail) return;
    setBusy(true);
    try {
      if (detail.saved) {
        await unsaveJiraIssue(detail.key);
      } else {
        await saveJiraIssue(detail.key);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function addContext() {
    if (!draftBody.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await createContextEntry({
        scopeType: "jira",
        scopeId: issueKey,
        author: "user",
        kind: "note",
        title: draftTitle.trim() || null,
        bodyMd: draftBody.trim(),
      });
      setDraftTitle("");
      setDraftBody("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function refreshContextArtifact() {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      if (!activeProjectId) throw new Error("Pick an active project before writing context artifacts");
      const result = await writeCurrentContext({ projectId: activeProjectId, jiraKey: issueKey });
      setNotice(`Context written: ${result.markdownPath}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar
        title={
          <span className="flex items-center gap-2">
            <span className="font-mono">{issueKey}</span>
            {detail?.status ? <Badge>{detail.status}</Badge> : null}
            {detail?.saved ? <Badge>{detail.freshness === "fresh" ? "fresh" : "stale cache"}</Badge> : null}
          </span>
        }
        sub="Jira issue"
        right={
          <>
            <Button variant="outline" size="sm" onClick={() => navigate({ view: "jira-search" })}>
              <ArrowLeft className="h-4 w-4" />
              Back
            </Button>
            {detail?.saved ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void load()}>
                <RotateCcw className="h-4 w-4" /> Refresh source
              </Button>
            ) : null}
            {detail?.saved ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void refreshContextArtifact()}>
                <RotateCcw className="h-4 w-4" />
                Write context
              </Button>
            ) : null}
            {detail ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={toggleSave}>
                {detail.saved ? (
                  <>
                    <StarOff className="h-4 w-4" />
                    Unsave
                  </>
                ) : (
                  <>
                    <Star className="h-4 w-4" />
                    Save locally
                  </>
                )}
              </Button>
            ) : null}
          </>
        }
      />
      <div className="flex-1 overflow-auto">
        <main className="mx-auto max-w-5xl space-y-4 px-5 py-5">
        {error ? (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        ) : null}
        {detail?.freshness === "stale" ? (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
            Showing the local snapshot from {new Date(detail.fetchedAt).toLocaleString()}. Atlassian refresh failed: {detail.refreshError}
          </div>
        ) : null}

        {detail ? (
          <>
            <Card>
              <CardHeader>
                <h2 className="text-sm font-semibold">{detail.summary}</h2>
                <p className="text-xs text-muted-foreground">
                  reporter {detail.reporter ?? "—"} · assignee {detail.assignee ?? "—"} · updated{" "}
                  {new Date(detail.updated).toLocaleString()}
                </p>
              </CardHeader>
              <CardContent>
                <div className="max-h-96 overflow-auto">
                  {detail.descriptionMd ? (
                    <Markdown content={detail.descriptionMd} />
                  ) : (
                    <p className="text-sm text-muted-foreground">(no description)</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {detail.saved ? (
              <Card>
                <CardHeader><h2 className="text-sm font-semibold">Work tasks</h2></CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-xs text-muted-foreground">Link this locally saved Jira snapshot to a tracked task. AgentDock context remains local.</p>
                  <div className="flex flex-wrap gap-2">
                    <select className="h-9 min-w-64 rounded-md border border-input bg-background px-3 text-sm" value={workTaskId} onChange={(event) => setWorkTaskId(event.target.value)}>
                      <option value="">Choose task…</option>
                      {workTasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
                    </select>
                    <Button variant="outline" disabled={busy || !workTaskId} onClick={() => void (async () => {
                      setBusy(true); setError(null);
                      try { await addWorkTaskJira(workTaskId, issueKey); setNotice("Jira issue linked to work task."); }
                      catch (err) { setError(err instanceof Error ? err.message : String(err)); }
                      finally { setBusy(false); }
                    })()}><Plus className="h-4 w-4" /> Link</Button>
                    <Button disabled={busy || !activeProjectId} onClick={() => void (async () => {
                      if (!activeProjectId) return;
                      setBusy(true); setError(null);
                      try {
                        const task = await createWorkTask({ title: `${issueKey}: ${detail.summary}`, descriptionMd: detail.descriptionMd, primaryProjectId: activeProjectId });
                        await addWorkTaskJira(task.id, issueKey);
                        navigate({ view: "work-task-detail", workTaskId: task.id });
                      } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
                      finally { setBusy(false); }
                    })()}><Plus className="h-4 w-4" /> Create task</Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <h2 className="text-sm font-semibold">Comments ({detail.comments.length})</h2>
              </CardHeader>
              <CardContent className="space-y-2">
                {detail.comments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No comments.</p>
                ) : (
                  detail.comments.map((c) => (
                    <div key={c.id} className="rounded-md border border-border bg-background p-3">
                      <p className="text-xs uppercase text-muted-foreground">
                        {c.author ?? "unknown"} · {new Date(c.createdAt).toLocaleString()}
                      </p>
                      <div className="mt-2">
                        <Markdown content={c.bodyMd} />
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-4">
                {detail.saved ? (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-sm font-semibold">Workstation context</h2>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Durable local context for this Jira issue. Claude Code can read and update this through AgentDock MCP.
                      </p>
                    </div>
                    <div className="grid gap-2">
                      <Input
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        placeholder="Optional title"
                      />
                      <Textarea
                        value={draftBody}
                        onChange={(e) => setDraftBody(e.target.value)}
                        placeholder="Add context, findings, constraints, or planning notes"
                        rows={4}
                      />
                      <div className="flex justify-end">
                        <Button disabled={busy || !draftBody.trim()} onClick={() => void addContext()}>
                          <Plus className="h-4 w-4" />
                          Add context
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {contextEntries.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No local context yet.</p>
                      ) : (
                        contextEntries.map((entry) => (
                          <div key={entry.id} className="rounded-md border border-border bg-background p-3">
                            <div className="mb-2 flex items-start justify-between gap-3">
                              <div>
                                <div className="text-sm font-medium">{entry.title ?? entry.kind}</div>
                                <div className="text-xs text-muted-foreground">
                                  {entry.author} · {entry.kind} · {new Date(entry.updatedAt).toLocaleString()}
                                </div>
                              </div>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={async () => {
                                  await deleteContextEntry(entry.id);
                                  await load();
                                }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                            <Markdown content={entry.bodyMd} />
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Save this issue locally to attach workstation context.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <h2 className="text-sm font-semibold">Linked notes ({notes.length})</h2>
              </CardHeader>
              <CardContent className="space-y-2">
                {notes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No notes linked to this Jira issue.</p>
                ) : (
                  notes.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      className="block w-full rounded-md border border-border bg-background p-3 text-left hover:bg-muted/40"
                      onClick={() => navigate({ view: "note-detail", noteId: note.id })}
                    >
                      <div className="text-sm font-medium">{note.title}</div>
                      <div className="mt-1 line-clamp-2 text-sm text-muted-foreground">{note.body}</div>
                    </button>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <h2 className="text-sm font-semibold">Related todos</h2>
              </CardHeader>
              <CardContent>
                {todos.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No linked todos yet. Add one from Notes / Todos or ask Claude Code to create one.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {todos.map((item) => (
                      <div key={item.id} className="rounded-md border border-border bg-background px-3 py-2 text-sm">
                        <span className={item.done ? "line-through text-muted-foreground" : undefined}>
                          {item.body}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
        </main>
      </div>
    </>
  );
}
