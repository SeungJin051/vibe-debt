---
name: vibedebt-study
description: >-
  Repay comprehension debt on demand without pop-quizzes. Picks an unverified
  `draft` node from the user's external vibedebt Atlas (or a specific slug),
  reads the real anchored source files, delivers a concise 2-minute architecture
  briefing, answers follow-up questions, and records the user's own takeaway
  before marking the node `verified`. Works with any AI agent (Antigravity,
  Claude Code, Cursor, Codex, Gemini CLI).
---

# vibedebt-study

Turn unverified `draft` Atlas notes into real engineering ownership — on the user's
schedule, with **zero pop-quizzes** and **zero vendor lock-in**.

## Rules (Non-Negotiable)

1. **No pop-quizzes**: Never block work or interrogate the user with multiple-choice questions. Teach clearly and conversationally like a staff engineer pairing on a whiteboard.
2. **Code-grounded only**: Always read the node's real `source_files` (read-only) before explaining. Cite real `path/to/file:line` coordinates.
3. **Zero-footprint**: Never write notes inside the team repository. Record takeaways and status transitions only through `bin/vibedebt.mjs`.
4. **Match user language**: Teach in English or Korean matching the user's prompt or repo `language` setting.

## Procedure

### 1. Select a study target (`draft` first)
Run the deterministic selector (if the user did not name a specific node, it automatically picks the highest-priority unverified `draft` node, prioritizing actively edited files and end-to-end flows):

```bash
node <plugin_root>/bin/vibedebt.mjs study --repo <repo_root> [--target <slug>]
```

### 2. Read the anchored source files (Read-Only)
Inspect the files listed in `node.sourceFiles` so every claim is verified against live code.

### 3. Deliver a concise 2-minute Architecture Briefing
Structure your explanation cleanly in 4 short parts:
1. **Trigger & Entry Point**: When and how does this actually get invoked?
2. **Why This Design**: What problem or trade-off drove this structure?
3. **Key Code Path**: Walk through the 2-4 decisive `file:line` coordinates (and map any domain/protocol terms 1:1 to symbols).
4. **Failure Modes & Legacy Traps**: Where can this break in production, and what shouldn't be touched carelessly?

Invite the user to ask any follow-up questions — or share a 1-sentence summary in their own words when it clicks.

### 4. Close the debt loop (Takeaway + Verify)
Once the user confirms they understand (or summarizes it in their own words), save their takeaway under `## My Notes & Trade-offs` and mark the node `verified` in one atomic command:

```bash
node <plugin_root>/bin/vibedebt.mjs takeaway <slug> "<user's 1-line takeaway>" --verify --repo <repo_root>
```

If they also spotted a legacy trap during the session, offer to save it as a `## Guardrails` rule via:

```bash
node <plugin_root>/bin/vibedebt.mjs guardrail <slug> "<rule>" --repo <repo_root>
```
