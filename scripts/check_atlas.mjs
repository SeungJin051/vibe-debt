#!/usr/bin/env node
/**
 * Deterministic Atlas health & integrity validator (`vibedebt check`).
 * Audits frontmatter schema, auto-block markers, source_files existence,
 * file:line anchors, [[Wikilinks]], secret leaks, orphan modules, and anti-spaghetti density.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { resolveRepoContext } from './config.mjs';
import { collectKnownNoteKeys } from './sync_note.mjs';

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

function collectMarkdownFiles(dir) {
  const results = [];
  if (!dir || !fs.existsSync(dir)) return results;
  function walk(curr) {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.md')) results.push(full);
    }
  }
  walk(dir);
  return results.sort();
}

function normalizeKey(str) {
  return String(str || '').replace(/\.md$/i, '').trim().toLowerCase();
}

export function checkAtlas({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  strict = false,
  ctx: providedCtx = null,
} = {}) {
  const ctx =
    providedCtx ||
    resolveRepoContext(repoPath, {
      atlasDir: atlasDir || undefined,
      repoSlug: repoSlug || undefined,
    });

  const noteFiles = collectMarkdownFiles(ctx.repoAtlasDir);
  const knownKeys = collectKnownNoteKeys(ctx.repoAtlasDir, ctx.conceptsDir);

  const errors = [];
  const warnings = [];
  const lineCountCache = new Map();
  const guardrailOwners = new Map();
  const parsedNotes = [];

  const getLineCount = (relFile) => {
    if (!lineCountCache.has(relFile)) {
      const full = path.join(ctx.repoRoot, relFile);
      if (!fs.existsSync(full)) {
        lineCountCache.set(relFile, -1);
      } else {
        try {
          const text = fs.readFileSync(full, 'utf8');
          lineCountCache.set(relFile, text.split('\n').length);
        } catch {
          lineCountCache.set(relFile, -1);
        }
      }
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
      errors.push({
        code: 'missing_frontmatter',
        note: relNote,
        message: 'Missing YAML frontmatter block.',
      });
    }

    const type = typeof parsed.data.vibedebt_type === 'string' ? parsed.data.vibedebt_type : '';
    if (!VALID_TYPES.has(type)) {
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

    // Marker integrity check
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

    // Source files existence check
    const sourceFiles = Array.isArray(parsed.data.source_files) ? parsed.data.source_files : [];
    for (const relFile of sourceFiles) {
      const full = path.join(ctx.repoRoot, relFile);
      if (!fs.existsSync(full)) {
        errors.push({
          code: 'missing_source_file',
          note: relNote,
          target: relFile,
          message: `source_files entry does not exist in repo: ${relFile}`,
        });
      }
    }

    // File:line anchor bounds check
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

    // Wikilink integrity check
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

    // Secret leak check
    const secrets = detectSecrets(raw);
    for (const finding of secrets) {
      errors.push({
        code: 'secret_detected',
        note: relNote,
        line: finding.line,
        message: `Potential secret (${finding.id}) at line ${finding.line}: ${finding.preview}`,
      });
    }

    // Duplicate guardrail check
    const guardrails = extractGuardrails(parsed.body);
    for (const g of guardrails) {
      const norm = g.toLowerCase().replace(/\s+/g, ' ').trim();
      if (!norm) continue;
      if (!guardrailOwners.has(norm)) guardrailOwners.set(norm, []);
      guardrailOwners.get(norm).push({ note: relNote, rule: g });
    }

    parsedNotes.push({
      relNote,
      slugKey: normalizeKey(slug),
      relKey: normalizeKey(relNote),
      title,
      type,
      links: links.map((l) => normalizeKey(l)),
    });
  }

  // Incoming link counts for orphan module detection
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

  for (const [, owners] of guardrailOwners.entries()) {
    if (owners.length > 1) {
      warnings.push({
        code: 'duplicate_guardrail',
        note: owners.map((o) => o.note).join(', '),
        message: `Duplicate guardrail appears in ${owners.length} notes: "${owners[0].rule}"`,
      });
    }
  }

  const ok = errors.length === 0 && (!strict || warnings.length === 0);

  return {
    ok,
    strict: Boolean(strict),
    repoRoot: ctx.repoRoot,
    repoSlug: ctx.repoSlug,
    repoAtlasDir: ctx.repoAtlasDir,
    totalNotes: noteFiles.length,
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
  };
}

export function formatCheckReport(report) {
  const lines = [];
  const status = report.ok ? 'PASS' : 'FAIL';
  lines.push(
    `vibedebt check [${status}] — ${report.repoSlug} (${report.totalNotes} notes, ${report.errorCount} errors, ${report.warningCount} warnings${report.strict ? ', strict' : ''})`
  );
  if (report.errors.length > 0) {
    lines.push('\nErrors:');
    for (const e of report.errors) {
      lines.push(`  [ERROR] ${e.note} (${e.code}): ${e.message}`);
    }
  }
  if (report.warnings.length > 0) {
    lines.push('\nWarnings:');
    for (const w of report.warnings) {
      lines.push(`  [WARN]  ${w.note} (${w.code}): ${w.message}`);
    }
  }
  if (report.errors.length === 0 && report.warnings.length === 0) {
    lines.push('All frontmatter, markers, anchors, wikilinks, and secret guards are healthy.');
  }
  return lines.join('\n');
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
    const report = checkAtlas({
      repoPath: args.repo || args._[0] || process.cwd(),
      atlasDir: args.atlas || args.vault || '',
      repoSlug: args['repo-slug'] || '',
      strict: Boolean(args.strict),
    });
    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatCheckReport(report));
    }
    process.exit(report.ok ? 0 : 1);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
