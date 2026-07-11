import type { ComponentType } from "react";
import { BriefcaseBusiness, CheckSquare, TerminalSquare } from "lucide-react";
import type { Route } from "@/lib/router";

type IconType = ComponentType<{ className?: string }>;

export interface NavItem {
  key: NavKey;
  label: string;
  icon: IconType;
  to: Route;
}

export type NavKey = "claude" | "jira" | "notes";

export const NAV_ITEMS: NavItem[] = [
  { key: "claude", label: "Claude Code", icon: TerminalSquare, to: { view: "claude-code" } },
  { key: "jira", label: "Jira", icon: CheckSquare, to: { view: "jira-search" } },
  { key: "notes", label: "Work", icon: BriefcaseBusiness, to: { view: "notes" } },
];

export function navKeyForRoute(view: Route["view"]): NavKey | null {
  switch (view) {
    case "claude-code":
      return "claude";
    case "jira-search":
    case "jira-detail":
      return "jira";
    case "notes":
    case "note-detail":
    case "work-task-detail":
      return "notes";
    default:
      return null;
  }
}
