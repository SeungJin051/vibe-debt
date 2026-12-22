import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAtlas } from '../scripts/check_atlas.mjs';
import { initRepoConfig } from '../scripts/config.mjs';
import { formatMcpConfig } from '../scripts/mcp_server.mjs';
import { startAtlasServer } from '../scripts/serve_atlas.mjs';
import { syncNoteBatch } from '../scripts/sync_note.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '../bin/vibedebt.mjs');

function makeFixture() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-v07-ops-'));
  const repo = path.join(base, 'repo');
  const atlas = path.join(base, 'atlas');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'auth.ts'), 'export function login() {\n  return true;\n}\n');
  fs.writeFileSync(path.join(repo, 'src', 'billing.ts'), 'export function charge() {\n  return 42;\n}\n');

  execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repo, stdio: 'ignore' });

  initRepoConfig({ repoPath: repo, atlasDir: atlas, language: 'en' });

  syncNoteBatch({
    repoPath: repo,
    atlasDir: atlas,
    generatedBy: 'ai',
    notes: [
      {
        type: 'architecture',
        slug: '00-Architecture',
        title: 'Demo Architecture',
        layer: ['boundary'],
        sourceFiles: ['src/auth.ts'],
        status: 'verified',
        autoContent: 'Links [[auth-flow]] and [[auth-mod]].',
      },
      {
        type: 'flow',
        slug: 'auth-flow',
        title: 'Flow: Auth Login',
        layer: ['fe', 'be'],
        sourceFiles: ['src/auth.ts'],
        autoContent: '1. Calls [[auth-mod]] (`src/auth.ts:1`)',
      },
      {
        type: 'module',
        slug: 'auth-mod',
        title: 'Module: Auth',
        layer: ['be'],
        sourceFiles: ['src/auth.ts'],
        autoContent: 'Implements login (`src/auth.ts:1`).',
      },
      {
        type: 'module',
        slug: 'orphan-billing',
        title: 'Module: Orphan Billing',
        layer: ['be'],
        sourceFiles: ['src/billing.ts'],
        autoContent: 'Standalone billing module.',
      },
    ],
  });

  return { base, repo, atlas };
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(body) }));
      })
      .on('error', reject);
  });
}

function sendMcpRequests(args, requests) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_PATH, 'mcp', ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const responses = [];

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      const lines = stdout.split('\n');
      stdout = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        responses.push(JSON.parse(line));
      }
      if (responses.length >= requests.length) {
        child.kill();
        resolve(responses);
      }
    });
    child.stderr.on('data', (c) => (stderr += c.toString('utf8')));
    child.on('error', reject);
    child.on('exit', () => {
      if (responses.length < requests.length) {
        reject(new Error(`MCP exited early (${responses.length}/${requests.length}). stderr: ${stderr}`));
      }
    });

    for (const req of requests) {
      child.stdin.write(`${JSON.stringify(req)}\n`);
    }
  });
}

test('checkAtlas detects warnings (orphan module) vs errors (broken wikilink, drifted anchor) and enforces --strict', async () => {
  const { base, repo, atlas } = makeFixture();
  try {
    const baseReport = checkAtlas({ repoPath: repo, atlasDir: atlas, strict: false });
    assert.equal(baseReport.ok, true);
    assert.equal(baseReport.errorCount, 0);
    assert.equal(baseReport.enrichment.aiCount, 4);
    assert.equal(baseReport.enrichment.percent, 100);
    assert.ok(baseReport.warnings.some((w) => w.code === 'orphan_module'));

    const capReport = checkAtlas({ repoPath: repo, atlasDir: atlas, strict: false, maxNotes: 3 });
    assert.ok(capReport.warnings.some((w) => w.code === 'too_many_notes'));

    const strictReport = checkAtlas({ repoPath: repo, atlasDir: atlas, strict: true });
    assert.equal(strictReport.ok, false);

    // Live server /api/check responds cleanly
    const srv = await startAtlasServer({ repoPath: repo, atlasDir: atlas, port: 0, watch: false });
    try {
      const checkRes = await httpGetJson(`${srv.url}/api/check`);
      assert.equal(checkRes.status, 200);
      assert.equal(checkRes.json.ok, true);
    } finally {
      await new Promise((r) => srv.server.close(r));
    }

    // Introduce a broken wikilink and out-of-range line anchor
    const modPath = path.join(baseReport.repoAtlasDir, 'modules', 'orphan-billing.md');
    const raw = fs.readFileSync(modPath, 'utf8').replace(
      'Standalone billing module.',
      'Links [[missing-note]] at `src/billing.ts:999`.'
    );
    fs.writeFileSync(modPath, raw, 'utf8');

    const broken = checkAtlas({ repoPath: repo, atlasDir: atlas, strict: false });
    assert.equal(broken.ok, false);
    assert.ok(broken.errors.some((e) => e.code === 'unresolved_wikilink'));
    assert.ok(broken.errors.some((e) => e.code === 'drifted_line_anchor'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('vibedebt mcp runs stdio JSON-RPC 2.0 E2E with read-only default, --write unlock, and --print-config', async () => {
  const { base, repo, atlas } = makeFixture();
  try {
    // 1. Read-only mode (default)
    const roResponses = await sendMcpRequests(
      ['--repo', repo, '--atlas', atlas],
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'vibedebt_recall', arguments: { query: 'auth' } } },
        {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: {
            name: 'vibedebt_sync_batch',
            arguments: { notes: [{ type: 'module', slug: 'blocked', title: 'Blocked', autoContent: 'x' }] },
          },
        },
      ]
    );

    assert.equal(roResponses[0].result.serverInfo.name, 'vibedebt');
    const roToolNames = roResponses[1].result.tools.map((t) => t.name);
    assert.deepEqual(roToolNames, ['vibedebt_recall', 'vibedebt_scan', 'vibedebt_check']);
    assert.equal(roResponses[2].result.isError, false);
    const recallPayload = JSON.parse(roResponses[2].result.content[0].text);
    assert.ok(recallPayload.notes.length >= 1);
    assert.equal(roResponses[3].result.isError, true, 'Write tool must be blocked in read-only mode');
    assert.match(roResponses[3].result.content[0].text, /read-only/i);

    // 2. Write mode (--write)
    const rwResponses = await sendMcpRequests(
      ['--repo', repo, '--atlas', atlas, '--write'],
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'vibedebt_sync_batch',
            arguments: {
              notes: [
                {
                  type: 'module',
                  slug: 'mcp-added',
                  title: 'Module: MCP Added',
                  sourceFiles: ['src/auth.ts'],
                  autoContent: 'Synced via MCP `--write`.',
                },
              ],
            },
          },
        },
      ]
    );
    const rwToolNames = rwResponses[0].result.tools.map((t) => t.name);
    assert.ok(rwToolNames.includes('vibedebt_sync_batch'));
    assert.equal(rwResponses[1].result.isError, false);

    // 3. Config snippet generator
    const claudeCfg = formatMcpConfig({ target: 'claude', repoPath: repo, write: false });
    assert.match(claudeCfg, /claude mcp add vibedebt/);
    const codexCfg = formatMcpConfig({ target: 'codex', repoPath: repo, write: true });
    assert.match(codexCfg, /\[mcp_servers\.vibedebt\]/);
    assert.match(codexCfg, /--write/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
