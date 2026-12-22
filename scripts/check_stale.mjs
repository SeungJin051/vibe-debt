#!/usr/bin/env node
/**
 * Git-backed staleness detector for vibedebt Atlas notes.
 * Compares each note's source_files + source_commit against git history and
 * working tree changes to pinpoint drifted map nodes and unmapped recent files.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  extractFileLineAnchors,
  extractTitle,
  parseFrontmatter,
  splitAutoBlock,
} from './lib/frontmatter.mjs';
import {
  getDiffFilesSinceChecked,
  getHeadShortSha,
  getRecentlyCommittedFiles,
  getWorkingTreeChangedFiles,
} from './lib/git.mjs';
import { countFileLines, runCli, walkMarkdown } from './lib/shared.mjs';
import { resolveRepoContext } from './config.mjs';

export function checkStale({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  recentCommitWindow = 5,
  includeUnmapped = true,
  ignoreWhitespace = true,
  ctx: providedCtx = null,
  preloadedNotes = null,
} = {}) {
  const ctx =
    providedCtx ||
    resolveRepoContext(repoPath, {
      atlasDir: atlasDir || undefined,
      repoSlug: repoSlug || undefined,
    });

  const headCommit = getHeadShortSha(ctx.repoRoot);
  const workingTreeFiles = new Set(getWorkingTreeChangedFiles(ctx.repoRoot, { ignoreWhitespace }));
  const recentFiles = includeUnmapped
    ? new Set([
        ...workingTreeFiles,
        ...getRecentlyCommittedFiles(ctx.repoRoot, recentCommitWindow),
      ])
    : new Set();

  const entries = preloadedNotes
    ? preloadedNotes
    : walkMarkdown(ctx.repoAtlasDir).map((notePath) => {
        const raw = fs.readFileSync(notePath, 'utf8');
        const { data, body } = parseFrontmatter(raw);
        return { notePath, data, body };
      });

  const diffCache = new Map();
  const existsCache = new Map();
  const lineCountCache = new Map();
  const mappedFiles = new Set();

  const fileExists = (relFile) => {
    if (!existsCache.has(relFile)) {
      existsCache.set(relFile, fs.existsSync(path.join(ctx.repoRoot, relFile)));
    }
    return existsCache.get(relFile);
  };

  const getFileLineCount = (relFile) => {
    if (!lineCountCache.has(relFile)) {
      lineCountCache.set(
        relFile,
        fileExists(relFile) ? countFileLines(path.join(ctx.repoRoot, relFile)) : -1
      );
    }
    return lineCountCache.get(relFile);
  };

  const staleNotes = [];
  const freshNotes = [];

  for (const { notePath, data, body } of entries) {
    const relNotePath = path.relative(ctx.repoAtlasDir, notePath).replace(/\\/g, '/');
    const title = extractTitle(body, path.basename(notePath, '.md'));
    const sourceFiles = Array.isArray(data.source_files) ? data.source_files : [];
    const sourceCommit = typeof data.source_commit === 'string' ? data.source_commit : '';

    for (const file of sourceFiles) mappedFiles.add(file);

    const missingFiles = sourceFiles.filter((relFile) => !fileExists(relFile));

    let committedChanges = [];
    let commitUnknown = false;
    if (sourceCommit && headCommit && sourceCommit !== headCommit) {
      if (!diffCache.has(sourceCommit)) {
        const checked = getDiffFilesSinceChecked(ctx.repoRoot, sourceCommit, { ignoreWhitespace });
        diffCache.set(sourceCommit, { valid: checked.valid, files: new Set(checked.files) });
      }
      const cached = diffCache.get(sourceCommit);
      if (!cached.valid) commitUnknown = true;
      else committedChanges = sourceFiles.filter((f) => cached.files.has(f));
    }

    const dirtyChanges = sourceFiles.filter((f) => workingTreeFiles.has(f));
    const changedFiles = [...new Set([...committedChanges, ...dirtyChanges])];

    // Lightweight anchor check: verify inline `file:line` references are within actual line count
    const autoParts = splitAutoBlock(body);
    const anchors = extractFileLineAnchors(autoParts ? autoParts.auto : body);
    const driftedAnchors = [];
    for (const anchor of anchors) {
      const maxLine = getFileLineCount(anchor.file);
      if (maxLine > 0 && anchor.line > maxLine) {
        driftedAnchors.push({ file: anchor.file, line: anchor.line, maxLine });
      }
    }

    const reasons = [];
    if (missingFiles.length > 0) reasons.push('deleted_source_files');
    if (changedFiles.length > 0) reasons.push('modified_source_files');
    if (driftedAnchors.length > 0) reasons.push('drifted_line_anchors');
    if (commitUnknown && sourceFiles.length > 0) reasons.push('unknown_source_commit');

    const record = {
      notePath,
      relativePath: relNotePath,
      type: data.vibedebt_type || 'unknown',
      title,
      sourceCommit,
      sourceFiles,
      changedFiles,
      missingFiles,
      driftedAnchors,
      reasons,
    };

    (reasons.length > 0 ? staleNotes : freshNotes).push(record);
  }

  const unmappedChangedFiles = includeUnmapped
    ? [...recentFiles].filter((file) => !mappedFiles.has(file) && fileExists(file)).sort()
    : [];

  return {
    configured: ctx.configured,
    repoRoot: ctx.repoRoot,
    repoSlug: ctx.repoSlug,
    repoAtlasDir: ctx.repoAtlasDir,
    headCommit,
    totalNotes: entries.length,
    staleCount: staleNotes.length,
    staleNotes,
    freshNotes,
    unmappedChangedFiles,
  };
}

runCli(import.meta.url, (args) =>
  checkStale({
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || args.vault || '',
    repoSlug: args['repo-slug'] || '',
  })
);
