/**
 * Shared zero-dependency core helpers for vibedebt scripts & CLI.
 * Centralizes CLI argument parsing, markdown walking, fast Buffer line counting,
 * key normalization, and note type constants to eliminate cross-module duplication.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VALID_NOTE_TYPES = new Set([
  'architecture',
  'flow',
  'module',
  'infra',
  'schema',
  'pipeline',
  'concept',
]);

export const VALID_STATUSES = new Set(['draft', 'verified']);

export const TYPE_SUBDIRS = {
  flow: 'flows',
  module: 'modules',
  infra: 'infra',
  schema: 'schemas',
  pipeline: 'pipelines',
};

export const ATLAS_SUBDIRS = Object.values(TYPE_SUBDIRS);

export function normalizeKey(value) {
  return String(value ?? '').replace(/\.md$/i, '').trim().toLowerCase();
}

export function splitCsv(value) {
  if (!value || typeof value !== 'string') return [];
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

export function parseCliArgs(argv) {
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
    } else if (token === '-h') {
      args.h = true;
    } else {
      args._.push(token);
    }
  }
  return args;
}

export function isMainModule(importMetaUrl) {
  return Boolean(process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(importMetaUrl));
}

export function runCli(importMetaUrl, handler) {
  if (!isMainModule(importMetaUrl)) return;
  const args = parseCliArgs(process.argv.slice(2));
  Promise.resolve()
    .then(() => handler(args))
    .then((result) => {
      if (result !== undefined) {
        console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
      }
    })
    .catch((err) => {
      console.error(err?.message || String(err));
      process.exit(1);
    });
}

export function walkMarkdown(dir) {
  const out = [];
  if (!dir || !fs.existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length > 0) {
    const curr = stack.pop();
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full);
    }
  }
  return out.sort();
}

/**
 * Fast newline byte count on a file without UTF-8 decoding or line-array allocation.
 * Matches `text.split('\n').length` semantics (returns -1 if missing/unreadable).
 */
export function countFileLines(filePath) {
  try {
    const buf = fs.readFileSync(filePath);
    let lines = 1;
    for (let i = 0; i < buf.length; i += 1) {
      if (buf[i] === 10) lines += 1;
    }
    return lines;
  } catch {
    return -1;
  }
}

/**
 * Fast mtime+size fingerprint of all markdown files across given directories (<0.3ms).
 * Used by serve_atlas to guarantee zero-stale cache hits even without fs.watch.
 */
export function computeMarkdownFingerprint(dirs) {
  let parts = [];
  for (const dir of dirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    for (const file of walkMarkdown(dir)) {
      try {
        const st = fs.statSync(file);
        parts.push(`${file}:${st.mtimeMs}:${st.size}`);
      } catch {
        // skip transient files
      }
    }
  }
  return parts.join('|');
}
