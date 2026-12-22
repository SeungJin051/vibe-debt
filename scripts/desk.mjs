#!/usr/bin/env node
/**
 * Daily comprehension-debt triage dashboard (`vibedebt desk`).
 * Inspired by engineer-ontology's `desk` command: outputs 3 prioritized buckets
 * so developers immediately know what to sync, what to study next, and what to fix:
 *   1. urgentActive: stale notes + guardrails touching active/recent files
 *   2. studyQueue: top 3 unverified draft notes ranked by active touch + flow weight + degree
 *   3. hygiene: deterministic `vibedebt check` summary
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractGuardrails,
  extractTitle,
  extractWikilinks,
  parseFrontmatter,
} from './lib/frontmatter.mjs';
import { getRecentlyCommittedFiles, getWorkingTreeChangedFiles } from './lib/git.mjs';
import { checkAtlas } from './check_atlas.mjs';
import { checkStale } from './check_stale.mjs';
import { resolveRepoContext } from './config.mjs';

function collectRepoNotes(repoAtlasDir) {
  const results = [];
  if (!fs.existsSync(repoAtlasDir)) return results;
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.md')) results.push(full);
    }
  }
  walk(repoAtlasDir);
  return results.sort();
}

function normKey(s) {
  return String(s || '').replace(/\.md$/i, '').trim().toLowerCase();
}

export function buildDesk({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  limit = 3,
} = {}) {
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
  });

  const noteFiles = collectRepoNotes(ctx.repoAtlasDir);
  const workingTreeFiles = new Set(getWorkingTreeChangedFiles(ctx.repoRoot));
  const recentFiles = new Set(getRecentlyCommittedFiles(ctx.repoRoot, 5));

  const preloadedNotes = [];
  const metaList = [];
  const incomingCounts = new Map();

  for (const notePath of noteFiles) {
    const raw = fs.readFileSync(notePath, 'utf8');
    const { data, body } = parseFrontmatter(raw);
    preloadedNotes.push({ notePath, data, body });

    const relPath = path.relative(ctx.repoAtlasDir, notePath).replace(/\\/g, '/');
    const slug = path.basename(notePath, '.md');
    const title = extractTitle(body, slug);
    const type = typeof data.vibedebt_type === 'string' ? data.vibedebt_type : 'module';
    const status = data.status === 'verified' ? 'verified' : 'draft';
    const generatedBy = typeof data.generated_by === 'string' ? data.generated_by : '';
    const sourceFiles = Array.isArray(data.source_files) ? data.source_files : [];
    const links = extractWikilinks(raw).map((l) => normKey(l));
    const guardrails = extractGuardrails(body);

    for (const target of links) {
      incomingCounts.set(target, (incomingCounts.get(target) || 0) + 1);
    }

    metaList.push({
      relPath,
      slug,
      slugKey: normKey(slug),
      relKey: normKey(relPath),
      title,
      type,
      status,
      generatedBy,
      sourceFiles,
      links,
      guardrails,
    });
  }

  const stale = checkStale({
    ctx,
    preloadedNotes,
    includeUnmapped: true,
  });
  const staleRelSet = new Set(stale.staleNotes.map((s) => s.relativePath));

  const activeGuardrails = [];
  const draftCandidates = [];
  let verifiedCount = 0;

  for (const m of metaList) {
    if (m.status === 'verified') verifiedCount += 1;

    const hitsActive = m.sourceFiles.some((f) => workingTreeFiles.has(f));
    const hitsRecent = !hitsActive && m.sourceFiles.some((f) => recentFiles.has(f));
    const isStale = staleRelSet.has(m.relPath);
    const incoming = (incomingCounts.get(m.slugKey) || 0) + (incomingCounts.get(m.relKey) || 0);
    const degree = incoming + m.links.length;

    if (m.guardrails.length > 0 && (hitsActive || hitsRecent || m.type === 'architecture')) {
      for (const rule of m.guardrails) {
        activeGuardrails.push({
          slug: m.slug,
          title: m.title,
          rule,
          priority: hitsActive ? 'active-diff' : hitsRecent ? 'recent-commit' : 'architecture',
          score: hitsActive ? 3 : hitsRecent ? 2 : 1,
        });
      }
    }

    if (m.status !== 'verified') {
      let score = 0;
      const reasons = [];
      if (hitsActive) {
        score += 5;
        reasons.push('touches working tree');
      } else if (hitsRecent) {
        score += 3;
        reasons.push('touches recent commits');
      }
      if (isStale) {
        score += 2;
        reasons.push('stale');
      }
      if (m.type === 'flow') {
        score += 3;
        reasons.push('execution flow');
      } else if (m.type === 'architecture') {
        score += 3;
        reasons.push('architecture overview');
      }
      if (degree > 0) {
        score += Math.min(4, degree);
        reasons.push(`${degree} graph links`);
      }
      if (m.generatedBy && m.generatedBy !== 'bootstrap') {
        score += 1;
      }

      draftCandidates.push({
        slug: m.slug,
        relativePath: m.relPath,
        title: m.title,
        type: m.type,
        status: m.status,
        generatedBy: m.generatedBy,
        score,
        degree,
        sourceFilesCount: m.sourceFiles.length,
        reasons,
      });
    }
  }

  activeGuardrails.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  draftCandidates.sort((a, b) => b.score - a.score || b.degree - a.degree || a.title.localeCompare(b.title));

  const hygieneReport = checkAtlas({ ctx, strict: false });
  const totalNotes = metaList.length;
  const draftCount = totalNotes - verifiedCount;
  const coveragePct = totalNotes > 0 ? Math.round((verifiedCount / totalNotes) * 100) : 0;

  const unmappedChanged = Array.isArray(stale.unmappedChangedFiles) ? stale.unmappedChangedFiles : [];

  return {
    repoRoot: ctx.repoRoot,
    repoSlug: ctx.repoSlug,
    repoAtlasDir: ctx.repoAtlasDir,
    configured: ctx.configured,
    summary: {
      totalNotes,
      verifiedCount,
      draftCount,
      coveragePct,
      staleCount: stale.staleCount,
      activeGuardrailCount: activeGuardrails.length,
      unmappedRecentFilesCount: unmappedChanged.length,
    },
    urgentActive: {
      staleNotes: stale.staleNotes,
      activeGuardrails: activeGuardrails.slice(0, 8),
      unmappedRecentFiles: unmappedChanged.slice(0, 8),
    },
    studyQueue: draftCandidates.slice(0, Math.max(1, Number(limit) || 3)),
    hygiene: {
      ok: hygieneReport.ok,
      errorCount: hygieneReport.errorCount,
      warningCount: hygieneReport.warningCount,
      topIssues: [...hygieneReport.errors, ...hygieneReport.warnings].slice(0, 6),
    },
  };
}

export function formatDeskReport(desk) {
  const s = desk.summary;
  const lines = [];
  lines.push(
    `vibedebt desk — ${desk.repoSlug} | Understanding: ${s.verifiedCount}/${s.totalNotes} (${s.coveragePct}%) | Stale: ${s.staleCount} | Hygiene: ${desk.hygiene.ok ? 'OK' : `${desk.hygiene.errorCount} err`}`
  );

  lines.push('\n1. Urgent / Active');
  if (desk.urgentActive.staleNotes.length === 0 && desk.urgentActive.activeGuardrails.length === 0) {
    lines.push('  - Clear: no stale notes or active-diff guardrails.');
  } else {
    for (const st of desk.urgentActive.staleNotes.slice(0, 5)) {
      lines.push(`  - [STALE] ${st.title} (${st.relativePath}) — ${st.reasons.join(', ')}`);
    }
    for (const g of desk.urgentActive.activeGuardrails.slice(0, 5)) {
      lines.push(`  - [GUARDRAIL:${g.priority}] ${g.title}: ${g.rule}`);
    }
  }

  lines.push('\n2. Study Queue (Top Comprehension Debt)');
  if (desk.studyQueue.length === 0) {
    lines.push('  - Zero unverified debt! All notes are verified.');
  } else {
    desk.studyQueue.forEach((item, idx) => {
      const why = item.reasons.length > 0 ? ` (${item.reasons.join(', ')})` : '';
      lines.push(`  ${idx + 1}. ${item.title} [${item.type}] -> vibedebt study ${item.slug}${why}`);
    });
  }

  lines.push('\n3. Atlas Hygiene');
  if (desk.hygiene.errorCount === 0 && desk.hygiene.warningCount === 0) {
    lines.push('  - Healthy: 0 errors, 0 warnings.');
  } else {
    lines.push(`  - ${desk.hygiene.errorCount} error(s), ${desk.hygiene.warningCount} warning(s). Run \`vibedebt check\` for details.`);
    for (const issue of desk.hygiene.topIssues.slice(0, 4)) {
      lines.push(`    * ${issue.note} (${issue.code}): ${issue.message}`);
    }
  }

  return lines.join('\n');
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
    const desk = buildDesk({
      repoPath: args.repo || args._[0] || process.cwd(),
      atlasDir: args.atlas || args.vault || '',
      repoSlug: args['repo-slug'] || '',
      limit: args.limit ? Number(args.limit) : 3,
    });
    if (args.json) {
      console.log(JSON.stringify(desk, null, 2));
    } else {
      console.log(formatDeskReport(desk));
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
