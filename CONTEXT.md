# AgentDock Domain Glossary

AgentDock is a local workstation for interactive Claude Code. It hosts real PTY terminals and supplies durable work-task, Jira, note, todo, relevant-file, finding, and handoff context through SQLite, MCP, and project-local snapshots.

## WorkTask

The primary durable driver. A WorkTask has one primary Project, may link additional Projects, saved Jira issues, Notes, and relevant project-relative paths, and owns many WorkSessions. Status is `open`, `in_progress`, `blocked`, `done`, or `archived`.

## WorkSession

A durable, transcript-free record of one interactive Claude work period. It stores the driving task, primary project, immutable focus snapshot, terminal association, status, and handoff. Status is `active`, `completed`, `interrupted`, or `abandoned`.

## Project

A git repository discovered under the configured workspace or registered manually. The primary project is the terminal working directory; additional task projects are passed visibly to interactive Claude with `--add-dir`.

## TerminalSession

An in-memory PTY-backed shell rendered with xterm. Free shells are untracked. Start Claude requires a WorkTask, creates a WorkSession, and writes the visible interactive command into the shell.

## JiraIssue

A Jira source snapshot saved in local SQLite. Opening saved detail attempts to refresh description/comments from Atlassian and falls back to stale local data. AgentDock findings and relationships are strictly local and are never written to Jira.

## ContextEntry

Durable local context scoped to `workspace`, `project`, `jira`, `note`, `todo`, `work_task`, or `work_session`. Authors are `user`, `claude`, or `system`; kinds include note, investigation, plan, decision, constraint, handoff, and legacy.

## RelevantFile

A safe project-relative path linked to a WorkTask with a note and author. The referenced path may be planned or missing, but it may never escape the linked project root.

## ContextArtifact

Local snapshots written under `.agent-dock/context/` for a task and session, plus last-focused `current.*` files. MCP and the task/session IDs are authoritative. `.agent-dock/` is added to `.git/info/exclude`, not `.gitignore`.

## MCP Server

The bearer-protected local Streamable HTTP endpoint at `/mcp`. Tools require explicit work-task/session IDs, return bounded valid JSON, read Jira only from SQLite, and update local work context.

## Claude Skill / Plugin

AgentDock installs a baseline personal skill and configures project-local MCP. A secret-free example plugin can extend its workflow guidance without duplicating the MCP server or bearer token.

## RuntimeSettings

Workspace, shell, Claude executable/argument list, terminal font/theme, context-artifact behavior, and the server-owned MCP token. Public settings responses never expose or replace the token.
