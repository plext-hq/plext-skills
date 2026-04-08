# Research: Implementing a UserPromptSubmit Hook in plext-skills

## Background

**Goal**: Port the `UserPromptSubmit` hook pattern from `vouch-v2` into `plext-skills` so that users who install the skill automatically get a hook that fires on every user message — no manual setup required.

---

## What vouch-v2 Does Today

vouch-v2 has a **hybrid hook + background agent** system for conversation summarization:

### Architecture
1. **Hook config** in `.claude/settings.local.json` registers a `UserPromptSubmit` command hook
2. **Shell script** at `.claude/hooks/summary-counter.sh` (bash wrapping inline Python) runs on every user message
3. **State file** at `data/summary-state.json` tracks per-session message counts and pending messages
4. **CLAUDE.md instructions** tell Claude what to do when the hook injects a `SUMMARIZER:` message

### Hook Flow
```
User sends message
  → Claude Code fires UserPromptSubmit event
  → summary-counter.sh receives JSON on stdin: { prompt, session_id }
  → Script increments per-session counter in data/summary-state.json
  → If counter >= threshold (3): outputs JSON with additionalContext
  → Claude sees "SUMMARIZER: ..." injected context
  → Claude spawns background haiku agent to write summary
  → Background agent resets counter to 0
```

### Key Design Decisions
- **Bash + Python hybrid**: Bash for shell integration, Python for JSON/state manipulation
- **Per-session partitioning**: State keyed by `session_id` so concurrent sessions don't collide
- **Non-blocking**: Always exits 0 (never blocks the user's prompt)
- **Relative paths**: `.claude/hooks/summary-counter.sh` — portable across machines

### Limitations of vouch-v2's Approach
- Hook config lives in `.claude/settings.local.json` — **not portable**. Each project must manually configure it.
- The shell script, state file paths, and CLAUDE.md instructions are all tightly coupled to the project structure.
- No automated installation — you have to copy files and configure settings manually.

---

## How plext-skills Distributes Today

plext-skills uses the **Vercel Skills standard**:

```bash
# Users install with:
npx skills add plext-hq/plext-skills
```

This copies `skills/plext/SKILL.md` into the user's project at `.claude/skills/plext/SKILL.md`. The skill is then automatically loaded by Claude Code when it matches the trigger conditions.

### Current Hook
plext-skills already has a `Stop` hook defined in SKILL.md frontmatter:

```yaml
hooks:
  Stop:
    - matcher: ""
      hooks:
        - type: agent
          async: true
          timeout: 120
          prompt: >
            You are a background knowledge-capture agent...
```

This fires after every assistant turn and spawns a background agent to capture knowledge.

---

## Options for Adding a UserPromptSubmit Hook

### Option A: Agent Hook in SKILL.md Frontmatter (Simplest)

Add a `UserPromptSubmit` agent hook directly in SKILL.md, similar to the existing `Stop` hook.

```yaml
hooks:
  UserPromptSubmit:
    - matcher: ""
      hooks:
        - type: agent
          async: true
          timeout: 30
          prompt: >
            You are a pre-task knowledge agent. Before the main agent starts work,
            search Plext for relevant prior knowledge about what the user just asked...
  Stop:
    - matcher: ""
      hooks:
        - type: agent
          async: true
          timeout: 120
          prompt: >
            You are a background knowledge-capture agent...
```

**Pros:**
- Zero additional files — everything lives in SKILL.md
- Automatically installed when user runs `npx skills add`
- No shell scripts, no state files, no external dependencies
- Works cross-platform (no bash/python requirement)

**Cons:**
- Agent hooks are slower and more expensive (spawns an LLM call per message)
- No local state tracking (can't count messages or batch operations)
- Can't do deterministic logic (threshold counting, deduplication)
- Less control over exactly what context gets injected

**Best for:** Simple "search before every task" behavior where you don't need counting or state.

---

### Option B: Command Hook with Bundled Script via `${CLAUDE_SKILL_DIR}` (Most Like vouch-v2)

Bundle a shell script with the skill and reference it using `${CLAUDE_SKILL_DIR}`.

**File structure:**
```
skills/
  plext/
    SKILL.md
    hooks/
      prompt-enricher.sh    # The hook script
```

**SKILL.md frontmatter:**
```yaml
hooks:
  UserPromptSubmit:
    - matcher: ""
      hooks:
        - type: command
          command: "${CLAUDE_SKILL_DIR}/hooks/prompt-enricher.sh"
          timeout: 10
```

**How the script works:**
- Receives `{ prompt, session_id, cwd, ... }` on stdin
- Manages state in a file relative to the project (e.g., `.plext/state.json`)
- Outputs JSON with `additionalContext` when conditions are met
- Always exits 0

**Pros:**
- Exact same pattern as vouch-v2 — proven, deterministic, fast
- Can track message counts, do threshold-based injection, manage state
- No LLM cost per message (it's just a shell script)
- Full control over what gets injected and when
- `${CLAUDE_SKILL_DIR}` resolves to the installed skill directory automatically

**Cons:**
- Requires bash + python3 on user's machine (standard on macOS/Linux, needs setup on Windows)
- Script must be executable (`chmod +x`) — the skills installer may or may not handle this
- State file location needs careful design (where in the user's project?)
- More files to maintain and test

**Best for:** Replicating the vouch-v2 counter/threshold pattern with deterministic behavior.

---

### Option C: Prompt Hook in SKILL.md (Middle Ground)

Use a `prompt` type hook — Claude Haiku makes a quick judgment call without spawning a full agent.

```yaml
hooks:
  UserPromptSubmit:
    - matcher: ""
      hooks:
        - type: prompt
          prompt: >
            Decide if the user's message is about a non-trivial task that would benefit
            from searching prior knowledge. If yes, return {"ok": true, "reason": "Search Plext for: <keywords>"}
            If no (trivial, greeting, clarification), return {"ok": true, "reason": ""}
```

**Pros:**
- No shell scripts needed
- Can make intelligent decisions about when to inject context
- Faster and cheaper than a full agent hook
- Cross-platform

**Cons:**
- Still costs an LLM call per message (though Haiku is cheap/fast)
- Limited — prompt hooks can only return `{ok, reason}`, not rich `additionalContext`
- Can't maintain state between calls
- Less deterministic than a command hook

**Best for:** Lightweight filtering/judgment before the main agent responds.

---

### Option D: Hybrid — Command Hook for State + Agent Hook for Intelligence

Combine a command hook (for fast, stateless counting/filtering) with the existing Stop agent hook (for knowledge capture).

```yaml
hooks:
  UserPromptSubmit:
    - matcher: ""
      hooks:
        - type: command
          command: "${CLAUDE_SKILL_DIR}/hooks/session-tracker.sh"
          timeout: 10
  Stop:
    - matcher: ""
      hooks:
        - type: agent
          async: true
          timeout: 120
          prompt: >
            You are a background knowledge-capture agent...
```

The command hook handles:
- Message counting per session
- Determining if this is a "real" task (filtering out greetings, system messages)
- Injecting `additionalContext` with search suggestions when appropriate

The agent hook handles:
- Post-turn knowledge capture (already exists)

**Pros:**
- Best of both worlds: deterministic state + intelligent capture
- Command hook is fast and free (no LLM cost)
- Agent hook only fires when needed (after turns, async)
- Clean separation of concerns

**Cons:**
- Most complex to implement and maintain
- Two different hook mechanisms to debug

**Best for:** Production-grade implementation that's both smart and efficient.

---

## Recommendation

**Option B (Command Hook with Bundled Script)** is the closest match to vouch-v2 and the most robust for what you're trying to achieve. Here's why:

1. **It's proven** — vouch-v2 already validates this pattern works
2. **It's free** — no LLM cost per user message (critical for a skill that runs on every prompt)
3. **It's deterministic** — counting, filtering, and state management don't need AI judgment
4. **It's distributable** — `${CLAUDE_SKILL_DIR}` makes bundled scripts work automatically after `npx skills add`
5. **It's fast** — shell script + python runs in milliseconds vs. seconds for an agent hook

If you want to keep it even simpler and avoid shell scripts entirely, **Option A (Agent Hook)** works but at the cost of running an LLM call on every single user message.

---

## Implementation Plan for Option B

### 1. Create the hook script

```
skills/plext/hooks/prompt-enricher.sh
```

Receives stdin JSON, checks if the message is a real task, and optionally injects Plext search suggestions as `additionalContext`.

### 2. Design state management

The script needs to decide: where does state live?

| Location | Pros | Cons |
|----------|------|------|
| `${CLAUDE_SKILL_DIR}/.state.json` | Co-located with skill | May not be writable; gets overwritten on skill update |
| `${cwd}/.plext/state.json` | Project-local, gitignoreable | Creates files in user's project |
| `/tmp/plext-state-<hash>.json` | No project pollution | Lost on reboot; not per-project |
| `~/.claude/.plext-state.json` | Global, persistent | Not per-project |

**Recommended**: `${cwd}/.plext/state.json` — project-local, add `.plext/` to the skill's suggested `.gitignore` entries.

### 3. Update SKILL.md frontmatter

Add the `UserPromptSubmit` hook alongside the existing `Stop` hook.

### 4. Handle permissions

The script path needs to be in the user's allowed permissions. The skills installer should handle this, but document it as a fallback:

```bash
# If the hook is blocked, user can allow it:
# Claude Code will prompt for permission on first run
```

### 5. Make script executable

Ensure `chmod +x` is set on the hook script before committing. The skills standard should preserve file permissions through git.

---

## Hook Input/Output Reference

### Input (stdin JSON)
```json
{
  "session_id": "abc-123",
  "prompt": "Fix the auth bug in the login flow",
  "cwd": "/Users/user/my-project",
  "transcript_path": "/path/to/transcript.jsonl",
  "permission_mode": "default",
  "hook_event_name": "UserPromptSubmit"
}
```

### Output (stdout JSON) — When Injecting Context
```json
{
  "hookSpecificOutput": {
    "hookEventName": "UserPromptSubmit",
    "additionalContext": "PLEXT: Before starting, search Plext for prior knowledge about: auth, login, bug. Recent sessions in this project have covered similar topics."
  }
}
```

### Output — When Not Injecting
Empty stdout (no output). Exit code 0.

### Exit Codes
- `0` = Allow the prompt (always use this — never block user messages)
- `2` = Block the prompt (don't use this for Plext — we never want to block)

---

## Available Hook Events (Full List)

For reference, all hook events that could be useful for Plext:

| Event | Use Case for Plext |
|-------|-------------------|
| **UserPromptSubmit** | Search Plext before task starts; count messages |
| **Stop** | Capture knowledge after task completes (already implemented) |
| **PreToolUse** | Could intercept tool calls to suggest checking Plext first |
| **PostToolUse** | Could capture tool results as knowledge |
| **SessionStart** | Load project context from Plext at session start |
| **SubagentStop** | Capture subagent findings |
| **PreCompact** | Save context to Plext before compaction loses it |

---

## Key Differences: settings.json Hooks vs SKILL.md Hooks

| Aspect | settings.json | SKILL.md |
|--------|--------------|----------|
| Installation | Manual config | Automatic via `npx skills add` |
| Scope | Project or global | Per-skill, loaded when skill triggers |
| Hook types | command, prompt, agent, http | command, prompt, agent (no http) |
| Script paths | Relative to project root | Use `${CLAUDE_SKILL_DIR}` |
| Persistence | Always loaded | Loaded when skill conditions match |
| User visibility | In `.claude/settings.json` | In `.claude/skills/*/SKILL.md` |

The critical insight: **SKILL.md hooks are the distribution mechanism**. They make hooks portable and installable, which is exactly what vouch-v2's approach lacks.
