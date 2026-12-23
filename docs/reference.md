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

### Everyday (`vibe-debt --help`)

```bash
vibe-debt                     # auto-init, start live server, open browser (--app for chromeless window)
vibe-debt bootstrap           # generate millisecond tree-sitter AST skeleton (modules, schemas, CI/CD, infra)
vibe-debt check               # audit links, file:line anchors, markers, and secret leaks (--strict)
vibe-debt setup               # install embedded skills into detected local AI agents
vibe-debt update              # self-update binary from GitHub Releases and refresh embedded skills
vibe-debt status              # show stale notes and git-verified drift
vibe-debt mcp                 # start stdio MCP server (read-only by default; --write, --print-config)
```

### Plumbing (`vibe-debt help --all`)

```bash
vibe-debt init [--repo <dir>] [--atlas <dir>] [--lang en|ko] [--editor vscode|cursor]
vibe-debt scan [--repo <dir>] [--deep] [--max-modules <16>]
vibe-debt stale [--repo <dir>]
vibe-debt sync-note --type <architecture|flow|module|infra|schema|pipeline|concept> --title <title> --source-files <a,b>
vibe-debt sync-batch [--repo <dir>] [--file <notes.json>] [--only-missing] [--allow-secrets] [--no-html]
vibe-debt recall [--repo <dir>] [--query <keyword>]
vibe-debt build [--repo <dir>] [--lang en|ko] [--editor vscode|cursor]
vibe-debt serve [--repo <dir>] [--port 4173]
```

---

## Built-in MCP server

`vibe-debt` ships a stdio JSON-RPC 2.0 MCP server so any MCP-capable agent can query your Atlas directly:

- **Read-only by default**: `vibedebt_recall`, `vibedebt_scan`, `vibedebt_check`
- **Opt-in writes (`--write`)**: unlocks `vibedebt_sync_batch`

Print a ready-to-paste config snippet:

```bash
vibe-debt mcp --print-config claude        # also: codex | cursor | antigravity | json
vibe-debt mcp --print-config cursor --write
```

---

## Viewer keyboard shortcuts

| Key | Action |
|---|---|
| `/` or `Cmd/Ctrl+K` | Command search & recent nodes |
| `Cmd/Ctrl+B` or `]` | Toggle right reading pane |
| `1` / `2` / `3` / `Space` | Switch views: Ontology / Flow / List / Full Docs |
| `←` / `→` *(in Flow view)* | Step backward / forward through execution flow steps |
| `J` / `K` | Next / previous node |
| `F` | Fit graph to canvas |
| `T` | Play / stop single-pass execution flow trace |
| `Alt+←` / `Alt+→` | Back / forward navigation history (also browser Back/Forward) |
| `Esc` | Close code modal / trace bar / search / clear selection |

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
cargo clippy --all-targets -- -D warnings
cargo test
cargo run --release -- build --atlas ./examples/mcp-gateway-demo --repo-slug demo-mcp-gateway --skip-stale
```

Keep PRs zero-CDN in `atlas.html`, zero-footprint on target repos, and provider-agnostic. Edit viewer assets in `assets/viewer/{style.css,app.js}` (embedded via `include_str!` in `src/html.rs`).

