#!/usr/bin/env node
/**
 * Zero-dependency compiler: Markdown Atlas -> self-contained interactive atlas.html.
 * Produces a monochrome dark-first single HTML file with no external CDN requests,
 * deduplicated layered SVG architecture graph, flow/concept views, and guardrail inspector.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  extractConcepts,
  extractConnectionContracts,
  extractFlowSteps,
  extractGuardrails,
  extractHumanSections,
  extractPipelineStages,
  extractSchemaGraph,
  extractTitle,
  extractWikilinks,
  parseFrontmatter,
  splitAutoBlock,
} from './lib/frontmatter.mjs';
import { renderAtlasHtml } from './lib/atlas_template.mjs';
import { normalizeKey, runCli, walkMarkdown } from './lib/shared.mjs';
import { checkStale } from './check_stale.mjs';
import { resolveRepoContext } from './config.mjs';
import { detectRepoProfile } from './scan_repo.mjs';

export { renderAtlasHtml };

const OVERVIEW_HEADING_RE =
  /^##\s+(?:System\s+Overview|How\s+It\s+Works|Core\s+Mechanism|Overview|Summary|개요|동작\s*원리|요약)/i;

/**
 * Extract the full opening overview paragraph without character truncation so
 * comprehension notes are never cut mid-sentence with "...".
 */
function extractSummaryLine(autoMarkdown, fallbackTitle) {
  const lines = String(autoMarkdown || '').replace(/\r\n/g, '\n').split('\n');

  const collectFirstBlock = (startIdx) => {
    const para = [];
    let inFence = false;
    for (let i = startIdx; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (/^```/.test(trimmed)) {
        inFence = !inFence;
        if (para.length) break;
        continue;
      }
      if (inFence) continue;
      if (!trimmed) {
        if (para.length) break;
        continue;
      }
      if (trimmed.startsWith('<!--')) continue;
      if (trimmed.startsWith('#')) {
        if (para.length) break;
        continue;
      }
      if (trimmed.startsWith('|')) {
        if (para.length) break;
        continue;
      }
      const isBullet = /^(?:[-*]|\d+\.)\s+/.test(trimmed);
      if (isBullet) {
        if (para.length) break;
        const clean = trimmed.replace(/^(?:[-*]|\d+\.)\s+/, '').trim();
        if (clean.length > 8) return clean;
        continue;
      }
      para.push(trimmed);
    }
    return para.join(' ').trim();
  };

  for (let i = 0; i < lines.length; i++) {
    if (OVERVIEW_HEADING_RE.test(lines[i].trim())) {
      const block = collectFirstBlock(i + 1);
      if (block.length > 8) return block;
    }
  }

  const fallbackBlock = collectFirstBlock(0);
  return fallbackBlock.length > 8 ? fallbackBlock : fallbackTitle;
}

export function loadAtlasDataset({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  language = '',
  editorScheme = '',
  liveApi = false,
  skipStale = false,
  ctx: providedCtx = null,
  repoProfile: providedProfile = '',
} = {}) {
  const ctx =
    providedCtx ||
    resolveRepoContext(repoPath, {
      atlasDir: atlasDir || undefined,
      repoSlug: repoSlug || undefined,
      language: language || undefined,
      editorScheme: editorScheme || undefined,
    });

  const repoFiles = walkMarkdown(ctx.repoAtlasDir);
  const conceptFiles = walkMarkdown(ctx.conceptsDir);

  // Read and parse repo notes once, reusing them for both stale checking and HTML dataset assembly.
  const preloadedRepoNotes = repoFiles.map((notePath) => {
    const raw = fs.readFileSync(notePath, 'utf8');
    const { data, body } = parseFrontmatter(raw);
    return { notePath, data, body };
  });

  let staleMap = new Map();
  let headCommit = '';
  if (!skipStale && fs.existsSync(ctx.repoRoot)) {
    try {
      const staleReport = checkStale({
        ctx,
        preloadedNotes: preloadedRepoNotes,
        includeUnmapped: false,
      });
      headCommit = staleReport.headCommit || '';
      for (const item of staleReport.staleNotes) {
        staleMap.set(item.relativePath, item);
      }
    } catch {
      staleMap = new Map();
    }
  }

  const nodes = [];
  const keyToId = new Map();

  function addParsedNote(filePath, data, body, isConcept) {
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
            : relPath.startsWith('infra/')
              ? 'infra'
              : relPath.startsWith('schemas/')
                ? 'schema'
                : relPath.startsWith('pipelines/')
                  ? 'pipeline'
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
        : type === 'infra' || type === 'schema' || type === 'pipeline'
          ? ['infra']
          : [];
    const sourceFiles = Array.isArray(data.source_files) ? data.source_files : [];
    const tags = Array.isArray(data.tags) ? data.tags : [];
    const staleInfo = staleMap.get(relPath) || null;
    const status = data.status === 'verified' ? 'verified' : 'draft';
    const verifiedAt = typeof data.verified_at === 'string' ? data.verified_at : '';
    const generatedBy = typeof data.generated_by === 'string' && data.generated_by.trim() ? data.generated_by.trim() : 'ai';

    const schemaGraph = type === 'schema' ? extractSchemaGraph(autoMarkdown) : null;
    const pipelineStages = type === 'pipeline' ? extractPipelineStages(autoMarkdown) : [];
    const rawFlowSteps = type === 'flow' ? extractFlowSteps(autoMarkdown) : [];
    const rawContracts = extractConnectionContracts(autoMarkdown);
    const concepts = extractConcepts(autoMarkdown);
    const parsedTableCount = schemaGraph ? schemaGraph.tables.length : 0;
    const declaredTableCount = data.table_count ? Number(data.table_count) : 0;
    const tableCount = parsedTableCount || (Number.isFinite(declaredTableCount) ? declaredTableCount : 0);

    const id = isConcept ? `concept:${baseName}` : `${type}:${baseName}`;

    const node = {
      id,
      slug: baseName,
      relPath,
      type,
      status,
      verifiedAt,
      generatedBy,
      title,
      summary: extractSummaryLine(autoMarkdown, title),
      layers,
      provider: typeof data.provider === 'string' ? data.provider : '',
      engine: typeof data.engine === 'string' ? data.engine : '',
      region: typeof data.region === 'string' ? data.region : '',
      env: typeof data.env === 'string' ? data.env : '',
      trigger: typeof data.trigger === 'string' ? data.trigger : '',
      tableCount,
      schemaGraph,
      pipelineStages,
      flowSteps: rawFlowSteps,
      connectionContracts: rawContracts,
      concepts,
      tags,
      sourceFiles,
      sourceCommit: data.source_commit || '',
      updatedAt: data.updated_at || '',
      stale: Boolean(staleInfo),
      staleReasons: staleInfo ? staleInfo.reasons : [],
      changedFiles: staleInfo ? staleInfo.changedFiles : [],
      missingFiles: staleInfo ? staleInfo.missingFiles : [],
      driftedAnchors: staleInfo ? staleInfo.driftedAnchors || [] : [],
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

  for (const { notePath, data, body } of preloadedRepoNotes) {
    addParsedNote(notePath, data, body, false);
  }
  for (const f of conceptFiles) {
    const raw = fs.readFileSync(f, 'utf8');
    const { data, body } = parseFrontmatter(raw);
    addParsedNote(f, data, body, true);
  }

  const edgeSet = new Set();
  const edges = [];
  const unresolvedLinks = [];

  for (const node of nodes) {
    node.outgoingIds = [];
    node.incomingIds = [];
    // Resolve targetId on flowSteps & connectionContracts for direct UI jumping
    node.flowSteps = (node.flowSteps || []).map((st) => ({
      ...st,
      targetId: st.target ? keyToId.get(normalizeKey(st.target)) || '' : '',
    }));
    node.connectionContracts = (node.connectionContracts || []).map((cc) => ({
      ...cc,
      targetId: cc.target ? keyToId.get(normalizeKey(cc.target)) || '' : '',
    }));
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  for (const node of nodes) {
    const contractByTargetId = new Map(
      (node.connectionContracts || [])
        .filter((cc) => cc.targetId)
        .map((cc) => [cc.targetId, cc])
    );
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
        const cc = contractByTargetId.get(targetId) || null;
        edges.push({
          source: node.id,
          target: targetId,
          contract: cc?.contract || '',
          failure: cc?.failure || '',
          anchor: cc?.anchor || '',
        });
        node.outgoingIds.push(targetId);
        nodeById.get(targetId).incomingIds.push(node.id);
      }
    }
  }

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

  const VALID_PROFILES = new Set(['frontend', 'backend', 'fullstack', 'library']);
  const archPreload = preloadedRepoNotes.find((p) => p.data?.vibedebt_type === 'architecture' || path.basename(p.notePath) === '00-Architecture.md');
  const explicitProfile = typeof archPreload?.data?.repo_profile === 'string' ? archPreload.data.repo_profile.trim().toLowerCase() : '';
  let repoProfile = VALID_PROFILES.has(explicitProfile)
    ? explicitProfile
    : VALID_PROFILES.has(providedProfile)
      ? providedProfile
      : '';

  if (!repoProfile && !skipStale && fs.existsSync(ctx.repoRoot)) {
    try {
      repoProfile = detectRepoProfile(ctx.repoRoot);
      const hasRealSchema = filteredNodes.some((n) => n.type === 'schema' && (n.tableCount || 0) > 0);
      const hasBeNode = filteredNodes.some((n) => n.type !== 'architecture' && (n.layers || []).includes('be'));
      if (repoProfile === 'frontend' && hasRealSchema && hasBeNode) {
        repoProfile = 'fullstack';
      }
    } catch {
      repoProfile = '';
    }
  }
  if (!repoProfile) {
    const nonArch = filteredNodes.filter((n) => n.type !== 'architecture');
    const hasFe = nonArch.some((n) => (n.layers || []).includes('fe'));
    const hasBe = nonArch.some((n) => (n.layers || []).includes('be') || (n.type === 'schema' && (n.tableCount || 0) > 0));
    if (hasFe && hasBe) repoProfile = 'fullstack';
    else if (hasFe) repoProfile = 'frontend';
    else if (hasBe) repoProfile = 'backend';
    else repoProfile = 'fullstack';
  }

  return {
    generatedAt: new Date().toISOString(),
    repoRoot: ctx.repoRoot,
    repoSlug: ctx.repoSlug,
    repoAtlasDir: ctx.repoAtlasDir,
    repoProfile,
    language: ctx.language,
    editorScheme: ctx.editorScheme,
    liveApi: Boolean(liveApi),
    headCommit,
    stats: {
      total: filteredNodes.length,
      verified: filteredNodes.filter((n) => n.status === 'verified').length,
      draft: filteredNodes.filter((n) => n.status !== 'verified').length,
      flows: filteredNodes.filter((n) => n.type === 'flow').length,
      modules: filteredNodes.filter((n) => n.type === 'module').length,
      infra: filteredNodes.filter((n) => n.type === 'infra').length,
      schemas: filteredNodes.filter((n) => n.type === 'schema').length,
      pipelines: filteredNodes.filter((n) => n.type === 'pipeline').length,
      tables: filteredNodes.reduce((sum, n) => sum + (n.tableCount || 0), 0),
      concepts: filteredNodes.filter((n) => n.type === 'concept').length,
      stale: filteredNodes.filter((n) => n.stale).length,
      guardrails: filteredNodes.reduce((sum, n) => sum + n.guardrails.length, 0),
    },
    unresolvedLinks,
    nodes: filteredNodes,
    edges: filteredEdges,
  };
}

export function buildAtlasHtml({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  language = '',
  editorScheme = '',
  outputPath = '',
  skipStale = false,
  ctx = null,
  repoProfile = '',
} = {}) {
  const dataset = loadAtlasDataset({
    repoPath,
    atlasDir,
    repoSlug,
    language,
    editorScheme,
    liveApi: false,
    skipStale,
    ctx,
    repoProfile,
  });
  const html = renderAtlasHtml(dataset);
  const outPath = outputPath
    ? path.resolve(outputPath)
    : path.join(dataset.repoAtlasDir, 'atlas.html');

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, 'utf8');

  return {
    outputPath: outPath,
    repoSlug: dataset.repoSlug,
    repoProfile: dataset.repoProfile,
    language: dataset.language,
    stats: dataset.stats,
    unresolvedLinks: dataset.unresolvedLinks,
  };
}

runCli(import.meta.url, (args) =>
  buildAtlasHtml({
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || args.vault || '',
    repoSlug: args['repo-slug'] || '',
    language: args.lang || args.language || '',
    editorScheme: args.editor || '',
    outputPath: args.out || '',
    skipStale: Boolean(args['skip-stale']),
  })
);
