import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { listSavedJiraDetails, type SavedJiraSummary } from "@/lib/api";
import type { Navigate } from "@/lib/router";

export function SavedTab({ navigate, refreshSignal }: { navigate: Navigate; refreshSignal: number }) {
  const [issues, setIssues] = React.useState<SavedJiraSummary[]>([]);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setError(null);
    void listSavedJiraDetails().then(setIssues).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [refreshSignal]);

  if (error) return <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>;
  if (!issues.length) return <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">No Jira issues are saved locally yet.</div>;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {issues.map((issue) => (
        <Card key={issue.key} className="cursor-pointer hover:border-primary/50" onClick={() => navigate({ view: "jira-detail", key: issue.key })}>
          <CardContent className="space-y-2 pt-4">
            <div className="flex items-center justify-between gap-2"><span className="font-mono text-sm font-semibold">{issue.key}</span><Badge>{issue.status}</Badge></div>
            <p className="text-sm">{issue.summary}</p>
            <p className="text-xs text-muted-foreground">Cached {new Date(issue.fetchedAt).toLocaleString()}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
