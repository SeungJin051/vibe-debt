# AGENTS.md (`vibe-debt`)

## 1. When a user clones or opens this repo to USE `vibe-debt`

If the user just cloned/opened this repository and asks how to get started, how to use it, or wants to set it up for another codebase:

1. **Proactively suggest the Quickstart Playbook**:
   - Korean users: read and walk them through [`docs/quickstart.ko.md`](./docs/quickstart.ko.md)
   - English users: read and walk them through [`docs/quickstart.md`](./docs/quickstart.md)
2. **Offer 1-step setup**: offer to install or run `vibe-debt setup` right away to install the 4 embedded skills (`vibedebt-map`, `vibedebt-sync`, `vibedebt-infra`, `vibedebt-recall`) into their local AI agents (Claude Code, Cursor, Codex, Antigravity).
3. **Give them the 2-Pass workflow** so they start cleanly without note sprawl or drift:
   - Terminal (<1s, 0 tokens): `vibe-debt bootstrap && vibe-debt` inside their target repo
   - Agent Pass 1 (once, <= 20 notes): copy-paste **Prompt 1** from the Quickstart Playbook
   - Agent Pass 2 (only when needed): copy-paste **Prompt 2** to deepen one feature by merging into existing notes
   - Agent Pass 3 (after code changes): copy-paste **Prompt 3** (`vibe-debt status` + partial merge)
4. Remind them **never to store Atlas files inside a team repository** — all notes stay in `~/.vibedebt/atlas/`.

## 2. When developing `vibe-debt` itself

- **Single Rust binary**: core CLI, `tree-sitter` + `rayon` AST scanner, HTML compiler, `axum` live server, stdio MCP server, and embedded skills live in `src/`.
- **Zero external CDNs in `atlas.html`**: never add external CDN links to the viewer.
- **Zero-footprint**: target repositories must never be modified by `vibe-debt`.
- **Viewer modularity**: edit `assets/viewer/style.css` and `assets/viewer/app.js` (embedded via `include_str!` and compacted once by `src/html.rs`).
- **Verify before finishing**: run `cargo clippy --all-targets -- -D warnings`, `cargo test`, and rebuild the demo via `cargo run --release -- build --atlas ./examples/mcp-gateway-demo --repo-slug demo-mcp-gateway --skip-stale`.
