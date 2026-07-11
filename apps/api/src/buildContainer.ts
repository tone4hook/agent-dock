import {
  AtlassianCacheRepo,
  ContextEntriesRepo,
  NotesRepo,
  ProjectsRepo,
  SettingsRepo,
  StickyNotesRepo,
  TodoListsRepo,
  WorkSessionsRepo,
  WorkTasksRepo,
  migrate,
  openDatabase,
} from "@agent-dock/db";
import { WorkspaceService } from "./services/workspace.js";
import { AtlassianService } from "./services/atlassian.js";
import { NotesService } from "./services/notes.js";
import { ContextArtifactService } from "./services/contextArtifacts.js";
import { WorkstationService } from "./services/workstation.js";
import { WorkTasksService } from "./services/workTasks.js";
import { TerminalManager } from "./terminalManager.js";

const API_BASE_URL = `http://127.0.0.1:${Number(process.env.AGENT_DOCK_API_PORT ?? 8792)}`;

export interface AppContainer {
  repos: {
    settings: SettingsRepo;
    projects: ProjectsRepo;
    atlassianCache: AtlassianCacheRepo;
    contextEntries: ContextEntriesRepo;
    notes: NotesRepo;
    stickies: StickyNotesRepo;
    todoLists: TodoListsRepo;
    workTasks: WorkTasksRepo;
    workSessions: WorkSessionsRepo;
  };
  workspace: WorkspaceService;
  atlassian: AtlassianService;
  notes: NotesService;
  contextArtifacts: ContextArtifactService;
  workstation: WorkstationService;
  workTasks: WorkTasksService;
  terminals: TerminalManager;
  close(): void;
}

export function buildContainer(): AppContainer {
  const db = openDatabase();
  migrate(db);

  const repos = {
    settings: new SettingsRepo(db),
    projects: new ProjectsRepo(db),
    atlassianCache: new AtlassianCacheRepo(db),
    contextEntries: new ContextEntriesRepo(db),
    notes: new NotesRepo(db),
    stickies: new StickyNotesRepo(db),
    todoLists: new TodoListsRepo(db),
    workTasks: new WorkTasksRepo(db),
    workSessions: new WorkSessionsRepo(db),
  };

  const workspace = new WorkspaceService({ settings: repos.settings, projects: repos.projects });
  const atlassian = new AtlassianService();
  const notes = new NotesService({
    notes: repos.notes,
    stickies: repos.stickies,
    todoLists: repos.todoLists,
  });
  const contextArtifacts = new ContextArtifactService({
    projects: repos.projects,
    atlassianCache: repos.atlassianCache,
    contextEntries: repos.contextEntries,
    notes: repos.notes,
    todoLists: repos.todoLists,
    workTasks: repos.workTasks,
    workSessions: repos.workSessions,
  });
  const workTasks = new WorkTasksService({
    workTasks: repos.workTasks,
    workSessions: repos.workSessions,
    projects: repos.projects,
    atlassianCache: repos.atlassianCache,
    notes: repos.notes,
    contextEntries: repos.contextEntries,
  });
  workTasks.interruptAllActive();
  const workstation = new WorkstationService({
    settings: repos.settings,
    projects: repos.projects,
    contextArtifacts,
    workTasks,
    apiBaseUrl: API_BASE_URL,
  });
  const terminals = new TerminalManager({
    settings: repos.settings,
    projects: repos.projects,
    workstation,
    workTasks,
  });

  return {
    repos,
    workspace,
    atlassian,
    notes,
    contextArtifacts,
    workstation,
    workTasks,
    terminals,
    close: () => db.close(),
  };
}
