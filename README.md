# vibedebt

English | [한국어](./README.ko.md)

Read-only codebase ontology and architecture explorer for AI-assisted engineering,
mapping any repository into plain Markdown outside your repo and compiling a single
offline `atlas.html`, *so shipped code still feels like yours*.

Zero npm dependencies. Zero external CDNs. Zero files added to your team repo.

<img alt="vibedebt ontology viewer" src="docs/preview.png" width="100%" />

## Quick start

Requires Node.js 22+.

```bash
git clone https://github.com/SeungJin051/vibedebt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup
cd /path/to/repo && node ~/.vibedebt/plugin/bin/vibedebt.mjs bootstrap && node ~/.vibedebt/plugin/bin/vibedebt.mjs
```

Or try the offline MCP Gateway demo directly: `npm run demo`

## Documentation

Learn all about vibedebt with the following resources:

* [Installation & Sync](./INSTALL.md) — Antigravity, Claude Code, Codex, Cursor, MCP server, Obsidian & private Git sync
* [CLI, MCP & Shortcuts Reference](./docs/reference.md) — Commands, viewer shortcuts, atlas layout, and deterministic invariants
* [Live Demo Atlas](./examples/mcp-gateway-demo/repos/demo-mcp-gateway/atlas.html) — Self-contained offline HTML example

<hr>

<img alt="vibedebt cartographer emblem" src="docs/emblem.jpg" width="320" />

> Technical debt lives in the codebase,<br>
> vibe debt lives in your head.<br>
> Plain Markdown outside the repo,<br>
> one offline atlas to see the whole system.

Released under the [MIT License](./LICENSE).
