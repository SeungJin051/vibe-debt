# Installing `vibedebt`

`vibedebt` ships as plain Agent Skills, rules, a `SessionStart` hook, and zero-dependency Node.js 22+ ESM scripts (`.mjs`). No `npm install` or binary compilation is required.

---

## 1. Antigravity (`agy` CLI / App / IDE)

Install directly as a native Antigravity plugin (loads `plugin.json`, `hooks.json`, `rules/AGENTS.md`, and all 3 skills globally without touching any team repo):

```bash
agy plugin install https://github.com/SeungJin051/vibedebt
```

Or install manually into your machine-local global config:

```bash
git clone https://github.com/SeungJin051/vibedebt.git ~/.gemini/config/plugins/vibedebt
```

---

## 2. One-Command Setup for Claude Code / Cursor / Codex / Antigravity

Clone `vibedebt` once to a stable global path and run `setup`:

```bash
git clone https://github.com/SeungJin051/vibedebt.git ~/.vibedebt/plugin
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup
```

`vibedebt setup` automatically detects `~/.gemini`, `~/.claude`, `~/.codex`, and `~/.cursor` on your machine and symlinks the plugin/skills without touching any team repository. You can also target specific agents explicitly:

```bash
node ~/.vibedebt/plugin/bin/vibedebt.mjs setup --agents claude,cursor
```

*(Optional)* Expose the `vibedebt` command globally on your PATH:

```bash
npm link --prefix ~/.local ~/.vibedebt/plugin
```

---

## 3. Syncing Your Atlas Across Machines (Local + Remote Agents)

By default, your Atlas is stored at `~/.vibedebt/atlas/`.

### Option A — Personal Private Git Repo (Recommended for Local + Remote)
Turn your Atlas directory into a private GitHub repository:

```bash
mkdir -p ~/.vibedebt/atlas
git -C ~/.vibedebt/atlas init
git -C ~/.vibedebt/atlas remote add origin git@github.com:<you>/my-vibedebt-atlas.git
```

Now both your laptop and remote cloud agent sessions can share the exact same Markdown notes and `concepts/` knowledge base while keeping team repos completely untouched.

### Option B — Optional Obsidian Compatibility
If you already use Obsidian, simply point `vibedebt init` at a subfolder inside your Vault:

```bash
node ~/.vibedebt/plugin/bin/vibedebt.mjs init --repo /path/to/company-repo --atlas ~/ObsidianVault/vibedebt
```

All notes use standard YAML frontmatter and `[[Wikilinks]]`, so Obsidian Graph View and Backlinks work automatically alongside `atlas.html`.
