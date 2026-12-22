# vibedebt Reference

Complete reference for CLI commands, the built-in MCP server, viewer keyboard shortcuts, atlas layout, and deterministic invariants.

---

## Everyday prompts (AI coding agents)

You don't need to remember skill names or CLI flags day to day. In Claude Code, Codex, Cursor, or Antigravity, ask naturally:

- *"Map the core execution flows into vibedebt"* (`bootstrap` → `scan --deep` → `sync-batch` → `check`)
- *"Scan Nginx, DB tables, regions, and CI/CD into vibedebt"*
- *"Sync vibedebt with my recent changes"*
- *"Recall how auth and payments connect in vibedebt"*

As notes are written to `~/.vibedebt/atlas/`, the live viewer refreshes automatically over SSE.

---

## CLI commands

### Everyday (`vibedebt --help`)

```bash
vibedebt                     # auto-init, start live server, open browser (--app for chromeless window)
vibedebt bootstrap           # generate ~1-2s polyglot skeleton (modules, schemas, CI/CD, infra)
vibedebt check               # audit links, file:line anchors, markers, and secret leaks (--strict)
vibedebt setup               # link skills into detected local AI agents
vibedebt status              # show stale notes and git-verified drift
vibedebt mcp                 # start stdio MCP server (read-only by default; --write, --print-config)
```

### Plumbing (`vibedebt help --all`)

```bash
vibedebt init [--repo <dir>] [--atlas <dir>] [--lang en|ko] [--editor vscode|cursor]
vibedebt scan [--repo <dir>] [--deep] [--max-modules <16>]
vibedebt stale [--repo <dir>]
vibedebt sync-note --type <architecture|flow|module|infra|schema|pipeline|concept> --title <title> --source-files <a,b>
vibedebt sync-batch [--repo <dir>] [--file <notes.json>] [--only-missing] [--allow-secrets] [--no-html]
vibedebt recall [--repo <dir>] [--query <keyword>]
vibedebt build [--repo <dir>] [--lang en|ko] [--editor vscode|cursor]
vibedebt serve [--repo <dir>] [--port 4173]
```

---

## Built-in MCP server (zero-dependency)

`vibedebt` ships a stdio JSON-RPC 2.0 MCP server so any MCP-capable agent can query your Atlas directly:

- **Read-only by default**: `vibedebt_recall`, `vibedebt_scan`, `vibedebt_check`
- **Opt-in writes (`--write`)**: unlocks `vibedebt_sync_batch`

Print a ready-to-paste config snippet:

```bash
vibedebt mcp --print-config claude        # also: codex | cursor | antigravity | json
vibedebt mcp --print-config cursor --write
```

---

## Viewer keyboard shortcuts

| Key | Action |
|---|---|
| `/` or `Cmd/Ctrl+K` | Command search & recent nodes |
| `Cmd/Ctrl+B` or `[` | Toggle left sidebar |
| `Cmd/Ctrl+Shift+B` or `]` | Toggle right reading pane |
| `1` / `2` / `3` / `Space` | Switch views: Ontology / Flow / List / Full Docs |
| `J` / `K` | Next / previous node |
| `F` | Fit graph to canvas (and reset dragged layout) |
| `T` | Play / pause step-by-step execution flow trace |
| `Alt+←` / `Alt+→` | Back / forward navigation history (also browser Back/Forward) |
| `Esc` | Clear selection or close search |

---

## Atlas directory layout

```text
~/.vibedebt/atlas/
├── repos/<repo-slug>/
│   ├── 00-Architecture.md
│   ├── flows/
│   ├── modules/
│   ├── infra/
│   ├── schemas/
│   ├── pipelines/
│   └── atlas.html
└── concepts/                 # shared across repositories
```

All notes use standard YAML frontmatter and `[[Wikilinks]]`, so you can version `~/.vibedebt/atlas/` in a private Git repository or point `--atlas` at an Obsidian vault.

---

## Deterministic invariants (enforced in code, not prompts)

- **Zero-footprint guard**: refuses to initialize or write inside a target git repository.
- **Secret leak guard**: `sync-note` and `sync-batch` hard-block hardcoded API keys, tokens, private keys, JWTs, and password-bearing DB/Redis URIs while allowing env var *names* (override with `--allow-secrets`).
- **File anchor verification**: `sync-note` / `sync-batch` verify that every listed `source_files` path exists on disk before writing.
- **Human notes stay untouched**: only frontmatter and `<!-- vibedebt:auto:start -->` … `<!-- vibedebt:auto:end -->` are updated; broken markers abort rather than overwrite.
- **Profile-aware ontology**: detects `frontend`, `backend`, `fullstack`, or `library` repositories so frontend repos get FE-native lanes (`FLOW / ENTRY` → `FEATURES / UI` → `STATE / API` → `BUILD / CI`) without false-positive DB nodes.
- **Whitespace-safe staleness**: compares `source_files` and `source_commit` via `git diff -w` plus working tree changes, and flags out-of-range `file:line` anchors.
- **Hygiene audit (`vibedebt check`)**: validates frontmatter schemas, auto markers, `source_files`, line anchors, `[[Wikilinks]]`, secret leaks, and orphan modules.

---

## Development

```bash
npm test      # runs unit & integration tests with Node's built-in test runner
npm run demo  # rebuilds examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html
```

Keep PRs zero-dependency (no external npm packages, no external CDNs in `atlas.html`), zero-footprint on target repos, and provider-agnostic.
