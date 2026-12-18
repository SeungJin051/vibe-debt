#!/usr/bin/env node
/**
 * Deterministic safe note writer/merger for vibedebt Atlas notes.
 *
 * Guarantees:
 * 1. Zero-footprint: refuses to write inside the target git repository.
 * 2. Prove-it: verifies every source_files path exists on disk in the repo.
 * 3. Human-note safety: updates ONLY frontmatter managed fields and the block
 *    between <!-- vibedebt:auto:start --> and <!-- vibedebt:auto:end -->.
 *    Refuses to overwrite existing notes with missing or malformed markers.
 * 4. Link integrity: audits [[Wikilinks]] against existing repo + concept notes.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AUTO_END_MARKER,
  AUTO_START_MARKER,
  extractWikilinks,
  parseFrontmatter,
  replaceAutoBlock,
  serializeFrontmatter,
} from './lib/frontmatter.mjs';
import { getHeadShortSha, sanitizeSlug } from './lib/git.mjs';
import { isSubPath, resolveRepoContext } from './config.mjs';

const VALID_TYPES = new Set(['architecture', 'flow', 'module', 'concept']);

function normalizeNoteKey(name) {
  return String(name).replace(/\.md$/i, '').trim().toLowerCase();
}

export function collectKnownNoteKeys(repoAtlasDir, conceptsDir) {
  const keys = new Set();

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        const base = entry.name.replace(/\.md$/i, '');
        keys.add(normalizeNoteKey(base));
        const rel = path.relative(repoAtlasDir, full).replace(/\\/g, '/').replace(/\.md$/i, '');
        if (!rel.startsWith('..')) {
          keys.add(normalizeNoteKey(rel));
        }
      }
    }
  }

  walk(repoAtlasDir);
  walk(conceptsDir);
  return keys;
}

export function resolveNoteFilePath({ type, slug, title, repoAtlasDir, conceptsDir }) {
  if (!VALID_TYPES.has(type)) {
    throw new Error(`Invalid note type "${type}". Must be one of: architecture, flow, module, concept.`);
  }

  if (type === 'architecture') {
    return path.join(repoAtlasDir, '00-Architecture.md');
  }

  if (type === 'concept') {
    const rawName = (title || slug || '').trim();
    if (!rawName) {
      throw new Error('Concept notes require --title or --slug.');
    }
    const safeFileName = rawName.replace(/[<>:"/\\|?*]+/g, '-').trim();
    return path.join(conceptsDir, `${safeFileName}.md`);
  }

  const safeSlug = sanitizeSlug(slug || title);
  if (!safeSlug) {
    throw new Error(`${type} notes require --slug or --title.`);
  }
  const subDir = type === 'flow' ? 'flows' : 'modules';
  return path.join(repoAtlasDir, subDir, `${safeSlug}.md`);
}

function buildInitialBody({ type, title, autoContent }) {
  const heading = title || (type === 'architecture' ? 'Architecture Overview' : 'Untitled Note');
  const humanTemplate =
    type === 'concept'
      ? [
          '## My Notes & Trade-offs',
          '<!-- Write your own mental model, trade-offs, or interview talking points here. vibedebt never overwrites below the auto block. -->',
        ].join('\n')
      : [
          '## My Notes & Trade-offs',
          '<!-- Write why this exists, rejected alternatives, or personal notes. vibedebt never overwrites this section. -->',
          '',
          '## Guardrails',
          '<!-- Add bullet rules here (e.g., "- Do not call legacyFetch() here"). These are injected into future agent sessions. -->',
        ].join('\n');

  return `# ${heading}\n\n${AUTO_START_MARKER}\n${autoContent.trim()}\n${AUTO_END_MARKER}\n\n${humanTemplate}\n`;
}

/**
 * Sync (create or safely merge) a single vibedebt Atlas note.
 */
export function syncNote({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  type,
  slug = '',
  title = '',
  layer = [],
  sourceFiles = [],
  tags = [],
  autoContent = '',
  allowMissingFiles = false,
  allowInsideRepo = false,
} = {}) {
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
  });

  if (!allowInsideRepo && isSubPath(ctx.repoRoot, ctx.atlasDir)) {
    throw new Error(
      `Zero-footprint guard: refusing to write Atlas (${ctx.atlasDir}) inside repository (${ctx.repoRoot}).`
    );
  }

  const normalizedSourceFiles = [...new Set(sourceFiles.map((f) => f.trim().replace(/\\/g, '/')).filter(Boolean))];

  // Prove-it check: verify every source_files entry exists on disk in repoRoot.
  if (type !== 'concept' && !allowMissingFiles && normalizedSourceFiles.length > 0) {
    const missing = normalizedSourceFiles.filter(
      (relFile) => !fs.existsSync(path.join(ctx.repoRoot, relFile))
    );
    if (missing.length > 0) {
      throw new Error(
        `Source file verification failed — files do not exist in ${ctx.repoRoot}: ${missing.join(', ')}`
      );
    }
  }

  const notePath = resolveNoteFilePath({
    type,
    slug,
    title,
    repoAtlasDir: ctx.repoAtlasDir,
    conceptsDir: ctx.conceptsDir,
  });

  fs.mkdirSync(path.dirname(notePath), { recursive: true });

  const today = new Date().toISOString().slice(0, 10);
  const headCommit = type === 'concept' ? '' : getHeadShortSha(ctx.repoRoot);

  const normalizedLayers = [...new Set(layer.map((l) => l.trim().toLowerCase()).filter(Boolean))];
  const normalizedTags = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];

  let action = 'created';
  let finalMarkdown = '';

  if (fs.existsSync(notePath)) {
    action = 'updated';
    const existingRaw = fs.readFileSync(notePath, 'utf8');
    const parsed = parseFrontmatter(existingRaw);

    const mergedBody = replaceAutoBlock(parsed.body, autoContent);
    const mergedData = {
      ...parsed.data,
      vibedebt_type: type,
      ...(type !== 'concept' ? { repo: ctx.repoSlug } : {}),
      ...(normalizedLayers.length > 0 ? { layer: normalizedLayers } : {}),
      ...(type !== 'concept' ? { source_files: normalizedSourceFiles } : {}),
      ...(headCommit ? { source_commit: headCommit } : {}),
      updated_at: today,
      ...(normalizedTags.length > 0 ? { tags: normalizedTags } : {}),
    };

    finalMarkdown = serializeFrontmatter(mergedData, mergedBody);
  } else {
    const initialData = {
      vibedebt_type: type,
      ...(type !== 'concept' ? { repo: ctx.repoSlug } : {}),
      ...(normalizedLayers.length > 0 ? { layer: normalizedLayers } : {}),
      ...(type !== 'concept' ? { source_files: normalizedSourceFiles } : {}),
      ...(headCommit ? { source_commit: headCommit } : {}),
      updated_at: today,
      ...(normalizedTags.length > 0 ? { tags: normalizedTags } : {}),
    };

    const initialBody = buildInitialBody({ type, title, autoContent });
    finalMarkdown = serializeFrontmatter(initialData, initialBody);
  }

  fs.writeFileSync(notePath, finalMarkdown, 'utf8');

  const knownKeys = collectKnownNoteKeys(ctx.repoAtlasDir, ctx.conceptsDir);
  const links = extractWikilinks(finalMarkdown);
  const unresolvedLinks = links.filter((link) => !knownKeys.has(normalizeNoteKey(link)));

  return {
    action,
    notePath,
    repoSlug: ctx.repoSlug,
    sourceCommit: headCommit,
    sourceFilesCount: normalizedSourceFiles.length,
    links,
    unresolvedLinks,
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

function readStdinSync() {
  if (process.stdin.isTTY) return '';
  return fs.readFileSync(0, 'utf8');
}

function splitCsv(value) {
  if (!value || typeof value !== 'string') return [];
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  try {
    const autoContent = args['body-file']
      ? fs.readFileSync(path.resolve(args['body-file']), 'utf8')
      : typeof args.body === 'string'
        ? args.body
        : readStdinSync();

    if (!autoContent.trim()) {
      throw new Error('No auto-block content provided. Pass --body-file <path>, --body "...", or pipe via stdin.');
    }

    const result = syncNote({
      repoPath: args.repo || process.cwd(),
      atlasDir: args.atlas || args.vault || '',
      repoSlug: args['repo-slug'] || '',
      type: args.type,
      slug: args.slug || '',
      title: args.title || '',
      layer: splitCsv(args.layer),
      sourceFiles: splitCsv(args['source-files']),
      tags: splitCsv(args.tags),
      autoContent,
      allowMissingFiles: Boolean(args['allow-missing-files']),
      allowInsideRepo: Boolean(args['allow-inside-repo']),
    });

    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
