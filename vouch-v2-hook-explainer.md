# How the vouch-v2 Hook + Background Agent System Works

## The Problem

Claude Code doesn't have built-in memory between turns. If you want it to automatically do something on a schedule (like summarize every few messages), you can't just tell it once — it'll forget. We needed a **reliable, harness-level trigger** that fires regardless of what Claude is doing.

## The Solution: A Two-Part System

We built a hybrid system with two parts that work together:

1. **A shell script hook** that fires on every user message (deterministic, always runs)
2. **A background agent** that Claude spawns when the hook tells it to (intelligent, does the actual work)

Neither part works well alone. The hook can't reason or call APIs. The agent can't trigger itself reliably. Together they're solid.

---

## Part 1: The Hook (`.claude/hooks/summary-counter.sh`)

Claude Code supports **hooks** — shell commands that run automatically on specific events. We registered a `UserPromptSubmit` hook, which fires every time the user sends a message.

### Registration

In `.claude/settings.local.json`:

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": ".claude/hooks/summary-counter.sh",
            "timeout": 10
          }
        ]
      }
    ]
  }
}
```

### What the Hook Does

The hook is a bash script wrapping inline Python. On every user message it:

1. **Receives JSON on stdin** from Claude Code:
   ```json
   {
     "prompt": "Fix the auth bug",
     "session_id": "abc-123"
   }
   ```

2. **Filters out noise** — skips system messages (`<task-notification>`, `<system-reminder>`) that aren't real user prompts.

3. **Increments a per-session counter** in `data/summary-state.json`:
   ```json
   {
     "sessions": {
       "abc-123": {
         "messageCount": 2,
         "pendingMessages": [
           { "role": "user", "content": "Fix the auth bug", "timestamp": "..." },
           { "role": "user", "content": "Also check the tests", "timestamp": "..." }
         ]
       }
     },
     "summaryInterval": 3
   }
   ```

4. **When the counter hits the threshold (3)**, it outputs JSON to stdout:
   ```json
   {
     "hookSpecificOutput": {
       "hookEventName": "UserPromptSubmit",
       "additionalContext": "SUMMARIZER: Session abc-123 has 3 messages (threshold: 3). After responding, spawn a background haiku agent to summarize these exchanges and append to data/summary-log.json. Then reset this session's counter in data/summary-state.json. Pending user messages: Fix the auth bug; Also check the tests; ..."
     }
   }
   ```

5. **Always exits 0** — never blocks the user's message.

### The Key Insight

The `additionalContext` field is injected directly into Claude's context for that turn. Claude sees it as a `SUMMARIZER:` prefixed instruction alongside the user's actual message. This is how a dumb shell script talks to an intelligent agent.

---

## Part 2: The Background Agent

When Claude sees the `SUMMARIZER:` message in its context, it knows to act. The instructions in `CLAUDE.md` tell it exactly what to do:

```
When you see a SUMMARIZER: message, spawn a background Agent
(run_in_background: true, model: "haiku") with:
  - The last user message for that session
  - A brief summary of YOUR response to that message
```

### What the Background Agent Does

Claude spawns a lightweight Haiku agent that runs **in the background** — it doesn't block Claude's response to the user. The agent:

1. Creates a summary entry:
   ```json
   {
     "id": "summary-2026-04-07T14:30:00",
     "sessionId": "abc-123",
     "timestamp": "2026-04-07T14:30:00Z",
     "userMessage": "Fix the auth bug",
     "userMessageTimestamp": "2026-04-07T14:28:00Z",
     "assistantSummary": "Found and fixed a null check in the auth middleware that was skipping token validation for expired sessions."
   }
   ```

2. Appends it to `data/summary-log.json`

3. Resets the session counter in `data/summary-state.json` — sets `messageCount` back to 0 and clears `pendingMessages`

The user never sees any of this. The main conversation continues uninterrupted.

---

## The Full Flow

```
User sends message #1: "Fix the auth bug"
  → Hook fires → counter goes to 1 → no output
  → Claude responds normally

User sends message #2: "Also check the tests"
  → Hook fires → counter goes to 2 → no output
  → Claude responds normally

User sends message #3: "What about the migration?"
  → Hook fires → counter goes to 3 → threshold met!
  → Hook outputs: SUMMARIZER: Session abc-123 has 3 messages...
  → Claude sees the SUMMARIZER message in its context
  → Claude responds to "What about the migration?" normally
  → Claude ALSO spawns a background haiku agent
  → Background agent writes summary to data/summary-log.json
  → Background agent resets counter to 0
  → Cycle repeats
```

---

## Why This Design

### Why not just tell Claude to summarize every 3 messages?

It forgets. Context compaction, long conversations, complex tasks — Claude can't reliably count its own messages. The hook is a **harness-level guarantee** that always fires.

### Why not do everything in the hook script?

The hook can count messages and inject text, but it can't reason about what happened, call APIs, or write intelligent summaries. The shell script handles the **when**, the background agent handles the **what**.

### Why a background agent instead of inline?

If Claude stopped to write a summary mid-conversation, the user would notice a delay and see unrelated tool calls. Background agents (`run_in_background: true`) run silently in a separate context. The user's experience is uninterrupted.

### Why Haiku?

The summary agent doesn't need Opus-level intelligence. Haiku is fast and cheap — it writes a 2-sentence summary and resets a JSON counter. Using Haiku keeps the overhead negligible.

### Why per-session state?

A user might have multiple Claude Code sessions open in the same project. Without session partitioning, one session's counter would interfere with another's. Each session gets its own counter keyed by `session_id`.

---

## Files Involved

| File | Role |
|------|------|
| `.claude/settings.local.json` | Registers the hook with Claude Code |
| `.claude/hooks/summary-counter.sh` | The hook script (bash + inline python) |
| `data/summary-state.json` | Per-session message counters and pending messages |
| `data/summary-log.json` | Append-only log of all summaries |
| `CLAUDE.md` | Instructions telling Claude how to act on SUMMARIZER messages |

## Adapting This Pattern

The hook + background agent pattern isn't specific to summarization. You can use it for anything that needs to happen reliably on a schedule:

- **Knowledge capture** — search/write to a knowledge base every N messages
- **Checkpointing** — save conversation state periodically
- **Metrics** — track what tools are being used, what errors occur
- **Reminders** — inject context about project rules or conventions

The recipe is always the same: a command hook counts and injects `additionalContext`, CLAUDE.md tells Claude what to do when it sees the injected message, and a background agent does the actual work.
