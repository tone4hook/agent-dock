import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export function ensureGitInfoExclude(projectRoot: string, pattern: string): void {
  const excludePath = resolveGitExclude(projectRoot);
  if (!excludePath) return;
  mkdirSync(dirname(excludePath), { recursive: true });
  const current = existsSync(excludePath) ? readFileSync(excludePath, "utf8") : "";
  if (current.split(/\r?\n/).some((line) => line.trim() === pattern)) return;
  appendFileSync(excludePath, `${current.endsWith("\n") || current.length === 0 ? "" : "\n"}${pattern}\n`, "utf8");
}

function resolveGitExclude(projectRoot: string): string | null {
  const dotGit = join(projectRoot, ".git");
  if (!existsSync(dotGit)) return null;
  let gitDir = dotGit;
  if (!statSync(dotGit).isDirectory()) {
    const marker = readFileSync(dotGit, "utf8").trim();
    if (!marker.startsWith("gitdir:")) return null;
    const value = marker.slice("gitdir:".length).trim();
    gitDir = isAbsolute(value) ? value : resolve(projectRoot, value);
  }
  const commonDirMarker = join(gitDir, "commondir");
  if (existsSync(commonDirMarker)) {
    const value = readFileSync(commonDirMarker, "utf8").trim();
    gitDir = isAbsolute(value) ? value : resolve(gitDir, value);
  }
  return join(gitDir, "info", "exclude");
}
