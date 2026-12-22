/**
 * Zero-dependency git helpers for resolving repo metadata and detecting changes.
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function getRepoRoot(cwd) {
  try {
    return runGit(['rev-parse', '--show-toplevel'], cwd);
  } catch {
    return null;
  }
}

export function getHeadShortSha(cwd) {
  try {
    return runGit(['rev-parse', '--short', 'HEAD'], cwd);
  } catch {
    return '';
  }
}

export function getRemoteOriginUrl(cwd) {
  try {
    return runGit(['remote', 'get-url', 'origin'], cwd);
  } catch {
    return '';
  }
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
    if (tail) {
      return sanitizeSlug(tail);
    }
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
 * Return files changed between a past commit and HEAD.
 * Ignores whitespace-only formatting churn by default (`-w`).
 */
export function getDiffFilesSince(cwd, fromCommit, { ignoreWhitespace = true } = {}) {
  if (!isValidCommit(cwd, fromCommit)) {
    return [];
  }
  try {
    const args = ignoreWhitespace
      ? ['diff', '-w', '--name-only', `${fromCommit}..HEAD`]
      : ['diff', '--name-only', `${fromCommit}..HEAD`];
    const out = runGit(args, cwd);
    return out ? out.split('\n').map((f) => f.trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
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
        const diffOut = runGit(['diff', '-w', '--name-only', 'HEAD'], cwd);
        nonWsTracked = new Set(diffOut ? diffOut.split('\n').map((f) => f.trim()).filter(Boolean) : []);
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

/**
 * Return files touched in the last N commits (useful for finding unmapped recent work).
 */
export function getRecentlyCommittedFiles(cwd, commitCount = 5) {
  try {
    const out = runGit(
      ['log', `-n`, String(commitCount), '--name-only', '--pretty=format:'],
      cwd
    );
    if (!out) return [];
    return [...new Set(out.split('\n').map((f) => f.trim()).filter(Boolean))];
  } catch {
    return [];
  }
}

/**
 * Return the most frequently modified files over the last N commits.
 */
export function getFileHotspots(cwd, commitCount = 40, limit = 10) {
  try {
    const out = runGit(
      ['log', `-n`, String(commitCount), '--name-only', '--pretty=format:'],
      cwd
    );
    if (!out) return [];
    const counts = new Map();
    for (const raw of out.split('\n')) {
      const f = raw.trim();
      if (!f) continue;
      counts.set(f, (counts.get(f) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([file, touches]) => ({ file, touches }));
  } catch {
    return [];
  }
}

/**
 * List git-tracked + non-ignored untracked files quickly using git ls-files.
 */
export function listRepoFilesFast(cwd) {
  try {
    const out = runGit(['ls-files', '--cached', '--others', '--exclude-standard'], cwd);
    return out ? out.split('\n').map((f) => f.trim()).filter(Boolean) : null;
  } catch {
    return null;
  }
}
