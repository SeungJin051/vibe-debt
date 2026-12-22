#!/usr/bin/env node
/**
 * Zero-dependency stdio JSON-RPC 2.0 MCP server for vibedebt (`vibedebt mcp`).
 *
 * Security model:
 * - Default mode is strictly READ-ONLY: exposes `vibedebt_desk`, `vibedebt_recall`,
 *   `vibedebt_scan`, `vibedebt_check`, and `vibedebt_study_prompt`.
 * - Write tools (`vibedebt_sync_batch`, `vibedebt_record`) are ONLY exposed and
 *   executable when `--write` is explicitly passed.
 * - Supports both newline-delimited JSON-RPC (MCP stdio spec) and Content-Length framing.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAtlasHtml, loadAtlasDataset } from './build_html.mjs';
import { checkAtlas } from './check_atlas.mjs';
import { resolveRepoContext } from './config.mjs';
import { buildDesk } from './desk.mjs';
import { scanRepo } from './scan_repo.mjs';
import { buildStudyPrompt } from './study_note.mjs';
import { syncNoteBatch } from './sync_note.mjs';
import { addGuardrail, addTakeaway, verifyNote } from './verify_note.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN_PATH = path.resolve(__dirname, '..', 'bin', 'vibedebt.mjs');
export const MCP_SERVER_VERSION = '0.7.0';
const SUPPORTED_PROTOCOL_VERSION = '2024-11-05';

const READ_ONLY_TOOLS = [
  {
    name: 'vibedebt_desk',
    description:
      'Daily comprehension-debt triage dashboard: returns stale notes, active-diff guardrails, top unverified study queue, and Atlas hygiene summary.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path override.' },
        limit: { type: 'number', description: 'Max study queue items (default 3).' },
      },
    },
  },
  {
    name: 'vibedebt_recall',
    description:
      'Search the external vibedebt Atlas for matching architecture notes, flows, Connection Contracts, source files, and active Guardrails.',
    annotations: { readOnlyHint: true, destructiveHint: false },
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
    description:
      'Fast deterministic repository scanner. Set deep=true for polyglot module clusters, exported file:line symbols, HTTP/RPC routes, DB schemas, CI/CD pipelines, and infra configs.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path override.' },
        deep: { type: 'boolean', description: 'Enable deep polyglot AST-lite extraction.' },
        maxModules: { type: 'number', description: 'Cap for logical module clusters (default 16).' },
      },
    },
  },
  {
    name: 'vibedebt_check',
    description:
      'Run deterministic Atlas integrity checks: frontmatter schema, markers, source_files existence, line anchors, [[Wikilinks]], secret leaks, and orphan modules.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path override.' },
        strict: { type: 'boolean', description: 'Treat warnings as failures.' },
      },
    },
  },
  {
    name: 'vibedebt_study_prompt',
    description:
      'Build a quiz-free 2-minute briefing prompt grounded in a note and its source code to pay down comprehension debt.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Note slug or title (omit for next unverified draft).' },
        question: { type: 'string', description: 'Optional focused follow-up question.' },
        language: { type: 'string', enum: ['en', 'ko'], description: 'Briefing language.' },
        repoPath: { type: 'string', description: 'Optional repository path override.' },
      },
    },
  },
];

const WRITE_TOOLS = [
  {
    name: 'vibedebt_sync_batch',
    description:
      'Batch-create or safely update multiple external Atlas notes in one call (secret-guarded, proves source_files exist, preserves human sections outside auto markers, rebuilds atlas.html once).',
    annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: {
      type: 'object',
      required: ['notes'],
      properties: {
        repoPath: { type: 'string', description: 'Optional repository path override.' },
        notes: {
          type: 'array',
          description: 'Array of note descriptors ({ type, slug, title, layer, sourceFiles, tags, autoContent }).',
          items: { type: 'object' },
        },
        onlyMissing: { type: 'boolean', description: 'Skip existing notes if true.' },
        rebuildHtml: { type: 'boolean', description: 'Rebuild atlas.html after batch write (default true).' },
      },
    },
  },
  {
    name: 'vibedebt_record',
    description:
      'Record human debt-repayment state on a note: verify/unverify ownership, append a personal takeaway, or add a permanent Guardrail rule.',
    annotations: { readOnlyHint: false, destructiveHint: false },
    inputSchema: {
      type: 'object',
      required: ['action', 'target'],
      properties: {
        action: { type: 'string', enum: ['verify', 'unverify', 'takeaway', 'guardrail'] },
        target: { type: 'string', description: 'Note slug or title.' },
        text: { type: 'string', description: 'Takeaway summary or guardrail rule (required for takeaway/guardrail).' },
        verify: { type: 'boolean', description: 'Also mark verified when action="takeaway" (default true).' },
        repoPath: { type: 'string', description: 'Optional repository path override.' },
      },
    },
  },
];

const PROMPTS = [
  {
    name: 'vibedebt-desk',
    description: 'Summarize today’s stale Atlas notes, active guardrails, and top 3 comprehension-debt items.',
    arguments: [],
  },
  {
    name: 'vibedebt-study',
    description: 'Generate a 2-minute comprehension-debt briefing for a specific Atlas node.',
    arguments: [{ name: 'target', description: 'Slug or title of the Atlas node', required: false }],
  },
];

export function createMcpDispatcher({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  allowWrite = false,
} = {}) {
  const defaultRepo = path.resolve(repoPath);
  const exposedTools = allowWrite ? [...READ_ONLY_TOOLS, ...WRITE_TOOLS] : [...READ_ONLY_TOOLS];
  const exposedNames = new Set(exposedTools.map((t) => t.name));

  function resolveTargetRepo(args = {}) {
    return typeof args.repoPath === 'string' && args.repoPath.trim() ? args.repoPath.trim() : defaultRepo;
  }

  function runTool(name, args = {}) {
    if (!exposedNames.has(name)) {
      const isWriteTool = WRITE_TOOLS.some((t) => t.name === name);
      if (isWriteTool && !allowWrite) {
        throw new Error(
          `Tool "${name}" is disabled in default read-only MCP mode. Restart with \`vibedebt mcp --write\` to enable write tools.`
        );
      }
      throw new Error(`Unknown tool: ${name}`);
    }

    const targetRepo = resolveTargetRepo(args);

    if (name === 'vibedebt_desk') {
      return buildDesk({
        repoPath: targetRepo,
        atlasDir,
        repoSlug,
        limit: args.limit ? Number(args.limit) : 3,
      });
    }

    if (name === 'vibedebt_recall') {
      const ctx = resolveRepoContext(targetRepo, {
        atlasDir: atlasDir || undefined,
        repoSlug: repoSlug || undefined,
      });
      const dataset = loadAtlasDataset({
        repoPath: ctx.repoRoot,
        atlasDir: ctx.atlasDir,
        repoSlug: ctx.repoSlug,
      });
      const q = String(args.query || '').trim().toLowerCase();
      const matched = q
        ? dataset.nodes.filter((n) =>
            [
              n.title,
              n.slug,
              n.summary,
              ...n.tags,
              ...n.sourceFiles,
              ...n.guardrails,
              ...(n.connectionContracts || []).map((c) => `${c.target} ${c.contract} ${c.failure}`),
            ]
              .join(' ')
              .toLowerCase()
              .includes(q)
          )
        : dataset.nodes;
      return {
        repoSlug: dataset.repoSlug,
        repoAtlasDir: dataset.repoAtlasDir,
        matchedCount: matched.length,
        notes: matched.map((n) => ({
          id: n.id,
          type: n.type,
          status: n.status,
          generatedBy: n.generatedBy || '',
          title: n.title,
          slug: n.slug,
          relPath: n.relPath,
          layers: n.layers,
          stale: n.stale,
          sourceFiles: n.sourceFiles,
          guardrails: n.guardrails,
          connectionContracts: n.connectionContracts || [],
          summary: n.summary,
        })),
      };
    }

    if (name === 'vibedebt_scan') {
      return scanRepo({
        repoPath: targetRepo,
        deep: Boolean(args.deep),
        maxModules: args.maxModules ? Number(args.maxModules) : 16,
      });
    }

    if (name === 'vibedebt_check') {
      return checkAtlas({
        repoPath: targetRepo,
        atlasDir,
        repoSlug,
        strict: Boolean(args.strict),
      });
    }

    if (name === 'vibedebt_study_prompt') {
      return buildStudyPrompt({
        repoPath: targetRepo,
        atlasDir,
        repoSlug,
        target: typeof args.target === 'string' ? args.target : '',
        question: typeof args.question === 'string' ? args.question : '',
        language: typeof args.language === 'string' ? args.language : '',
      });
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
      let atlasHtml = null;
      if (args.rebuildHtml !== false) {
        const htmlRes = buildAtlasHtml({
          repoPath: targetRepo,
          atlasDir,
          repoSlug: batchRes.repoSlug,
        });
        atlasHtml = htmlRes.outputPath;
      }
      return { ...batchRes, atlasHtml };
    }

    if (name === 'vibedebt_record') {
      const action = String(args.action || '');
      const target = String(args.target || '');
      let res;
      if (action === 'verify' || action === 'unverify') {
        res = verifyNote({
          repoPath: targetRepo,
          atlasDir,
          repoSlug,
          target,
          unverify: action === 'unverify',
        });
      } else if (action === 'takeaway') {
        res = addTakeaway({
          repoPath: targetRepo,
          atlasDir,
          repoSlug,
          target,
          summary: String(args.text || ''),
          verify: args.verify !== false,
        });
      } else if (action === 'guardrail') {
        res = addGuardrail({
          repoPath: targetRepo,
          atlasDir,
          repoSlug,
          target,
          rule: String(args.text || ''),
        });
      } else {
        throw new Error(`Invalid action "${action}". Expected verify, unverify, takeaway, or guardrail.`);
      }
      const htmlRes = buildAtlasHtml({
        repoPath: targetRepo,
        atlasDir,
        repoSlug: res.repoSlug,
      });
      return { ...res, atlasHtml: htmlRes.outputPath };
    }

    throw new Error(`Unhandled tool: ${name}`);
  }

  function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC request.' },
      };
    }

    const { id, method, params = {} } = msg;
    const isNotification = id === undefined || id === null;

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion:
              typeof params.protocolVersion === 'string'
                ? params.protocolVersion
                : SUPPORTED_PROTOCOL_VERSION,
            capabilities: {
              tools: { listChanged: false },
              prompts: { listChanged: false },
            },
            serverInfo: {
              name: 'vibedebt',
              version: MCP_SERVER_VERSION,
            },
          },
        };
      }

      if (method === 'ping') {
        return { jsonrpc: '2.0', id, result: {} };
      }

      if (method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: { tools: exposedTools },
        };
      }

      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        try {
          const data = runTool(toolName, toolArgs);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              isError: false,
            },
          };
        } catch (toolErr) {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: toolErr.message }],
              isError: true,
            },
          };
        }
      }

      if (method === 'prompts/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: { prompts: PROMPTS },
        };
      }

      if (method === 'prompts/get') {
        const pName = params?.name;
        if (pName === 'vibedebt-desk') {
          const desk = buildDesk({ repoPath: defaultRepo, atlasDir, repoSlug });
          return {
            jsonrpc: '2.0',
            id,
            result: {
              description: 'Daily comprehension-debt desk report',
              messages: [
                {
                  role: 'user',
                  content: {
                    type: 'text',
                    text: `Review this vibedebt desk report and help me prioritize today's comprehension-debt tasks:\n\n${JSON.stringify(desk, null, 2)}`,
                  },
                },
              ],
            },
          };
        }
        if (pName === 'vibedebt-study') {
          const built = buildStudyPrompt({
            repoPath: defaultRepo,
            atlasDir,
            repoSlug,
            target: params?.arguments?.target || '',
          });
          return {
            jsonrpc: '2.0',
            id,
            result: {
              description: `2-minute briefing prompt for ${built.note.title}`,
              messages: [
                {
                  role: 'user',
                  content: { type: 'text', text: built.prompt },
                },
              ],
            },
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown prompt: ${pName}` },
        };
      }

      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    } catch (err) {
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err.message || 'Internal error' },
      };
    }
  }

  return {
    handleMessage,
    exposedTools,
    allowWrite: Boolean(allowWrite),
  };
}

export function formatMcpConfig({
  target = 'json',
  repoPath = '',
  write = false,
} = {}) {
  const args = [BIN_PATH, 'mcp'];
  if (repoPath) args.push('--repo', path.resolve(repoPath));
  if (write) args.push('--write');

  const entry = {
    command: 'node',
    args,
  };
  const mcpJson = { mcpServers: { vibedebt: entry } };
  const t = String(target || 'json').toLowerCase();

  if (t === 'claude') {
    const cliArgs = args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ');
    return [
      '# Claude Code (CLI):',
      `claude mcp add vibedebt -- node ${cliArgs}`,
      '',
      '# Or add to ~/.claude.json / .mcp.json:',
      JSON.stringify(mcpJson, null, 2),
    ].join('\n');
  }

  if (t === 'codex') {
    const tomlArgs = args.map((a) => JSON.stringify(a)).join(', ');
    return [
      '# Codex CLI (~/.codex/config.toml):',
      '[mcp_servers.vibedebt]',
      'command = "node"',
      `args = [${tomlArgs}]`,
    ].join('\n');
  }

  if (t === 'cursor') {
    return [
      '# Cursor (~/.cursor/mcp.json):',
      JSON.stringify(mcpJson, null, 2),
    ].join('\n');
  }

  if (t === 'antigravity') {
    return [
      '# Antigravity (~/.gemini/antigravity/mcp_config.json):',
      JSON.stringify(mcpJson, null, 2),
    ].join('\n');
  }

  return JSON.stringify(mcpJson, null, 2);
}

export function startMcpServer({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  allowWrite = false,
  input = process.stdin,
  output = process.stdout,
} = {}) {
  const dispatcher = createMcpDispatcher({ repoPath, atlasDir, repoSlug, allowWrite });
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  function writeResponse(resp) {
    if (!resp) return;
    const json = JSON.stringify(resp);
    if (useContentLength) {
      const byteLen = Buffer.byteLength(json, 'utf8');
      output.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      output.write(`${json}\n`);
    }
  }

  function processBuffer() {
    while (buffer.length > 0) {
      const headPreview = buffer.subarray(0, Math.min(buffer.length, 32)).toString('utf8');
      if (/^Content-Length:/i.test(headPreview.trimStart())) {
        useContentLength = true;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const headerStr = buffer.subarray(0, headerEnd).toString('utf8');
        const match = headerStr.match(/Content-Length:\s*(\d+)/i);
        if (!match) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }
        const length = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (buffer.length < bodyStart + length) return;
        const bodyStr = buffer.subarray(bodyStart, bodyStart + length).toString('utf8');
        buffer = buffer.subarray(bodyStart + length);
        try {
          const msg = JSON.parse(bodyStr);
          writeResponse(dispatcher.handleMessage(msg));
        } catch {
          writeResponse({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: 'Parse error' },
          });
        }
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx === -1) return;
        const line = buffer.subarray(0, nlIdx).toString('utf8').trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          writeResponse(dispatcher.handleMessage(msg));
        } catch {
          writeResponse({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: 'Parse error' },
          });
        }
      }
    }
  }

  input.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')]);
    processBuffer();
  });

  return dispatcher;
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
  if (args['print-config']) {
    const target = typeof args['print-config'] === 'string' ? args['print-config'] : 'json';
    console.log(
      formatMcpConfig({
        target,
        repoPath: typeof args.repo === 'string' ? args.repo : '',
        write: Boolean(args.write),
      })
    );
    process.exit(0);
  }
  startMcpServer({
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || args.vault || '',
    repoSlug: args['repo-slug'] || '',
    allowWrite: Boolean(args.write),
  });
}
