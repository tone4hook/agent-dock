import React from "react";
import { Shell } from "@/components/Shell";
import { Onboarding } from "@/views/Onboarding";
import { getWorkspaceState, type WorkspaceState } from "@/lib/api";
import { useActiveProject } from "@/lib/useActiveProject";
import type { Navigate, Route } from "@/lib/router";

const Settings = React.lazy(() => import("@/views/Settings").then((module) => ({ default: module.Settings })));
const JiraTabs = React.lazy(() => import("@/views/JiraTabs").then((module) => ({ default: module.JiraTabs })));
const JiraDetailView = React.lazy(() => import("@/views/JiraDetail").then((module) => ({ default: module.JiraDetailView })));
const NotesPage = React.lazy(() => import("@/views/NotesPage").then((module) => ({ default: module.NotesPage })));
const NoteDetail = React.lazy(() => import("@/views/NoteDetail").then((module) => ({ default: module.NoteDetail })));
const ClaudeCodeView = React.lazy(() => import("@/views/ClaudeCodeView").then((module) => ({ default: module.ClaudeCodeView })));
const WorkTaskDetailView = React.lazy(() => import("@/views/WorkTaskDetail").then((module) => ({ default: module.WorkTaskDetailView })));

type Status = "loading" | "needs_workspace" | "ready" | "error";

export function App() {
  const [status, setStatus] = React.useState<Status>("loading");
  const [state, setState] = React.useState<WorkspaceState | null>(null);
  const [route, setRoute] = React.useState<Route>({ view: "claude-code" });
  const [, setHistory] = React.useState<Route[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const { activeId, setActiveId } = useActiveProject(state?.projects ?? []);

  React.useEffect(() => {
    void load();
  }, []);

  async function load() {
    setStatus("loading");
    try {
      const next = await getWorkspaceState();
      setState(next);
      setStatus(next.workspaceDir ? "ready" : "needs_workspace");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("error");
    }
  }

  const navigate: Navigate = React.useCallback((next) => {
    setRoute((cur) => {
      if (sameRoute(cur, next)) return cur;
      setHistory((h) => [...h, cur].slice(-20));
      return next;
    });
  }, []);

  const goBack = React.useCallback(
    (fallback: Route) => {
      setHistory((h) => {
        if (h.length === 0) {
          setRoute(fallback);
          return h;
        }
        const prev = h[h.length - 1];
        setRoute(prev);
        return h.slice(0, -1);
      });
    },
    [],
  );

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading...
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-5">
        <div className="max-w-md rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <p className="font-semibold">Could not reach the AgentDock API.</p>
          <p className="mt-1 font-mono">{error}</p>
          <p className="mt-3">Is the backend running on port 8792?</p>
        </div>
      </div>
    );
  }

  if (status === "needs_workspace" || !state?.workspaceDir) {
    return (
      <Onboarding
        onComplete={(next) => {
          setState(next);
          setStatus("ready");
          setRoute({ view: "claude-code" });
        }}
      />
    );
  }

  function renderView() {
    if (!state) return null;
    switch (route.view) {
      case "settings":
        return (
          <Settings
            onBack={() => navigate({ view: "claude-code" })}
          />
        );
      case "jira-search":
        return <JiraTabs navigate={navigate} />;
      case "jira-detail":
        return (
          <JiraDetailView
            navigate={navigate}
            issueKey={route.key}
            activeProjectId={activeId}
          />
        );
      case "notes":
        return <NotesPage projects={state.projects} navigate={navigate} />;
      case "note-detail":
        return (
          <NoteDetail
            noteId={route.noteId}
            navigate={navigate}
            onBack={(fallback) => goBack(fallback)}
            activeProjectId={activeId}
          />
        );
      case "work-task-detail":
        return (
          <WorkTaskDetailView
            workTaskId={route.workTaskId}
            projects={state.projects}
            navigate={navigate}
          />
        );
      case "claude-code":
      default:
        return (
          <ClaudeCodeView
            projects={state.projects}
            workspaceDir={state.workspaceDir ?? ""}
            activeProjectId={activeId}
            onSelectProject={setActiveId}
            navigate={navigate}
            initialWorkTaskId={route.workTaskId ?? null}
          />
        );
    }
  }

  return (
    <Shell
      route={route}
      navigate={navigate}
      workspaceDir={state.workspaceDir}
      projects={state.projects}
      activeProjectId={activeId}
      onSelectProject={setActiveId}
    >
      <React.Suspense fallback={<div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Loading view…</div>}>
        {renderView()}
      </React.Suspense>
    </Shell>
  );
}

function sameRoute(a: Route, b: Route): boolean {
  if (a.view !== b.view) return false;
  if (a.view === "jira-detail" && b.view === "jira-detail") return a.key === b.key;
  if (a.view === "note-detail" && b.view === "note-detail") return a.noteId === b.noteId;
  if (a.view === "work-task-detail" && b.view === "work-task-detail") return a.workTaskId === b.workTaskId;
  if (a.view === "claude-code" && b.view === "claude-code") return a.workTaskId === b.workTaskId;
  return true;
}
