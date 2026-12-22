#!/usr/bin/env node
/**
 * Comprehension-debt status manager for vibedebt Atlas notes.
 * Transitions notes between `draft` (AI-generated / unreviewed) and `verified`
 * (reviewed & owned by the engineer) without modifying a single byte of body text.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  appendGuardrailToBody,
  appendTakeawayToBody,
  extractGuardrails,
  extractTitle,
  parseFrontmatter,
  serializeFrontmatter,
} from './lib/frontmatter.mjs';
import { normalizeKey, runCli, walkMarkdown } from './lib/shared.mjs';
import { resolveRepoContext } from './config.mjs';

function collectCandidateNotes(ctx, includeConcepts = true) {
  const files = [...walkMarkdown(ctx.repoAtlasDir)];
  if (includeConcepts) files.push(...walkMarkdown(ctx.conceptsDir));
  return files;
}

function findMatchingNote(ctx, target) {
  const needle = normalizeKey(target);
  const candidates = collectCandidateNotes(ctx, true);

  // Fast pass: match by slug / relative path without reading files from disk
  for (const filePath of candidates) {
    const base = path.basename(filePath, '.md');
    const relRepo = path.relative(ctx.repoAtlasDir, filePath).replace(/\\/g, '/');
    const relConcepts = path.relative(ctx.conceptsDir, filePath).replace(/\\/g, '/');
    if (
      normalizeKey(base) === needle ||
      normalizeKey(relRepo) === needle ||
      normalizeKey(`concepts/${relConcepts}`) === needle
    ) {
      return filePath;
    }
  }

  // Fallback pass: match by H1 title inside markdown
  for (const filePath of candidates) {
    const base = path.basename(filePath, '.md');
    const { body } = parseFrontmatter(fs.readFileSync(filePath, 'utf8'));
    if (normalizeKey(extractTitle(body, base)) === needle) return filePath;
  }

  return null;
}

function updateNoteStatusFile(notePath, nextStatus) {
  const raw = fs.readFileSync(notePath, 'utf8');
  const { data, body } = parseFrontmatter(raw);
  const today = new Date().toISOString().slice(0, 10);

  const nextData = { ...data, status: nextStatus };
  if (nextStatus === 'verified') nextData.verified_at = today;
  else delete nextData.verified_at;

  fs.writeFileSync(notePath, serializeFrontmatter(nextData, body), 'utf8');

  return {
    notePath,
    slug: path.basename(notePath, '.md'),
    title: extractTitle(body, path.basename(notePath, '.md')),
    status: nextStatus,
    verifiedAt: nextData.verified_at || null,
  };
}

function resolveTargetNote(repoPath, atlasDir, repoSlug, target) {
  if (!target || !target.trim()) throw new Error('Provide a target note slug or title.');
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
  });
  const notePath = findMatchingNote(ctx, target);
  if (!notePath) {
    throw new Error(`Could not find Atlas note matching "${target}" in ${ctx.atlasDir}.`);
  }
  return { ctx, notePath };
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
    if (files.length === 0) throw new Error(`No Atlas notes found in ${ctx.repoAtlasDir}.`);
    const updated = files.map((filePath) => updateNoteStatusFile(filePath, nextStatus));
    return { repoSlug: ctx.repoSlug, status: nextStatus, updatedCount: updated.length, updated };
  }

  if (!target || !target.trim()) {
    throw new Error('Provide a note slug/title to verify, or pass --all.');
  }

  const notePath = findMatchingNote(ctx, target);
  if (!notePath) {
    throw new Error(`Could not find Atlas note matching "${target}" in ${ctx.atlasDir}.`);
  }

  const record = updateNoteStatusFile(notePath, nextStatus);
  return { repoSlug: ctx.repoSlug, status: nextStatus, updatedCount: 1, updated: [record] };
}

/**
 * Append a single guardrail rule to a note's ## Guardrails section without touching auto-blocks.
 */
export function addGuardrail({ repoPath = process.cwd(), atlasDir = '', repoSlug = '', target = '', rule = '' } = {}) {
  const { ctx, notePath } = resolveTargetNote(repoPath, atlasDir, repoSlug, target);
  const { data, body } = parseFrontmatter(fs.readFileSync(notePath, 'utf8'));
  const nextBody = appendGuardrailToBody(body, rule, ctx.language);
  fs.writeFileSync(notePath, serializeFrontmatter(data, nextBody), 'utf8');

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
  const { ctx, notePath } = resolveTargetNote(repoPath, atlasDir, repoSlug, target);
  const { data, body } = parseFrontmatter(fs.readFileSync(notePath, 'utf8'));
  const nextBody = summary && summary.trim() ? appendTakeawayToBody(body, summary, ctx.language) : body;

  const nextData = { ...data };
  if (verify) {
    nextData.status = 'verified';
    nextData.verified_at = new Date().toISOString().slice(0, 10);
  }

  fs.writeFileSync(notePath, serializeFrontmatter(nextData, nextBody), 'utf8');

  return {
    repoSlug: ctx.repoSlug,
    notePath,
    slug: path.basename(notePath, '.md'),
    status: nextData.status || 'draft',
    verifiedAt: nextData.verified_at || null,
  };
}

runCli(import.meta.url, (args) =>
  verifyNote({
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || args.vault || '',
    repoSlug: args['repo-slug'] || '',
    target: args.target || args._[0] || '',
    all: Boolean(args.all),
    includeConcepts: Boolean(args['include-concepts']),
    unverify: Boolean(args.unverify || args.draft),
  })
);
