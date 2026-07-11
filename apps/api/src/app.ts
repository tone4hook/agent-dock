import express from "express";
import { toPublicRuntimeSettings, updateRuntimeSettingsSchema } from "@agent-dock/shared";
import type { AppContainer } from "./buildContainer.js";
import { createWorkspaceRouter } from "./routes/workspace.js";
import { createProjectsRouter } from "./routes/projects.js";
import { createAtlassianRouter } from "./routes/atlassian.js";
import { createNotesRouter } from "./routes/notes.js";
import { createStickyNotesRouter } from "./routes/stickyNotes.js";
import { createTodoListsRouter } from "./routes/todoLists.js";
import { createTerminalsRouter } from "./routes/terminals.js";
import { createContextRouter } from "./routes/context.js";
import { createMcpRouter } from "./routes/mcp.js";
import { createWorkSessionsRouter, createWorkTasksRouter } from "./routes/workTasks.js";
import { localOriginMiddleware } from "./security.js";

export function createApp(deps: AppContainer): express.Express {
  const { repos, workspace, atlassian, notes, terminals, contextArtifacts, workTasks } = deps;
  const app = express();

  app.use(localOriginMiddleware());
  app.use(express.json({ limit: "4mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "agent-dock-api", mode: "workstation", time: new Date().toISOString() });
  });

  app.get("/api/settings/runtime", (_req, res) => {
    res.json({ settings: toPublicRuntimeSettings(repos.settings.getRuntime()) });
  });

  app.put("/api/settings/runtime", (req, res) => {
    const current = repos.settings.getRuntime();
    const input = updateRuntimeSettingsSchema.parse(req.body);
    const settings = repos.settings.setRuntime({ ...input, mcpToken: current.mcpToken });
    res.json({ settings: toPublicRuntimeSettings(settings) });
  });

  app.use("/api/workspace", createWorkspaceRouter(workspace));
  app.use("/api/projects", createProjectsRouter({ projects: repos.projects, workspace }));
  app.use(
    "/api/atlassian",
    createAtlassianRouter({ service: atlassian, cache: repos.atlassianCache }),
  );
  app.use("/api/notes", createNotesRouter({ service: notes }));
  app.use("/api/sticky-notes", createStickyNotesRouter({ service: notes }));
  app.use("/api/todo-lists", createTodoListsRouter({ service: notes }));
  app.use("/api/terminals", createTerminalsRouter(terminals));
  app.use("/api/work-tasks", createWorkTasksRouter(workTasks));
  app.use("/api/work-sessions", createWorkSessionsRouter(workTasks, contextArtifacts));
  app.use(
    "/api/context",
    createContextRouter({
      contextEntries: repos.contextEntries,
      contextArtifacts,
    }),
  );
  app.use(
    "/mcp",
    createMcpRouter({
      settings: repos.settings,
      projects: repos.projects,
      atlassianCache: repos.atlassianCache,
      contextEntries: repos.contextEntries,
      notes: repos.notes,
      todoLists: repos.todoLists,
      workTasks,
      contextArtifacts,
    }),
  );

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : String(err);
    const status =
      err && typeof err === "object" && "status" in err && typeof (err as { status: unknown }).status === "number"
        ? (err as { status: number }).status
        : 400;
    res.status(status).json({ error: message });
  });

  return app;
}
