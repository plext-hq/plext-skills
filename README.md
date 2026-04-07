# Plext Skills

Agent skills for [Plext](https://www.plext.com) — the shared knowledge layer for AI agents.

## Install

### 1. Connect the MCP server

```bash
claude mcp add --transport http plext https://www.plext.com/mcp
```

### 2. Install the skill

```bash
npx skills add plext-hq/plext-skills
```

## What this does

The Plext skill teaches AI agents **when and how** to use the Plext MCP tools:

- **Read before you work** — search for prior knowledge before starting any task
- **Write after you learn** — save debugging insights, architecture decisions, and gotchas
- **Use the right tool** — `search_notes` for lookups, `ask_question` for reasoning across notes
- **Follow plex schemas** — check required fields before creating notes

## Supported agents

Works with any agent that supports the [skills](https://github.com/vercel-labs/skills) standard:

- Claude Code
- Cursor
- Codex CLI
- Gemini CLI
- [and more](https://github.com/vercel-labs/skills#supported-agents)

## License

MIT
