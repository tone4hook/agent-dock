import { Router } from "express";
import { z } from "zod";
import {
  contextEntryAuthorValues,
  contextEntryKindValues,
  contextEntryScopeValues,
  createContextEntryInputSchema,
  updateContextEntryInputSchema,
} from "@agent-dock/shared";
import type { ContextEntriesRepo } from "@agent-dock/db";
import type { ContextArtifactService } from "../services/contextArtifacts.js";

const listQuerySchema = z.object({
  scopeType: z.enum(contextEntryScopeValues).optional(),
  scopeId: z.string().optional(),
  author: z.enum(contextEntryAuthorValues).optional(),
  kind: z.enum(contextEntryKindValues).optional(),
  q: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

const artifactSchema = z.object({
  projectId: z.string().min(1),
  jiraKey: z.string().nullable().optional(),
});

const workTaskArtifactSchema = z.object({
  workTaskId: z.string().min(1),
  workSessionId: z.string().nullable().optional(),
});

export interface ContextRouterDeps {
  contextEntries: ContextEntriesRepo;
  contextArtifacts: ContextArtifactService;
}

export function createContextRouter(deps: ContextRouterDeps): Router {
  const router = Router();

  router.get("/entries", (req, res, next) => {
    try {
      res.json({ entries: deps.contextEntries.list(listQuerySchema.parse(req.query)) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/entries", (req, res, next) => {
    try {
      res.status(201).json({ entry: deps.contextEntries.create(createContextEntryInputSchema.parse(req.body)) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/entries/:id", (req, res, next) => {
    try {
      res.json({ entry: deps.contextEntries.update(req.params.id, updateContextEntryInputSchema.parse(req.body)) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/entries/:id", (req, res) => {
    deps.contextEntries.delete(req.params.id);
    res.json({ ok: true });
  });

  router.post("/artifacts/current", (req, res, next) => {
    try {
      res.json({ artifact: deps.contextArtifacts.writeCurrent(artifactSchema.parse(req.body)) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/artifacts/work-task", (req, res, next) => {
    try {
      res.json({ artifact: deps.contextArtifacts.writeWorkTask(workTaskArtifactSchema.parse(req.body)) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
