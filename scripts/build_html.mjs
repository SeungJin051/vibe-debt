#!/usr/bin/env node
/**
 * Zero-dependency compiler: Markdown Atlas -> self-contained interactive atlas.html.
 * Produces a Claude-Artifact-style single HTML file with no external CDN requests,
 * layered SVG architecture graph, flow explorer, concept backlinks, and guardrail drawer.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractGuardrails,
  extractHumanSections,
  extractTitle,
  extractWikilinks,
  parseFrontmatter,
  splitAutoBlock,
} from './lib/frontmatter.mjs';
import { checkStale } from './check_stale.mjs';
import { resolveRepoContext } from './config.mjs';

function normalizeKey(value) {
  return String(value).replace(/\.md$/i, '').trim().toLowerCase();
}

function walkMarkdown(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  function walk(curr) {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(full);
      }
    }
  }
  walk(dir);
  return out.sort();
}

function escapeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function extractSummaryLine(autoMarkdown, fallbackTitle) {
  const lines = autoMarkdown.split('\n').map((l) => l.trim());
  for (const line of lines) {
    if (!line || line.startsWith('#') || line.startsWith('```') || line.startsWith('|') || line.startsWith('<!--')) {
      continue;
    }
    const clean = line.replace(/^[-*]\s+/, '').replace(/^\d+\.\s+/, '').replace(/\*\*/g, '');
    if (clean.length > 8) {
      return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
    }
  }
  return fallbackTitle;
}

export function loadAtlasDataset({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  skipStale = false,
} = {}) {
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
  });

  let staleMap = new Map();
  let headCommit = '';
  if (!skipStale && fs.existsSync(ctx.repoRoot)) {
    try {
      const staleReport = checkStale({
        repoPath: ctx.repoRoot,
        atlasDir: ctx.atlasDir,
        repoSlug: ctx.repoSlug,
      });
      headCommit = staleReport.headCommit || '';
      for (const item of staleReport.staleNotes) {
        staleMap.set(item.relativePath, item);
      }
    } catch {
      staleMap = new Map();
    }
  }

  const repoFiles = walkMarkdown(ctx.repoAtlasDir);
  const conceptFiles = walkMarkdown(ctx.conceptsDir);

  const nodes = [];
  const keyToId = new Map();

  function parseNoteFile(filePath, isConcept) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const { data, body } = parseFrontmatter(raw);
    const baseName = path.basename(filePath, '.md');
    const relPath = isConcept
      ? `concepts/${baseName}.md`
      : path.relative(ctx.repoAtlasDir, filePath).replace(/\\/g, '/');

    const type =
      data.vibedebt_type ||
      (isConcept
        ? 'concept'
        : relPath.startsWith('flows/')
          ? 'flow'
          : relPath.startsWith('modules/')
            ? 'module'
            : 'architecture');

    const title = extractTitle(body, baseName);
    const parts = splitAutoBlock(body);
    const autoMarkdown = parts ? parts.auto : body;
    const humanMarkdown = extractHumanSections(body);
    const guardrails = extractGuardrails(body);
    const links = extractWikilinks(body);
    const layers = Array.isArray(data.layer)
      ? data.layer.map((l) => String(l).toLowerCase())
      : isConcept
        ? ['concept']
        : [];
    const sourceFiles = Array.isArray(data.source_files) ? data.source_files : [];
    const tags = Array.isArray(data.tags) ? data.tags : [];
    const staleInfo = staleMap.get(relPath) || null;

    const id = isConcept ? `concept:${baseName}` : `${type}:${baseName}`;

    const node = {
      id,
      slug: baseName,
      relPath,
      type,
      title,
      summary: extractSummaryLine(autoMarkdown, title),
      layers,
      tags,
      sourceFiles,
      sourceCommit: data.source_commit || '',
      updatedAt: data.updated_at || '',
      stale: Boolean(staleInfo),
      staleReasons: staleInfo ? staleInfo.reasons : [],
      changedFiles: staleInfo ? staleInfo.changedFiles : [],
      missingFiles: staleInfo ? staleInfo.missingFiles : [],
      autoMarkdown,
      humanMarkdown,
      guardrails,
      rawLinks: links,
    };

    nodes.push(node);
    keyToId.set(normalizeKey(baseName), id);
    keyToId.set(normalizeKey(title), id);
    keyToId.set(normalizeKey(relPath), id);
  }

  for (const f of repoFiles) parseNoteFile(f, false);
  for (const f of conceptFiles) parseNoteFile(f, true);

  const edgeSet = new Set();
  const edges = [];
  const unresolvedLinks = [];

  for (const node of nodes) {
    node.outgoingIds = [];
    node.incomingIds = [];
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  for (const node of nodes) {
    for (const link of node.rawLinks) {
      const targetId = keyToId.get(normalizeKey(link));
      if (!targetId) {
        unresolvedLinks.push({ from: node.title, link });
        continue;
      }
      if (targetId === node.id) continue;
      const edgeKey = `${node.id}->${targetId}`;
      if (!edgeSet.has(edgeKey)) {
        edgeSet.add(edgeKey);
        edges.push({ source: node.id, target: targetId });
        node.outgoingIds.push(targetId);
        nodeById.get(targetId).incomingIds.push(node.id);
      }
    }
  }

  // Keep only concepts that are either linked from this repo or all concepts if repo has none yet.
  const linkedConceptIds = new Set(
    edges
      .flatMap((e) => [e.source, e.target])
      .filter((id) => id.startsWith('concept:'))
  );

  const filteredNodes = nodes.filter(
    (n) => n.type !== 'concept' || linkedConceptIds.size === 0 || linkedConceptIds.has(n.id)
  );
  const keptIds = new Set(filteredNodes.map((n) => n.id));
  const filteredEdges = edges.filter((e) => keptIds.has(e.source) && keptIds.has(e.target));

  return {
    generatedAt: new Date().toISOString(),
    repoSlug: ctx.repoSlug,
    repoAtlasDir: ctx.repoAtlasDir,
    headCommit,
    stats: {
      total: filteredNodes.length,
      flows: filteredNodes.filter((n) => n.type === 'flow').length,
      modules: filteredNodes.filter((n) => n.type === 'module').length,
      concepts: filteredNodes.filter((n) => n.type === 'concept').length,
      stale: filteredNodes.filter((n) => n.stale).length,
      guardrails: filteredNodes.reduce((sum, n) => sum + n.guardrails.length, 0),
    },
    unresolvedLinks,
    nodes: filteredNodes,
    edges: filteredEdges,
  };
}

export function renderAtlasHtml(dataset) {
  const safeJson = escapeJsonForScript(dataset);
  const titleText = `${dataset.repoSlug} — vibedebt Atlas`;

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${titleText.replace(/</g, '&lt;')}</title>
<style>
  :root {
    --bg: #0b0e14;
    --bg-elev: #121722;
    --bg-card: #161d2b;
    --bg-hover: #1d2638;
    --border: #253047;
    --border-strong: #374769;
    --text: #e6edf7;
    --text-muted: #93a2bd;
    --text-dim: #66758f;
    --accent: #6ea8fe;
    --accent-soft: rgba(110, 168, 254, 0.14);
    --fe: #38bdf8;
    --boundary: #a78bfa;
    --be: #34d399;
    --concept: #f59e0b;
    --stale: #fb7185;
    --stale-bg: rgba(251, 113, 133, 0.14);
    --warn-bg: rgba(245, 158, 11, 0.12);
    --warn-border: rgba(245, 158, 11, 0.35);
    --code-bg: #0d121c;
    --shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
    --font-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
    --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  [data-theme="light"] {
    --bg: #f6f8fc;
    --bg-elev: #ffffff;
    --bg-card: #ffffff;
    --bg-hover: #eef3fb;
    --border: #dce3f0;
    --border-strong: #b9c7df;
    --text: #162033;
    --text-muted: #52627d;
    --text-dim: #7f8ea8;
    --accent: #2563eb;
    --accent-soft: rgba(37, 99, 235, 0.1);
    --fe: #0284c7;
    --boundary: #7c3aed;
    --be: #059669;
    --concept: #d97706;
    --stale: #e11d48;
    --stale-bg: rgba(225, 29, 72, 0.1);
    --warn-bg: rgba(245, 158, 11, 0.1);
    --warn-border: rgba(217, 119, 6, 0.35);
    --code-bg: #f1f5f9;
    --shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-sans);
    -webkit-font-smoothing: antialiased;
  }
  .app {
    display: grid;
    grid-template-rows: auto auto 1fr;
    height: 100vh;
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 12px 20px;
    background: var(--bg-elev);
    border-bottom: 1px solid var(--border);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .logo {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    background: linear-gradient(135deg, var(--fe), var(--boundary));
    display: grid;
    place-items: center;
    font-weight: 800;
    font-size: 13px;
    color: #fff;
    flex-shrink: 0;
  }
  .brand-title {
    font-weight: 700;
    font-size: 15px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .brand-sub {
    font-size: 12px;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }
  .stats-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .stat-pill {
    font-size: 12px;
    padding: 4px 9px;
    border-radius: 999px;
    background: var(--bg-card);
    border: 1px solid var(--border);
    color: var(--text-muted);
    font-family: var(--font-mono);
  }
  .stat-pill strong { color: var(--text); }
  .stat-pill.stale-pill {
    border-color: var(--stale);
    color: var(--stale);
    background: var(--stale-bg);
  }
  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 20px;
    background: var(--bg-elev);
    border-bottom: 1px solid var(--border);
    flex-wrap: wrap;
  }
  .tabs {
    display: flex;
    gap: 6px;
  }
  .tab-btn, .chip-btn, .icon-btn {
    border: 1px solid var(--border);
    background: var(--bg-card);
    color: var(--text-muted);
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .tab-btn:hover, .chip-btn:hover, .icon-btn:hover {
    border-color: var(--border-strong);
    color: var(--text);
    background: var(--bg-hover);
  }
  .tab-btn.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }
  .filters {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .chip-btn {
    padding: 5px 10px;
    border-radius: 999px;
    font-size: 12px;
  }
  .chip-btn.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
  }
  .search-input {
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--text);
    padding: 6px 11px;
    border-radius: 8px;
    font-size: 12.5px;
    width: 220px;
    outline: none;
  }
  .search-input:focus { border-color: var(--accent); }
  .workspace {
    display: grid;
    grid-template-columns: 1fr 440px;
    min-height: 0;
    overflow: hidden;
  }
  @media (max-width: 1024px) {
    .workspace { grid-template-columns: 1fr; grid-template-rows: 1fr 45%; }
  }
  .stage {
    position: relative;
    overflow: auto;
    padding: 18px 20px;
  }
  .graph-wrap {
    min-height: 100%;
    background: var(--bg-elev);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 16px;
    box-shadow: var(--shadow);
    overflow: auto;
  }
  .lane-legend {
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
    margin-bottom: 12px;
    font-size: 12px;
    color: var(--text-muted);
  }
  .dot {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    margin-right: 5px;
    vertical-align: middle;
  }
  svg.atlas-svg {
    width: 100%;
    min-width: 820px;
    display: block;
  }
  .graph-edge {
    fill: none;
    stroke: var(--border-strong);
    stroke-width: 1.6;
    opacity: 0.55;
    transition: opacity 0.15s, stroke 0.15s, stroke-width 0.15s;
  }
  .graph-edge.dim { opacity: 0.12; }
  .graph-edge.highlight {
    stroke: var(--accent);
    stroke-width: 2.5;
    opacity: 1;
  }
  .graph-node { cursor: pointer; transition: opacity 0.15s; }
  .graph-node.dim { opacity: 0.25; }
  .graph-node rect.card {
    fill: var(--bg-card);
    stroke: var(--border-strong);
    stroke-width: 1.4;
    rx: 10;
    transition: stroke 0.15s, stroke-width 0.15s, fill 0.15s;
  }
  .graph-node:hover rect.card {
    fill: var(--bg-hover);
    stroke: var(--accent);
  }
  .graph-node.selected rect.card {
    stroke: var(--accent);
    stroke-width: 2.4;
    fill: var(--bg-hover);
  }
  .node-title {
    fill: var(--text);
    font-size: 12.5px;
    font-weight: 700;
  }
  .node-meta {
    fill: var(--text-muted);
    font-size: 10.5px;
    font-family: var(--font-mono);
  }
  .lane-header {
    fill: var(--text-dim);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .card-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    gap: 14px;
  }
  .list-card {
    background: var(--bg-elev);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 14px 16px;
    cursor: pointer;
    transition: border-color 0.15s, transform 0.12s;
  }
  .list-card:hover { border-color: var(--accent); transform: translateY(-1px); }
  .list-card.selected { border-color: var(--accent); background: var(--bg-hover); }
  .list-card h3 { margin: 6px 0 6px; font-size: 14.5px; }
  .list-card p { margin: 0; font-size: 12.5px; color: var(--text-muted); line-height: 1.5; }
  .badge-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .badge {
    font-size: 10.5px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-family: var(--font-mono);
  }
  .badge-fe { background: rgba(56, 189, 248, 0.16); color: var(--fe); }
  .badge-boundary { background: rgba(167, 139, 250, 0.16); color: var(--boundary); }
  .badge-be { background: rgba(52, 211, 153, 0.16); color: var(--be); }
  .badge-concept { background: rgba(245, 158, 11, 0.16); color: var(--concept); }
  .badge-type { background: var(--bg-card); border: 1px solid var(--border); color: var(--text-muted); }
  .badge-stale { background: var(--stale-bg); color: var(--stale); border: 1px solid rgba(251, 113, 133, 0.4); }
  .inspector {
    border-left: 1px solid var(--border);
    background: var(--bg-elev);
    overflow-y: auto;
    padding: 18px 20px 32px;
  }
  .inspector-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 10px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border);
  }
  .inspector h2 { margin: 8px 0 4px; font-size: 18px; line-height: 1.3; }
  .inspector .meta-line {
    font-size: 11.5px;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }
  .section { margin-top: 18px; }
  .section-label {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-dim);
    margin-bottom: 8px;
  }
  .chip-list { display: flex; flex-wrap: wrap; gap: 6px; }
  .link-chip {
    border: 1px solid var(--border-strong);
    background: var(--bg-card);
    color: var(--accent);
    border-radius: 7px;
    padding: 4px 9px;
    font-size: 12px;
    cursor: pointer;
    font-weight: 600;
  }
  .link-chip:hover { background: var(--accent-soft); border-color: var(--accent); }
  .guardrail-box {
    background: var(--warn-bg);
    border: 1px solid var(--warn-border);
    border-radius: 10px;
    padding: 12px 14px;
  }
  .guardrail-box ul { margin: 0; padding-left: 18px; }
  .guardrail-box li { font-size: 13px; line-height: 1.55; margin-bottom: 4px; }
  .human-box {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 14px;
    font-size: 13px;
    line-height: 1.6;
  }
  .md-body { font-size: 13px; line-height: 1.6; color: var(--text); }
  .md-body h2, .md-body h3 { font-size: 13.5px; margin: 14px 0 6px; color: var(--text); }
  .md-body p { margin: 6px 0; }
  .md-body ul, .md-body ol { margin: 6px 0; padding-left: 20px; }
  .md-body li { margin-bottom: 4px; }
  .md-body code {
    font-family: var(--font-mono);
    font-size: 11.8px;
    background: var(--code-bg);
    padding: 1.5px 5px;
    border-radius: 5px;
    border: 1px solid var(--border);
  }
  .md-body pre {
    background: var(--code-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px 12px;
    overflow-x: auto;
    font-size: 11.8px;
    font-family: var(--font-mono);
    line-height: 1.5;
  }
  .md-body pre code { border: none; padding: 0; background: transparent; }
  .md-body table {
    width: 100%;
    border-collapse: collapse;
    margin: 8px 0;
    font-size: 12px;
  }
  .md-body th, .md-body td {
    border: 1px solid var(--border);
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
  }
  .md-body th { background: var(--bg-card); color: var(--text-muted); font-weight: 700; }
  .inline-wikilink {
    color: var(--accent);
    text-decoration: underline;
    text-decoration-style: dotted;
    cursor: pointer;
    font-weight: 600;
  }
  .file-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .file-item {
    font-family: var(--font-mono);
    font-size: 11.8px;
    background: var(--code-bg);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 5px 8px;
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .file-item.changed { border-color: var(--stale); color: var(--stale); }
  .empty-state {
    padding: 40px 20px;
    text-align: center;
    color: var(--text-muted);
    font-size: 14px;
  }
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="brand">
      <div class="logo">VD</div>
      <div>
        <div class="brand-title" id="repoTitle"></div>
        <div class="brand-sub" id="repoSub"></div>
      </div>
    </div>
    <div class="stats-row" id="statsRow"></div>
  </header>

  <div class="toolbar">
    <div class="tabs">
      <button class="tab-btn active" data-tab="graph">Architecture Graph</button>
      <button class="tab-btn" data-tab="flows">Execution Flows</button>
      <button class="tab-btn" data-tab="concepts">Concepts &amp; Backlinks</button>
    </div>
    <div class="filters">
      <button class="chip-btn active" data-filter="all">All</button>
      <button class="chip-btn" data-filter="fe">FE</button>
      <button class="chip-btn" data-filter="boundary">Boundary</button>
      <button class="chip-btn" data-filter="be">BE</button>
      <button class="chip-btn" data-filter="stale">Stale</button>
      <input class="search-input" id="searchInput" type="search" placeholder="Filter nodes, files, tags..." />
      <button class="icon-btn" id="themeBtn" title="Toggle light/dark theme">Theme</button>
    </div>
  </div>

  <div class="workspace">
    <main class="stage" id="stage"></main>
    <aside class="inspector" id="inspector"></aside>
  </div>
</div>

<script id="atlas-data" type="application/json">${safeJson}</script>
<script>
(() => {
  const DATA = JSON.parse(document.getElementById('atlas-data').textContent);
  const nodeById = new Map(DATA.nodes.map((n) => [n.id, n]));
  const keyLookup = new Map();
  for (const n of DATA.nodes) {
    keyLookup.set(n.slug.toLowerCase(), n.id);
    keyLookup.set(n.title.toLowerCase(), n.id);
    keyLookup.set(n.relPath.replace(/\\.md$/i, '').toLowerCase(), n.id);
  }

  let state = {
    tab: 'graph',
    filter: 'all',
    search: '',
    selectedId:
      (DATA.nodes.find((n) => n.type === 'flow') ||
       DATA.nodes.find((n) => n.type === 'architecture') ||
       DATA.nodes[0] || {}).id || null,
    hoveredId: null,
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function layerColor(node) {
    if (node.type === 'concept') return 'var(--concept)';
    if (node.layers.includes('fe') && !node.layers.includes('be')) return 'var(--fe)';
    if (node.layers.includes('boundary')) return 'var(--boundary)';
    if (node.layers.includes('be')) return 'var(--be)';
    return 'var(--accent)';
  }

  function laneIndex(node) {
    if (node.type === 'concept') return 3;
    if (node.type === 'flow') return 1;
    if (node.type === 'architecture') return 0;
    if (node.layers.includes('fe') && !node.layers.includes('be')) return 0;
    if (node.layers.includes('boundary')) return 1;
    return 2;
  }

  function matchesFilter(node) {
    if (state.filter === 'stale' && !node.stale) return false;
    if (['fe', 'boundary', 'be'].includes(state.filter) && !node.layers.includes(state.filter)) {
      return false;
    }
    if (state.search) {
      const q = state.search.toLowerCase();
      const hay = [
        node.title,
        node.slug,
        node.summary,
        ...node.tags,
        ...node.sourceFiles,
        ...node.guardrails,
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function formatInline(text) {
    let out = esc(text);
    out = out.replace(/\\\`([^\\\`]+)\\\`/g, '<code>$1</code>');
    out = out.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
    out = out.replace(/\\[\\[([^\\]|#]+)(?:#[^\\]|]+)?(?:\\|([^\\]]+))?\\]\\]/g, (_, target, alias) => {
      const label = alias || target;
      const targetId = keyLookup.get(target.trim().toLowerCase());
      if (targetId) {
        return '<span class="inline-wikilink" data-jump="' + esc(targetId) + '">' + esc(label) + '</span>';
      }
      return '<code>' + esc(label) + '</code>';
    });
    return out;
  }

  function renderMarkdown(md) {
    if (!md || !md.trim()) return '';
    const lines = md.replace(/\\r\\n/g, '\\n').split('\\n');
    let html = '';
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i += 1; continue; }

      if (line.trim().startsWith('\`\`\`')) {
        const lang = line.trim().slice(3).trim();
        const codeLines = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('\`\`\`')) {
          codeLines.push(lines[i]);
          i += 1;
        }
        i += 1;
        html += '<pre data-lang="' + esc(lang) + '"><code>' + esc(codeLines.join('\\n')) + '</code></pre>';
        continue;
      }

      if (/^#{1,3}\\s+/.test(line)) {
        const level = line.match(/^(#{1,3})/)[1].length;
        const content = line.replace(/^#{1,3}\\s+/, '');
        html += '<h' + Math.min(level + 1, 3) + '>' + formatInline(content) + '</h' + Math.min(level + 1, 3) + '>';
        i += 1;
        continue;
      }

      if (line.includes('|') && i + 1 < lines.length && /^\\s*\\|?[\\s:-]+\\|/.test(lines[i + 1])) {
        const headers = line.split('|').map((c) => c.trim()).filter(Boolean);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          rows.push(lines[i].split('|').map((c) => c.trim()).filter(Boolean));
          i += 1;
        }
        html += '<table><thead><tr>' + headers.map((h) => '<th>' + formatInline(h) + '</th>').join('') + '</tr></thead><tbody>';
        for (const row of rows) {
          html += '<tr>' + row.map((c) => '<td>' + formatInline(c) + '</td>').join('') + '</tr>';
        }
        html += '</tbody></table>';
        continue;
      }

      if (/^\\s*[-*]\\s+/.test(line)) {
        html += '<ul>';
        while (i < lines.length && /^\\s*[-*]\\s+/.test(lines[i])) {
          html += '<li>' + formatInline(lines[i].replace(/^\\s*[-*]\\s+/, '')) + '</li>';
          i += 1;
        }
        html += '</ul>';
        continue;
      }

      if (/^\\s*\\d+\\.\\s+/.test(line)) {
        html += '<ol>';
        while (i < lines.length && /^\\s*\\d+\\.\\s+/.test(lines[i])) {
          html += '<li>' + formatInline(lines[i].replace(/^\\s*\\d+\\.\\s+/, '')) + '</li>';
          i += 1;
        }
        html += '</ol>';
        continue;
      }

      html += '<p>' + formatInline(line) + '</p>';
      i += 1;
    }

    return html;
  }

  function renderHeader() {
    document.getElementById('repoTitle').textContent = DATA.repoSlug;
    document.getElementById('repoSub').textContent =
      (DATA.headCommit ? 'HEAD ' + DATA.headCommit + ' · ' : '') +
      'Zero-footprint Atlas · updated ' + DATA.generatedAt.slice(0, 10);

    const pills = [
      '<span class="stat-pill"><strong>' + DATA.stats.flows + '</strong> flows</span>',
      '<span class="stat-pill"><strong>' + DATA.stats.modules + '</strong> modules</span>',
      '<span class="stat-pill"><strong>' + DATA.stats.concepts + '</strong> concepts</span>',
      '<span class="stat-pill"><strong>' + DATA.stats.guardrails + '</strong> guardrails</span>',
    ];
    if (DATA.stats.stale > 0) {
      pills.push('<span class="stat-pill stale-pill"><strong>' + DATA.stats.stale + '</strong> stale</span>');
    }
    document.getElementById('statsRow').innerHTML = pills.join('');
  }

  function renderGraphView() {
    const visible = DATA.nodes.filter(matchesFilter);
    if (visible.length === 0) {
      return '<div class="empty-state">No Atlas nodes match the current filter.</div>';
    }

    const laneNames = ['FE / Entry', 'Flows & Boundary', 'BE / Core', 'Concepts (Evergreen)'];
    const lanes = [[], [], [], []];
    for (const n of visible) {
      lanes[laneIndex(n)].push(n);
    }

    const colW = 240;
    const nodeW = 205;
    const nodeH = 66;
    const gapY = 22;
    const padX = 24;
    const padY = 44;

    const maxRows = Math.max(1, ...lanes.map((l) => l.length));
    const width = padX * 2 + colW * 4;
    const height = Math.max(380, padY + maxRows * (nodeH + gapY) + 28);

    const pos = new Map();
    lanes.forEach((laneNodes, col) => {
      laneNodes.forEach((node, row) => {
        pos.set(node.id, {
          x: padX + col * colW,
          y: padY + row * (nodeH + gapY),
        });
      });
    });

    const activeId = state.hoveredId || state.selectedId;
    const connectedSet = new Set();
    if (activeId) {
      connectedSet.add(activeId);
      for (const e of DATA.edges) {
        if (e.source === activeId) connectedSet.add(e.target);
        if (e.target === activeId) connectedSet.add(e.source);
      }
    }

    const svgParts = [
      '<div class="graph-wrap">',
      '<div class="lane-legend">',
      '<span><i class="dot" style="background:var(--fe)"></i>FE</span>',
      '<span><i class="dot" style="background:var(--boundary)"></i>Flow / Boundary</span>',
      '<span><i class="dot" style="background:var(--be)"></i>BE</span>',
      '<span><i class="dot" style="background:var(--concept)"></i>Concept</span>',
      '<span><i class="dot" style="background:var(--stale)"></i>Stale</span>',
      '</div>',
      '<svg class="atlas-svg" viewBox="0 0 ' + width + ' ' + height + '" height="' + height + '">',
      '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="var(--border-strong)" /></marker><marker id="arrow-hi" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" /></marker></defs>',
    ];

    laneNames.forEach((label, col) => {
      const x = padX + col * colW;
      svgParts.push('<text class="lane-header" x="' + x + '" y="22">' + esc(label) + '</text>');
    });

    for (const e of DATA.edges) {
      const a = pos.get(e.source);
      const b = pos.get(e.target);
      if (!a || !b) continue;
      const sameCol = a.x === b.x;
      let d;
      if (sameCol) {
        const x1 = a.x + nodeW;
        const y1 = a.y + nodeH / 2;
        const x2 = b.x + nodeW;
        const y2 = b.y + nodeH / 2;
        const bend = x1 + 28;
        d = 'M ' + x1 + ' ' + y1 + ' C ' + bend + ' ' + y1 + ', ' + bend + ' ' + y2 + ', ' + x2 + ' ' + y2;
      } else {
        const forward = a.x < b.x;
        const x1 = forward ? a.x + nodeW : a.x;
        const y1 = a.y + nodeH / 2;
        const x2 = forward ? b.x : b.x + nodeW;
        const y2 = b.y + nodeH / 2;
        const mid = (x1 + x2) / 2;
        d = 'M ' + x1 + ' ' + y1 + ' C ' + mid + ' ' + y1 + ', ' + mid + ' ' + y2 + ', ' + x2 + ' ' + y2;
      }

      const isHi = activeId && (e.source === activeId || e.target === activeId);
      const cls = isHi ? 'graph-edge highlight' : activeId ? 'graph-edge dim' : 'graph-edge';
      svgParts.push(
        '<path class="' + cls + '" d="' + d + '" marker-end="url(#' + (isHi ? 'arrow-hi' : 'arrow') + ')" />'
      );
    }

    for (const node of visible) {
      const p = pos.get(node.id);
      const isSelected = node.id === state.selectedId;
      const isDim = activeId && !connectedSet.has(node.id);
      const titleTrim = node.title.length > 24 ? node.title.slice(0, 23) + '…' : node.title;
      const meta = node.type.toUpperCase() + (node.sourceFiles.length ? ' · ' + node.sourceFiles.length + ' files' : '') + (node.guardrails.length ? ' · ⚠ ' + node.guardrails.length : '');

      svgParts.push(
        '<g class="graph-node ' + (isSelected ? 'selected ' : '') + (isDim ? 'dim' : '') + '" data-node-id="' + esc(node.id) + '" transform="translate(' + p.x + ',' + p.y + ')">',
        '<rect class="card" width="' + nodeW + '" height="' + nodeH + '" />',
        '<rect x="0" y="0" width="5" height="' + nodeH + '" rx="2.5" fill="' + layerColor(node) + '" />',
        '<text class="node-title" x="15" y="27">' + esc(titleTrim) + '</text>',
        '<text class="node-meta" x="15" y="47">' + esc(meta) + '</text>',
        node.stale
          ? '<circle cx="' + (nodeW - 14) + '" cy="14" r="5" fill="var(--stale)"><title>Stale: source files changed</title></circle>'
          : '',
        '</g>'
      );
    }

    svgParts.push('</svg></div>');
    return svgParts.join('');
  }

  function renderCardGrid(typeFilter) {
    const items = DATA.nodes.filter((n) => n.type === typeFilter && matchesFilter(n));
    if (items.length === 0) {
      return '<div class="empty-state">No ' + typeFilter + ' notes match the current filter.</div>';
    }
    return '<div class="card-grid">' + items.map((n) => {
      const badges = [
        ...n.layers.map((l) => '<span class="badge badge-' + esc(l) + '">' + esc(l) + '</span>'),
        n.stale ? '<span class="badge badge-stale">stale</span>' : '',
        n.type === 'concept'
          ? '<span class="badge badge-type">' + n.incomingIds.length + ' backlinks</span>'
          : '<span class="badge badge-type">' + n.sourceFiles.length + ' files</span>',
      ].join('');
      return (
        '<div class="list-card ' + (n.id === state.selectedId ? 'selected' : '') + '" data-node-id="' + esc(n.id) + '">' +
        '<div class="badge-row">' + badges + '</div>' +
        '<h3>' + esc(n.title) + '</h3>' +
        '<p>' + esc(n.summary) + '</p>' +
        '</div>'
      );
    }).join('') + '</div>';
  }

  function renderInspector() {
    const el = document.getElementById('inspector');
    const node = nodeById.get(state.selectedId);
    if (!node) {
      el.innerHTML = '<div class="empty-state">Select a node to inspect flows, code anchors, and guardrails.</div>';
      return;
    }

    const badges = [
      '<span class="badge badge-type">' + esc(node.type) + '</span>',
      ...node.layers.map((l) => '<span class="badge badge-' + esc(l) + '">' + esc(l) + '</span>'),
      node.stale ? '<span class="badge badge-stale">stale</span>' : '',
    ].join('');

    const incomingChips = node.incomingIds
      .map((id) => nodeById.get(id))
      .filter(Boolean)
      .map((n) => '<button class="link-chip" data-jump="' + esc(n.id) + '">← ' + esc(n.title) + '</button>')
      .join('');

    const outgoingChips = node.outgoingIds
      .map((id) => nodeById.get(id))
      .filter(Boolean)
      .map((n) => '<button class="link-chip" data-jump="' + esc(n.id) + '">→ ' + esc(n.title) + '</button>')
      .join('');

    const guardrailsHtml = node.guardrails.length
      ? '<div class="section"><div class="section-label">Legacy Guardrails (Injected on SessionStart)</div><div class="guardrail-box"><ul>' +
        node.guardrails.map((g) => '<li>' + formatInline(g) + '</li>').join('') +
        '</ul></div></div>'
      : '';

    const humanHtml = node.humanMarkdown
      ? '<div class="section"><div class="section-label">My Notes &amp; Trade-offs</div><div class="human-box md-body">' +
        renderMarkdown(node.humanMarkdown) +
        '</div></div>'
      : '';

    const filesHtml = node.sourceFiles.length
      ? '<div class="section"><div class="section-label">Anchored Source Files</div><ul class="file-list">' +
        node.sourceFiles.map((f) => {
          const isChanged = node.changedFiles.includes(f) || node.missingFiles.includes(f);
          const tag = node.missingFiles.includes(f) ? 'deleted' : node.changedFiles.includes(f) ? 'changed' : '';
          return '<li class="file-item ' + (isChanged ? 'changed' : '') + '"><span>' + esc(f) + '</span>' + (tag ? '<span>' + tag + '</span>' : '') + '</li>';
        }).join('') +
        '</ul></div>'
      : '';

    el.innerHTML =
      '<div class="inspector-head">' +
        '<div>' +
          '<div class="badge-row">' + badges + '</div>' +
          '<h2>' + esc(node.title) + '</h2>' +
          '<div class="meta-line">' + esc(node.relPath) + (node.sourceCommit ? ' · @' + esc(node.sourceCommit) : '') + '</div>' +
        '</div>' +
        '<button class="icon-btn" id="copyBtn">Copy MD</button>' +
      '</div>' +
      guardrailsHtml +
      (incomingChips || outgoingChips
        ? '<div class="section"><div class="section-label">Relationships</div><div class="chip-list">' + incomingChips + outgoingChips + '</div></div>'
        : '') +
      '<div class="section"><div class="section-label">Mapped Structure</div><div class="md-body">' + renderMarkdown(node.autoMarkdown) + '</div></div>' +
      humanHtml +
      filesHtml;

    const copyBtn = document.getElementById('copyBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        try {
          const mdText = ['# ' + node.title, node.autoMarkdown, node.humanMarkdown].filter(Boolean).join('\\n\\n');
          await navigator.clipboard.writeText(mdText);
          copyBtn.textContent = 'Copied';
          setTimeout(() => { copyBtn.textContent = 'Copy MD'; }, 1400);
        } catch {
          copyBtn.textContent = 'Unavailable';
        }
      });
    }
  }

  function render() {
    renderHeader();
    const stage = document.getElementById('stage');
    if (state.tab === 'graph') stage.innerHTML = renderGraphView();
    else if (state.tab === 'flows') stage.innerHTML = renderCardGrid('flow');
    else stage.innerHTML = renderCardGrid('concept');
    renderInspector();
    bindInteractiveEvents();
  }

  function bindInteractiveEvents() {
    document.querySelectorAll('[data-node-id]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedId = el.getAttribute('data-node-id');
        render();
      });
      if (el.classList.contains('graph-node')) {
        el.addEventListener('mouseenter', () => {
          state.hoveredId = el.getAttribute('data-node-id');
          updateGraphHighlight();
        });
        el.addEventListener('mouseleave', () => {
          state.hoveredId = null;
          updateGraphHighlight();
        });
      }
    });

    document.querySelectorAll('[data-jump]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedId = el.getAttribute('data-jump');
        render();
      });
    });
  }

  function updateGraphHighlight() {
    const activeId = state.hoveredId || state.selectedId;
    const connected = new Set();
    if (activeId) {
      connected.add(activeId);
      for (const e of DATA.edges) {
        if (e.source === activeId) connected.add(e.target);
        if (e.target === activeId) connected.add(e.source);
      }
    }
    document.querySelectorAll('.graph-node').forEach((g) => {
      const id = g.getAttribute('data-node-id');
      g.classList.toggle('dim', Boolean(activeId && !connected.has(id)));
    });
    const edgeEls = document.querySelectorAll('.graph-edge');
    let idx = 0;
    const visibleIds = new Set(DATA.nodes.filter(matchesFilter).map((n) => n.id));
    for (const e of DATA.edges) {
      if (!visibleIds.has(e.source) || !visibleIds.has(e.target)) continue;
      const el = edgeEls[idx++];
      if (!el) break;
      const isHi = Boolean(activeId && (e.source === activeId || e.target === activeId));
      el.classList.toggle('highlight', isHi);
      el.classList.toggle('dim', Boolean(activeId && !isHi));
      el.setAttribute('marker-end', 'url(#' + (isHi ? 'arrow-hi' : 'arrow') + ')');
    }
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.tab = btn.getAttribute('data-tab');
      render();
    });
  });

  document.querySelectorAll('.chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.filter = btn.getAttribute('data-filter');
      render();
    });
  });

  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.search = e.target.value.trim();
    render();
  });

  document.getElementById('themeBtn').addEventListener('click', () => {
    const html = document.documentElement;
    html.setAttribute('data-theme', html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  render();
})();
</script>
</body>
</html>
`;
}

export function buildAtlasHtml({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  outputPath = '',
  skipStale = false,
} = {}) {
  const dataset = loadAtlasDataset({ repoPath, atlasDir, repoSlug, skipStale });
  const html = renderAtlasHtml(dataset);
  const outPath = outputPath
    ? path.resolve(outputPath)
    : path.join(dataset.repoAtlasDir, 'atlas.html');

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, 'utf8');

  return {
    outputPath: outPath,
    repoSlug: dataset.repoSlug,
    stats: dataset.stats,
    unresolvedLinks: dataset.unresolvedLinks,
  };
}

function parseCliArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  try {
    const result = buildAtlasHtml({
      repoPath: args.repo || process.cwd(),
      atlasDir: args.atlas || args.vault || '',
      repoSlug: args['repo-slug'] || '',
      outputPath: args.out || '',
      skipStale: Boolean(args['skip-stale']),
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
