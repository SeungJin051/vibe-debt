#!/usr/bin/env node
/**
 * Zero-dependency stdio JSON-RPC 2.0 MCP server for vibedebt (`vibedebt mcp`).
 * Default mode is strictly READ-ONLY (`vibedebt_recall`, `vibedebt_scan`, `vibedebt_check`).
 * Pass `--write` to additionally expose `vibedebt_sync_batch`.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAtlasHtml, loadAtlasDataset } from './build_html.mjs';
import { checkAtlas } from './check_atlas.mjs';
import { resolveRepoContext } from './config.mjs';
import { runCli } from './lib/shared.mjs';
import { scanRepo } from './scan_repo.mjs';
import { syncNoteBatch } from './sync_note.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN_PATH = path.resolve(__dirname, '..', 'bin', 'vibedebt.mjs');
export const MCP_SERVER_VERSION = '0.7.0';
const SUPPORTED_PROTOCOL_VERSION = '2024-11-05';

const RO_ANNOT = { readOnlyHint: true, destructiveHint: false };
const READ_ONLY_TOOLS = [
  {
    name: 'vibedebt_recall',
    description: 'Search the external vibedebt Atlas for matching architecture notes, flows, Connection Contracts, and source files.',
    annotations: RO_ANNOT,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword, file path, slug, or concept to search.' },
        repoPath: { type: 'string', description: 'Optional repository path override.' },
      },
    },
  },
  {
    name: 'vibedebt_scan',
    description: 'Fast deterministic repository scanner with repoProfile detection. Set deep=true for polyglot clusters, symbols, routes, DB schemas, CI/CD, and infra.',
    annotations: RO_ANNOT,
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path override.' },
        deep: { type: 'boolean', description: 'Enable deep polyglot extraction.' },
        maxModules: { type: 'number', description: 'Cap for logical module clusters (default 16).' },
      },
    },
  },
  {
    name: 'vibedebt_check',
    description: 'Run deterministic Atlas integrity checks: frontmatter, markers, source_files, line anchors, [[Wikilinks]], secret leaks, and orphan modules.',
    annotations: RO_ANNOT,
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path override.' },
        strict: { type: 'boolean', description: 'Treat warnings as failures.' },
      },
    },
  },
];

const WRITE_TOOLS = [
  {
    name: 'vibedebt_sync_batch',
    description: 'Batch-create or safely update external Atlas notes in one call (secret-guarded, proves source_files exist, rebuilds atlas.html once).',
    annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: {
      type: 'object',
      required: ['notes'],
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path override.' },
        notes: { type: 'array', description: 'Array of note descriptors ({ type, slug, title, layer, sourceFiles, tags, autoContent }).', items: { type: 'object' } },
        onlyMissing: { type: 'boolean', description: 'Skip existing notes if true.' },
        rebuildHtml: { type: 'boolean', description: 'Rebuild atlas.html after batch write (default true).' },
      },
    },
  },
];

export function createMcpDispatcher({ repoPath = process.cwd(), atlasDir = '', repoSlug = '', allowWrite = false } = {}) {
  const defaultRepo = path.resolve(repoPath);
  const exposedTools = allowWrite ? [...READ_ONLY_TOOLS, ...WRITE_TOOLS] : [...READ_ONLY_TOOLS];
  const exposedNames = new Set(exposedTools.map((t) => t.name));

  function runTool(name, args = {}) {
    if (!exposedNames.has(name)) {
      if (WRITE_TOOLS.some((t) => t.name === name) && !allowWrite) {
        throw new Error(`Tool "${name}" is disabled in default read-only MCP mode. Restart with \`vibedebt mcp --write\` to enable write tools.`);
      }
      throw new Error(`Unknown tool: ${name}`);
    }

    const targetRepo = typeof args.repoPath === 'string' && args.repoPath.trim() ? args.repoPath.trim() : defaultRepo;

    if (name === 'vibedebt_recall') {
      const ctx = resolveRepoContext(targetRepo, { atlasDir: atlasDir || undefined, repoSlug: repoSlug || undefined });
      const dataset = loadAtlasDataset({ repoPath: ctx.repoRoot, atlasDir: ctx.atlasDir, repoSlug: ctx.repoSlug, ctx });
      const q = String(args.query || '').trim().toLowerCase();
      const matched = q
        ? dataset.nodes.filter((n) =>
            [n.title, n.slug, n.summary, ...n.tags, ...n.sourceFiles, ...(n.connectionContracts || []).map((c) => `${c.target} ${c.contract} ${c.failure}`)]
              .join(' ')
              .toLowerCase()
              .includes(q)
          )
        : dataset.nodes;
      return {
        repoSlug: dataset.repoSlug,
        repoProfile: dataset.repoProfile,
        repoAtlasDir: dataset.repoAtlasDir,
        matchedCount: matched.length,
        notes: matched.map(({ id, type, generatedBy, title, slug, relPath, layers, stale, sourceFiles, connectionContracts, summary }) => ({
          id, type, generatedBy: generatedBy || '', title, slug, relPath, layers, stale, sourceFiles, connectionContracts: connectionContracts || [], summary,
        })),
      };
    }

    if (name === 'vibedebt_scan') {
      return scanRepo({ repoPath: targetRepo, deep: Boolean(args.deep), maxModules: args.maxModules ? Number(args.maxModules) : 16 });
    }

    if (name === 'vibedebt_check') {
      return checkAtlas({ repoPath: targetRepo, atlasDir, repoSlug, strict: Boolean(args.strict) });
    }

    if (name === 'vibedebt_sync_batch') {
      const batchRes = syncNoteBatch({
        repoPath: targetRepo,
        atlasDir,
        repoSlug,
        notes: args.notes,
        onlyMissing: Boolean(args.onlyMissing),
        generatedBy: 'ai',
      });
      const atlasHtml =
        args.rebuildHtml !== false
          ? buildAtlasHtml({ repoPath: targetRepo, atlasDir, repoSlug: batchRes.repoSlug }).outputPath
          : null;
      return { ...batchRes, atlasHtml };
    }

    throw new Error(`Unhandled tool: ${name}`);
  }

  function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC request.' } };
    }
    const { id, method, params = {} } = msg;
    const isNotification = id === undefined || id === null;
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') return null;

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : SUPPORTED_PROTOCOL_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'vibedebt', version: MCP_SERVER_VERSION },
          },
        };
      }
      if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
      if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: exposedTools } };
      if (method === 'tools/call') {
        try {
          const data = runTool(params?.name, params?.arguments || {});
          return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], isError: false } };
        } catch (toolErr) {
          return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: toolErr.message }], isError: true } };
        }
      }
      if (isNotification) return null;
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
    } catch (err) {
      if (isNotification) return null;
      return { jsonrpc: '2.0', id, error: { code: -32603, message: err.message || 'Internal error' } };
    }
  }

  return { handleMessage, exposedTools, allowWrite: Boolean(allowWrite) };
}

export function formatMcpConfig({ target = 'json', repoPath = '', write = false } = {}) {
  const args = [BIN_PATH, 'mcp'];
  if (repoPath) args.push('--repo', path.resolve(repoPath));
  if (write) args.push('--write');

  const mcpJson = { mcpServers: { vibedebt: { command: 'node', args } } };
  const t = String(target || 'json').toLowerCase();

  if (t === 'claude') {
    const cliArgs = args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ');
    return ['# Claude Code (CLI):', `claude mcp add vibedebt -- node ${cliArgs}`, '', '# Or add to ~/.claude.json / .mcp.json:', JSON.stringify(mcpJson, null, 2)].join('\n');
  }
  if (t === 'codex') {
    return ['# Codex CLI (~/.codex/config.toml):', '[mcp_servers.vibedebt]', 'command = "node"', `args = [${args.map((a) => JSON.stringify(a)).join(', ')}]`].join('\n');
  }
  if (t === 'cursor') return `# Cursor (~/.cursor/mcp.json):\n${JSON.stringify(mcpJson, null, 2)}`;
  if (t === 'antigravity') return `# Antigravity (~/.gemini/antigravity/mcp_config.json):\n${JSON.stringify(mcpJson, null, 2)}`;
  return JSON.stringify(mcpJson, null, 2);
}

export function startMcpServer({ repoPath = process.cwd(), atlasDir = '', repoSlug = '', allowWrite = false, input = process.stdin, output = process.stdout } = {}) {
  const dispatcher = createMcpDispatcher({ repoPath, atlasDir, repoSlug, allowWrite });
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  const writeResponse = (resp) => {
    if (!resp) return;
    const json = JSON.stringify(resp);
    output.write(useContentLength ? `Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}` : `${json}\n`);
  };

  const dispatchBody = (raw) => {
    try {
      writeResponse(dispatcher.handleMessage(JSON.parse(raw)));
    } catch {
      writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
  };

  const processBuffer = () => {
    while (buffer.length > 0) {
      const head = buffer.subarray(0, Math.min(buffer.length, 32)).toString('utf8');
      if (/^Content-Length:/i.test(head.trimStart())) {
        useContentLength = true;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const match = buffer.subarray(0, headerEnd).toString('utf8').match(/Content-Length:\s*(\d+)/i);
        if (!match) { buffer = buffer.subarray(headerEnd + 4); continue; }
        const len = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (buffer.length < bodyStart + len) return;
        const body = buffer.subarray(bodyStart, bodyStart + len).toString('utf8');
        buffer = buffer.subarray(bodyStart + len);
        dispatchBody(body);
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx === -1) return;
        const line = buffer.subarray(0, nlIdx).toString('utf8').trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (line) dispatchBody(line);
      }
    }
  };

  input.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')]);
    processBuffer();
  });

  return dispatcher;
}

runCli(import.meta.url, (args) => {
  if (args['print-config']) {
    return formatMcpConfig({
      target: typeof args['print-config'] === 'string' ? args['print-config'] : 'json',
      repoPath: typeof args.repo === 'string' ? args.repo : '',
      write: Boolean(args.write),
    });
  }
  startMcpServer({
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || args.vault || '',
    repoSlug: args['repo-slug'] || '',
    allowWrite: Boolean(args.write),
  });
});
