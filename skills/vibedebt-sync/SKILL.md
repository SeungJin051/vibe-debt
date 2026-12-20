---
name: vibedebt-sync
description: >-
  Detect stale vibedebt Atlas notes after code changes using git diff and
  selectively refresh only affected flows and modules while preserving all human
  notes and Guardrails. Use when the user asks to sync, refresh, or update their
  codebase atlas after implementing changes.
---

# vibedebt-sync

Keep an existing external Atlas accurate as code evolves — updating only drifted
nodes and never touching human notes or Guardrails.

## Procedure

### 1. Run deterministic staleness check
```bash
node <plugin_root>/bin/vibedebt.mjs stale --repo <repo_root>
```

Inspect the JSON output:
- `staleNotes`: existing Atlas notes whose `source_files` changed or were deleted since `source_commit`.
- `unmappedChangedFiles`: recently modified files not yet anchored to any Atlas note.

### 2. Refresh only drifted notes
- If `staleCount === 0` and no important `unmappedChangedFiles` exist, tell the user the Atlas is up to date and stop.
- For each stale note:
  1. Inspect the changed/deleted `source_files` (read-only).
  2. Update line numbers, call flow steps, symbol tables, and `source_files` (removing deleted paths or replacing renamed paths).
  3. Write ONLY the auto-block via `bin/vibedebt.mjs sync-note ... --no-html`, matching the note's existing language (`en` or `ko`).
  4. Never modify text outside `<!-- vibedebt:auto:start -->` ... `<!-- vibedebt:auto:end -->`.
- If `unmappedChangedFiles` represent a meaningful new feature/boundary (not trivial config/test churn), ask the user or add them to the appropriate flow/module note.

### 3. Rebuild interactive `atlas.html`
```bash
node <plugin_root>/bin/vibedebt.mjs build --repo <repo_root>
```

### 4. Report delta
Summarize concisely:
- Which notes were refreshed (and why — notes whose auto-block changed automatically return to `status: draft` until reviewed)
- Whether any `unresolvedLinks` remain
- The updated `atlas.html` path and `vibedebt verify <slug>` command to re-verify once reviewed
