# Quickstart Playbook

English | [한국어](./quickstart.ko.md)

The shortest, lowest-token way to map a codebase into `vibe-debt` without note sprawl, line-number drift, or overwriting previous insights.

---

## 0. One-time machine setup (no runtime required)

Run once per machine (never inside a team repository):

```bash
curl -fsSL https://raw.githubusercontent.com/SeungJin051/vibe-debt/main/install.sh | sh
```
*(Installs the single Rust binary as `vibe-debt` + `vibedebt` alias and writes the 4 embedded skills into Claude Code, Cursor, Codex, and Antigravity automatically.)*

---

## 1. Open the millisecond AST skeleton in your terminal

Inside any target git repo:

```bash
cd /path/to/your-repo
vibe-debt bootstrap   # tree-sitter AST static skeleton (0 LLM tokens)
vibe-debt             # opens live viewer at 127.0.0.1:4173 (auto-reloads on edits)
```

Keep this terminal running while your AI agent fills in the notes.

---

## 2. Copy-paste prompts (2-Pass workflow)

### Prompt 1 — Initial Map (Pass 1, once per repo)

Paste this into Claude Code, Cursor, Codex, or Antigravity:

```text
Map this repository into my vibedebt Atlas using vibedebt-map.
- First check `vibedebt scan --deep` and align the ontology to `repoProfile` (do not force BE/DB layers on a frontend repo).
- Keep the total Atlas concise (<= 20 notes): 1 architecture overview, 3-5 core execution flows, and the main logical modules.
- In every note, include full untruncated `## How It Works`, `## Key Concepts & CS Foundations`, `## Connection Contracts`, and `## Hidden Assumptions & Failure Modes`.
- Never estimate or hand-count line numbers: verify every `file:line` anchor using `rg -n` or `vibedebt scan --deep`.
- Batch writes with `vibedebt sync-batch`, then run `vibedebt check` until there are 0 errors.
```

### Prompt 2 — Deepen One Feature (Pass 2, only when needed)

When you actually want to dig into one specific feature or module, paste this instead of asking for "more features":

```text
Deepen only `[feature or module name]` in my vibedebt Atlas.
- Do NOT create extra sub-flow or per-file notes unless it is a genuinely separate end-to-end flow (keep total notes <= 24).
- Read the existing AI notes for this area first and MERGE new details without dropping previously verified contracts, failure modes, or CS foundations.
- Verify every `file:line` anchor with `rg -n` (no hand-counted line numbers).
- Run `vibedebt check` at the end and report enrichment progress.
```

### Prompt 3 — Sync After Code Changes (ongoing)

After a PR or refactor (or when the stale banner appears in the viewer):

```text
Run `vibedebt stale` on this repo and refresh only the affected Atlas notes.
- Read each stale note first and merge only what changed — preserve all other verified contracts and CS notes.
- Re-verify modified `file:line` anchors with `rg -n` and run `vibedebt check`.
```

---

## 3. When to stop

You do **not** need 100% file coverage. Stop once:
1. `00-Architecture` and **3–5 core execution flows** are linked cleanly.
2. `vibedebt check` reports **PASS (0 errors)** and total notes stay **<= 24**.
3. The **1–2 modules you are actively working on** have full contracts and CS explanations — leave untouched legacy areas as skeleton notes until you actually need them.
