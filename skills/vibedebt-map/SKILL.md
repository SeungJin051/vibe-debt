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
interactive `atlas.html`) — in **1–2 minutes** via Progressive Mapping.

## Rules (Non-Negotiable)

1. **Zero-footprint**: Never create any `.md` or `.html` Atlas file inside the target repository. Always write through `bin/vibedebt.mjs` to the external Atlas path (`~/.vibedebt/atlas/` by default).
2. **2-Pass Anti-Spaghetti Budget (<= 20–24 notes)**: Pass 1 targets **1** `architecture`, **3–5** core `flow` notes, and **8–14** logical `module` notes (<= 20 total). On follow-up enrichment (Pass 2), **enrich existing notes in place** instead of spawning endless sub-flow or per-file notes (stay <= 24 total unless the user explicitly asks for more).
3. **Read-Before-Overwrite (No Regressions)**: Before updating any existing note whose `generated_by` is `ai`, ALWAYS read its current Markdown file first and **merge** new findings while preserving previously verified contracts, failure modes, and CS foundations. Never blindly replace a detailed note with a thinner summary.
4. **Verified Line Anchors Only (No Hand-Counting)**: NEVER guess or count line numbers by eye. Every `path/to/file:line` anchor MUST come directly from `rg -n`, `nl -ba`, or `vibedebt scan --deep` output. If you have not checked the exact line number, cite the file path without a fake line number.
5. **Never write raw secrets**: List secret environment variable *names* only (e.g., `DATABASE_URL`). `sync-note` and `sync-batch` hard-block API keys, private keys, JWTs, and password-bearing URIs.
6. **Anti-slop prose & Deep Comprehension (CS Foundations)**: Ban vague filler ("This module robustly orchestrates..."), and never artificially shorten real explanations. Every note MUST include `## How It Works` (or `## System Overview`), `## Key Concepts & CS Foundations` (or `## 핵심 개념 & CS 지식` — explaining the underlying CS, runtime, browser/OS, networking, or design-pattern concepts the code relies on and why those trade-offs were made), `## Connection Contracts` (explaining *why* each `[[Wikilink]]` exists and how it fails), and `## Hidden Assumptions & Failure Modes`.
7. **Batch writes, single HTML build**: Prefer `sync-batch` (one JSON payload for 4-10 notes) over serial `sync-note` loops to avoid 15-25 turn round-trips.
8. **Language (`en` | `ko`)**: Respect the repo's configured `language` or match the user's prompt language while keeping YAML frontmatter keys intact.

## Procedure (Progressive Mapping: 2s Skeleton -> 1-2 min Core Atlas)

### 1. Ensure the repo is linked and generate the 2-second Skeleton
Check status and initialize if needed:

```bash
node <plugin_root>/bin/vibedebt.mjs status --repo <repo_root>
# If configured is false:
node <plugin_root>/bin/vibedebt.mjs init --repo <repo_root> [--lang en|ko]
```

Run `bootstrap` first — in ~1-2 seconds (zero LLM turns) it creates logical module skeletons (`generated_by: bootstrap`), DB schemas with full tables/FKs, CI/CD pipelines, infra topology, and compiles an immediately viewable `atlas.html` without touching any existing AI/human notes:

```bash
node <plugin_root>/bin/vibedebt.mjs bootstrap --repo <repo_root>
```

### 2. Inspect `scan --deep` once (instead of 20+ file-read turns)
Run deep static extraction to get clusters, exported `file:line` symbols, HTTP/RPC routes, DB tables, and import graphs in a single JSON call:

```bash
node <plugin_root>/bin/vibedebt.mjs scan --deep --repo <repo_root>
```

Use `scan --deep` to check `repoProfile` (`frontend` | `backend` | `fullstack` | `library`) and pick the **3–5 highest-impact end-to-end flows** (or the specific domain the user asked for). Read only the targeted entrypoint/boundary files and confirm every line anchor with `rg -n`.

**Adapt ontology framing to `repoProfile`** (never force BE/DB terms onto a frontend-only repo):
- `frontend`: focus on user flows (`entry`), UI feature/shell modules (`fe`), API client/auth/state/hooks (`boundary`), and build/CI (`infra`). Do **not** create fake `schema` notes for Zod/TS client types.
- `backend`: focus on API/RPC entrypoints (`boundary`), domain services (`be`), real DB schemas (`schema`), and infra/CI (`infra`).
- `fullstack`: map FE (`fe`), API/contract boundaries (`boundary`), BE services (`be`), and DB/infra/CI (`infra`).
- `library`: map CLI/public API entry (`fe`), core engine (`be`), IO/adapters (`boundary`), and build/CI (`infra`).

Read [references/note-schemas.md](./references/note-schemas.md) for the exact schemas (`## How It Works`, `## Key Concepts & CS Foundations`, `## Execution Flow`, `## Connection Contracts`, `## Hidden Assumptions & Failure Modes`).

### 3. Batch-write Core Flows + Enriched Architecture/Modules in 1–2 calls
Pipe a JSON array of notes into `sync-batch` (resolves `[[Wikilinks]]` across the entire batch at once and compiles `atlas.html` once at the end):

```bash
node <plugin_root>/bin/vibedebt.mjs sync-batch --repo <repo_root> <<'EOF'
[
  {
    "type": "flow",
    "slug": "checkout-payment-flow",
    "title": "Flow: Checkout & Payment Dispatch",
    "layer": ["fe", "boundary", "be"],
    "sourceFiles": ["src/fe/Checkout.tsx", "src/api/checkout.ts", "src/billing/charge.ts"],
    "tags": ["checkout", "billing"],
    "autoContent": "## How It Works\n...\n\n## Key Concepts & CS Foundations\n- **Idempotency** — ...\n\n## Execution Flow\n1. ...\n\n## Connection Contracts\n| Target | Contract / Purpose | Failure Mode | Anchor |\n|---|---|---|---|..."
  }
]
EOF
```

- `sync-batch` automatically promotes `generated_by: bootstrap` notes to `generated_by: ai` when you enrich them, while preserving all human notes outside `<!-- vibedebt:auto:start -->` ... `<!-- vibedebt:auto:end -->`.
- Before overwriting an existing `generated_by: ai` note, read it first and merge updates so no verified insight is lost.

### 4. Validate Atlas hygiene
Run the deterministic integrity check to verify zero broken links, valid `file:line` anchors, zero secret leaks, and check AI enrichment progress + note count:

```bash
node <plugin_root>/bin/vibedebt.mjs check --repo <repo_root>
```

### 5. Hand off cleanly (know when to stop)
Report concisely:
- Synced/enriched note counts (`created`, `updated`, `skipped`), `check` status, and AI enrichment progress (`aiCount / totalNotes`)
- The generated `atlas.html` path (or suggest `vibedebt open`)
- Stop cleanly once the requested scope is covered — do not push unbounded extra sub-features unless the user asks.
