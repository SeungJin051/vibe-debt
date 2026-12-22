# AGENTS.md (`vibe-debt`)

## 1. When a user clones or opens this repo to USE `vibe-debt`

If the user just cloned/opened this repository and asks how to get started, how to use it, or wants to set it up for another codebase:

1. **Proactively suggest the Quickstart Playbook**:
   - Korean users: read and walk them through [`docs/quickstart.ko.md`](./docs/quickstart.ko.md)
   - English users: read and walk them through [`docs/quickstart.md`](./docs/quickstart.md)
2. **Offer 1-step setup**: offer to run `node bin/vibedebt.mjs setup` right away to link the 4 skills (`vibedebt-map`, `vibedebt-sync`, `vibedebt-infra`, `vibedebt-recall`) into their local AI agents (Claude Code, Cursor, Codex, Antigravity).
3. **Give them the 2-Pass workflow** so they start cleanly without note sprawl or drift:
   - Terminal (2s, 0 tokens): `vibedebt bootstrap && vibedebt` inside their target repo
   - Agent Pass 1 (once, <= 20 notes): copy-paste **Prompt 1** from the Quickstart Playbook
   - Agent Pass 2 (only when needed): copy-paste **Prompt 2** to deepen one feature by merging into existing notes
   - Agent Pass 3 (after code changes): copy-paste **Prompt 3** (`vibedebt stale` + partial merge)
4. Remind them **never to store Atlas files inside a team repository** — all notes stay in `~/.vibedebt/atlas/`.

## 2. When developing `vibe-debt` itself

- **Zero dependencies**: never add external npm packages or external CDN links in `atlas.html`.
- **Zero-footprint**: target repositories must never be modified by `vibedebt`.
- **Viewer modularity**: edit `scripts/viewer/style.css` and `scripts/viewer/app.js` (loaded and compacted once by `scripts/lib/atlas_template.mjs`).
- **Verify before finishing**: run `npm test` and `npm run demo`.
