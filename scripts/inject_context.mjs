#!/usr/bin/env node
/**
 * Antigravity SessionStart hook handler for vibedebt.
 * Reads common hook metadata from stdin, resolves the repo's external Atlas,
 * collects user-written Guardrails and staleness summary, and emits strict
 * SessionStart protojson (`injectSteps`).
 *
 * Always fails open with `{}` when no Atlas is configured for the workspace.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractGuardrails, extractTitle, parseFrontmatter } from './lib/frontmatter.mjs';
import { getRecentlyCommittedFiles, getWorkingTreeChangedFiles } from './lib/git.mjs';
import { checkStale } from './check_stale.mjs';
import { resolveRepoContext } from './config.mjs';

const MAX_GUARDRAILS = 12;

function collectRepoNotes(repoAtlasDir) {
  const results = [];
  if (!fs.existsSync(repoAtlasDir)) return results;

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        results.push(full);
      }
    }
  }

  walk(repoAtlasDir);
  return results.sort();
}

export function buildSessionInjection(payload = {}, overrides = {}) {
  const cwd =
    overrides.repoPath ||
    payload.cwd ||
    (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) ||
    process.cwd();

  const ctx = resolveRepoContext(cwd, {
    atlasDir: overrides.atlasDir,
    repoSlug: overrides.repoSlug,
  });

  if (!ctx.configured || !fs.existsSync(ctx.repoAtlasDir)) {
    return {};
  }

  const noteFiles = collectRepoNotes(ctx.repoAtlasDir);
  if (noteFiles.length === 0) {
    return {};
  }

  const activeFiles = new Set(getWorkingTreeChangedFiles(ctx.repoRoot));
  const recentFiles = new Set(getRecentlyCommittedFiles(ctx.repoRoot, 3));

  const rankedGuardrails = [];
  const draftNotes = [];
  const preloadedNotes = [];
  let verifiedCount = 0;

  for (const notePath of noteFiles) {
    const raw = fs.readFileSync(notePath, 'utf8');
    const { data, body } = parseFrontmatter(raw);
    preloadedNotes.push({ notePath, data, body });
    const slug = path.basename(notePath, '.md');
    const title = extractTitle(body, slug);
    const status = data.status === 'verified' ? 'verified' : 'draft';
    const sourceFiles = Array.isArray(data.source_files) ? data.source_files : [];
    const isArch = data.vibedebt_type === 'architecture' || slug === '00-Architecture';

    if (status === 'verified') {
      verifiedCount += 1;
    } else {
      draftNotes.push({ slug, title });
    }

    const hitsActive = sourceFiles.some((f) => activeFiles.has(f));
    const hitsRecent = !hitsActive && sourceFiles.some((f) => recentFiles.has(f));
    const priority = hitsActive ? 3 : isArch ? 2 : hitsRecent ? 1 : 0;

    const items = extractGuardrails(body);
    for (const item of items) {
      rankedGuardrails.push({
        source: title,
        rule: item,
        priority,
        active: hitsActive,
      });
    }
  }

  rankedGuardrails.sort((a, b) => b.priority - a.priority);
  const guardrails = rankedGuardrails.slice(0, MAX_GUARDRAILS);

  let staleSummary = null;
  try {
    staleSummary = checkStale({
      ctx,
      preloadedNotes,
      includeUnmapped: false,
    });
  } catch {
    staleSummary = null;
  }

  const lines = [
    `[vibedebt] External Atlas active for "${ctx.repoSlug}" (${noteFiles.length} notes, ${verifiedCount} verified / ${draftNotes.length} draft, lang=${ctx.language} at ${ctx.repoAtlasDir}). Zero-footprint rule: never write vibedebt notes inside the repository.`,
  ];

  if (guardrails.length > 0) {
    lines.push('Active Personal Guardrails (prioritized by currently touched files; do not violate or clone listed legacy anti-patterns):');
    for (const g of guardrails) {
      lines.push(`- ${g.active ? '[active] ' : ''}[${g.source}] ${g.rule}`);
    }
  }

  if (draftNotes.length > 0) {
    const sample = draftNotes
      .slice(0, 4)
      .map((n) => `${n.title} (${n.slug})`)
      .join(', ');
    lines.push(
      `Unverified draft notes (${draftNotes.length}): ${sample}. Review atlas.html and run \`vibedebt verify <slug>\` once understood.`
    );
  }

  if (staleSummary && staleSummary.staleCount > 0) {
    const staleTitles = staleSummary.staleNotes
      .slice(0, 5)
      .map((n) => `${n.title} (${n.relativePath})`)
      .join(', ');
    lines.push(
      `Stale Atlas notes (${staleSummary.staleCount}): ${staleTitles}. Run vibedebt-sync after finishing changes if needed.`
    );
  }

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: lines.join('\n'),
        },
      },
    ],
  };
}

function readStdinSync() {
  if (process.stdin.isTTY) return '';
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const raw = readStdinSync().trim();
    const payload = raw ? JSON.parse(raw) : {};
    const output = buildSessionInjection(payload);
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch {
    // Always fail open for user/workspace hooks.
    process.stdout.write('{}\n');
  }
}
