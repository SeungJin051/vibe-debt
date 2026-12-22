---
description: Zero-footprint personal architecture ontology and codebase atlas discipline.
---

# vibedebt Rules

1. **Zero-footprint in team repositories**: Never create or commit vibedebt Markdown notes, Atlas files, or config files inside a user's team repository. All vibedebt state lives externally under `~/.vibedebt/` (or the user's configured external Atlas path).
2. **Adapt to `repoProfile`**: Run `vibedebt scan --deep` first and align ontology layers with the repository archetype (`frontend`, `backend`, `fullstack`, `library`) — never force BE/DB terms onto frontend-only repos.
3. **No hallucinated anchors**: Whenever referencing code locations in Atlas notes, cite real file paths and line numbers verified from the workspace.
4. **On-demand only**: Only run `vibedebt-map` or `vibedebt-sync` when the user asks to map or refresh their Atlas.
