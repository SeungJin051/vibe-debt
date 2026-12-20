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
  splitAutoBlock,
} from './lib/frontmatter.mjs';
import { getHeadShortSha, sanitizeSlug } from './lib/git.mjs';
import { isSubPath, resolveRepoContext } from './config.mjs';

const VALID_TYPES = new Set([
  'architecture',
  'flow',
  'module',
  'infra',
  'schema',
  'pipeline',
  'concept',
]);
const VALID_STATUSES = new Set(['draft', 'verified']);

const TYPE_SUBDIRS = {
  flow: 'flows',
  module: 'modules',
  infra: 'infra',
  schema: 'schemas',
  pipeline: 'pipelines',
};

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
    throw new Error(
      `Invalid note type "${type}". Must be one of: architecture, flow, module, infra, schema, pipeline, concept.`
    );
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
  const subDir = TYPE_SUBDIRS[type] || 'modules';
  return path.join(repoAtlasDir, subDir, `${safeSlug}.md`);
}

function buildInitialBody({ type, title, autoContent, language = 'en' }) {
  const heading = title || (type === 'architecture' ? 'Architecture Overview' : 'Untitled Note');
  let humanTemplate;
  if (language === 'ko') {
    humanTemplate =
      type === 'concept'
        ? [
            '## 내 메모 & 트레이드오프',
            '<!-- 개인 이해 요약, 트레이드오프, 면접 설명 포인트를 적어두세요. 자동 영역 바깥은 절대 덮어쓰지 않습니다. -->',
          ].join('\n')
        : [
            '## 내 메모 & 트레이드오프',
            '<!-- 설계 이유나 포기한 대안을 적어두세요. 자동 영역 바깥은 절대 덮어쓰지 않습니다. -->',
            '',
            '## 레거시 주의점 (Guardrails)',
            '<!-- 여기에 적은 불릿 규칙은 다음 세션 시작 시 에이전트에게 자동 주입됩니다. -->',
          ].join('\n');
  } else {
    humanTemplate =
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
  }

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
  provider = '',
  engine = '',
  region = '',
  env = '',
  trigger = '',
  sourceFiles = [],
  tags = [],
  status = '',
  language = '',
  autoContent = '',
  allowMissingFiles = false,
  allowInsideRepo = false,
} = {}) {
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
    language: language || undefined,
  });

  if (status && !VALID_STATUSES.has(status)) {
    throw new Error(`Invalid status "${status}". Must be "draft" or "verified".`);
  }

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
  if (normalizedLayers.length === 0 && (type === 'infra' || type === 'schema' || type === 'pipeline')) {
    normalizedLayers.push('infra');
  }
  const normalizedTags = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];

  const extraMeta = {
    ...(provider ? { provider: provider.trim() } : {}),
    ...(engine ? { engine: engine.trim() } : {}),
    ...(region ? { region: region.trim() } : {}),
    ...(env ? { env: env.trim() } : {}),
    ...(trigger ? { trigger: trigger.trim() } : {}),
  };

  let action = 'created';
  let finalMarkdown = '';
  let finalStatus = status || 'draft';

  if (fs.existsSync(notePath)) {
    action = 'updated';
    const existingRaw = fs.readFileSync(notePath, 'utf8');
    const parsed = parseFrontmatter(existingRaw);
    const prevParts = splitAutoBlock(parsed.body);
    const autoChanged = !prevParts || prevParts.auto !== autoContent.trim();

    const mergedBody = replaceAutoBlock(parsed.body, autoContent);

    if (status) {
      finalStatus = status;
    } else if (autoChanged) {
      // Underlying auto-mapped architecture changed -> reopen as draft until reviewed.
      finalStatus = 'draft';
    } else {
      finalStatus = parsed.data.status || 'draft';
    }

    const mergedData = {
      ...parsed.data,
      vibedebt_type: type,
      status: finalStatus,
      ...(type !== 'concept' ? { repo: ctx.repoSlug } : {}),
      ...(normalizedLayers.length > 0 ? { layer: normalizedLayers } : {}),
      ...extraMeta,
      ...(type !== 'concept' ? { source_files: normalizedSourceFiles } : {}),
      ...(headCommit ? { source_commit: headCommit } : {}),
      updated_at: today,
      ...(normalizedTags.length > 0 ? { tags: normalizedTags } : {}),
    };

    if (finalStatus === 'verified') {
      mergedData.verified_at = parsed.data.verified_at || today;
    } else {
      delete mergedData.verified_at;
    }

    finalMarkdown = serializeFrontmatter(mergedData, mergedBody);
  } else {
    const initialData = {
      vibedebt_type: type,
      status: finalStatus,
      ...(type !== 'concept' ? { repo: ctx.repoSlug } : {}),
      ...(normalizedLayers.length > 0 ? { layer: normalizedLayers } : {}),
      ...extraMeta,
      ...(type !== 'concept' ? { source_files: normalizedSourceFiles } : {}),
      ...(headCommit ? { source_commit: headCommit } : {}),
      updated_at: today,
      ...(finalStatus === 'verified' ? { verified_at: today } : {}),
      ...(normalizedTags.length > 0 ? { tags: normalizedTags } : {}),
    };

    const initialBody = buildInitialBody({ type, title, autoContent, language: ctx.language });
    finalMarkdown = serializeFrontmatter(initialData, initialBody);
  }

  fs.writeFileSync(notePath, finalMarkdown, 'utf8');

  const links = extractWikilinks(finalMarkdown);
  let unresolvedLinks = [];
  if (links.length > 0) {
    const knownKeys = collectKnownNoteKeys(ctx.repoAtlasDir, ctx.conceptsDir);
    unresolvedLinks = links.filter((link) => !knownKeys.has(normalizeNoteKey(link)));
  }

  return {
    action,
    notePath,
    repoSlug: ctx.repoSlug,
    language: ctx.language,
    status: finalStatus,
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
      language: args.lang || args.language || '',
      type: args.type,
      slug: args.slug || '',
      title: args.title || '',
      layer: splitCsv(args.layer),
      provider: typeof args.provider === 'string' ? args.provider : '',
      engine: typeof args.engine === 'string' ? args.engine : '',
      region: typeof args.region === 'string' ? args.region : '',
      env: typeof args.env === 'string' ? args.env : '',
      trigger: typeof args.trigger === 'string' ? args.trigger : '',
      sourceFiles: splitCsv(args['source-files']),
      tags: splitCsv(args.tags),
      status: typeof args.status === 'string' ? args.status : '',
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
