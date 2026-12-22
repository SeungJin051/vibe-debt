# vibe-debt

English | [한국어](./README.ko.md)

Map any codebase into plain Markdown outside the repository and browse it as a single offline `atlas.html`.

## Why

AI coding agents make it easy to ship features fast, but a week later the code can feel like someone else wrote it. Explanations get buried in chat logs, and docs committed to a team repo go stale quickly.

`vibe-debt` keeps execution flows, module boundaries, and connection contracts in `~/.vibedebt/atlas/` as plain Markdown and renders a read-only ontology viewer in your browser — without installing npm packages or adding any files to your team repository.

![vibe-debt viewer](docs/preview.png)

## Quick start

Requires Node.js 22+ (no `npm install`).

```bash
git clone https://github.com/SeungJin051/vibe-debt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup

cd /path/to/your-repo
node ~/.vibedebt/plugin/bin/vibedebt.mjs bootstrap   # builds a static skeleton in ~1-2s
node ~/.vibedebt/plugin/bin/vibedebt.mjs             # opens the live viewer in your browser
```

To inspect the built-in offline demo first:

```bash
npm run demo
```

## Documentation

- [Quickstart Playbook (Copy-Paste Prompts)](./docs/quickstart.md) — 2-Pass workflow, copy-paste agent prompts, and when to stop
- [Installation & Sync](./INSTALL.md) — Claude Code, Cursor, Codex, Antigravity setup, Obsidian / Git sync
- [CLI, MCP & Shortcuts](./docs/reference.md) — Commands, built-in MCP server, viewer shortcuts, and invariants

## License

[MIT](./LICENSE)
