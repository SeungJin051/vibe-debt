#!/usr/bin/env node
/**
 * Comprehension-debt status manager for vibedebt Atlas notes.
 * Transitions notes between `draft` (AI-generated / unreviewed) and `verified`
 * (reviewed & owned by the engineer) without modifying a single byte of body text.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendGuardrailToBody,
  appendTakeawayToBody,
  extractGuardrails,
  extractTitle,
  parseFrontmatter,
  serializeFrontmatter,
} from './lib/frontmatter.mjs';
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

function collectCandidateNotes(ctx, includeConcepts = true) {
  const files = [...walkMarkdown(ctx.repoAtlasDir)];
  if (includeConcepts) {
    files.push(...walkMarkdown(ctx.conceptsDir));
  }
  return files;
}

function findMatchingNote(ctx, target) {
  const needle = normalizeKey(target);
  const candidates = collectCandidateNotes(ctx, true);

  for (const filePath of candidates) {
    const base = path.basename(filePath, '.md');
    const relRepo = path.relative(ctx.repoAtlasDir, filePath).replace(/\\/g, '/');
    const relConcepts = path.relative(ctx.conceptsDir, filePath).replace(/\\/g, '/');
    const raw = fs.readFileSync(filePath, 'utf8');
    const { body } = parseFrontmatter(raw);
    const title = extractTitle(body, base);

    const keys = [
      normalizeKey(base),
      normalizeKey(title),
      normalizeKey(relRepo),
      normalizeKey(`concepts/${relConcepts}`),
    ];
    if (keys.includes(needle)) {
      return filePath;
    }
  }

  return null;
}

function updateNoteStatusFile(notePath, nextStatus) {
  const raw = fs.readFileSync(notePath, 'utf8');
  const { data, body } = parseFrontmatter(raw);
  const today = new Date().toISOString().slice(0, 10);

  const nextData = {
    ...data,
    status: nextStatus,
  };

  if (nextStatus === 'verified') {
    nextData.verified_at = today;
  } else {
    delete nextData.verified_at;
  }

  const updated = serializeFrontmatter(nextData, body);
  fs.writeFileSync(notePath, updated, 'utf8');

  return {
    notePath,
    slug: path.basename(notePath, '.md'),
    title: extractTitle(body, path.basename(notePath, '.md')),
    status: nextStatus,
    verifiedAt: nextData.verified_at || null,
  };
}

/**
 * Mark one note (by slug/title/relative path) or all repo notes as `verified` (or `draft` if unverify=true).
 */
export function verifyNote({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  target = '',
  all = false,
  includeConcepts = false,
  unverify = false,
} = {}) {
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
  });

  const nextStatus = unverify ? 'draft' : 'verified';

  if (all) {
    const files = collectCandidateNotes(ctx, includeConcepts);
    if (files.length === 0) {
      throw new Error(`No Atlas notes found in ${ctx.repoAtlasDir}.`);
    }
    const updated = files.map((filePath) => updateNoteStatusFile(filePath, nextStatus));
    return {
      repoSlug: ctx.repoSlug,
      status: nextStatus,
      updatedCount: updated.length,
      updated,
    };
  }

  if (!target || !target.trim()) {
    throw new Error('Provide a note slug/title to verify, or pass --all.');
  }

  const notePath = findMatchingNote(ctx, target);
  if (!notePath) {
    throw new Error(`Could not find Atlas note matching "${target}" in ${ctx.atlasDir}.`);
  }

  const record = updateNoteStatusFile(notePath, nextStatus);
  return {
    repoSlug: ctx.repoSlug,
    status: nextStatus,
    updatedCount: 1,
    updated: [record],
  };
}

/**
 * Append a single guardrail rule to a note's ## Guardrails section without touching auto-blocks.
 */
export function addGuardrail({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  target = '',
  rule = '',
} = {}) {
  if (!target || !target.trim()) {
    throw new Error('Provide a target note slug or title.');
  }
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
  });
  const notePath = findMatchingNote(ctx, target);
  if (!notePath) {
    throw new Error(`Could not find Atlas note matching "${target}" in ${ctx.atlasDir}.`);
  }

  const raw = fs.readFileSync(notePath, 'utf8');
  const { data, body } = parseFrontmatter(raw);
  const nextBody = appendGuardrailToBody(body, rule, ctx.language);
  const updated = serializeFrontmatter(data, nextBody);
  fs.writeFileSync(notePath, updated, 'utf8');

  return {
    repoSlug: ctx.repoSlug,
    notePath,
    slug: path.basename(notePath, '.md'),
    guardrails: extractGuardrails(nextBody),
  };
}

/**
 * Append a user's personal takeaway under `## My Notes & Trade-offs` without touching auto-blocks.
 * When verify=true, atomically marks the note `status: verified` in the same write.
 */
export function addTakeaway({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  target = '',
  summary = '',
  verify = false,
} = {}) {
  if (!target || !target.trim()) {
    throw new Error('Provide a target note slug or title.');
  }
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
  });
  const notePath = findMatchingNote(ctx, target);
  if (!notePath) {
    throw new Error(`Could not find Atlas note matching "${target}" in ${ctx.atlasDir}.`);
  }

  const raw = fs.readFileSync(notePath, 'utf8');
  const { data, body } = parseFrontmatter(raw);
  const nextBody = summary && summary.trim()
    ? appendTakeawayToBody(body, summary, ctx.language)
    : body;

  const today = new Date().toISOString().slice(0, 10);
  const nextData = { ...data };
  if (verify) {
    nextData.status = 'verified';
    nextData.verified_at = today;
  }

  const updated = serializeFrontmatter(nextData, nextBody);
  fs.writeFileSync(notePath, updated, 'utf8');

  return {
    repoSlug: ctx.repoSlug,
    notePath,
    slug: path.basename(notePath, '.md'),
    status: nextData.status || 'draft',
    verifiedAt: nextData.verified_at || null,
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
    const result = verifyNote({
      repoPath: args.repo || process.cwd(),
      atlasDir: args.atlas || args.vault || '',
      repoSlug: args['repo-slug'] || '',
      target: args.target || args._[0] || '',
      all: Boolean(args.all),
      includeConcepts: Boolean(args['include-concepts']),
      unverify: Boolean(args.unverify || args.draft),
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
