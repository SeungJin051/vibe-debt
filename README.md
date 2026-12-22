# vibedebt

English | [한국어](./README.ko.md)

Technical debt lives in the codebase. Vibe debt lives in your head.

AI coding agents make it easy to ship features in unfamiliar codebases, but the code stops feeling like yours. Chat explanations scroll away, docs committed to a team repo go stale, and pre-commit quizzes break flow.

`vibedebt` maps any codebase (regardless of language) into plain Markdown files outside the repository (`~/.vibedebt/atlas/`) and compiles them into a single-file interactive HTML viewer (`atlas.html`). Zero npm dependencies, zero external CDN requests, zero files added to your team repo.

---

## Quick start

Requires Node.js 22+.

```bash
# 1. Clone once and link skills into your local AI agents
git clone https://github.com/SeungJin051/vibedebt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup
npm link --prefix ~/.local ~/.vibedebt/plugin   # optional: puts `vibedebt` on PATH

# 2. Run inside any git repository
cd /path/to/repo
vibedebt bootstrap           # ~1-2s deterministic skeleton (modules, DB schemas, CI/CD, infra)
vibedebt                     # start live server on 127.0.0.1:4173 and open browser
```

`vibedebt bootstrap` statically extracts logical module clusters (capped at 12–16), exported `file:line` symbols, HTTP/RPC routes, DB tables/FKs (Prisma, SQL, Drizzle, SQLAlchemy, Django, JPA, Rails), CI/CD pipelines, and Docker/Nginx/K8s/Terraform configs across major languages — zero LLM turns, and safe by default (`--only-missing`, never overwrites AI-enriched notes or human sections).

Running `vibedebt` initializes the external atlas if needed, starts a local server on `127.0.0.1:4173` (falling back to the next free port), opens your browser, and watches the Markdown files for live SSE updates.

`vibedebt setup` detects `~/.gemini` (Antigravity), `~/.claude` (Claude Code), `~/.codex` (Codex), and `~/.cursor` (Cursor) and symlinks the skills. Antigravity users can also install directly with `agy plugin install https://github.com/SeungJin051/vibedebt`. See [INSTALL.md](./INSTALL.md) for MCP server setup, Private Git sync, or Obsidian Vault integration.

### Try the demo without setting anything up

```bash
npm run demo
# builds examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html
```

Open the generated HTML file directly in any browser. It runs completely offline.

---

## How you use it

You don't need to remember skill names or CLI flags day to day.

In whichever AI coding tool you use, ask normally:
- *"Map the core execution flows into vibedebt"* (uses Progressive Mapping: `bootstrap` → `scan --deep` → `sync-batch` → `check` in ~1–2 min instead of serial per-file loops)
- *"Scan Nginx, DB tables, regions, and CI/CD into vibedebt"*
- *"Sync vibedebt with my recent changes"*
- *"Explain one unreviewed flow in 2 minutes"*

As notes are written to `~/.vibedebt/atlas/`, the browser view refreshes automatically over SSE.

Inside the viewer (Linear dark aesthetic, strictly 2 views — **Graph** and **Docs**):
- **Graph (Obsidian Ontology + 50:50 Split Reading Pane)**: circular ontology nodes on a calm, flicker-free seeded force-directed canvas built to stay readable at 40+ nodes (filled circle = understood, hollow ring = unverified debt, dashed crimson = stale; 60fps drag with saved layout; `▶ Play flow` (`T`)). Click any node to read its full Markdown explanation, `## How It Works`, `## Connection Contracts`, and `## Hidden Assumptions & Failure Modes` in the wide 50:50 reading pane; click any edge to inspect the exact contract and failure mode between two nodes. Real browser Back/Forward history (`location.hash`), topbar `←`/`→`, breadcrumbs, and `⌘K` recent items keep navigation effortless.
- **Docs**: grouped documentation sidebar with a full-width Markdown reader, embedded interactive SVG table ERD (on schema docs), CI/CD stage tracks (on pipeline docs), clickable `file:line` IDE links, and a `View in Graph →` jump button.
- **2-Min Briefing (`S`)**: works with any AI. Click `Copy prompt` to paste a grounded 2-minute walkthrough request into any chat, or run directly against a detected local CLI (`claude`, `codex`, `gemini`, or `--tutor-cmd "ollama run ..."`). Write a 1-line summary in your own words in the bottom repayment dock to save it and mark the item understood (`N` jumps to the next unreviewed item).
- **Inline Guardrails**: click `+ Add rule` on any node to record legacy traps or "don't touch this" rules in Markdown. They are automatically injected on `SessionStart` (`hooks.json`), ranked by the files you are currently editing.

---

## What stays outside prompts

LLMs read the code and explain how things work; plain Node.js scripts enforce the invariants:

- **Zero-footprint check**: refuses to initialize or write inside a target git repository.
- **Secret leak guard**: `sync-note` and `sync-batch` hard-block hardcoded API keys, tokens, private keys, JWTs, and password-bearing DB/Redis URIs while allowing env var *names* (override with `--allow-secrets`).
- **File anchor verification**: `sync-note` / `sync-batch` check that every listed `source_files` path exists on disk before writing.
- **Human notes stay untouched**: updates only frontmatter and the block between `<!-- vibedebt:auto:start -->` and `<!-- vibedebt:auto:end -->`. If markers are broken, it aborts instead of overwriting.
- **Integrity audit (`vibedebt check`)**: validates frontmatter schemas, auto markers, `source_files`, out-of-range `file:line` anchors, broken `[[Wikilinks]]`, secret leaks, orphan modules, and duplicate guardrails.
- **Whitespace-safe staleness**: compares `source_files` and `source_commit` using `git diff -w` plus working tree changes, and flags drifted line anchors.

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

All notes use standard YAML frontmatter and `[[Wikilinks]]`, so you can version `~/.vibedebt/atlas/` in a private Git repo or point `--atlas` at an Obsidian vault.

---

## MCP server (zero-dependency)

`vibedebt` ships a built-in stdio JSON-RPC 2.0 MCP server so any MCP-capable agent (Claude Code, Codex, Cursor, Antigravity) can query your Atlas directly.

- **Read-only by default**: exposes `vibedebt_desk`, `vibedebt_recall`, `vibedebt_scan`, `vibedebt_check`, and `vibedebt_study_prompt`.
- **Opt-in writes (`--write`)**: unlocks `vibedebt_sync_batch` and `vibedebt_record` (`verify`, `takeaway`, `guardrail`).

```bash
vibedebt mcp --print-config claude        # also: codex | cursor | antigravity | json
vibedebt mcp --print-config cursor --write
```

---

## CLI

Everyday commands (`vibedebt --help`):

```bash
vibedebt                     # auto-init, start live server, open browser (--app for chromeless window)
vibedebt bootstrap           # generate 2-second polyglot skeleton (modules, schemas, CI/CD, infra)
vibedebt desk                # daily triage: stale notes, active guardrails, top 3 study queue, hygiene
vibedebt check               # audit links, file:line anchors, markers, and secret leaks (--strict)
vibedebt setup               # link skills into detected local AI agents
vibedebt study [<slug>]      # print (or --run) a 2-minute walkthrough prompt
vibedebt status              # show unreviewed count and git-verified stale notes
vibedebt verify <slug>       # mark a note understood without editing its body
vibedebt mcp                 # start stdio MCP server (read-only by default; --write, --print-config)
```

<details>
<summary>All commands (<code>vibedebt help --all</code>)</summary>

```bash
vibedebt init [--repo <dir>] [--atlas <dir>] [--lang en|ko] [--editor vscode|cursor] [--tutor auto|claude|codex|gemini|custom]
vibedebt scan [--repo <dir>] [--deep] [--max-modules <16>]
vibedebt stale [--repo <dir>]
vibedebt sync-note --type <architecture|flow|module|infra|schema|pipeline|concept> --title <title> --source-files <a,b>
vibedebt sync-batch [--repo <dir>] [--file <notes.json>] [--only-missing] [--allow-secrets] [--no-html]
vibedebt takeaway <slug> "<summary>" --verify
vibedebt guardrail <slug> "<rule>"
vibedebt recall [--repo <dir>] [--query <keyword>]
vibedebt build [--repo <dir>] [--lang en|ko] [--editor vscode|cursor]
vibedebt serve [--repo <dir>] [--port 4173] [--tutor-cmd "<cmd>"]
```

</details>

Keyboard shortcuts in the viewer: `/` or `Cmd/Ctrl+K` (search & recent), `S` (2-min briefing), `N` (next unreviewed), `T` (play flow), `F` (focus 1-hop neighborhood), `Alt+←`/`Alt+→` or browser Back/Forward (navigation history), `Esc` (close/clear).

---

## Development

```bash
npm test      # runs 32 unit & integration tests with Node's built-in test runner
npm run demo  # rebuilds the MCP Gateway demo atlas
```

Keep PRs zero-dependency (no `package-lock.json` / external packages, no CDN links in `atlas.html`), zero-footprint on target repos, and provider-agnostic.

## License

[MIT](./LICENSE)
