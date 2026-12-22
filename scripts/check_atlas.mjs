#!/usr/bin/env node
/**
 * Deterministic Atlas health & integrity validator (`vibedebt check`).
 * Audits frontmatter schema, auto-block markers, source_files existence,
 * file:line anchors, [[Wikilinks]], secret leaks, orphan modules, and anti-spaghetti density.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  AUTO_END_MARKER,
  AUTO_START_MARKER,
  extractFileLineAnchors,
  extractGuardrails,
  extractTitle,
  extractWikilinks,
  parseFrontmatter,
  splitAutoBlock,
} from './lib/frontmatter.mjs';
import { detectSecrets } from './lib/secrets.mjs';
import {
  countFileLines,
  normalizeKey,
  runCli,
  VALID_NOTE_TYPES,
  VALID_STATUSES,
  walkMarkdown,
} from './lib/shared.mjs';
import { resolveRepoContext } from './config.mjs';
import { collectKnownNoteKeys } from './sync_note.mjs';

export function checkAtlas({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  strict = false,
  maxNotes = 24,
  ctx: providedCtx = null,
} = {}) {
  const ctx =
    providedCtx ||
    resolveRepoContext(repoPath, {
      atlasDir: atlasDir || undefined,
      repoSlug: repoSlug || undefined,
    });

  const noteFiles = walkMarkdown(ctx.repoAtlasDir);
  const knownKeys = collectKnownNoteKeys(ctx.repoAtlasDir, ctx.conceptsDir);

  const errors = [];
  const warnings = [];
  const lineCountCache = new Map();
  const existsCache = new Map();
  const guardrailOwners = new Map();
  const parsedNotes = [];

  const fileExists = (relFile) => {
    if (!existsCache.has(relFile)) {
      existsCache.set(relFile, fs.existsSync(path.join(ctx.repoRoot, relFile)));
    }
    return existsCache.get(relFile);
  };

  const getLineCount = (relFile) => {
    if (!lineCountCache.has(relFile)) {
      lineCountCache.set(
        relFile,
        fileExists(relFile) ? countFileLines(path.join(ctx.repoRoot, relFile)) : -1
      );
    }
    return lineCountCache.get(relFile);
  };

  for (const notePath of noteFiles) {
    const relNote = path.relative(ctx.repoAtlasDir, notePath).replace(/\\/g, '/');
    const slug = path.basename(notePath, '.md');
    const raw = fs.readFileSync(notePath, 'utf8');
    const parsed = parseFrontmatter(raw);
    const title = extractTitle(parsed.body, slug);

    if (!parsed.hasFrontmatter) {
      errors.push({ code: 'missing_frontmatter', note: relNote, message: 'Missing YAML frontmatter block.' });
    }

    const type = typeof parsed.data.vibedebt_type === 'string' ? parsed.data.vibedebt_type : '';
    if (!VALID_NOTE_TYPES.has(type)) {
      errors.push({
        code: 'invalid_type',
        note: relNote,
        message: `Invalid or missing vibedebt_type "${type || '(empty)'}".`,
      });
    }

    const status = typeof parsed.data.status === 'string' ? parsed.data.status : '';
    if (status && !VALID_STATUSES.has(status)) {
      errors.push({
        code: 'invalid_status',
        note: relNote,
        message: `Invalid status "${status}" (expected "draft" or "verified").`,
      });
    }

    const hasStart = parsed.body.includes(AUTO_START_MARKER);
    const hasEnd = parsed.body.includes(AUTO_END_MARKER);
    const autoParts = splitAutoBlock(parsed.body);
    if (!hasStart || !hasEnd || !autoParts) {
      errors.push({
        code: 'broken_markers',
        note: relNote,
        message: `Missing or malformed ${AUTO_START_MARKER} / ${AUTO_END_MARKER} markers.`,
      });
    }

    const sourceFiles = Array.isArray(parsed.data.source_files) ? parsed.data.source_files : [];
    for (const relFile of sourceFiles) {
      if (!fileExists(relFile)) {
        errors.push({
          code: 'missing_source_file',
          note: relNote,
          target: relFile,
          message: `source_files entry does not exist in repo: ${relFile}`,
        });
      }
    }

    const anchors = extractFileLineAnchors(autoParts ? autoParts.auto : parsed.body);
    for (const anchor of anchors) {
      const maxLine = getLineCount(anchor.file);
      if (maxLine > 0 && anchor.line > maxLine) {
        errors.push({
          code: 'drifted_line_anchor',
          note: relNote,
          target: `${anchor.file}:${anchor.line}`,
          message: `Line anchor ${anchor.file}:${anchor.line} exceeds file length (${maxLine} lines).`,
        });
      }
    }

    const links = extractWikilinks(raw);
    for (const link of links) {
      if (!knownKeys.has(normalizeKey(link))) {
        errors.push({
          code: 'unresolved_wikilink',
          note: relNote,
          target: link,
          message: `Unresolved wikilink [[${link}]].`,
        });
      }
    }

    for (const finding of detectSecrets(raw)) {
      errors.push({
        code: 'secret_detected',
        note: relNote,
        line: finding.line,
        message: `Potential secret (${finding.id}) at line ${finding.line}: ${finding.preview}`,
      });
    }

    for (const g of extractGuardrails(parsed.body)) {
      const norm = g.toLowerCase().replace(/\s+/g, ' ').trim();
      if (!norm) continue;
      if (!guardrailOwners.has(norm)) guardrailOwners.set(norm, []);
      guardrailOwners.get(norm).push({ note: relNote, rule: g });
    }

    const generatedBy = typeof parsed.data.generated_by === 'string' && parsed.data.generated_by.trim()
      ? parsed.data.generated_by.trim()
      : 'ai';

    parsedNotes.push({
      relNote,
      slugKey: normalizeKey(slug),
      relKey: normalizeKey(relNote),
      title,
      type,
      generatedBy,
      links: links.map((l) => normalizeKey(l)),
    });
  }

  const incomingCount = new Map();
  for (const n of parsedNotes) {
    for (const target of n.links) {
      incomingCount.set(target, (incomingCount.get(target) || 0) + 1);
    }
  }

  const moduleNotes = parsedNotes.filter((n) => n.type === 'module');
  for (const mod of moduleNotes) {
    const incoming = (incomingCount.get(mod.slugKey) || 0) + (incomingCount.get(mod.relKey) || 0);
    if (incoming === 0 && mod.links.length === 0) {
      warnings.push({
        code: 'orphan_module',
        note: mod.relNote,
        message: `Orphan module "${mod.title}" has no incoming or outgoing [[Wikilinks]].`,
      });
    }
  }

  if (moduleNotes.length > 30) {
    warnings.push({
      code: 'module_density_high',
      note: 'modules/',
      message: `Anti-spaghetti warning: ${moduleNotes.length} module notes exceed recommended cap (<= 30). Group related files into logical modules.`,
    });
  }

  const noteCap = Number(maxNotes) > 0 ? Number(maxNotes) : 24;
  if (parsedNotes.length > noteCap) {
    warnings.push({
      code: 'too_many_notes',
      note: ctx.repoSlug,
      message: `Atlas has ${parsedNotes.length} notes (recommended cap <= ${noteCap}). Enrich existing notes in place instead of spawning more sub-flows.`,
    });
  }

  for (const [, owners] of guardrailOwners.entries()) {
    if (owners.length > 1) {
      warnings.push({
        code: 'duplicate_guardrail',
        note: owners.map((o) => o.note).join(', '),
        message: `Duplicate guardrail appears in ${owners.length} notes: "${owners[0].rule}"`,
      });
    }
  }

  const aiCount = parsedNotes.filter((n) => n.generatedBy !== 'bootstrap').length;
  const bootstrapCount = parsedNotes.length - aiCount;
  const enrichment = {
    aiCount,
    bootstrapCount,
    totalNotes: parsedNotes.length,
    percent: parsedNotes.length ? Math.round((aiCount / parsedNotes.length) * 100) : 0,
  };

  return {
    ok: errors.length === 0 && (!strict || warnings.length === 0),
    strict: Boolean(strict),
    repoRoot: ctx.repoRoot,
    repoSlug: ctx.repoSlug,
    repoAtlasDir: ctx.repoAtlasDir,
    totalNotes: noteFiles.length,
    enrichment,
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
  };
}

export function formatCheckReport(report) {
  const enr = report.enrichment;
  const lines = [
    `vibedebt check — ${report.repoSlug} (${report.totalNotes} notes)`,
    `Status: ${report.ok ? 'PASS' : 'FAIL'} (${report.errorCount} error(s), ${report.warningCount} warning(s)${report.strict ? ', strict' : ''})`,
  ];
  if (enr) {
    lines.push(`Enrichment: ${enr.aiCount}/${enr.totalNotes} AI-enriched (${enr.percent}%)${enr.bootstrapCount ? `, ${enr.bootstrapCount} skeleton` : ''}`);
  }
  if (report.errors.length > 0) {
    lines.push('', 'Errors:');
    for (const e of report.errors) lines.push(`  [ERR:${e.code}] ${e.note} — ${e.message}`);
  }
  if (report.warnings.length > 0) {
    lines.push('', 'Warnings:');
    for (const w of report.warnings) lines.push(`  [WARN:${w.code}] ${w.note} — ${w.message}`);
  }
  return lines.join('\n');
}

runCli(import.meta.url, (args) => {
  const report = checkAtlas({
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || args.vault || '',
    repoSlug: args['repo-slug'] || '',
    strict: Boolean(args.strict),
    maxNotes: args['max-notes'] ? Number(args['max-notes']) : 24,
  });
  const out = args.json ? JSON.stringify(report, null, 2) : formatCheckReport(report);
  console.log(out);
  if (!report.ok) process.exit(1);
});
