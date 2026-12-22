/**
 * Zero-dependency git helpers for resolving repo metadata and detecting changes.
 * Uses short-TTL per-cwd micro-caching for static repo metadata and single-fork diffs.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const META_TTL_MS = 500;
const rootCache = new Map();
const remoteCache = new Map();

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function splitLines(out) {
  return out ? out.split('\n').map((f) => f.trim()).filter(Boolean) : [];
}

function cachedMeta(cache, key, loader) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < META_TTL_MS && fs.existsSync(key)) {
    return hit.value;
  }
  const value = loader();
  if (cache.size > 64) cache.clear();
  cache.set(key, { at: now, value });
  return value;
}

export function getRepoRoot(cwd) {
  return cachedMeta(rootCache, cwd, () => {
    try {
      return runGit(['rev-parse', '--show-toplevel'], cwd);
    } catch {
      return null;
    }
  });
}

export function getHeadShortSha(cwd) {
  try {
    return runGit(['rev-parse', '--short', 'HEAD'], cwd);
  } catch {
    return '';
  }
}

export function getRemoteOriginUrl(cwd) {
  return cachedMeta(remoteCache, cwd, () => {
    try {
      return runGit(['remote', 'get-url', 'origin'], cwd);
    } catch {
      return '';
    }
  });
}

/**
 * Convert a git remote URL or directory path into a clean, filesystem-safe repo slug.
 */
export function deriveRepoSlug(repoRoot, remoteUrl = '') {
  if (remoteUrl) {
    const cleaned = remoteUrl
      .replace(/\.git$/i, '')
      .replace(/^git@[^:]+:/, '')
      .replace(/^https?:\/\/[^/]+\//, '')
      .replace(/^ssh:\/\/[^/]+\//, '');
    const parts = cleaned.split('/').filter(Boolean);
    const tail = parts.slice(-2).join('--');
    if (tail) return sanitizeSlug(tail);
  }
  return sanitizeSlug(path.basename(repoRoot));
}

export function sanitizeSlug(input) {
  return String(input)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'repo';
}

export function isValidCommit(cwd, commitSha) {
  if (!commitSha) return false;
  try {
    runGit(['cat-file', '-e', `${commitSha}^{commit}`], cwd);
    return true;
  } catch {
    return false;
  }
}

/**
 * Single-fork commit validation + diff file list since `fromCommit`..HEAD.
 * Avoids running `git cat-file` + `git diff` separately on valid commits.
 */
export function getDiffFilesSinceChecked(cwd, fromCommit, { ignoreWhitespace = true } = {}) {
  if (!fromCommit) return { valid: false, files: [] };
  try {
    const args = ignoreWhitespace
      ? ['diff', '-w', '--name-only', `${fromCommit}..HEAD`]
      : ['diff', '--name-only', `${fromCommit}..HEAD`];
    return { valid: true, files: splitLines(runGit(args, cwd)) };
  } catch {
    return { valid: false, files: [] };
  }
}

/**
 * Return files changed between a past commit and HEAD.
 * Ignores whitespace-only formatting churn by default (`-w`).
 */
export function getDiffFilesSince(cwd, fromCommit, opts = {}) {
  return getDiffFilesSinceChecked(cwd, fromCommit, opts).files;
}

/**
 * Return modified, staged, or untracked files in the working tree.
 * When ignoreWhitespace=true, tracked files with only whitespace/formatting changes are excluded.
 */
export function getWorkingTreeChangedFiles(cwd, { ignoreWhitespace = true } = {}) {
  try {
    const out = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (!out.trim()) return [];

    let nonWsTracked = null;
    if (ignoreWhitespace) {
      try {
        nonWsTracked = new Set(splitLines(runGit(['diff', '-w', '--name-only', 'HEAD'], cwd)));
      } catch {
        nonWsTracked = null;
      }
    }

    const files = new Set();
    for (const line of out.split('\n')) {
      if (line.length < 4) continue;
      // Format: XY path or XY old -> new (preserve column 0 space!)
      const status = line.slice(0, 2);
      const filePart = line.slice(3).trim();
      const arrowIdx = filePart.indexOf(' -> ');
      const target = (arrowIdx !== -1 ? filePart.slice(arrowIdx + 4) : filePart).replace(/^"|"$/g, '');
      if (!target) continue;

      const isPureModify = status === ' M' || status === 'M ' || status === 'MM';
      if (ignoreWhitespace && nonWsTracked && isPureModify && !nonWsTracked.has(target)) {
        continue;
      }
      files.add(target);
    }
    return [...files];
  } catch {
    return [];
  }
}

function getLogFileLines(cwd, commitCount) {
  try {
    return splitLines(runGit(['log', '-n', String(commitCount), '--name-only', '--pretty=format:'], cwd));
  } catch {
    return [];
  }
}

/**
 * Return files touched in the last N commits (useful for finding unmapped recent work).
 */
export function getRecentlyCommittedFiles(cwd, commitCount = 5) {
  return [...new Set(getLogFileLines(cwd, commitCount))];
}

/**
 * Return the most frequently modified files over the last N commits.
 */
export function getFileHotspots(cwd, commitCount = 40, limit = 10) {
  const counts = new Map();
  for (const f of getLogFileLines(cwd, commitCount)) {
    counts.set(f, (counts.get(f) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([file, touches]) => ({ file, touches }));
}

/**
 * List git-tracked + non-ignored untracked files quickly using git ls-files.
 */
export function listRepoFilesFast(cwd) {
  try {
    const files = splitLines(runGit(['ls-files', '--cached', '--others', '--exclude-standard'], cwd));
    return files.length > 0 ? files : null;
  } catch {
    return null;
  }
}
