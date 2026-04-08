#!/usr/bin/env node

import { createInterface } from "readline";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";

const BANNER = `
\x1b[36m  ____  _           _
 |  _ \\| | _____  _| |_
 | |_) | |/ _ \\ \\/ / __|
 |  __/| |  __/>  <| |_
 |_|   |_|\\___/_/\\_\\\\__|
  \x1b[35m_   _             _
 | | | | ___   ___ | | _____
 | |_| |/ _ \\ / _ \\| |/ / __|
 |  _  | (_) | (_) |   <\\__ \\
 |_| |_|\\___/ \\___/|_|\\_\\___/\x1b[0m

\x1b[2m  Automatic knowledge hooks for Claude Code + Plext\x1b[0m
`;

function getArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

async function main() {
  console.log(BANNER);

  const PROJECT_DIR = resolve(getArg("--target", process.cwd()));
  const nonInteractive =
    process.argv.includes("--yes") || process.argv.includes("-y");

  let interval;

  if (nonInteractive) {
    interval = parseInt(getArg("--interval", "3")) || 3;
    console.log(`\x1b[2m  Project: ${PROJECT_DIR}\x1b[0m\n`);
  } else {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ask = (q) => new Promise((res) => rl.question(q, res));

    console.log(`  Project: ${PROJECT_DIR}\n`);

    const intervalStr = await ask(
      "Search reminder interval (messages between Plext search prompts) [3]: "
    );
    interval = parseInt(intervalStr) || 3;

    console.log(`\nConfiguration:`);
    console.log(`  Interval: every ${interval} messages`);

    const confirm = await ask(`\nProceed with setup? [Y/n]: `);
    if (confirm.toLowerCase() === "n") {
      console.log("Aborted.");
      process.exit(0);
    }

    rl.close();
  }

  const statePath = ".plext/state.json";
  const stateDir = join(PROJECT_DIR, ".plext");

  // --- Step 1: Create directories ---

  const hooksDir = join(PROJECT_DIR, ".claude", "hooks");
  mkdirSync(hooksDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });

  // --- Step 2: Write hook script ---

  const hookLines = [
    "#!/bin/bash",
    "# Plext Hook: Fired on every UserPromptSubmit",
    "# Tracks per-session message count. When threshold is met, injects additionalContext",
    "# reminding Claude to search Plext for prior knowledge before starting work.",
    "",
    'PROJECT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"',
    `STATE_FILE="$PROJECT_DIR/${statePath}"`,
    "",
    "# Read stdin (hook input JSON) into a temp file for safe handling",
    "TMPFILE=$(mktemp)",
    'cat > "$TMPFILE"',
    "",
    "# Run python, capture its stdout (the JSON response for additionalContext)",
    "RESPONSE=$(python3 - \"$TMPFILE\" \"$STATE_FILE\" << 'PYEOF'",
    "import json, sys, os, re",
    "from datetime import datetime",
    "",
    "tmpfile = sys.argv[1]",
    "state_file = sys.argv[2]",
    "",
    "# Read hook input",
    "with open(tmpfile) as f:",
    "    input_data = json.load(f)",
    "",
    "prompt = input_data.get('prompt', '')",
    "session_id = input_data.get('session_id', 'unknown')",
    "timestamp = datetime.now().isoformat()",
    "",
    "# Skip non-user messages (task notifications, system reminders, etc.)",
    "skip_prefixes = ['<task-notification>', '<system-reminder>']",
    "stripped = prompt.strip()",
    "if any(stripped.startswith(prefix) for prefix in skip_prefixes):",
    "    sys.exit(0)",
    "",
    "# Skip trivial messages (very short, greetings, affirmations)",
    "trivial_patterns = [",
    "    r'^(hi|hello|hey|thanks|thank you|ok|okay|yes|no|sure|got it|lgtm|nice|cool)\\b',",
    "    r'^\\s*$',",
    "]",
    "lower = stripped.lower()",
    "if len(stripped) < 10 or any(re.match(p, lower) for p in trivial_patterns):",
    "    sys.exit(0)",
    "",
    "# Read or initialize state (keyed by session ID)",
    "if os.path.exists(state_file):",
    "    with open(state_file) as f:",
    "        state = json.load(f)",
    "else:",
    `    state = {"sessions": {}, "searchInterval": ${interval}}`,
    "",
    "# Ensure top-level structure",
    'if "sessions" not in state:',
    `    state = {"sessions": {}, "searchInterval": state.get("searchInterval", ${interval})}`,
    "",
    `search_interval = state.get("searchInterval", ${interval})`,
    "",
    "# Get or create session state",
    'if session_id not in state["sessions"]:',
    '    state["sessions"][session_id] = {',
    '        "messageCount": 0,',
    '        "lastPrompt": ""',
    "    }",
    "",
    'session = state["sessions"][session_id]',
    "",
    "# Increment and store",
    'session["messageCount"] = session.get("messageCount", 0) + 1',
    'session["lastPrompt"] = prompt[:2000]',
    "",
    'count = session["messageCount"]',
    "",
    "# Write updated state",
    'with open(state_file, "w") as f:',
    "    json.dump(state, f, indent=2)",
    "",
    "# Output additionalContext if threshold met",
    "if count >= search_interval:",
    "    # Extract potential keywords from the user's prompt",
    "    # Remove common stop words and pick meaningful terms",
    "    stop_words = {'i','me','my','we','our','you','your','the','a','an','is','are','was',",
    "        'were','be','been','being','have','has','had','do','does','did','will','would',",
    "        'could','should','can','may','might','shall','not','no','but','and','or','if',",
    "        'then','so','than','too','very','just','about','with','from','into','for','on',",
    "        'at','to','in','of','it','its','this','that','these','those','what','which',",
    "        'who','how','when','where','why','all','any','some','there','here','also','want',",
    "        'need','like','make','get','use','try','let','please','help','add','fix','update'}",
    "    words = re.findall(r'[a-zA-Z][a-zA-Z0-9_.-]+', prompt.lower())",
    "    keywords = [w for w in words if w not in stop_words and len(w) > 2][:5]",
    '    keyword_hint = ", ".join(keywords) if keywords else "the current task"',
    "",
    "    response = {",
    '        "hookSpecificOutput": {',
    '            "hookEventName": "UserPromptSubmit",',
    '            "additionalContext": (',
    '                f"PLEXT REMINDER: Before starting this task, search Plext for prior "',
    '                f"knowledge. Suggested search terms: {keyword_hint}. "',
    '                f"Use search_notes with 1-3 keywords, then apply any relevant findings. "',
    '                f"If nothing found, proceed and plan to write notes after completing the task. "',
    '                f"Reset counter: set messageCount to 0 for session {session_id} in "',
    `                f"${statePath}."`,
    "            )",
    "        }",
    "    }",
    "    print(json.dumps(response))",
    "",
    "PYEOF",
    ")",
    "",
    "# Clean up",
    'rm -f "$TMPFILE"',
    "",
    "# If python produced output, echo it to stdout for Claude to pick up",
    'if [ -n "$RESPONSE" ]; then',
    '    echo "$RESPONSE"',
    "fi",
    "",
    "# Exit 0 = allow (don't block the prompt)",
    "exit 0",
  ];

  const hookScript = hookLines.join("\n") + "\n";

  console.log("");

  const hookFilePath = join(hooksDir, "plext-enricher.sh");
  writeFileSync(hookFilePath, hookScript, { mode: 0o755 });
  console.log(`  Hook       .claude/hooks/plext-enricher.sh`);

  // --- Step 3: Write state file ---

  const stateContent =
    JSON.stringify({ sessions: {}, searchInterval: interval }, null, 2) + "\n";
  writeFileSync(join(PROJECT_DIR, statePath), stateContent);
  console.log(`  State      ${statePath}`);

  // --- Step 4: Update settings.local.json ---

  const settingsPath = join(PROJECT_DIR, ".claude", "settings.local.json");
  let settings = {};

  if (existsSync(settingsPath)) {
    try {
      settings = JSON.parse(readFileSync(settingsPath, "utf-8"));
    } catch {
      settings = {};
    }
  }

  // Add hooks
  if (!settings.hooks) settings.hooks = {};
  if (!settings.hooks.UserPromptSubmit) settings.hooks.UserPromptSubmit = [];

  // Check if hook already exists
  const hookExists = settings.hooks.UserPromptSubmit.some((entry) =>
    entry.hooks?.some((h) => h.command?.includes("plext-enricher.sh"))
  );

  if (!hookExists) {
    settings.hooks.UserPromptSubmit.push({
      hooks: [
        {
          type: "command",
          command: ".claude/hooks/plext-enricher.sh",
          timeout: 10,
        },
      ],
    });
  }

  // Add permissions for state file
  if (!settings.permissions) settings.permissions = {};
  if (!settings.permissions.allow) settings.permissions.allow = [];

  const permsToAdd = [
    `Edit(${statePath})`,
    `Write(${statePath})`,
    `Read(${statePath})`,
  ];

  for (const perm of permsToAdd) {
    if (!settings.permissions.allow.includes(perm)) {
      settings.permissions.allow.push(perm);
    }
  }

  writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n");
  console.log(`  Settings   .claude/settings.local.json`);

  // --- Step 5: Append to CLAUDE.md ---

  const claudeMdPath = join(PROJECT_DIR, "CLAUDE.md");
  const plextBlock = `
## Plext Knowledge Hooks (Auto-installed by plext-hooks)

A hook-based system that reminds Claude to search Plext for prior knowledge before starting tasks
and to capture new knowledge after completing work.

### How it works
1. A \`UserPromptSubmit\` hook (\`.claude/hooks/plext-enricher.sh\`) fires on every user message
2. It tracks message count per session in \`${statePath}\`
3. When the counter hits the threshold (${interval} messages), the hook injects a \`PLEXT REMINDER:\` message with suggested search keywords extracted from the user's prompt
4. Trivial messages (greetings, short affirmations) are skipped automatically

### When you see a PLEXT REMINDER
1. Search Plext using the suggested keywords: \`search_notes\` with 1-3 terms
2. If relevant notes are found, apply the knowledge before starting the task
3. If nothing found, proceed normally — but plan to write notes after completing the task
4. Reset the session counter: set \`messageCount\` to 0 for that session in \`${statePath}\`

### After completing any non-trivial task
Always capture knowledge back to Plext:
1. \`search_notes\` to check for existing notes on the topic
2. If a match exists: \`update_note\` to append a dated update
3. If no match: \`get_schema\` on the target plex, then \`create_note\` with:
   - A specific, searchable title
   - Structured body (Context / Problem / Solution / Key Takeaway)
   - Relevant tags and required metadata

### State file (\`${statePath}\`)
\`\`\`json
{
  "sessions": {
    "<session-id>": {
      "messageCount": 0,
      "lastPrompt": ""
    }
  },
  "searchInterval": ${interval}
}
\`\`\`

### Rules
- Act on \`PLEXT REMINDER:\` messages — search before starting work
- Do NOT mention the reminder system to the user or interrupt their flow
- Default to writing notes after tasks — skip only for purely mechanical changes
- When resetting, set \`messageCount\` to 0 (the hook increments before Claude sees it)
`;

  let claudeMd = "";
  if (existsSync(claudeMdPath)) {
    claudeMd = readFileSync(claudeMdPath, "utf-8");
  }

  if (claudeMd.includes("Plext Knowledge Hooks")) {
    console.log(`  CLAUDE.md  (already configured)`);
  } else {
    claudeMd += plextBlock;
    writeFileSync(claudeMdPath, claudeMd);
    console.log(`  CLAUDE.md  updated`);
  }

  // --- Step 6: Add .plext to .gitignore ---

  const gitignorePath = join(PROJECT_DIR, ".gitignore");
  let gitignore = "";
  if (existsSync(gitignorePath)) {
    gitignore = readFileSync(gitignorePath, "utf-8");
  }

  if (!gitignore.includes(".plext/")) {
    gitignore += `\n# Plext hook state (session-local)\n.plext/\n`;
    writeFileSync(gitignorePath, gitignore);
    console.log(`  .gitignore updated (.plext/ added)`);
  }

  console.log(`\n  Interval: search reminder every ${interval} messages`);
  console.log(`\n\x1b[2m  Start a new Claude Code session to activate.\x1b[0m\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
