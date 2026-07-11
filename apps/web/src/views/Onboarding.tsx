import React from "react";
import { Folder } from "lucide-react";
import { BrandIcon } from "@/components/BrandIcon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { pickWorkspaceFolder, setWorkspaceDir, type WorkspaceState } from "@/lib/api";


interface OnboardingProps {
  onComplete: (state: WorkspaceState) => void;
}

export function Onboarding({ onComplete }: OnboardingProps) {
  const [dir, setDir] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function pickViaNeutralino() {
    setError(null);
    try {
      const picked = await pickWorkspaceFolder();
      if (picked) setDir(picked);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleWorkspaceContinue() {
    if (!dir.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const state = await setWorkspaceDir(dir.trim());
      onComplete(state);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-5 py-16">
        <div className="mb-8 flex items-center gap-3">
          <BrandIcon className="h-10 w-10 shrink-0 text-primary" />
          <div>
            <h1 className="text-2xl font-semibold">Welcome to Agent*Dock</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Pick a working directory to start.
            </p>
          </div>
        </div>

        <Card>
          <CardHeader>
            <h2 className="text-sm font-semibold">Workspace directory</h2>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Pick a parent directory containing your git repos. AgentDock auto-discovers
              first-level git repositories and opens Claude Code terminals inside them.
            </p>
            <div className="flex items-center gap-2">
              <Input
                value={dir}
                placeholder="/Users/you/Code"
                onChange={(e) => setDir(e.target.value)}
              />
              <Button variant="outline" onClick={pickViaNeutralino}>
                <Folder className="h-4 w-4" />
                Browse
              </Button>
            </div>
            {error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            ) : null}
            <div className="flex justify-end">
              <Button disabled={busy || !dir.trim()} onClick={handleWorkspaceContinue}>
                Continue
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
