import type {
  AtlassianCacheRepo,
  ContextEntriesRepo,
  NotesRepo,
  ProjectsRepo,
  SettingsRepo,
  TodoListsRepo,
} from "@agent-dock/db";
import type { ContextArtifactService } from "../services/contextArtifacts.js";
import type { WorkTasksService } from "../services/workTasks.js";

export interface AgentDockMcpDeps {
  settings: SettingsRepo;
  projects: ProjectsRepo;
  atlassianCache: AtlassianCacheRepo;
  contextEntries: ContextEntriesRepo;
  notes: NotesRepo;
  todoLists: TodoListsRepo;
  workTasks: WorkTasksService;
  contextArtifacts: ContextArtifactService;
}
