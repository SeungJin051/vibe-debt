# vibedebt

**English** | [한국어](./README.ko.md)

> **Technical debt lives in the codebase. Vibe debt lives in your head.**

`vibedebt` is a zero-footprint, zero-dependency agent plugin and script suite that turns any codebase (any language) into a **living personal Architecture Atlas** outside your team repository — stored as **Plain Markdown** and compiled into a single-file, interactive monochrome HTML ontology viewer (`atlas.html`).

---

## Why `vibedebt`?

AI coding agents make shipping features fast, but leave four compounding gaps:

1. **Comprehension debt**: Code works and PRs merge, yet you lack a clear mental map of *when* a feature runs, *how* data crosses FE/BE boundaries, and *which line* implements a protocol term.
2. **Legacy defense without repo ownership**: You cannot rewrite team culture or commit `.md` docs/lints into a legacy repo, yet AI agents happily clone surrounding anti-patterns unless guided.
3. **Ephemeral knowledge**: Chat explanations vanish; team-repo `.md` files rot.
4. **Zero interruption**: Pop-quizzes before `git commit` kill flow and get uninstalled by Day 3.

### How `vibedebt` fits alongside `gstack` / `pstack` / `ponytail`

| Tool | Primary Focus |
|---|---|
| `gstack` / `pstack` / `ponytail` | Make **AI agents** write less slop and ship verified PRs faster *(Agent-first)* |
| **`vibedebt`** | Reclaim **your mental model, legacy guardrails, and evergreen concepts** into an external Atlas *(Human-comprehension-first, zero-footprint)* |

They complement each other: the faster agents ship code, the more valuable an external living map becomes.

---

## What It Builds (Zero Bytes Added to Your Team Repo)

```text
~/.vibedebt/atlas/                       # External (or your Private Git repo / Obsidian Vault)
├── repos/
│   └── <repo-slug>/
│       ├── 00-Architecture.md           # System boundaries & entry points
│       ├── flows/                       # End-to-end execution flows (5-15 per repo)
│       ├── modules/                     # Logical modules & boundaries (10-20 per repo)
│       ├── infra/                       # Edge/Nginx, Docker/K8s, Terraform, regions
│       ├── schemas/                     # DB tables, PK/FK relationships (interactive ERD)
│       ├── pipelines/                   # CI/CD workflows & stage tracks
│       └── atlas.html                   # Single-file interactive viewer (zero CDN, offline)
└── concepts/                            # Evergreen tech concepts that outlive any job/repo
    ├── MCP Protocol.md
    └── FE-BE Error Contract.md
```

### Core Guarantees (Enforced in Code, Not Just Prompts)

* **Zero-footprint guard**: Refuses to initialize or write Atlas files inside the target git repository.
* **Prove-it file anchors**: `sync-note` verifies every `source_files` path actually exists on disk before writing.
* **Human notes are sacred**: Updates ONLY frontmatter and content between `<!-- vibedebt:auto:start -->` and `<!-- vibedebt:auto:end -->`. Refuses to overwrite if markers are broken.
* **Git-backed staleness**: `check_stale.mjs` compares `source_files` + `source_commit` against `git diff` and working tree edits so you only refresh drifted notes.
* **Draft → Verified comprehension debt tracking**: Newly mapped or updated notes start as `status: draft` (shown with dashed borders and a debt counter in `atlas.html`). Once you review a node, run `vibedebt verify <slug>` to mark it owned — no quizzes required.
* **Declarative Infra, DB ERD & CI/CD**: Map Nginx/Docker/K8s/Terraform regions (`infra`), DB table counts & FK relationships into an interactive SVG ERD (`schema`), and CI/CD stage tracks (`pipeline`) via `vibedebt-infra` — with strict secret redaction.
* **Closed-loop legacy defense**: Bullet points you write under `## Guardrails` are automatically injected on `SessionStart` (`hooks.json`) so future agent sessions stop copying legacy traps.
* **EN / KO i18n**: Configure per-repo defaults with `--lang en|ko` and switch the `atlas.html` interface live between English and Korean with a single click.

---

## Quick Start (3 Steps)

Requires **Node.js 22+** (zero `npm install`, zero external dependencies).

```bash
# 1. Clone once & link skills into your installed AI agents (Antigravity / Claude / Codex / Cursor)
git clone https://github.com/SeungJin051/vibedebt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup
npm link --prefix ~/.local ~/.vibedebt/plugin   # exposes `vibedebt` globally (optional)

# 2. Open live Atlas inside ANY team repo (auto-initializes externally + opens browser + live-reload)
cd /path/to/your-repo
vibedebt

# 3. Talk to ANY AI coding agent naturally
#    "Map how tools/call flows end-to-end into vibedebt"
#    "Teach me one unverified draft note"
```

*(Prefer Antigravity's native installer? `agy plugin install https://github.com/SeungJin051/vibedebt` works out of the box. See [INSTALL.md](./INSTALL.md) for Private Git sync & optional Obsidian Vault.)*

### Try the included MCP Gateway demo in 2 seconds

```bash
npm run demo
# Builds examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html
```

Open `examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html` in any browser to explore the 5-lane monochrome dark-first ontology graph (pan/zoom/drag/`▶ Trace`), resizable inspector, keyboard shortcuts (`/` search · `S` study · `N` next draft · `T` trace), interactive **Infra & DB** tab (Nginx/EKS `ap-northeast-2`, PostgreSQL 4-table SVG ERD, GitHub Actions CI/CD stage track), Draft vs. Verified debt progress, and legacy guardrails.

### Daily Workflow (Zero Quizzes · Zero Vendor Lock-In)

You never need to memorize skill names or 12 CLI flags:

- **In your AI chat** (Antigravity, Claude Code, Cursor, Codex, Gemini): just say *"Map this flow into vibedebt"*, *"Scan infra & DB schemas"*, *"Sync vibedebt"*, or *"Teach me one unverified draft"*.
- **In your browser** (`vibedebt`): stays open with **real-time SSE auto-sync** (`● Live`). Press **`S`** to study any node (1-click Copy Prompt for any AI, or direct `claude`/`codex`/`gemini`/custom CLI), type a 1-line takeaway → **`✓ Save & Verify`**, and press **`N`** for the next draft.

---

## CLI Reference

Day-to-day commands (shown by `vibedebt --help`):

```bash
vibedebt                     # Auto-init + live server + open browser + real-time SSE auto-reload
vibedebt setup               # Auto-detect & link skills into Antigravity / Claude / Codex / Cursor
vibedebt study [<slug>]      # Generate (or --run on any AI CLI) a 2-min briefing prompt
vibedebt status              # Draft count + git-verified stale & drifted file:line check
vibedebt verify <slug>       # Mark a note owned (verified) without touching its text
```

<details>
<summary>Agent &amp; plumbing commands (<code>vibedebt help --all</code>)</summary>

```bash
vibedebt init [--repo <dir>] [--atlas ~/my-atlas] [--lang en|ko] [--editor vscode|cursor] [--tutor auto|claude|codex|gemini|custom]
vibedebt scan [--repo <dir>]                                          # Fast stack/infra/hotspot radar (<200ms)
vibedebt stale [--repo <dir>]                                         # Whitespace-safe diff (-w) + file:line drift check
vibedebt sync-note --type <...> --title <...> --source-files <...>    # Deterministic note writer (used by agent skills)
vibedebt takeaway <slug> "<summary>" --verify                         # Save your 1-line takeaway + mark verified
vibedebt guardrail <slug> "Never call legacyFetch()"                  # Append guardrail without touching auto-block
vibedebt recall --repo <dir> --query "mcp"
vibedebt build [--repo <dir>] [--lang en|ko] [--editor vscode]        # Compile standalone offline atlas.html
vibedebt serve [--repo <dir>] [--port 4173] [--tutor-cmd "<cmd>"]     # Start live server without opening browser
```

</details>

## Run Tests

```bash
npm test
```

Verifies frontmatter round-tripping, dynamic ERD/pipeline table parsing, zero-footprint guards, source-file proof checks, human-note preservation, draft/verified transitions, whitespace-safe git staleness & line-anchor drift checks, active-file guardrail ranking, fast repo scanning, provider-agnostic study prompt & custom CLI runner, one-command `setup` auto-installer, SSE live-reload & port fallback, single-file HTML compilation, and `SessionStart` protojson hook contracts.

## License

MIT
