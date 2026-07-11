# AGENTS.md - Agent*Dock workstation guide

Read `CONTEXT.md` first for the current domain vocabulary. Agent*Dock is a task-driven Claude Code workstation: Claude runs interactively in a real terminal while the app supplies durable task/session, Jira, note, todo, file, finding, and handoff context.

## Hard Rules

- Do not add hidden Claude invocations, structured-output automation, background planning runs, or prompt-mode Claude calls.
- All Claude Code actions belong in the terminal flow.
- Do not restore the old conversational UI, run history UI, workflow pipelines, Kanban surface, games, or exploration flow.
- Preserve old database tables through migrations, but do not write new product logic against them.
- Add schema changes as new migrations in `packages/db/src/migrate.ts`; never edit an existing committed migration.

## Runtime Shape

```text
User selects a WorkTask
    |
    v
Claude Code view opens/attaches a PTY terminal
    |
    v
Start Claude
    |
    +--> WorkstationService ensures MCP token + personal skill
    +--> WorkstationService configures `claude mcp add-json ... --scope local`
    +--> WorkSession captures task focus without terminal transcript
    +--> ContextArtifactService writes task/session artifacts
    |
    v
TerminalManager writes the visible interactive `claude` command plus linked `--add-dir` paths into the PTY
    |
    v
Claude Code uses AgentDock MCP tools to read/update local context
```

## Primary Files

| Concern | File |
|---|---|
| API composition root | `apps/api/src/buildContainer.ts` |
| Express route wiring | `apps/api/src/app.ts` |
| PTY terminal manager | `apps/api/src/terminalManager.ts` |
| Terminal REST routes | `apps/api/src/routes/terminals.ts` |
| MCP endpoint | `apps/api/src/routes/mcp.ts` |
| Context entry/artifact routes | `apps/api/src/routes/context.ts` |
| Context artifact rendering | `apps/api/src/services/contextArtifacts.ts` |
| Claude skill/MCP setup | `apps/api/src/services/workstation.ts` |
| Runtime settings schemas | `packages/shared/src/index.ts` |
| Domain schemas | `packages/shared/src/domain.ts` |
| Migrations | `packages/db/src/migrate.ts` |
| Context repo | `packages/db/src/repos/contextEntries.ts` |
| Todo repo/link tables | `packages/db/src/repos/todoLists.ts` |
| Work task/session repos | `packages/db/src/repos/workTasks.ts` |
| Work task service/routes | `apps/api/src/services/workTasks.ts`, `apps/api/src/routes/workTasks.ts` |
| Claude Code terminal UI | `apps/web/src/views/ClaudeCodeView.tsx` |
| Jira context UI | `apps/web/src/views/JiraDetail.tsx` |
| Work UI | `apps/web/src/views/NotesPage.tsx`, `apps/web/src/views/WorkTaskDetail.tsx` |
| Runtime settings UI | `apps/web/src/views/Settings.tsx` |
| Frontend API client | `apps/web/src/lib/api.ts` |
| App navigation/routing | `apps/web/src/App.tsx`, `apps/web/src/lib/router.ts`, `apps/web/src/lib/routes.ts` |

## Database Model

The active durable task tables are `work_tasks`, `work_task_projects`, `work_task_jira_links`, `work_task_note_links`, `work_task_files`, and `work_sessions`.

The shared context table is `context_entries`:

- `scope_type`: `workspace | project | jira | note | todo | work_task | work_session`
- `scope_id`: the corresponding local entity id/key
- `author`: `user | claude | system`
- `kind`: `note | investigation | plan | decision | constraint | handoff | legacy`
- `title`, `body_md`, `metadata_json`

Todo links are modeled separately:

- `todo_jira_links`
- `todo_note_links`
- `todo_project_links`

Old sessions, pipeline, chat, run, task, artifact, and meta-context tables remain historical. Migration 008 copies old tasks into archived work tasks; live logic must not use the old tables.

## MCP Tools

The local MCP endpoint is mounted at `/mcp` and protected by the bearer token stored in runtime settings. Current tools include:

- work-task discovery, aggregate detail, relationships, and relevant files
- work-session loading and explicit handoff completion
- saved Jira list/detail (SQLite-only; MCP never contacts Atlassian)
- scoped context creation/update
- notes list/create/link to Jira
- todos list/create/update/link to Jira
- aggregate work-task/session context retrieval
- context artifact generation

Keep responses bounded. Claude Code should receive focused local context, not database dumps.

## Context Artifacts

Tracked sessions write:

```text
.agent-dock/context/current.md
.agent-dock/context/current.json
.agent-dock/context/work-tasks/<task-id>.md
.agent-dock/context/work-tasks/<task-id>.json
.agent-dock/context/sessions/<session-id>.md
.agent-dock/context/sessions/<session-id>.json
```

It also ensures `.agent-dock/` is present in `.git/info/exclude`. Do not use `.gitignore` for this.

## UI Principles

The app has four top-level surfaces:

- Claude Code
- Jira
- Work (Tasks / Notes / Todos)
- Settings

Build operational UI, not a landing page. WorkTask is the tracked driver. Jira source fields refresh from Atlassian, but findings, relationships, and handoffs stay local. Free shells are allowed; tracked Start Claude requires a task.

## Verification Checklist

Use these before handing off a workstation refactor:

Run a ripgrep check over `apps` and `packages` for the removed SDK name and removed REST surfaces, then run:

```bash
npm run typecheck
npm run build
```

It is fine for old migration SQL to mention historical table or enum names. Live imports, routes, and UI views should not.
