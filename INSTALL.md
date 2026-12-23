# Installing `vibe-debt`

`vibe-debt` ships as a **single stripped Rust binary** (~2.6–2.9 MB compressed) with native `tree-sitter` AST scanning, an embedded 2-pane offline HTML viewer, a built-in stdio MCP server, and 4 embedded AI agent skills. No Node.js, Python, or external runtime is required.

---

## 1. One-Line Install (macOS / Linux — Recommended)

Downloads the prebuilt binary for your OS/arch, installs `vibe-debt` (and `vibedebt` alias) to `~/.local/bin`, and runs `vibe-debt setup` automatically:

```bash
curl -fsSL https://raw.githubusercontent.com/SeungJin051/vibe-debt/main/install.sh | sh
```

### Alternatives
- **From source with Cargo**:
  ```bash
  cargo install --git https://github.com/SeungJin051/vibe-debt.git
  vibe-debt setup
  ```
- **Windows**: Download `vibe-debt-x86_64-pc-windows-msvc.zip` from [GitHub Releases](https://github.com/SeungJin051/vibe-debt/releases), place `vibe-debt.exe` on your `PATH`, and run `vibe-debt setup`.
- **Upgrading later**: Run `vibe-debt update` to fetch the latest GitHub Release and refresh embedded agent skills automatically.

---

## 2. Connect Local AI Agents (`vibe-debt setup`)

`vibe-debt setup` automatically detects `~/.gemini`, `~/.claude`, `~/.codex`, and `~/.cursor` and writes all 4 embedded skills directly from the binary (no broken symlinks, zero files inside team repos):

```bash
vibe-debt setup
# Or target specific agents explicitly:
vibe-debt setup --agents claude,cursor
```

---

## 3. Optional: Connect the Built-in MCP Server

`vibe-debt mcp` runs a stdio JSON-RPC 2.0 MCP server (read-only by default; pass `--write` to unlock batch note writes). Print a ready-to-paste config snippet:

```bash
vibe-debt mcp --print-config claude
vibe-debt mcp --print-config codex
vibe-debt mcp --print-config cursor
vibe-debt mcp --print-config antigravity
```

---

## 4. Syncing Your Atlas Across Machines (Local + Remote Agents)

By default, your Atlas is stored at `~/.vibedebt/atlas/`.

### Option A — Personal Private Git Repo (Recommended)
```bash
mkdir -p ~/.vibedebt/atlas
git -C ~/.vibedebt/atlas init
git -C ~/.vibedebt/atlas remote add origin git@github.com:<you>/my-vibedebt-atlas.git
```

### Option B — Obsidian Vault Compatibility
Point `vibe-debt init` at a subfolder inside your Vault:

```bash
vibe-debt init --repo /path/to/company-repo --atlas ~/ObsidianVault/vibedebt
```

All notes use standard YAML frontmatter and `[[Wikilinks]]`, so Obsidian Graph View and Backlinks work alongside `atlas.html`.
