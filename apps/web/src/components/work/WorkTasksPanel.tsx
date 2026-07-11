import * as React from "react";
import { ArrowRight, Plus, RefreshCcw } from "lucide-react";
import type { Project, WorkTaskStatus } from "@agent-dock/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Navigate } from "@/lib/router";
import { createWorkTask, listWorkTasks, type WorkTaskSummary } from "@/lib/workTasksApi";

export function WorkTasksPanel({ projects, navigate }: { projects: Project[]; navigate: Navigate }) {
  const [tasks, setTasks] = React.useState<WorkTaskSummary[]>([]);
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState<WorkTaskStatus | "active" | "all">("active");
  const [creating, setCreating] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [projectId, setProjectId] = React.useState(projects[0]?.id ?? "");
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      if (status === "active") {
        const results = await Promise.all(
          (["open", "in_progress", "blocked"] as WorkTaskStatus[]).map((value) =>
            listWorkTasks({ status: value, q: query || undefined, limit: 100 }),
          ),
        );
        setTasks(results.flatMap((result) => result.tasks).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      } else {
        setTasks((await listWorkTasks({ status: status === "all" ? undefined : status, q: query || undefined, limit: 200 })).tasks);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [query, status]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    if (!projectId && projects[0]) setProjectId(projects[0].id);
  }, [projectId, projects]);

  async function create() {
    if (!title.trim() || !projectId) return;
    setError(null);
    try {
      const task = await createWorkTask({ title: title.trim(), descriptionMd: "", primaryProjectId: projectId });
      setTitle("");
      setCreating(false);
      navigate({ view: "work-task-detail", workTaskId: task.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search tasks"
          className="max-w-sm"
        />
        <select
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          value={status}
          onChange={(event) => setStatus(event.target.value as WorkTaskStatus | "active" | "all")}
        >
          <option value="active">Active</option>
          <option value="all">All</option>
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="blocked">Blocked</option>
          <option value="done">Done</option>
          <option value="archived">Archived</option>
        </select>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCcw className="h-4 w-4" /> Refresh
        </Button>
        <Button size="sm" onClick={() => setCreating((value) => !value)}>
          <Plus className="h-4 w-4" /> New task
        </Button>
      </div>

      {creating ? (
        <Card>
          <CardContent className="grid gap-3 pt-4 md:grid-cols-[1fr_16rem_auto]">
            <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Task title" />
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
            <Button disabled={!title.trim() || !projectId} onClick={() => void create()}>Create</Button>
          </CardContent>
        </Card>
      ) : null}

      {error ? <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</div> : null}

      {tasks.length === 0 ? (
        <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          No work tasks match this filter.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {tasks.map((task) => (
            <Card key={task.id} className="cursor-pointer hover:border-primary/50" onClick={() => navigate({ view: "work-task-detail", workTaskId: task.id })}>
              <CardHeader className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-medium">{task.title}</h3>
                  <Badge>{task.status}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">{task.primaryProject?.name ?? "No primary project"}</p>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{task.jiraCount} Jira · {task.noteCount} notes · {task.fileCount} files</span>
                  <ArrowRight className="h-4 w-4" />
                </div>
                {task.activeSession ? <p className="mt-2 text-xs text-emerald-600">Session active</p> : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
