import * as React from "react";
import { ArrowLeft, Folder, RefreshCcw, RotateCcw } from "lucide-react";
import type { PublicRuntimeSettings } from "@agent-dock/shared";
import { AtlassianCredsForm } from "@/components/AtlassianCredsForm";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  getRuntimeSettings,
  getWorkspaceState,
  rescanProjects,
  setWorkspaceDir,
  updateRuntimeSettings,
  type WorkspaceState,
} from "@/lib/api";

interface SettingsProps {
  onBack: () => void;
}

export function Settings({ onBack }: SettingsProps) {
  return (
    <>
      <TopBar
        title="Settings"
        sub="Workspace, Atlassian credentials, and runtime preferences."
        right={
          <Button variant="outline" size="sm" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
        }
      />
      <div className="flex-1 overflow-auto">
        <main className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-5">
          <WorkspaceSection />
          <Card>
            <CardHeader>
              <h2 className="text-sm font-semibold">Atlassian Cloud</h2>
            </CardHeader>
            <CardContent>
              <AtlassianCredsForm />
            </CardContent>
          </Card>
          <TerminalSection />
        </main>
      </div>
    </>
  );
}

function WorkspaceSection() {
  const [state, setState] = React.useState<WorkspaceState | null>(null);
  const [dir, setDir] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const reset = React.useCallback(async () => {
    setError(null);
    try {
      const s = await getWorkspaceState();
      setState(s);
      setDir(s.workspaceDir ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  React.useEffect(() => {
    void reset();
  }, [reset]);

  async function save() {
    if (!dir.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const next = await setWorkspaceDir(dir.trim());
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function rescan() {
    setBusy(true);
    setError(null);
    try {
      setState(await rescanProjects());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-sm font-semibold">Workspace</h2>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Parent directory containing your git repos. AgentDock auto-discovers first-level
          repositories and opens Claude Code terminals directly in those projects.
        </p>
        <div className="flex items-center gap-2">
          <Input
            value={dir}
            onChange={(e) => setDir(e.target.value)}
            placeholder="/Users/you/Code"
          />
          <Button variant="outline" disabled={busy} onClick={rescan}>
            <RefreshCcw className="h-4 w-4" />
            Rescan
          </Button>
        </div>
        {state?.projects && state.projects.length > 0 && (
          <p className="text-xs text-muted-foreground">
            <Folder className="mr-1 inline h-3 w-3" />
            {state.projects.length} {state.projects.length === 1 ? "project" : "projects"} discovered.
          </p>
        )}
        {error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}
        <SectionFooter onReset={reset} disabled={busy}>
          <Button disabled={busy || !dir.trim() || dir.trim() === state?.workspaceDir} onClick={save}>
            Save
          </Button>
        </SectionFooter>
      </CardContent>
    </Card>
  );
}

function TerminalSection() {
  const [settings, setSettings] = React.useState<PublicRuntimeSettings | null>(null);
  const [claudeExecutable, setClaudeExecutable] = React.useState("claude");
  const [claudeArgs, setClaudeArgs] = React.useState("");
  const [defaultShell, setDefaultShell] = React.useState("");
  const [fontSize, setFontSize] = React.useState(14);
  const [artifactsEnabled, setArtifactsEnabled] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const reset = React.useCallback(async () => {
    setError(null);
    try {
      const s = await getRuntimeSettings();
      setSettings(s);
      setClaudeExecutable(s.claudeExecutable);
      setClaudeArgs(s.claudeArgs.join("\n"));
      setDefaultShell(s.defaultShell ?? "");
      setFontSize(s.terminalFontSize);
      setArtifactsEnabled(s.contextArtifactsEnabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  React.useEffect(() => {
    void reset();
  }, [reset]);

  async function save() {
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      const next = await updateRuntimeSettings({
        ...settings,
        claudeExecutable: claudeExecutable.trim() || "claude",
        claudeArgs: claudeArgs.split(/\r?\n/).map((arg) => arg.trim()).filter(Boolean),
        defaultShell: defaultShell.trim() || null,
        terminalFontSize: fontSize,
        contextArtifactsEnabled: artifactsEnabled,
      });
      setSettings(next);
      setClaudeExecutable(next.claudeExecutable);
      setClaudeArgs(next.claudeArgs.join("\n"));
      setDefaultShell(next.defaultShell ?? "");
      setFontSize(next.terminalFontSize);
      setArtifactsEnabled(next.contextArtifactsEnabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-sm font-semibold">Claude Code terminal</h2>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Configure how AgentDock opens terminals and prepares local context for Claude Code.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-1 text-xs font-medium uppercase text-muted-foreground">
            Claude executable
            <Input value={claudeExecutable} onChange={(e) => setClaudeExecutable(e.target.value)} placeholder="claude" />
          </label>
          <label className="grid gap-1 text-xs font-medium uppercase text-muted-foreground">
            Default arguments (one per line)
            <textarea
              className="min-h-20 rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
              value={claudeArgs}
              onChange={(e) => setClaudeArgs(e.target.value)}
              placeholder="--model\nsonnet"
            />
          </label>
          <label className="grid gap-1 text-xs font-medium uppercase text-muted-foreground">
            Default shell
            <Input value={defaultShell} onChange={(e) => setDefaultShell(e.target.value)} placeholder="system default" />
          </label>
          <label className="grid gap-1 text-xs font-medium uppercase text-muted-foreground">
            Terminal font size
            <Input
              type="number"
              min={10}
              max={24}
              value={fontSize}
              onChange={(e) => setFontSize(Math.max(10, Math.min(24, Number(e.target.value) || 14)))}
            />
          </label>
          <label className="flex items-center gap-2 self-end text-sm">
            <input
              type="checkbox"
              checked={artifactsEnabled}
              onChange={(e) => setArtifactsEnabled(e.target.checked)}
            />
            Write .agent-dock/context artifacts before Claude starts
          </label>
        </div>
        {error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}
        <SectionFooter onReset={reset} disabled={busy}>
          <Button
            disabled={
              busy ||
              !settings ||
              (claudeExecutable === settings.claudeExecutable &&
                claudeArgs === settings.claudeArgs.join("\n") &&
                defaultShell === (settings.defaultShell ?? "") &&
                fontSize === settings.terminalFontSize &&
                artifactsEnabled === settings.contextArtifactsEnabled)
            }
            onClick={save}
          >
            Save
          </Button>
        </SectionFooter>
      </CardContent>
    </Card>
  );
}

function SectionFooter({
  onReset,
  disabled,
  children,
}: {
  onReset: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
      <Button variant="ghost" size="sm" disabled={disabled} onClick={onReset}>
        <RotateCcw className="h-4 w-4" />
        Reset
      </Button>
      {children}
    </div>
  );
}
