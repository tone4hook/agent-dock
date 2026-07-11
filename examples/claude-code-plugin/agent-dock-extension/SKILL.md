---
name: agent-dock-extension
description: Use when an interactive Claude Code session is launched by AgentDock with a tracked work task, saved Jira context, investigation findings, relevant files, or a required handoff.
allowed-tools: mcp__agent-dock__get_work_session, mcp__agent-dock__get_work_task, mcp__agent-dock__get_jira_issue, mcp__agent-dock__add_context_entry, mcp__agent-dock__update_context_entry, mcp__agent-dock__add_relevant_file, mcp__agent-dock__finish_work_session, mcp__agent-dock__write_context_artifacts, Bash, Read
---

# AgentDock extension

1. Read `AGENT_DOCK_WORK_TASK_ID` and `AGENT_DOCK_WORK_SESSION_ID` from the environment.
2. Call `get_work_session` before planning or investigating.
3. Treat saved Jira description/comments as read-only source snapshots. Store findings in AgentDock context, never upstream Jira.
4. Record the project-relative files that materially affect the task.
5. Before handing off, call `finish_work_session` with completed work, remaining work, risks, and the next concrete step.
6. Refresh context artifacts after material context changes.

Customize this skill with project-specific investigation and handoff conventions. Do not add hidden Claude invocations or non-interactive modes.
