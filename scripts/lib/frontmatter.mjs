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
  'generated_by',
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

function findColumnIndex(headers, patterns, fallback = -1) {
  const lowered = headers.map((h) => cleanCell(h).toLowerCase());
  for (let i = 0; i < lowered.length; i += 1) {
    if (patterns.some((p) => lowered[i].includes(p))) {
      return i;
    }
  }
  return fallback;
}

/**
 * Parse a `schema` note's Markdown table into structured tables + FK relationships for ERD rendering.
 * Dynamically resolves column indices by header name (EN/KO) so reordered or 3-column tables work cleanly.
 */
export function extractSchemaGraph(markdown) {
  const mdTables = parseMarkdownTables(markdown);
  const target = mdTables.find((t) =>
    t.headers.some((h) => {
      const low = cleanCell(h).toLowerCase();
      return low.includes('table') || low.includes('테이블') || low.includes('entity');
    })
  );

  if (!target) {
    return { tables: [], relations: [] };
  }

  const nameIdx = findColumnIndex(target.headers, ['table', '테이블', 'entity'], 0);
  const pkIdx = findColumnIndex(target.headers, ['pk', 'primary', '기본키'], -1);
  const fkIdx = findColumnIndex(target.headers, ['fk', 'relation', '외래키', '관계', 'ref'], -1);
  let colsIdx = findColumnIndex(target.headers, ['column', 'field', '컬럼', '필드'], -1);

  if (colsIdx === -1) {
    // Pick first remaining column not assigned to name/pk/fk
    for (let i = 0; i < target.headers.length; i += 1) {
      if (i !== nameIdx && i !== pkIdx && i !== fkIdx) {
        colsIdx = i;
        break;
      }
    }
  }

  const tables = [];
  const relations = [];

  for (const row of target.rows) {
    const name = cleanCell(row[nameIdx]);
    if (!name) continue;
    const pk = pkIdx >= 0 ? cleanCell(row[pkIdx] || '') : '';
    const columnsRaw = colsIdx >= 0 ? cleanCell(row[colsIdx] || '') : '';
    const fkRaw =
      fkIdx >= 0
        ? cleanCell(row[fkIdx] || '')
        : row
            .filter((_, idx) => idx !== nameIdx)
            .map((c) => cleanCell(c))
            .join(', ');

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
 * Dynamically resolves column indices by header name (EN/KO).
 */
export function extractPipelineStages(markdown) {
  const mdTables = parseMarkdownTables(markdown);
  const target = mdTables.find((t) =>
    t.headers.some((h) => {
      const low = cleanCell(h).toLowerCase();
      return low.includes('stage') || low.includes('job') || low.includes('step') || low.includes('단계');
    })
  );

  if (!target) return [];

  const nameIdx = findColumnIndex(target.headers, ['stage', 'job', 'step', '단계'], 0);
  const condIdx = findColumnIndex(target.headers, ['condition', 'trigger', 'when', '조건', '트리거'], -1);
  const runsIdx = findColumnIndex(target.headers, ['run', 'command', 'tool', 'script', '실행', '명령'], -1);
  const targetIdx = findColumnIndex(target.headers, ['target', 'runner', 'region', 'env', '대상', '리전'], -1);

  return target.rows
    .map((row) => ({
      name: cleanCell(row[nameIdx]),
      condition: condIdx >= 0 ? cleanCell(row[condIdx] || '') : '',
      runs: runsIdx >= 0 ? cleanCell(row[runsIdx] || '') : '',
      target: targetIdx >= 0 ? cleanCell(row[targetIdx] || '') : '',
    }))
    .filter((s) => Boolean(s.name));
}

/**
 * Extract `path/to/file.ext:line` code anchors from Markdown (ignoring URLs).
 */
export function extractFileLineAnchors(markdown) {
  const text = String(markdown || '');
  const anchors = [];
  const seen = new Set();
  const regex = /(?:^|[\s`(\[])([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+\.[A-Za-z0-9]{1,10}):(\d+)(?=$|[\s`),\]])/gm;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const file = m[1];
    const line = Number(m[2]);
    if (!Number.isFinite(line) || line <= 0) continue;
    const key = `${file}:${line}`;
    if (!seen.has(key)) {
      seen.add(key);
      anchors.push({ file, line });
    }
  }
  return anchors;
}

/**
 * Extract ordered execution steps from `## Execution Flow` (or Korean equivalent)
 * numbered lists, capturing referenced [[slug]], first `file:line` anchor, and text.
 */
export function extractFlowSteps(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const steps = [];
  let inFlowSection = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^##\s+/.test(trimmed)) {
      const heading = trimmed.replace(/^##\s+/, '').toLowerCase();
      inFlowSection =
        heading.includes('execution flow') ||
        heading.includes('flow') ||
        heading.includes('실행 흐름') ||
        heading.includes('실행 경로');
      continue;
    }
    if (!inFlowSection) continue;
    const stepMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
    if (!stepMatch) continue;

    const text = stepMatch[2].trim();
    const links = extractWikilinks(text);
    const anchors = extractFileLineAnchors(text);
    steps.push({
      step: Number(stepMatch[1]),
      target: links[0] || '',
      targets: links,
      anchor: anchors[0] ? `${anchors[0].file}:${anchors[0].line}` : '',
      text: text.replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_, t, alias) => alias || t),
    });
  }

  return steps;
}

/**
 * Extract per-link connection contracts (data passed, failure propagation, context)
 * from `## Connection Contracts` tables or any Markdown line referencing `[[target]]`.
 */
export function extractConnectionContracts(markdown) {
  const text = String(markdown || '').replace(/\r\n/g, '\n');
  const contracts = new Map();

  // 1. Structured Connection Contracts table (highest fidelity)
  const mdTables = parseMarkdownTables(text);
  for (const tbl of mdTables) {
    const targetIdx = findColumnIndex(tbl.headers, ['target', 'node', 'module', '대상', '연결', '노드'], -1);
    const contractIdx = findColumnIndex(tbl.headers, ['contract', 'payload', 'data', 'role', '계약', '전달', '설명', '역할'], -1);
    const failureIdx = findColumnIndex(tbl.headers, ['failure', 'error', 'risk', 'impact', '실패', '장애', '전파', '영향'], -1);
    const dirIdx = findColumnIndex(tbl.headers, ['dir', 'direction', 'type', '방향', '관계'], -1);
    if (targetIdx === -1 || contractIdx === -1) continue;

    for (const row of tbl.rows) {
      const targetCell = row[targetIdx] || '';
      const links = extractWikilinks(targetCell);
      const targetKey = links[0] || cleanCell(targetCell);
      if (!targetKey) continue;
      const contract = cleanCell(row[contractIdx] || '');
      const failure = failureIdx >= 0 ? cleanCell(row[failureIdx] || '') : '';
      const direction = dirIdx >= 0 ? cleanCell(row[dirIdx] || '').toLowerCase() : '';
      const rowAnchors = extractFileLineAnchors(row.join(' '));
      contracts.set(targetKey.toLowerCase(), {
        target: targetKey,
        direction,
        contract,
        failure,
        anchor: rowAnchors[0] ? `${rowAnchors[0].file}:${rowAnchors[0].line}` : '',
      });
    }
  }

  // 2. Sentence/bullet fallback: capture explanatory context from lines mentioning [[target]]
  const withoutFences = text.replace(/```[\s\S]*?```/g, '');
  for (const rawLine of withoutFences.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('|')) continue;
    const links = extractWikilinks(line);
    if (links.length === 0) continue;
    const cleaned = line
      .replace(/^[-*]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/\*\*/g, '')
      .replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_, t, alias) => alias || t)
      .trim();
    // Skip bare list lines like "Modules: foo, bar" with no real explanation
    const isBareList = /^(callers?|callees?|modules?|concepts?|flows?|호출|모듈|개념)\s*:/i.test(cleaned) && cleaned.length < 70;
    const lineAnchors = extractFileLineAnchors(line);
    for (const link of links) {
      const key = link.toLowerCase();
      if (!contracts.has(key) && !isBareList && cleaned.length > 10) {
        contracts.set(key, {
          target: link,
          direction: '',
          contract: cleaned,
          failure: '',
          anchor: lineAnchors[0] ? `${lineAnchors[0].file}:${lineAnchors[0].line}` : '',
        });
      }
    }
  }

  return [...contracts.values()];
}

/**
 * Safely append a bullet rule under an existing Guardrails section (or create one at EOF).
 * Never modifies content inside <!-- vibedebt:auto:start --> ... <!-- vibedebt:auto:end -->.
 */
export function appendGuardrailToBody(body, rule, language = 'en') {
  const cleanRule = String(rule || '')
    .replace(/\r?\n/g, ' ')
    .replace(/^[-*]\s+/, '')
    .trim();
  if (!cleanRule) {
    throw new Error('Guardrail rule cannot be empty.');
  }

  const normalized = String(body || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  let sectionHeaderIdx = -1;
  let insertIdx = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/^##\s+/.test(trimmed)) {
      if (sectionHeaderIdx !== -1) {
        insertIdx = i;
        break;
      }
      const heading = trimmed.replace(/^##\s+/, '').toLowerCase();
      if (
        heading.includes('guardrail') ||
        heading.includes('레거시 주의점') ||
        heading.includes('주의점')
      ) {
        sectionHeaderIdx = i;
      }
    }
  }

  const bulletLine = `- ${cleanRule}`;
  if (sectionHeaderIdx === -1) {
    const heading = language === 'ko' ? '## 레거시 주의점 (Guardrails)' : '## Guardrails';
    const base = normalized.trimEnd();
    return `${base}\n\n${heading}\n${bulletLine}\n`;
  }

  if (insertIdx === -1) {
    const base = normalized.trimEnd();
    return `${base}\n${bulletLine}\n`;
  }

  // Insert right before the next ## heading (skipping trailing blank lines before it)
  let pos = insertIdx;
  while (pos > sectionHeaderIdx + 1 && lines[pos - 1].trim() === '') {
    pos -= 1;
  }
  lines.splice(pos, 0, bulletLine);
  const out = lines.join('\n');
  return out.endsWith('\n') ? out : `${out}\n`;
}

/**
 * Safely append a user's personal takeaway under `## My Notes & Trade-offs` (or Korean equivalent)
 * without touching content inside <!-- vibedebt:auto:start --> ... <!-- vibedebt:auto:end -->.
 */
export function appendTakeawayToBody(body, noteText, language = 'en') {
  const cleanNote = String(noteText || '')
    .replace(/\r?\n/g, ' ')
    .replace(/^[-*]\s+/, '')
    .trim();
  if (!cleanNote) {
    throw new Error('Takeaway note cannot be empty.');
  }

  const normalized = String(body || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  let sectionHeaderIdx = -1;
  let insertIdx = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/^##\s+/.test(trimmed)) {
      if (sectionHeaderIdx !== -1) {
        insertIdx = i;
        break;
      }
      const heading = trimmed.replace(/^##\s+/, '').toLowerCase();
      if (
        heading.includes('my notes') ||
        heading.includes('trade-off') ||
        heading.includes('내 메모') ||
        heading.includes('트레이드오프')
      ) {
        sectionHeaderIdx = i;
      }
    }
  }

  const bulletLine = `- ${cleanNote}`;
  if (sectionHeaderIdx === -1) {
    const heading = language === 'ko' ? '## 내 메모 & 트레이드오프' : '## My Notes & Trade-offs';
    const base = normalized.trimEnd();
    return `${base}\n\n${heading}\n${bulletLine}\n`;
  }

  if (insertIdx === -1) {
    const base = normalized.trimEnd();
    return `${base}\n${bulletLine}\n`;
  }

  let pos = insertIdx;
  while (pos > sectionHeaderIdx + 1 && lines[pos - 1].trim() === '') {
    pos -= 1;
  }
  lines.splice(pos, 0, bulletLine);
  const out = lines.join('\n');
  return out.endsWith('\n') ? out : `${out}\n`;
}
