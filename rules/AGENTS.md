---
description: Zero-footprint personal architecture ontology and codebase atlas discipline.
---

# vibedebt Rules

1. **Zero-footprint in team repositories**: Never create or commit vibedebt Markdown notes, Atlas files, or config files inside a user's team repository. All vibedebt state lives externally under `~/.vibedebt/` (or the user's configured external Atlas path).
2. **Adapt to `repoProfile`**: Run `vibedebt scan --deep` first and align ontology layers with the repository archetype (`frontend`, `backend`, `fullstack`, `library`) — never force BE/DB terms onto frontend-only repos.
3. **Verified anchors only**: Never guess or hand-count line numbers. Cite `file:line` coordinates directly from `rg -n`, `nl -ba`, or `vibedebt scan --deep` output.
4. **Read-Before-Overwrite & 2-Pass cap**: Keep each repo's Atlas focused (<= 24 notes). When deepening or refreshing an existing `generated_by: ai` note, read it first and merge rather than dropping prior contracts or CS notes.
5. **Depth over brevity for comprehension**: Include `## Key Concepts & CS Foundations` (`## 핵심 개념 & CS 지식`) explaining the underlying CS, runtime, and architecture trade-offs behind the code without truncating details.
6. **On-demand only**: Only run `vibedebt-map` or `vibedebt-sync` when the user asks to map or refresh their Atlas.
