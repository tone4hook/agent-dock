# Creating an AgentDock Claude Code plugin

AgentDock already manages the `agent-dock` MCP registration and installs a baseline personal skill. A custom plugin can add team- or project-specific instructions without embedding the MCP bearer token.

## Start from the example

```bash
cp -R examples/claude-code-plugin/agent-dock-extension ~/.claude/skills/
claude plugin validate --strict ~/.claude/skills/agent-dock-extension
```

Restart Claude Code or run `/reload-plugins`. The plugin auto-loads as `agent-dock-extension@skills-dir`.

The example deliberately has no `.mcp.json`: it consumes the app-managed `agent-dock` server, avoiding duplicate tool registrations and copied secrets.

## Ask Claude Code to customize it

Open the copied directory in an interactive Claude Code terminal and ask Claude to:

1. Read `docs/mcp-tools.md` in the AgentDock repository.
2. Update the plugin skill with project-specific triggers, investigation conventions, and handoff requirements.
3. Keep the environment-ID bootstrap and local-only Jira rule intact.
4. Avoid adding `-p`, background execution, hooks that invoke Claude, or direct SQLite access.
5. Run `claude plugin validate --strict` after every manifest change.

## Troubleshooting

```bash
claude mcp get agent-dock
claude plugin details agent-dock-extension@skills-dir
```

- If MCP is disconnected, start AgentDock and use Start Claude again from a tracked task.
- If the work IDs are absent, the shell is untracked; choose a task and use AgentDock's Start Claude action.
- If Jira is stale, open the saved Jira detail in AgentDock. The UI refreshes source fields from Atlassian and falls back to the local snapshot when offline.
- Never paste the MCP token into a plugin manifest or documentation.
