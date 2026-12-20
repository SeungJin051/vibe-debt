#!/usr/bin/env node
/**
 * Git-backed staleness detector for vibedebt Atlas notes.
 * Compares each note's source_files + source_commit against git history and
 * working tree changes to pinpoint drifted map nodes and unmapped recent files.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractFileLineAnchors,
  extractTitle,
  parseFrontmatter,
  splitAutoBlock,
} from './lib/frontmatter.mjs';
import {
  getDiffFilesSince,
  getHeadShortSha,
  getRecentlyCommittedFiles,
  getWorkingTreeChangedFiles,
  isValidCommit,
} from './lib/git.mjs';
import { resolveRepoContext } from './config.mjs';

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
    : collectRepoNotes(ctx.repoAtlasDir).map((notePath) => {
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
      if (!fileExists(relFile)) {
        lineCountCache.set(relFile, -1);
      } else {
        try {
          const text = fs.readFileSync(path.join(ctx.repoRoot, relFile), 'utf8');
          lineCountCache.set(relFile, text.split('\n').length);
        } catch {
          lineCountCache.set(relFile, -1);
        }
      }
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

    for (const file of sourceFiles) {
      mappedFiles.add(file);
    }

    const missingFiles = sourceFiles.filter((relFile) => !fileExists(relFile));

    let committedChanges = [];
    let commitUnknown = false;
    if (sourceCommit && headCommit && sourceCommit !== headCommit) {
      if (!diffCache.has(sourceCommit)) {
        if (isValidCommit(ctx.repoRoot, sourceCommit)) {
          diffCache.set(sourceCommit, {
            valid: true,
            files: new Set(getDiffFilesSince(ctx.repoRoot, sourceCommit, { ignoreWhitespace })),
          });
        } else {
          diffCache.set(sourceCommit, { valid: false, files: new Set() });
        }
      }
      const cached = diffCache.get(sourceCommit);
      if (!cached.valid) {
        commitUnknown = true;
      } else {
        committedChanges = sourceFiles.filter((f) => cached.files.has(f));
      }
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

    if (reasons.length > 0) {
      staleNotes.push(record);
    } else {
      freshNotes.push(record);
    }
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
    const result = checkStale({
      repoPath: args.repo || process.cwd(),
      atlasDir: args.atlas || args.vault || '',
      repoSlug: args['repo-slug'] || '',
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
