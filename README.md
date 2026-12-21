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
vibedebt
```

Running `vibedebt` initializes the external atlas if needed, starts a local server on `127.0.0.1:4173` (falling back to the next free port), opens your browser, and watches the Markdown files for live updates.

`vibedebt setup` detects `~/.gemini` (Antigravity), `~/.claude` (Claude Code), `~/.codex` (Codex), and `~/.cursor` (Cursor) and symlinks the skills. Antigravity users can also install directly with `agy plugin install https://github.com/SeungJin051/vibedebt`. See [INSTALL.md](./INSTALL.md) for Private Git or Obsidian Vault setup.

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
- *"Map how `tools/call` works end-to-end into vibedebt"*
- *"Scan Nginx, DB tables, regions, and CI/CD into vibedebt"*
- *"Sync vibedebt with my recent changes"*
- *"Explain one unreviewed flow in 2 minutes"*

As notes are written to `~/.vibedebt/atlas/`, the browser view refreshes automatically over SSE.

Inside the viewer (strictly 2 views — **Graph** and **Docs**):
- **Graph**: full-bleed parametric node canvas (infinite drafting grid, input/output port sockets, group backplates, smooth S-curve wires that follow dragged nodes at 60fps, smooth wheel & pinch zoom, `▶ Play flow` (`T`)). Click a node for a slide-over quick inspector; double-click to open its full doc.
- **Docs**: grouped documentation sidebar with a full-width Markdown reader, embedded interactive SVG table ERD (on schema docs), CI/CD stage tracks (on pipeline docs), clickable `file:line` IDE links, and a `View in Graph →` jump button.
- **Explain (`S`)**: works with any AI. Click `Copy prompt` to paste a grounded 2-minute walkthrough request into any chat, or run directly against a detected local CLI (`claude`, `codex`, `gemini`, or `--tutor-cmd "ollama run ..."`). Write a 1-line summary in your own words to save it to your notes and mark the item understood (`N` jumps to the next unreviewed item).
- **Rules for AI**: add legacy traps or "don't touch this" rules inline. They are saved in Markdown and injected on `SessionStart` (`hooks.json`), ranked by the files you are currently editing.

---

## What stays outside prompts

LLMs read the code and draft explanations; plain Node.js scripts enforce the invariants:

- **Zero-footprint check**: refuses to initialize or write inside a target git repository.
- **File anchor verification**: `sync-note` checks that every listed `source_files` path exists on disk before writing.
- **Human notes stay untouched**: updates only frontmatter and the block between `<!-- vibedebt:auto:start -->` and `<!-- vibedebt:auto:end -->`. If the markers are broken, it aborts instead of overwriting.
- **Whitespace-safe staleness**: compares `source_files` and `source_commit` using `git diff -w` plus working tree changes, and flags `file:line` references that drifted past EOF.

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

## CLI

Everyday commands (`vibedebt --help`):

```bash
vibedebt                     # auto-init, start live server, open browser
vibedebt setup               # link skills into detected local AI agents
vibedebt study [<slug>]      # print (or --run) a 2-minute walkthrough prompt
vibedebt status              # show unreviewed count and git-verified stale notes
vibedebt verify <slug>       # mark a note understood without editing its body
```

<details>
<summary>All commands (<code>vibedebt help --all</code>)</summary>

```bash
vibedebt init [--repo <dir>] [--atlas <dir>] [--lang en|ko] [--editor vscode|cursor] [--tutor auto|claude|codex|gemini|custom]
vibedebt scan [--repo <dir>]
vibedebt stale [--repo <dir>]
vibedebt sync-note --type <architecture|flow|module|infra|schema|pipeline|concept> --title <title> --source-files <a,b>
vibedebt takeaway <slug> "<summary>" --verify
vibedebt guardrail <slug> "<rule>"
vibedebt recall [--repo <dir>] [--query <keyword>]
vibedebt build [--repo <dir>] [--lang en|ko] [--editor vscode|cursor]
vibedebt serve [--repo <dir>] [--port 4173] [--tutor-cmd "<cmd>"]
```

</details>

Keyboard shortcuts in the viewer: `/` or `Cmd/Ctrl+K` (search, `Enter` opens first match), `S` (explain panel), `N` (next unreviewed), `T` (play flow), `Esc` (close/clear).

---

## Development

```bash
npm test      # runs 23 unit & integration tests with Node's built-in test runner
npm run demo  # rebuilds the MCP Gateway demo atlas
```

Keep PRs zero-dependency (no `package-lock.json` / external packages, no CDN links in `atlas.html`), zero-footprint on target repos, and provider-agnostic.

## License

[MIT](./LICENSE)
