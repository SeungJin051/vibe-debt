# vibe-debt

English | [한국어](./README.ko.md)

Map any codebase into plain Markdown outside the repository and browse it as a single offline `atlas.html` — powered by a single Rust binary with native `tree-sitter` AST scanning.

![vibe-debt — untangle codebase debt into a cartographic atlas](docs/hero.jpg)

## Why

AI coding agents make it easy to ship features fast, but a week later the code can feel like someone else wrote it. Explanations get buried in chat logs, and docs committed to a team repo go stale quickly.

`vibe-debt` parses execution flows, module boundaries, symbols (`file:line`), and connection contracts in milliseconds using `rayon` + native `tree-sitter` AST (TypeScript/TSX, JavaScript/JSX, Python, Go, Rust, Java), stores plain Markdown in `~/.vibedebt/atlas/`, and serves a read-only 2-pane ontology viewer in your browser — with zero files ever added to your team repository.

## Quick start

### 1-line install (no runtime required)

```bash
curl -fsSL https://raw.githubusercontent.com/SeungJin051/vibe-debt/main/install.sh | sh
```

Or run directly via `npx` (no global install):

```bash
npx vibe-debt setup
```

Or build from source with Cargo:

```bash
cargo install --git https://github.com/SeungJin051/vibe-debt.git
vibe-debt setup
```

### Map any repository

```bash
cd /path/to/your-repo
vibe-debt bootstrap   # generates AST-backed skeleton in milliseconds
vibe-debt             # opens live 2-pane viewer in your browser (auto-reloads via SSE)
```

To rebuild the built-in offline demo:

```bash
cargo run --release -- build --atlas ./examples/mcp-gateway-demo --repo-slug demo-mcp-gateway --skip-stale
```

## Documentation

- [Quickstart Playbook (Copy-Paste Prompts)](./docs/quickstart.md) — 2-Pass workflow, copy-paste agent prompts, and when to stop
- [Installation & Sync](./INSTALL.md) — Claude Code, Cursor, Codex, Antigravity setup, Obsidian / Git sync
- [CLI, MCP & Shortcuts](./docs/reference.md) — Commands, built-in MCP server, viewer shortcuts, and invariants

## License

[MIT](./LICENSE)
