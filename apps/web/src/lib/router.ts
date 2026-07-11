export type Route =
  | { view: "claude-code"; workTaskId?: string }
  | { view: "jira-search" }
  | { view: "jira-detail"; key: string }
  | { view: "notes" }
  | { view: "note-detail"; noteId: string }
  | { view: "work-task-detail"; workTaskId: string }
  | { view: "settings" };

export type Navigate = (route: Route) => void;
