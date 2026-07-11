import { Router } from "express";
import { z } from "zod";
import type { TerminalManager } from "../terminalManager.js";

const createTerminalSchema = z.object({
  projectId: z.string().nullable().optional(),
  cwd: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  cols: z.number().int().min(20).max(400).optional(),
  rows: z.number().int().min(5).max(120).optional(),
});

const startClaudeSchema = z.object({
  workTaskId: z.string().min(1),
});

export function createTerminalsRouter(terminals: TerminalManager): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json({ terminals: terminals.list() });
  });

  router.post("/", (req, res, next) => {
    try {
      const input = createTerminalSchema.parse(req.body ?? {});
      res.status(201).json({ terminal: terminals.create(input) });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", (req, res) => {
    const terminal = terminals.get(req.params.id);
    if (!terminal) {
      res.status(404).json({ error: "Terminal not found" });
      return;
    }
    res.json({ terminal });
  });

  router.post("/:id/start-claude", async (req, res, next) => {
    try {
      res.json(await terminals.startClaude(req.params.id, startClaudeSchema.parse(req.body ?? {})));
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", (req, res) => {
    res.json({ ok: terminals.delete(req.params.id) });
  });

  return router;
}
