---
description: Zero-footprint personal architecture ontology and codebase atlas discipline.
---

# vibe-debt Rules

1. **Zero-footprint in team repositories**: Never create or commit `vibe-debt` Markdown notes, Atlas files, or config files inside a user's team repository. All state lives externally under `~/.vibedebt/` (or the user's configured external Atlas path).
2. **Adapt to `repoProfile`**: Run `vibe-debt scan --deep` first and align ontology layers with the repository archetype (`frontend`, `backend`, `fullstack`, `library`) — never force BE/DB terms onto frontend-only repos.
3. **Verified anchors only**: Never guess or hand-count line numbers. Cite `file:line` coordinates directly from `rg -n`, `nl -ba`, or `vibe-debt scan --deep` output.
4. **Read-Before-Overwrite & Logical Granularity**: Group notes by logical modules and end-to-end flows (never 1-note-per-file). When deepening or refreshing an existing `generated_by: ai` note, read it first and merge rather than dropping prior contracts or CS notes.
5. **Depth over brevity for comprehension**: Include `## Key Concepts & CS Foundations` (`## 핵심 개념 & CS 지식`) explaining the underlying CS, runtime, and architecture trade-offs behind the code without truncating details.
6. **On-demand only**: Only run `vibedebt-map` or `vibedebt-sync` when the user asks to map or refresh their Atlas.
