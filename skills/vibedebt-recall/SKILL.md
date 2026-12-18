---
name: vibedebt-recall
description: >-
  Recall mapped flows, module boundaries, concepts, and personal legacy Guardrails
  from the user's external vibedebt Atlas before working on a ticket or bug. Use
  when the user asks to recall context, load their map for an area, or check legacy
  guardrails before coding.
---

# vibedebt-recall

Load your external architecture map and personal Guardrails before editing an
unfamiliar or legacy-heavy area of the codebase.

## Procedure

### 1. Query the external Atlas
```bash
node <plugin_root>/bin/vibedebt.mjs recall --repo <repo_root> --query "<topic-or-file>"
```

(Omit `--query` to list all mapped nodes for the repository.)

### 2. Read the most relevant Markdown notes
Open only the top 1-4 matching notes from `repoAtlasDir` (plus any linked `concepts/*.md` that clarify the protocol/contract).

### 3. Brief the user & lock in Guardrails
Present a tight, scannable pre-flight brief:
- **Relevant Flow(s)**: entry point -> boundary -> exit with key `file:line` anchors
- **Active Guardrails**: every bullet under `## Guardrails` from matched notes (treat these as strict constraints during upcoming edits)
- **Staleness Warning**: if any matched note has `stale: true`, warn that code moved since `source_commit` and verify current lines before editing.
