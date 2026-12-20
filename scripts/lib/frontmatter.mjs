/**
 * Zero-dependency YAML frontmatter parser/serializer, marker merger,
 * wikilink extractor, and guardrail section extractor for vibedebt notes.
 */

export const AUTO_START_MARKER = '<!-- vibedebt:auto:start -->';
export const AUTO_END_MARKER = '<!-- vibedebt:auto:end -->';

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function formatScalar(value) {
  const str = String(value);
  if (
    str === '' ||
    /[:#\[\]{},&*?|>!%@`"'\\]/.test(str) ||
    /^\s|\s$/.test(str) ||
    /^(true|false|null|~)$/i.test(str)
  ) {
    return JSON.stringify(str);
  }
  return str;
}

/**
 * Parse a Markdown document with optional leading YAML frontmatter.
 * Supports scalar strings, inline lists (`[a, b]`), and block lists (`- item`).
 */
export function parseFrontmatter(markdown) {
  const normalized = markdown.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { data: {}, body: normalized, hasFrontmatter: false };
  }

  const endIdx = normalized.indexOf('\n---\n', 4);
  const eofEndIdx = normalized.endsWith('\n---') ? normalized.length - 4 : -1;
  const closeIdx = endIdx !== -1 ? endIdx : eofEndIdx;

  if (closeIdx === -1) {
    return { data: {}, body: normalized, hasFrontmatter: false };
  }

  const rawYaml = normalized.slice(4, closeIdx);
  const body = endIdx !== -1 ? normalized.slice(endIdx + 5) : '';
  const data = {};

  const lines = rawYaml.split('\n');
  let currentListKey = null;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) {
      continue;
    }

    const listMatch = line.match(/^\s*-\s+(.*)$/);
    if (listMatch && currentListKey) {
      data[currentListKey].push(unquote(listMatch[1]));
      continue;
    }

    const keyMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!keyMatch) {
      currentListKey = null;
      continue;
    }

    const [, key, rawVal] = keyMatch;
    const val = rawVal.trim();

    if (val === '') {
      data[key] = [];
      currentListKey = key;
    } else if (val.startsWith('[') && val.endsWith(']')) {
      const inner = val.slice(1, -1).trim();
      data[key] = inner
        ? inner.split(',').map((item) => unquote(item)).filter(Boolean)
        : [];
      currentListKey = null;
    } else {
      data[key] = unquote(val);
      currentListKey = null;
    }
  }

  return { data, body, hasFrontmatter: true };
}

const PREFERRED_KEY_ORDER = [
  'vibedebt_type',
  'status',
  'repo',
  'layer',
  'provider',
  'engine',
  'region',
  'env',
  'trigger',
  'table_count',
  'source_files',
  'source_commit',
  'updated_at',
  'verified_at',
  'tags',
];

/**
 * Serialize frontmatter object + body back into clean Markdown.
 */
export function serializeFrontmatter(data, body) {
  const keys = [
    ...PREFERRED_KEY_ORDER.filter((k) => k in data && data[k] !== undefined),
    ...Object.keys(data).filter(
      (k) => !PREFERRED_KEY_ORDER.includes(k) && data[k] !== undefined
    ),
  ];

  const lines = ['---'];
  for (const key of keys) {
    const val = data[key];
    if (Array.isArray(val)) {
      if (val.length === 0) {
        lines.push(`${key}: []`);
      } else if (key === 'source_files') {
        lines.push(`${key}:`);
        for (const item of val) {
          lines.push(`  - ${formatScalar(item)}`);
        }
      } else {
        lines.push(`${key}: [${val.map((item) => formatScalar(item)).join(', ')}]`);
      }
    } else {
      lines.push(`${key}: ${formatScalar(val)}`);
    }
  }
  lines.push('---');

  const cleanBody = body.replace(/^\n+/, '');
  return `${lines.join('\n')}\n\n${cleanBody.endsWith('\n') ? cleanBody : `${cleanBody}\n`}`;
}

/**
 * Extract [[Wikilinks]] from Markdown while ignoring fenced code blocks and inline code.
 */
export function extractWikilinks(markdown) {
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, '');
  const withoutInline = withoutFences.replace(/`[^`\n]+`/g, '');
  const links = new Set();
  const regex = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;

  let match;
  while ((match = regex.exec(withoutInline)) !== null) {
    const target = match[1].trim();
    if (target) {
      links.add(target);
    }
  }
  return [...links];
}

/**
 * Extract Markdown heading title (first `# ...`).
 */
export function extractTitle(body, fallback = '') {
  const match = body.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallback;
}

/**
 * Split body into auto-managed content and human-managed content outside markers.
 * Returns null if markers are missing or malformed.
 */
export function splitAutoBlock(body) {
  const startIdx = body.indexOf(AUTO_START_MARKER);
  const endIdx = body.indexOf(AUTO_END_MARKER);

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return null;
  }

  return {
    before: body.slice(0, startIdx),
    auto: body.slice(startIdx + AUTO_START_MARKER.length, endIdx).trim(),
    after: body.slice(endIdx + AUTO_END_MARKER.length),
  };
}

/**
 * Replace only the content between vibedebt auto markers, preserving all surrounding human text.
 */
export function replaceAutoBlock(body, newAutoContent) {
  const parts = splitAutoBlock(body);
  if (!parts) {
    throw new Error(
      `Missing or malformed auto markers (${AUTO_START_MARKER} ... ${AUTO_END_MARKER}). Refusing to overwrite human-edited file.`
    );
  }
  const trimmed = newAutoContent.trim();
  return `${parts.before}${AUTO_START_MARKER}\n${trimmed}\n${AUTO_END_MARKER}${parts.after}`;
}

/**
 * Extract bullet items under Guardrails sections (English or Korean headings).
 */
export function extractGuardrails(body) {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const guardrails = [];
  let inSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^##\s+/.test(line)) {
      const heading = line.replace(/^##\s+/, '').toLowerCase();
      inSection =
        heading.includes('guardrail') ||
        heading.includes('레거시 주의점') ||
        heading.includes('주의점');
      continue;
    }

    if (!inSection) continue;
    if (!line || line.startsWith('<!--')) continue;

    const bullet = line.match(/^[-*]\s+(.+)$/);
    if (bullet) {
      const text = bullet[1].trim();
      if (text && !text.startsWith('<!--')) {
        guardrails.push(text);
      }
    }
  }

  return guardrails;
}

/**
 * Extract human notes section (everything outside auto block, minus HTML comments).
 */
export function extractHumanSections(body) {
  const parts = splitAutoBlock(body);
  const rawHuman = parts ? parts.after : '';
  const cleaned = rawHuman.replace(/<!--[\s\S]*?-->/g, '').trim();
  return cleaned;
}

function cleanCell(raw) {
  return String(raw || '')
    .replace(/`/g, '')
    .replace(/\*\*/g, '')
    .trim();
}

function parseMarkdownTables(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const tables = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const splitRow = (row) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      tables.push({ headers, rows });
      continue;
    }
    i += 1;
  }

  return tables;
}

/**
 * Parse a `schema` note's Markdown table into structured tables + FK relationships for ERD rendering.
 * Recognizes tables whose first header contains "Table" or "테이블".
 */
export function extractSchemaGraph(markdown) {
  const mdTables = parseMarkdownTables(markdown);
  const target = mdTables.find((t) => {
    const first = (t.headers[0] || '').toLowerCase();
    return first.includes('table') || first.includes('테이블') || first.includes('entity');
  });

  if (!target) {
    return { tables: [], relations: [] };
  }

  const tables = [];
  const relations = [];

  for (const row of target.rows) {
    const name = cleanCell(row[0]);
    if (!name) continue;
    const pk = cleanCell(row[1] || '');
    const columnsRaw = cleanCell(row[2] || '');
    const fkRaw = cleanCell(row[3] || '');

    const columns = columnsRaw
      ? columnsRaw
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c && c !== '-' && c !== '—')
      : [];

    const fks = [];
    if (fkRaw && fkRaw !== '-' && fkRaw !== '—') {
      const fkRegex = /([A-Za-z0-9_]+)\s*(?:->|→)\s*([A-Za-z0-9_]+)(?:\.([A-Za-z0-9_]+))?/g;
      let m;
      while ((m = fkRegex.exec(fkRaw)) !== null) {
        const fk = {
          column: m[1],
          targetTable: m[2],
          targetColumn: m[3] || 'id',
        };
        fks.push(fk);
        relations.push({
          fromTable: name,
          fromColumn: fk.column,
          toTable: fk.targetTable,
          toColumn: fk.targetColumn,
        });
      }
    }

    tables.push({ name, pk, columns, fks });
  }

  return { tables, relations };
}

/**
 * Parse a `pipeline` note's Markdown table into ordered CI/CD stages.
 * Recognizes tables whose first header contains "Stage", "Job", "Step", or "단계".
 */
export function extractPipelineStages(markdown) {
  const mdTables = parseMarkdownTables(markdown);
  const target = mdTables.find((t) => {
    const first = (t.headers[0] || '').toLowerCase();
    return (
      first.includes('stage') ||
      first.includes('job') ||
      first.includes('step') ||
      first.includes('단계')
    );
  });

  if (!target) return [];

  return target.rows
    .map((row) => ({
      name: cleanCell(row[0]),
      condition: cleanCell(row[1] || ''),
      runs: cleanCell(row[2] || ''),
      target: cleanCell(row[3] || ''),
    }))
    .filter((s) => Boolean(s.name));
}
