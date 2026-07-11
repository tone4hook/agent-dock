import type { RequestHandler } from "express";

const ALLOWED_BROWSER_ORIGINS = new Set([
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://[::1]:5173",
  "http://127.0.0.1:5174",
  "http://localhost:5174",
  "http://[::1]:5174",
]);

export function isAllowedLocalOrigin(origin: string | undefined): boolean {
  if (origin === undefined || origin === "") return true;
  try {
    return ALLOWED_BROWSER_ORIGINS.has(new URL(origin).origin);
  } catch {
    return false;
  }
}

export function localOriginMiddleware(): RequestHandler {
  return (req, res, next) => {
    const origin = req.header("origin");
    if (!isAllowedLocalOrigin(origin)) {
      res.status(403).json({ error: "Foreign browser origin is not allowed" });
      return;
    }
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  };
}
