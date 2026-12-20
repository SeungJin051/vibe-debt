---
name: vibedebt-map
description: >-
  Map a codebase domain, feature flow, FE-BE boundary, or unfamiliar subsystem into
  the user's external vibedebt Markdown Atlas and compile the interactive atlas.html
  viewer. Use when the user asks to map how a feature/module works, build an
  architecture atlas, map protocol terms to code lines, or understand a codebase area
  without touching the team repository.
---

# vibedebt-map

Turn any domain, feature flow, or FE-BE boundary into a living, zero-footprint
Atlas outside the team repository (Plain Markdown source of truth + single-file
interactive `atlas.html`).

## Rules (Non-Negotiable)

1. **Zero-footprint**: Never create any `.md` or `.html` Atlas file inside the target repository. Always write through `bin/vibedebt.mjs` to the external Atlas path (`~/.vibedebt/atlas/` by default).
2. **Anti-spaghetti**: Map **logical modules** (10-20 per repo), **end-to-end execution flows** (5-15 per repo), and **evergreen concepts** — never dump one note per source file.
3. **Read-only exploration first**: Explore the codebase in read-only mode (if your harness supports a read-only research subagent, delegate code tracing there so you do not clutter the main coding context or accidentally edit repo files).
4. **Anti-slop prose**: Ban filler sentences ("This module robustly orchestrates..."). Every section must be dense, verifiable, and grounded in real `path/to/file:line` coordinates, concrete arrows, and exact failure modes.
5. **Prove every anchor**: Every entry in `--source-files` must exist on disk. `sync-note` enforces this and fails if a path is fabricated.
6. **Language (`en` | `ko`)**: Respect the repo's configured `language` (shown as `lang=en` or `lang=ko` on `SessionStart`) or match the user's prompt language. Pass `--lang <en|ko>` to `init`, `sync-note`, and `build` when appropriate, while keeping YAML frontmatter keys (`vibedebt_type`, `status`, `source_files`, etc.) and `## Guardrails` headings intact.

## Procedure

### 1. Ensure the repo is linked to an external Atlas
Check whether the repository is already initialized:

```bash
node <plugin_root>/bin/vibedebt.mjs status --repo <repo_root>
```

If `configured` is `false`, initialize it (never inside `<repo_root>`):

```bash
node <plugin_root>/bin/vibedebt.mjs init --repo <repo_root> [--lang en|ko]
```

### 2. Run instant repo radar & trace the requested domain (Read-Only)
Run the deterministic pre-scanner first so you immediately know the tech stack, entrypoints, infra/schema configs, and recent git hotspots in <200ms:

```bash
node <plugin_root>/bin/vibedebt.mjs scan --repo <repo_root>
```

Then, starting from the real entry point (UI trigger, HTTP/RPC route, CLI command, event listener, or cron job):
- Trace the execution path end-to-end across layers (`FE` -> `Boundary` -> `BE` -> `External/DB`).
- Identify exact `file:line` anchors for each step.
- Extract domain/protocol terms (e.g., MCP `tools/call`, capability handshake, OAuth refresh) and map each term 1:1 to its exact implementing symbol/file.
- Identify 1-3 concrete failure modes (timeouts, swallowed errors, race conditions, legacy traps).

Read [references/note-schemas.md](./references/note-schemas.md) for the exact schemas of `architecture`, `flow`, `module`, and `concept` notes.

### 3. Write or safely update Atlas notes
For each logical node to create/update (typically 1 flow note + 1-3 touched module notes + 1-2 evergreen concept notes + `00-Architecture.md` if needed), pipe ONLY the auto-block Markdown body to `sync-note`:

```bash
node <plugin_root>/bin/vibedebt.mjs sync-note \
  --repo <repo_root> \
  --type flow \
  --slug tools-call-flow \
  --title "Flow: tools/call Dispatch" \
  --layer fe,boundary,be \
  --source-files "src/fe/useToolInvoke.ts,src/server.ts,src/gateway/router.ts" \
  --tags "mcp,gateway,routing" \
  --no-html <<'EOF'
## Execution Flow
...
EOF
```

- `sync-note` preserves all human-written content outside `<!-- vibedebt:auto:start -->` and `<!-- vibedebt:auto:end -->`.
- Check the JSON output for `unresolvedLinks`. Create missing linked notes or fix typos before finishing.

### 4. Compile `atlas.html`
After all notes in this pass are synced, build the single-file interactive HTML viewer once:

```bash
node <plugin_root>/bin/vibedebt.mjs build --repo <repo_root>
```

### 5. Hand off concisely
Report:
- Created/updated note paths (external Atlas paths; newly mapped or modified notes start as `status: draft`)
- Any remaining unresolved `[[Wikilinks]]` (should be zero)
- The generated `atlas.html` path so the user can open and explore the interactive map
- Remind the user they can mark reviewed notes owned with `vibedebt verify <slug>` (no quizzes required)
- Suggest 1-2 short bullet lines the user may want to add under `## Guardrails` if you spotted legacy traps during tracing.
