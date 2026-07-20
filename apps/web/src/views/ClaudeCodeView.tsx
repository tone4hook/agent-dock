import * as React from "react";
import { CheckCircle2, Play, RefreshCcw, RotateCcw, TerminalSquare, Trash2, X } from "lucide-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import type { Project } from "@agent-dock/shared";
import type { PublicRuntimeSettings } from "@agent-dock/shared";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createTerminal,
  deleteTerminal,
  listTerminals,
  startClaude,
  terminalSocketUrl,
  getRuntimeSettings,
  writeWorkTaskContext,
  type TerminalSessionSummary,
} from "@/lib/api";
import type { Navigate } from "@/lib/router";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { finishWorkSession, listWorkTasks, type WorkTaskSummary } from "@/lib/workTasksApi";

interface ClaudeCodeViewProps {
  projects: Project[];
  workspaceDir: string;
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  navigate: Navigate;
  initialWorkTaskId: string | null;
}

export function ClaudeCodeView({
  projects,
  workspaceDir,
  activeProjectId,
  onSelectProject,
  navigate,
  initialWorkTaskId,
}: ClaudeCodeViewProps) {
  const selectedProject = projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;
  const [terminals, setTerminals] = React.useState<TerminalSessionSummary[]>([]);
  const [activeTerminal, setActiveTerminal] = React.useState<TerminalSessionSummary | null>(null);
  const [workTasks, setWorkTasks] = React.useState<WorkTaskSummary[]>([]);
  const [workTaskId, setWorkTaskId] = React.useState(initialWorkTaskId ?? "");
  const [runtime, setRuntime] = React.useState<PublicRuntimeSettings | null>(null);
  const [handoff, setHandoff] = React.useState("");
  const [handoffOpen, setHandoffOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const loadTerminals = React.useCallback(async () => {
    setError(null);
    try {
      const list = await listTerminals();
      setTerminals(list);
      setActiveTerminal((current) => {
        if (current) {
          const match = list.find((terminal) => terminal.id === current.id);
          if (match) return match;
        }
        if (selectedProject) {
          return (
            list.find((t) => t.projectId === selectedProject.id && t.status === "running") ??
            list.find((t) => t.projectId === selectedProject.id) ??
            null
          );
        }
        return list[0] ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [selectedProject]);

  React.useEffect(() => {
    void loadTerminals();
  }, [loadTerminals]);

  React.useEffect(() => {
    void Promise.all([
      listWorkTasks({ limit: 200 }),
      getRuntimeSettings(),
    ]).then(([tasks, settings]) => {
      const available = tasks.tasks.filter((task) => task.status !== "archived");
      setWorkTasks(available);
      setRuntime(settings);
      if (initialWorkTaskId && available.some((task) => task.id === initialWorkTaskId)) {
        setWorkTaskId(initialWorkTaskId);
      } else if (!workTaskId && available[0]) {
        setWorkTaskId(available[0].id);
      }
    }).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [initialWorkTaskId]);

  const selectedWorkTask = workTasks.find((task) => task.id === workTaskId) ?? null;

  const lastSyncedTaskRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (workTaskId === lastSyncedTaskRef.current) return;
    lastSyncedTaskRef.current = workTaskId;
    const primaryId = selectedWorkTask?.primaryProject?.id;
    if (primaryId && primaryId !== activeProjectId) onSelectProject(primaryId);
  }, [workTaskId, selectedWorkTask, activeProjectId, onSelectProject]);

  async function ensureTerminal(projectId: string | null, forceNew = false) {
    if (!forceNew && activeTerminal && activeTerminal.status === "running" && activeTerminal.projectId === projectId) {
      return activeTerminal;
    }
    const created = await createTerminal({
      projectId,
      title: projects.find((project) => project.id === projectId)?.name ?? "Workspace shell",
    });
    setTerminals((cur) => [created, ...cur.filter((t) => t.id !== created.id)]);
    setActiveTerminal(created);
    return created;
  }

  async function handleNewTerminal() {
    setBusy(true);
    setError(null);
    try {
      await ensureTerminal(selectedProject?.id ?? null, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleStartClaude() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (!selectedWorkTask?.primaryProject) throw new Error("Choose a work task with a primary project");
      const terminal = await ensureTerminal(selectedWorkTask.primaryProject.id);
      const result = await startClaude(terminal.id, { workTaskId: selectedWorkTask.id });
      setActiveTerminal(result.terminal);
      setNotice(
        result.artifactPath
          ? `Context ready: ${result.artifactPath}`
          : result.mcpConfigured
            ? "Claude Code is starting with AgentDock MCP."
            : "Claude Code is starting; MCP setup may need attention in /mcp.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleWriteContext() {
    if (!selectedWorkTask) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await writeWorkTaskContext({
        workTaskId: selectedWorkTask.id,
        workSessionId: activeTerminal?.workSessionId ?? null,
      });
      setNotice(`Context written to ${result.artifacts.length} linked project(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleFinishSession() {
    if (!activeTerminal?.workSessionId || !handoff.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await finishWorkSession(activeTerminal.workSessionId, { handoffMd: handoff.trim(), status: "completed" });
      setTerminals((current) => current.map((terminal) => terminal.id === activeTerminal.id ? { ...terminal, workSessionId: null, workTaskId: null } : terminal));
      setActiveTerminal((current) => current ? { ...current, workSessionId: null, workTaskId: null } : current);
      setHandoff("");
      setHandoffOpen(false);
      setNotice("Work session finished with a durable handoff.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTerminal() {
    if (!activeTerminal) return;
    setBusy(true);
    setError(null);
    try {
      await deleteTerminal(activeTerminal.id);
      setActiveTerminal(null);
      await loadTerminals();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function handleProjectChange(projectId: string) {
    onSelectProject(projectId);
    const existing = terminals.find((t) => t.projectId === projectId && t.status === "running");
    setActiveTerminal(existing ?? null);
  }

  return (
    <>
      <TopBar
        title="Claude Code"
        sub={selectedWorkTask ? `${selectedWorkTask.title} · ${selectedWorkTask.primaryProject?.name ?? "No project"}` : selectedProject ? `${selectedProject.name} - ${selectedProject.rootPath}` : `Workspace - ${workspaceDir}`}
        right={
          <>
            {projects.length > 0 ? (
              <Select value={selectedProject?.id ?? ""} onValueChange={handleProjectChange}>
                <SelectTrigger className="h-8 w-56 text-xs">
                  <SelectValue placeholder="Project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => void loadTerminals()} disabled={busy}>
              <RefreshCcw className="h-4 w-4" />
              Refresh
            </Button>
          </>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2">
          <Select value={workTaskId} onValueChange={setWorkTaskId}>
            <SelectTrigger className="h-8 w-72 text-xs [&>span]:min-w-0 [&>span]:truncate"><SelectValue placeholder="Select tracked work task" /></SelectTrigger>
            <SelectContent>
              {workTasks.map((task) => <SelectItem key={task.id} value={task.id}><span className="block max-w-[18rem] truncate">{task.title}</span></SelectItem>)}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || !selectedWorkTask}
            onClick={() => setWorkTaskId("")}
            aria-label="Clear selected task"
          >
            <X className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="outline" disabled={busy || !selectedWorkTask} onClick={() => void handleWriteContext()}>
            <RotateCcw className="h-4 w-4" />
            Refresh context
          </Button>
          <Button size="sm" disabled={busy || !selectedWorkTask} onClick={() => void handleStartClaude()}>
            <Play className="h-4 w-4" />
            Start Claude
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleNewTerminal()}>
            <TerminalSquare className="h-4 w-4" />
            New shell
          </Button>
          {activeTerminal ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleDeleteTerminal()}>
              <Trash2 className="h-4 w-4" />
              Close
            </Button>
          ) : null}
          {activeTerminal?.workSessionId ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setHandoffOpen((value) => !value)}>
              <CheckCircle2 className="h-4 w-4" /> Finish / handoff
            </Button>
          ) : null}
          <div className="min-w-0 flex-1 text-right text-xs text-muted-foreground">
            {activeTerminal ? `${activeTerminal.shell} in ${activeTerminal.cwd}` : "No terminal yet"}
          </div>
        </div>

        {error ? (
          <div className="border-b border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="border-b border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        ) : null}

        {handoffOpen && activeTerminal?.workSessionId ? (
          <div className="flex gap-2 border-b border-border bg-card p-3">
            <Textarea value={handoff} onChange={(event) => setHandoff(event.target.value)} placeholder="What was completed, what remains, and the next useful step" rows={3} />
            <Button className="self-end" disabled={!handoff.trim() || busy} onClick={() => void handleFinishSession()}>Finish</Button>
          </div>
        ) : null}

        {terminals.length > 0 ? (
          <div className="flex gap-1 overflow-x-auto border-b border-border bg-muted/30 px-2 py-1">
            {terminals.map((terminal) => (
              <button
                key={terminal.id}
                type="button"
                className={`rounded px-3 py-1 text-xs ${activeTerminal?.id === terminal.id ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:bg-background/60"}`}
                onClick={() => setActiveTerminal(terminal)}
              >
                {terminal.title}{terminal.status === "exited" ? " (exited)" : ""}
              </button>
            ))}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 bg-black">
          {activeTerminal ? (
            <XtermPane
              key={activeTerminal.id}
              terminalId={activeTerminal.id}
              fontSize={runtime?.terminalFontSize ?? 14}
              theme={runtime?.terminalTheme ?? "system"}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
              <Button disabled={busy} onClick={() => void handleNewTerminal()}>
                <TerminalSquare className="h-4 w-4" />
                Open shell
              </Button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function XtermPane({
  terminalId,
  fontSize,
  theme,
}: {
  terminalId: string;
  fontSize: number;
  theme: "system" | "dark" | "light";
}) {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const socketRef = React.useRef<WebSocket | null>(null);

  React.useEffect(() => {
    if (!hostRef.current) return;
    const useLight = theme === "light" || (theme === "system" && window.matchMedia("(prefers-color-scheme: light)").matches);
    const terminal = new Terminal({
      cursorBlink: true,
      convertEol: true,
      fontFamily: "Menlo, Monaco, Consolas, monospace",
      fontSize,
      theme: {
        background: useLight ? "#f8fafc" : "#0b0f14",
        foreground: useLight ? "#172033" : "#d7dde7",
        cursor: useLight ? "#172033" : "#f6f7f9",
      },
    });
    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.loadAddon(new WebLinksAddon());
    terminal.open(hostRef.current);

    const socket = new WebSocket(terminalSocketUrl(terminalId));
    socketRef.current = socket;

    terminal.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      const mod = e.metaKey || (e.ctrlKey && e.shiftKey); // Cmd on mac, Ctrl+Shift elsewhere
      if (mod && (e.key === "c" || e.key === "C")) {
        const sel = terminal.getSelection();
        if (sel) {
          void navigator.clipboard.writeText(sel);
          return false;
        }
        return true; // nothing selected → let Ctrl+C fall through as SIGINT
      }
      if (mod && (e.key === "v" || e.key === "V")) {
        void navigator.clipboard.readText().then((text) => {
          if (text && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "input", data: text }));
          }
        });
        return false;
      }
      return true;
    });

    let disposed = false;
    let resizeFrame: number | null = null;
    const fitAndResize = () => {
      if (disposed) return;
      try {
        fitAddon.fit();
        const dims = fitAddon.proposeDimensions();
        if (dims && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: "resize", cols: dims.cols, rows: dims.rows }));
        }
      } catch {
        /* xterm can report incomplete viewport metrics during initial layout. */
      }
    };
    const scheduleFit = () => {
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = null;
        fitAndResize();
      });
    };

    scheduleFit();
    window.setTimeout(fitAndResize, 50);
    socket.addEventListener("open", fitAndResize);
    socket.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as { type: string; data?: string };
        if (msg.type === "output" && typeof msg.data === "string") terminal.write(msg.data);
      } catch {
        /* ignore malformed terminal frame */
      }
    });
    const input = terminal.onData((data) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "input", data }));
    });
    const resizeObserver = new ResizeObserver(() => {
      scheduleFit();
    });
    resizeObserver.observe(hostRef.current);

    return () => {
      disposed = true;
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      input.dispose();
      resizeObserver.disconnect();
      socket.close();
      terminal.dispose();
    };
  }, [fontSize, terminalId, theme]);

  return <div ref={hostRef} className="h-full w-full p-2" />;
}
