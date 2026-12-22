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

### 2. Refresh only drifted notes (Read-Before-Overwrite)
- If `staleCount === 0` and no important `unmappedChangedFiles` exist, tell the user the Atlas is up to date and stop.
- For each stale note:
  1. **Read the existing Atlas note first** so previously verified contracts, failure modes, and CS foundations are preserved and merged rather than overwritten with a shorter summary.
  2. Inspect the changed/deleted `source_files` (read-only) and verify every updated `file:line` anchor with `rg -n` (never hand-count lines).
  3. Update only what changed in line numbers, call flow steps, symbol tables, and `source_files` (removing deleted paths or replacing renamed paths).
  4. Write via `bin/vibedebt.mjs sync-batch` (or `sync-note ... --no-html`), matching the note's existing language (`en` or `ko`).
  5. Never modify text outside `<!-- vibedebt:auto:start -->` ... `<!-- vibedebt:auto:end -->`.
- Do not spawn new notes for routine refactors; attach new files to the existing logical module unless a genuinely new top-level feature was added.

### 3. Rebuild and validate hygiene
```bash
node <plugin_root>/bin/vibedebt.mjs build --repo <repo_root>
node <plugin_root>/bin/vibedebt.mjs check --repo <repo_root>
```

### 4. Report delta
Summarize concisely:
- Which notes were refreshed and why
- `vibedebt check` status and AI enrichment progress
- The updated `atlas.html` path (or suggest `vibedebt open` to inspect the refreshed ontology)
