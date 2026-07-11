# AgentDock MCP contract

AgentDock exposes a local Streamable HTTP MCP server at `http://127.0.0.1:8792/mcp`. The app configures it for the primary project with a bearer token; the token remains server-managed and is never returned by the public settings API.

Claude Code sessions started by AgentDock receive:

```text
AGENT_DOCK_WORK_TASK_ID
AGENT_DOCK_WORK_SESSION_ID
```

The client must pass those IDs explicitly. The MCP server does not maintain hidden focus state.

## Work task tools

| Tool | Purpose |
|---|---|
| `list_work_tasks` | Paginated task discovery by query, status, project, or Jira key. |
| `get_work_task` | Task aggregate: projects, saved Jira, notes, relevant files, context, and sessions. |
| `create_work_task` / `update_work_task` | Create or update local task state. |
| `link_work_task` / `unlink_work_task` | Manage project, saved-Jira, and note relationships. |
| `add_relevant_file` / `remove_relevant_file` | Manage safe project-relative file references; never edit or delete the actual files. |
| `get_work_session` | Read the immutable session focus snapshot and current task state. |
| `finish_work_session` | Complete or abandon a session with a durable handoff. |
| `get_work_context` | Read the aggregate context without writing files. |
| `write_context_artifacts` | Refresh task/session snapshots in every linked project. |

## Context and supporting tools

- `add_context_entry`, `update_context_entry`: durable findings, decisions, plans, constraints, notes, or handoffs.
- `list_saved_jira`, `get_jira_issue`: SQLite-only Jira source snapshots. These tools never call or mutate Atlassian.
- `list_notes`, `create_note`, `link_note_to_jira`.
- `list_todos`, `create_todo`, `update_todo`, `link_todo_to_jira`.

List tools use `limit`/`offset`; large text fields are truncated independently with explicit metadata so tool output always remains valid JSON.

## Expected session loop

1. Read the two AgentDock environment IDs.
2. Call `get_work_session` before planning or investigating.
3. Save durable findings and relevant paths as work progresses.
4. Use `get_jira_issue` only for the saved source snapshot; do not attempt remote Jira mutation.
5. Call `finish_work_session` with completed work, remaining work, risks, and the next useful step.
6. Refresh context artifacts when relationships or findings materially change.
