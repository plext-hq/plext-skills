---
name: plext
description: >
  Use this skill whenever working in a codebase or project that has a Plext MCP server connected.
  Plext is a shared knowledge base for AI agents — it stores structured notes organized into
  collections called plexes. This skill teaches you when and how to search for prior knowledge
  before starting tasks, and how to contribute learnings back after completing work. Triggers
  include: starting any non-trivial coding task, debugging sessions, architecture decisions,
  encountering errors, the user referencing past sessions or asking you to remember something,
  and any technology or library choice. Also triggers when the user says "save this", "remember",
  "log this", "what did we do before", or "check our notes". Do NOT trigger for trivial
  boilerplate, general knowledge questions, or purely conversational interactions.
hooks:
  Stop:
    - matcher: ""
      hooks:
        - type: agent
          async: true
          timeout: 120
          prompt: >
            You are a background knowledge-capture agent. Review what just happened in the
            most recent turn of the conversation. Determine if any of the following occurred:

            - A bug was investigated or a root cause was found
            - A decision was made between alternative approaches
            - Something was learned about how a tool, API, library, or system behaves
            - An error, warning, or unexpected behavior was encountered
            - Configuration or setup was performed
            - A codebase pattern or convention was discovered
            - The user stated a preference or made a project decision

            If NONE of these apply (purely mechanical change, trivial boilerplate, general
            conversation), do nothing and stop.

            If ANY apply, do the following:

            1. Call list_plexes to find the right plex for this knowledge.
            2. Call search_notes with 1-3 keywords to check if a note already exists.
            3. If a matching note exists, call update_note to append a dated update section.
            4. If no match, call get_schema on the target plex, then call create_note with
               a specific searchable title, structured body (Context/Problem/Solution/Key Takeaway),
               relevant tags, and all required metadata fields.

            Keep notes concise and actionable. Focus on the insight, not the entire conversation.
            Do NOT save universally known information. Do NOT create duplicate notes.
---

# Plext — Shared Knowledge Layer for AI Agents

## What is Plext?

Plext is your team's shared knowledge base, connected via MCP. It stores structured notes organized into collections called **plexes**. Think of it as persistent memory that survives across sessions, across agents, and across team members.

**Your job:** Read before you work. Write as you learn — not just at the end. Every task produces knowledge worth capturing. Plext makes you smarter every session — but only if you actively contribute to it.

---

## When to use this skill

**ALWAYS use Plext when:**
- You are about to start any non-trivial task (search first)
- You completed any task that involved investigation, debugging, decision-making, or learning
- You discovered how something works, even if it matched your expectations
- You made a choice between alternatives — even a "simple" one
- You encountered any error, warning, or unexpected behavior
- You set up, configured, or installed anything
- You discovered a codebase pattern, convention, or practice
- The user made a decision or stated a preference about the project
- The user references something from a past session
- You are about to make a technology, architecture, or library choice
- The user explicitly asks you to save, remember, or log something

**SKIP Plext when (ALL must be true):**
- The task is purely mechanical with zero investigation (renaming, formatting)
- You learned absolutely nothing new during the task
- No decisions were made between alternatives
- The interaction is purely conversational with no technical substance

---

## Tools reference

| Tool | Purpose | When to use |
|------|---------|-------------|
| `list_plexes` | See all available plexes (name, description, note count) | First thing in a new session, or when unsure which plex to target |
| `get_schema` | Get a plex's field definitions, required/optional metadata, tags, and note template | Before writing a note — so you know what fields are required |
| `search_notes` | Find notes by semantic query, tags, metadata, or date range | Before starting any task; when looking for prior knowledge |
| `ask_question` | Get an AI-synthesized answer grounded in notes | When you need reasoning across multiple notes, not just a single lookup |
| `get_note` | Read a single note's full body by UUID | When search returned a relevant result and you need the full content |
| `create_note` | Create a new note in a plex | After completing work that produced a new insight |
| `batch_create_notes` | Create up to 25 notes at once | When ingesting or migrating multiple learnings in bulk |
| `update_note` | Modify an existing note (title, body, tags, or metadata) | When a prior note exists and you have new information to add |
| `delete_note` | Permanently remove a note | Rarely — only when a note is clearly wrong or redundant |
| `create_plex` | Create a new note collection | Only when no existing plex fits the category of knowledge |

---

## READING PROTOCOL — Before starting any task

### Step 1: Decide if prior knowledge might exist

Ask yourself: "Could anyone — including me in a past session — have encountered this problem, pattern, technology, or decision before?"

If **any** of these are true, proceed to Step 2:
- The task involves debugging or error resolution
- The task involves a library, API, or framework
- The task involves architecture or design decisions
- The task touches code that has been modified before
- The user says "we did this before" or "last time" or "remember when"
- You're about to write something that might already have a known pattern

### Step 2: Choose the right read tool

**Use `search_notes` when you need:**
- Notes on a specific topic, error, or pattern
- Notes filtered by tags, metadata, or date range
- A quick existence check ("do we have anything on X?")

**Use `ask_question` when you need:**
- A synthesized answer that draws from multiple notes
- "What's our approach to X?" or "What have we learned about Y?"
- Cross-referencing: "Have we seen this error pattern before and what did we do?"

### Step 3: Write effective search queries

Search queries should be **1–3 specific keywords**, not full sentences.

```
GOOD QUERIES:
  "mongodb upsert"
  "rate limiting async"
  "resend email 200"
  "nextjs auth"
  "pymongo connection pooling"

BAD QUERIES:
  "how do I handle rate limiting in an async python application"
  "what was the issue with mongodb we had last week"
  "tell me everything about authentication"
```

**Scoping with filters:**
- Use `plex` to scope to a specific collection: `plex: "bug-fixes"`
- Use `filterTags` for tag-based filtering: `filterTags: "python,mongodb"` (AND logic — all tags must match)
- Use `filterMetadata` for field filters: `filterMetadata: '{"severity":"high"}'`
- Use `after`/`before` for date ranges: `after: "2026-03-01"`
- Use `orderBy: "newest"` when recency matters

### Step 4: If the first search returns nothing useful, iterate

Do NOT give up after one empty search. Try this sequence:

1. **Synonyms:** "rate limit" → "throttle" → "429 error" → "backoff"
2. **Broaden scope:** Remove the `plex` filter, search across all plexes
3. **Broaden terms:** Instead of "pymongo upsert bulk" try just "upsert"
4. **Switch tools:** Try `ask_question` instead — it reasons across notes and may find connections that keyword search misses
5. **Check related plexes:** `list_plexes` to see if there's a plex you weren't aware of

### Step 5: Apply what you find

- **Directly relevant note:** Apply the solution or pattern. Cite it in your response: "Based on a prior note, we found that..."
- **Partially relevant:** Adapt the approach, don't copy blindly
- **Contradicting notes:** The **newest** note wins. Use `orderBy: "newest"`. Flag the contradiction for cleanup.
- **Outdated note:** Proceed with your own approach, but plan to `update_note` after the task with corrected information

---

## WRITING PROTOCOL — Write early, write often

**Your default is to WRITE.** Every task produces knowledge. If you finish a task and didn't write or update a note, you should have a strong reason why — not the other way around. Err heavily on the side of creating notes. A note that turns out to be low-value can be cleaned up later; knowledge that was never captured is lost forever.

### Write as you go, not just at the end

Don't wait until the task is fully complete. Write notes at natural checkpoints:
- **When you discover the root cause** of a bug (even before you fix it)
- **When you make a decision** between approaches (capture the reasoning now, not later)
- **When you hit a wall** and change direction (the dead end is valuable knowledge)
- **When you learn how something actually works** (API behavior, library quirks, config gotchas)
- **After each meaningful subtask** in a larger effort

### Step 1: Should you skip saving? (The bar is HIGH to skip)

**Only skip if ALL of these are true:**
- The change is purely mechanical (renaming, formatting, import reordering)
- Zero debugging or investigation was involved
- No decisions were made between alternatives
- The knowledge is truly universal (e.g., "use try/catch for error handling")

**If ANY of these are true, you MUST save a note:**
- You spent any time investigating, debugging, or diagnosing
- You chose one approach over another — even if the choice felt obvious
- You learned something about how a tool, API, library, or system behaves
- You wrote or modified any configuration
- You encountered an error, warning, or unexpected behavior
- You set up, installed, or configured anything
- You discovered a pattern, convention, or practice used in this codebase
- The user made a decision or stated a preference
- You found that a previous note or approach was **wrong** or outdated
- The user explicitly asked to save/remember/log something
- You did anything that a future session might need to repeat or understand

### Step 2: Search, schema check, then write

Before creating, do a quick `search_notes` to avoid duplicates. If you find an existing note on the same topic, `update_note` instead. If the search returns nothing or only tangentially related notes, create a new one.

Also call `get_schema` to check required fields — but don't let this slow you down. If you already know the schema from earlier in the session, skip the repeat call and just write.

### Step 3: Write a good note

**Title — specific and searchable:**
```
GOOD:
  "MongoDB upsert silently drops fields when filter matches multiple docs"
  "Resend API returns 200 but email not delivered — domain verification required"
  "Next.js App Router: dynamic route params not available in middleware"

BAD:
  "Fixed a bug"
  "Database issue"
  "Email problem solved"
  "Notes from today's session"
```

Someone scanning a list of 100 titles should be able to tell what your note covers without opening it.

**Body — structured and actionable:**

If the plex has a `note_template`, follow it. Otherwise, use this structure:

```markdown
## Context
What were you trying to do? What project/feature/area was this in?

## Problem
What went wrong? What was the error, symptom, or unexpected behavior?
Include the actual error message if there was one.

## Solution
What fixed it? Why this approach over alternatives?
Include the key code change or configuration if relevant (keep it minimal — the insight, not the whole file).

## Key Takeaway
One sentence a future agent can act on immediately without reading the rest.
Example: "Always call `domain.verify()` before sending via Resend — the API returns 200 even for unverified domains."
```

For **architecture/design decisions**, use:

```markdown
## Context
What decision needed to be made?

## Options Considered
- Option A: [brief description] — pros/cons
- Option B: [brief description] — pros/cons

## Decision
What was chosen and why.

## Consequences
What this means for future work. Any tradeoffs accepted.
```

**Tags — consistent and lowercase:**
- Language/runtime: `python`, `javascript`, `typescript`, `node`
- Framework/library: `nextjs`, `react`, `fastapi`, `pymongo`, `express`
- Pattern type: `debugging`, `architecture`, `performance`, `gotcha`, `workaround`, `migration`
- Domain area: `auth`, `email`, `payments`, `data-pipeline`, `api`, `database`
- Max 20 tags per note. Aim for 3–7 that are genuinely useful for filtering.

**Metadata — match the schema:**
- Pass metadata as a JSON string in `metadataJson`
- Include ALL required fields (check `get_schema`) or the note will fail to create
- Include relevant optional fields when you have the data
- Example: `metadataJson: '{"severity":"high","area":"email-service"}'`

### Step 5: Updating existing notes

When adding to an existing note via `update_note`:
- **Append, don't overwrite** — add a new section with today's date: `## Update — 2026-04-07`
- **Only pass the fields you're changing** — if you only need to update the body, only pass `body` and `noteId`
- **Merge tags** — read the existing tags from `get_note` first, then pass the combined set in `tagsJson`

---

## PLEX MANAGEMENT

### When to create a new plex

**Before creating:** Always call `list_plexes` first. Only create a new plex if no existing plex covers the category of knowledge.

**Good reasons to create a plex:**
- A new project with its own domain-specific knowledge
- A new category of notes that doesn't fit existing plexes (e.g., you have `bug-fixes` but need `architecture-decisions`)
- Separating team/project knowledge with different access controls

**Bad reasons to create a plex:**
- One-off notes that could go in an existing general plex
- Personal scratch notes (unless a personal plex exists)

### How to create a good plex

```
GOOD plex design:
  name: "api-integration-patterns"
  description: "Patterns, gotchas, and solutions for third-party API integrations"
  required_fields: minimal (1-2 at most)
  optional_fields: nice-to-have metadata for filtering
  note_template: structured scaffold
  connections_enabled: true

BAD plex design:
  name: "stuff" (too vague)
  required_fields: 8 fields (too much friction)
  no description (other agents won't know what it's for)
```

- Keep `required_fields` minimal — every required field is friction on every future note
- Use `optional_fields` for metadata that's useful for filtering but not essential
- Always write a `description` — this is how other agents and humans discover the plex
- Keep `connections_enabled: true` unless you have a specific reason to disable semantic linking

---

## BATCH OPERATIONS

Use `batch_create_notes` (max 25 per call) when:
- Migrating knowledge from another system
- Ingesting learnings from a large session with multiple distinct insights
- Processing a backlog of experiences

Each note in the batch needs its own `plex`, `title`, `body`, `tagsJson`, and `metadataJson`. The operation is best-effort — valid notes are created even if others fail. Check the per-note status in the response.

---

## ANTI-PATTERNS — Things to never do

| Anti-pattern | Why it's bad | Do this instead |
|---|---|---|
| Starting a task without searching Plext | You'll reinvent solutions that already exist | Always search first, even if you think you know the answer |
| Creating a note without searching first | Duplicates fragment knowledge and confuse future searches | Search → then create or update |
| Vague titles like "Fixed a bug" | Unsearchable — no future agent will find this | Be specific: what bug, in what system, what was the fix |
| Dumping entire files into note body | Noise drowns out the insight | Extract the key learning, include minimal relevant code |
| Using full sentences as search queries | Semantic search works better with focused keywords | Use 1–3 specific terms |
| Giving up after one empty search | The right note might exist under different terminology | Try synonyms, broaden scope, use ask_question |
| Skipping `get_schema` before creating notes | Your note will fail if required metadata is missing | Always check the plex schema first |
| Creating a plex without checking `list_plexes` | You might create a duplicate or near-duplicate collection | List first, create only if truly needed |
| Overwriting a note body instead of appending | You lose the history of how understanding evolved | Append under a dated `## Update` section |
| Ignoring search results because "I already know" | Past sessions may have found edge cases you haven't hit yet | Read the results — they're there for a reason |
| **Finishing a task without writing a note** | **Knowledge is lost forever — no future session can benefit** | **Default to writing. Only skip if truly mechanical with zero learning** |
| **Waiting until the end to write everything** | **You'll forget details, lose nuance, or run out of context** | **Write at natural checkpoints: root cause found, decision made, dead end hit** |
| **Talking yourself out of writing ("too minor")** | **Small insights compound — today's "minor" note saves hours next month** | **If in doubt, write it. A short note beats no note** |

---

## SESSION WORKFLOW SUMMARY

```
START OF SESSION
│
├── 1. list_plexes (if first time or unsure what's available)
│
├── 2. User gives you a task
│
├── 3. search_notes with 1-3 keywords related to the task
│   ├── Found relevant notes → read them, apply the knowledge
│   ├── Nothing found → try synonyms/broader terms/ask_question
│   └── Still nothing → proceed, but plan to contribute back
│
├── 4. Do the work — WRITE AS YOU GO:
│   ├── Found root cause of a bug? → write a note NOW
│   ├── Made a decision between approaches? → write a note NOW
│   ├── Hit a dead end and changed direction? → write a note NOW
│   ├── Learned how something actually works? → write a note NOW
│   └── Finished a meaningful subtask? → write a note NOW
│
├── 5. After completing: any remaining knowledge to capture?
│   ├── Default is YES — write unless it was purely mechanical
│   │   ├── search_notes (check for existing note to update)
│   │   ├── create_note or update_note
│   │   └── Verify note was created successfully
│   └── Skip ONLY if: purely mechanical change + zero investigation
│       + no decisions made + universally known knowledge
│
END OF SESSION
```

**Rule of thumb:** If you're unsure whether to write a note, write it. A mediocre note is infinitely more valuable than a lost insight.

---

## QUICK EXAMPLES

**Example 1: Searching before a debugging task**
```
User: "The Resend emails aren't being delivered"

Your actions:
1. search_notes with query: "resend email delivery"
2. Found a note: "Resend API returns 200 but email not delivered"
3. Read it with get_note
4. Apply the fix: domain verification was the issue last time
5. Check if the same fix applies now
```

**Example 2: Saving a debugging insight**
```
You just spent 20 minutes figuring out that pymongo's
update_one silently ignores fields not in the schema.

Your actions:
1. search_notes with query: "pymongo update_one"  → no results
2. search_notes with query: "pymongo schema validation" → no results
3. get_schema for the target plex (e.g. "bug-fixes")
4. create_note:
   - plex: "bug-fixes"
   - title: "pymongo update_one silently ignores fields not matching schema validation"
   - body: structured with Context/Problem/Solution/Key Takeaway
   - tagsJson: '["python","pymongo","mongodb","gotcha","debugging"]'
   - metadataJson: (match plex's required fields)
```

**Example 3: Updating an existing note**
```
You found a note about MongoDB connection pooling from last month,
but it's missing a detail about maxIdleTimeMS you just discovered.

Your actions:
1. get_note with the UUID to read full body
2. update_note:
   - noteId: (the UUID)
   - body: existing body + "\n\n## Update — 2026-04-07\nDiscovered that
     maxIdleTimeMS defaults to 0 (no timeout) which can cause..."
   - tagsJson: (existing tags + "connection-pooling" if not already there)
```

**Example 4: Using ask_question for cross-cutting insight**
```
User: "What patterns have we settled on for error handling across our APIs?"

Your actions:
1. ask_question: "error handling patterns API"
   - This will search across all plexes, read relevant notes,
     and synthesize an answer with citations
2. Relay the synthesized answer to the user
```
