import { Router } from "express";
import { z } from "zod";
import {
  createWorkTaskFileInputSchema,
  createWorkTaskInputSchema,
  finishWorkSessionInputSchema,
  updateWorkTaskInputSchema,
  workTaskStatusValues,
} from "@agent-dock/shared";
import type { WorkTasksService } from "../services/workTasks.js";
import type { ContextArtifactService } from "../services/contextArtifacts.js";

const listQuerySchema = z.object({
  status: z.enum(workTaskStatusValues).optional(),
  projectId: z.string().optional(),
  jiraKey: z.string().optional(),
  q: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

const projectLinkSchema = z.object({
  projectId: z.string().min(1),
  isPrimary: z.boolean().default(false),
});

export function createWorkTasksRouter(service: WorkTasksService): Router {
  const router = Router();

  router.get("/", (req, res, next) => {
    try {
      res.json(service.list(listQuerySchema.parse(req.query)));
    } catch (err) {
      next(err);
    }
  });

  router.post("/", (req, res, next) => {
    try {
      res.status(201).json({ task: service.create(createWorkTaskInputSchema.parse(req.body)) });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", (req, res, next) => {
    try {
      const task = service.get(req.params.id);
      if (!task) {
        res.status(404).json({ error: "Work task not found" });
        return;
      }
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", (req, res, next) => {
    try {
      res.json({ task: service.update(req.params.id, updateWorkTaskInputSchema.parse(req.body)) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", (req, res, next) => {
    try {
      service.delete(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/projects", (req, res, next) => {
    try {
      const input = projectLinkSchema.parse(req.body);
      res.json({ task: service.addProject(req.params.id, input.projectId, input.isPrimary) });
    } catch (err) {
      next(err);
    }
  });

  router.put("/:id/projects/:projectId/primary", (req, res, next) => {
    try {
      res.json({ task: service.setPrimaryProject(req.params.id, req.params.projectId) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id/projects/:projectId", (req, res, next) => {
    try {
      res.json({ task: service.removeProject(req.params.id, req.params.projectId) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/jira/:key", (req, res, next) => {
    try {
      res.json({ task: service.addJira(req.params.id, req.params.key) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id/jira/:key", (req, res, next) => {
    try {
      res.json({ task: service.removeJira(req.params.id, req.params.key) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/notes/:noteId", (req, res, next) => {
    try {
      res.json({ task: service.addNote(req.params.id, req.params.noteId) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id/notes/:noteId", (req, res, next) => {
    try {
      res.json({ task: service.removeNote(req.params.id, req.params.noteId) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/files", (req, res, next) => {
    try {
      res.json({ task: service.addFile(req.params.id, createWorkTaskFileInputSchema.parse(req.body)) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id/files/:fileId", (req, res, next) => {
    try {
      res.json({ task: service.removeFile(req.params.id, req.params.fileId) });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id/sessions", (req, res, next) => {
    try {
      res.json({ sessions: service.require(req.params.id).sessions });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createWorkSessionsRouter(service: WorkTasksService, contextArtifacts: ContextArtifactService): Router {
  const router = Router();

  router.get("/:id", (req, res, next) => {
    try {
      const session = service.getSession(req.params.id);
      if (!session) {
        res.status(404).json({ error: "Work session not found" });
        return;
      }
      res.json({ session });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/finish", (req, res, next) => {
    try {
      const session = service.finishSession(req.params.id, finishWorkSessionInputSchema.parse(req.body));
      contextArtifacts.writeWorkTask({ workTaskId: session.workTaskId, workSessionId: session.id });
      res.json({ session });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
