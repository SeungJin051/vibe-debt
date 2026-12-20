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

## Quick Start

Requires **Node.js 22+** (zero `npm install`, zero external dependencies).

### 1. Install the plugin

```bash
# Antigravity (agy) — native plugin (skills + rules + SessionStart hook)
agy plugin install https://github.com/SeungJin051/vibedebt
```

See [INSTALL.md](./INSTALL.md) for **Claude Code**, **Cursor**, **Codex**, **Private Git sync**, and **optional Obsidian Vault** setup.

### 2. Try the included MCP Gateway demo in 2 seconds

```bash
npm run demo
# Builds examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html
```

Open `examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html` in any browser to explore the 5-lane monochrome dark-first ontology graph (pan/zoom/drag/`▶ Trace`), interactive **Infra & DB** tab (Nginx/EKS `ap-northeast-2`, PostgreSQL 4-table SVG ERD, GitHub Actions CI/CD stage track), Draft vs. Verified debt progress, concept backlinks, and legacy guardrails.

### 3. Use in your daily workflow (zero quizzes, zero flow interruption)

| Moment | What you run / say | What happens |
|---|---|---|
| **Session start** | *(Automatic via `SessionStart` hook)* | Injects your personal `## Guardrails` + unverified draft & stale counts |
| **Before a ticket** | *"Recall my vibedebt map for MCP gateway"* (`vibedebt-recall`) | Loads flows, FE-BE contracts, and legacy traps before coding |
| **After building** | *"Map how tools/call flows end-to-end"* (`vibedebt-map`) | Traces code read-only, writes external Markdown (`status: draft`), compiles `atlas.html` |
| **Infra & DB scan** | *"Map Nginx, DB tables, regions, and CI/CD"* (`vibedebt-infra`) | Scans declarative IaC/schema/workflow configs into `infra` / `schema` / `pipeline` notes |
| **2-min study loop** | *"Teach me one unverified draft note"* (`vibedebt-study`) or click **`Study`** in `atlas.html` | Explains Trigger → Why → Code Lines → Failure Modes via **any AI agent** (Copy Prompt or auto-detected `claude`/`codex`/`gemini`/custom CLI), saves your 1-line takeaway, and marks `verified` |
| **30s PR review** | `vibedebt verify tools-call-flow` (or 1-click in `vibedebt serve`) | Marks reviewed nodes `verified` without touching a byte of your notes |
| **After code edits** | *"Sync my vibedebt atlas"* (`vibedebt-sync`) | Checks `git diff -w`, refreshes only stale nodes (reopening changed ones as `draft`) |

---

## CLI Reference

All deterministic operations live behind one zero-dependency CLI (`bin/vibedebt.mjs`):

```bash
node ./bin/vibedebt.mjs init --repo /path/to/repo [--atlas ~/my-atlas] [--lang en|ko] [--editor vscode|cursor] [--tutor auto|claude|codex|gemini|custom]
node ./bin/vibedebt.mjs scan --repo /path/to/repo                    # Fast stack/infra/hotspot radar (<200ms)
node ./bin/vibedebt.mjs status --repo /path/to/repo
node ./bin/vibedebt.mjs stale --repo /path/to/repo                   # Whitespace-safe diff + file:line anchor check
node ./bin/vibedebt.mjs study [<slug>] [--run] [--tutor auto|...]    # Generate (or run) a 2-min study prompt on any AI CLI
node ./bin/vibedebt.mjs takeaway <slug> "<summary>" --verify         # Save your 1-line note + mark verified atomically
node ./bin/vibedebt.mjs verify <slug-or-title> [--all] [--unverify]
node ./bin/vibedebt.mjs guardrail <slug> "Never call legacyFetch()"  # Append guardrail without touching auto-block
node ./bin/vibedebt.mjs recall --repo /path/to/repo --query "mcp"
node ./bin/vibedebt.mjs build --repo /path/to/repo [--lang en|ko] [--editor vscode]
node ./bin/vibedebt.mjs serve --repo /path/to/repo [--port 4173]     # Live UI: 1-click Verify, Study & Repay, inline Guardrails
```

## Run Tests

```bash
npm test
```

Verifies frontmatter round-tripping, dynamic ERD/pipeline table parsing, zero-footprint guards, source-file proof checks, human-note preservation, draft/verified transitions, whitespace-safe git staleness & line-anchor drift checks, active-file guardrail ranking, fast repo scanning, provider-agnostic study prompt & custom CLI runner, live `vibedebt serve` HTTP endpoints, single-file HTML compilation, and `SessionStart` protojson hook contracts.

## License

MIT
