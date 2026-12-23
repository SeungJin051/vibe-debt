import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { checkStale } from '../scripts/check_stale.mjs';
import { scanRepo } from '../scripts/scan_repo.mjs';
import { startAtlasServer } from '../scripts/serve_atlas.mjs';
import {
  extractFileLineAnchors,
  extractPipelineStages,
  extractSchemaGraph,
} from '../scripts/lib/frontmatter.mjs';

function setupRepo(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const repoDir = path.join(root, 'repo');
  const atlasDir = path.join(root, 'atlas');
  const homeDir = path.join(root, 'home');
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  return { root, repoDir, atlasDir, homeDir };
}

function gitInitCommit(repoDir, msg = 'init') {
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  execFileSync('git', ['add', '.'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', msg], { cwd: repoDir });
}

test('dynamic header mapping parses 3-column and reordered ERD/pipeline tables + file:line anchors', () => {
  const md3Col = [
    '| Table | Relations (FK) | Key Columns |',
    '|---|---|---|',
    '| `orders` | `user_id -> users.id` | `id`, `user_id`, `total` |',
    '| `users` | — | `id`, `email` |',
  ].join('\n');
  const sg = extractSchemaGraph(md3Col);
  assert.equal(sg.tables.length, 2);
  assert.equal(sg.relations.length, 1);
  assert.deepEqual(sg.relations[0], {
    fromTable: 'orders',
    fromColumn: 'user_id',
    toTable: 'users',
    toColumn: 'id',
  });
  assert.deepEqual(sg.tables[0].columns, ['id', 'user_id', 'total']);

  const pipeReordered = [
    '| Target | Stage | Runs |',
    '|---|---|---|',
    '| `ap-northeast-2` | `Deploy` | `helm upgrade` |',
  ].join('\n');
  const stages = extractPipelineStages(pipeReordered);
  assert.equal(stages.length, 1);
  assert.equal(stages[0].name, 'Deploy');
  assert.equal(stages[0].target, 'ap-northeast-2');
  assert.equal(stages[0].runs, 'helm upgrade');

  const anchors = extractFileLineAnchors('See `src/router.ts:42` and (deploy/nginx.conf:10).');
  assert.deepEqual(anchors, [
    { file: 'src/router.ts', line: 42 },
    { file: 'deploy/nginx.conf', line: 10 },
  ]);
});

test('checkStale ignores whitespace-only formatting edits and flags drifted out-of-range file:line anchors', () => {
  const { root, repoDir, atlasDir, homeDir } = setupRepo('vibedebt-ws-test-');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    fs.writeFileSync(path.join(repoDir, 'src', 'a.ts'), 'export function run() {\n  return 1;\n}\n');
    gitInitCommit(repoDir);
    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'ws-demo' });

    syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'mod-a',
      title: 'Module: A',
      sourceFiles: ['src/a.ts'],
      autoContent: '## Entry\nCalls `src/a.ts:2` to return value.',
    });

    // Pure whitespace/indentation change should NOT trigger stale with default ignoreWhitespace=true
    fs.writeFileSync(path.join(repoDir, 'src', 'a.ts'), 'export function run() {\n    return   1;   \n}\n');
    const wsCheck = checkStale({ repoPath: repoDir });
    assert.equal(wsCheck.staleCount, 0);

    // Out-of-range line anchor (`src/a.ts:999`) MUST trigger drifted_line_anchors
    syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'mod-a',
      title: 'Module: A',
      sourceFiles: ['src/a.ts'],
      autoContent: '## Entry\nCalls `src/a.ts:999` which no longer exists.',
    });
    const driftCheck = checkStale({ repoPath: repoDir });
    assert.equal(driftCheck.staleCount, 1);
    assert.ok(driftCheck.staleNotes[0].reasons.includes('drifted_line_anchors'));
    assert.equal(driftCheck.staleNotes[0].driftedAnchors[0].line, 999);
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scanRepo discovers stacks, entrypoints, infra/schema/pipeline files, and git hotspots', () => {
  const { root, repoDir } = setupRepo('vibedebt-scan-test-');
  try {
    fs.mkdirSync(path.join(repoDir, 'deploy'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, 'prisma'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'package.json'), '{"name":"scan-demo"}\n');
    fs.writeFileSync(path.join(repoDir, 'src', 'server.ts'), 'console.log("hi");\n');
    fs.writeFileSync(path.join(repoDir, 'deploy', 'nginx.conf'), 'server {}\n');
    fs.writeFileSync(path.join(repoDir, 'prisma', 'schema.prisma'), 'model User { id Int @id }\n');
    fs.writeFileSync(path.join(repoDir, '.github', 'workflows', 'ci.yml'), 'name: ci\n');
    gitInitCommit(repoDir);

    const report = scanRepo({ repoPath: repoDir });
    assert.ok(report.stacks.includes('node/js'));
    assert.ok(report.entrypoints.includes('src/server.ts'));
    assert.ok(report.infraFiles.includes('deploy/nginx.conf'));
    assert.ok(report.schemaFiles.includes('prisma/schema.prisma'));
    assert.ok(report.pipelineFiles.includes('.github/workflows/ci.yml'));
    assert.ok(report.hotspots.length > 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('vibedebt serve serves read-only live Atlas HTML, /api/dataset, and /api/check', async () => {
  const { root, repoDir, atlasDir, homeDir } = setupRepo('vibedebt-serve-test-');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;
  let started = null;

  try {
    fs.writeFileSync(path.join(repoDir, 'src', 'router.ts'), 'export function dispatch() {}\n');
    gitInitCommit(repoDir);
    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'serve-demo', editorScheme: 'cursor' });

    syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'router',
      title: 'Module: router',
      sourceFiles: ['src/router.ts'],
      autoContent: '## Entry\nDispatches calls at `src/router.ts:1`.',
    });

    started = await startAtlasServer({ port: 0, repoPath: repoDir });

    // 1. Live HTML compiles cleanly with liveApi: true and valid JS syntax
    const htmlRes = await fetch(`${started.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /"liveApi":true/);
    assert.match(html, /"editorScheme":"cursor"/);
    const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/g)];
    assert.doesNotThrow(() => new Function(scripts[1][1]));

    // 2. GET /api/dataset returns cached ontology payload
    const dsRes = await fetch(`${started.url}/api/dataset`);
    assert.equal(dsRes.status, 200);
    const dsJson = await dsRes.json();
    assert.equal(dsJson.nodes.length, 1);
    assert.equal(dsJson.nodes[0].slug, 'router');
    assert.equal(dsJson.editorScheme, 'cursor');

    // 3. GET /api/check returns hygiene report
    const checkRes = await fetch(`${started.url}/api/check`);
    assert.equal(checkRes.status, 200);
    const checkJson = await checkRes.json();
    assert.equal(checkJson.ok, true);

    // 4. GET /api/file resolves exact path, redundant repo-folder prefix, and filename hint safely
    assert.match(html, /id="codeBackdrop"/);
    const fileRes = await fetch(`${started.url}/api/file?path=src/router.ts&line=1`);
    assert.equal(fileRes.status, 200);
    const fileJson = await fileRes.json();
    assert.equal(fileJson.ok, true);
    assert.equal(fileJson.path, 'src/router.ts');
    assert.equal(fileJson.line, 1);
    assert.match(fileJson.content, /export function dispatch/);

    // Redundant repo folder prefix (e.g., repo/src/router.ts) and bare filename (router.ts) resolve cleanly
    const prefixedRes = await fetch(`${started.url}/api/file?path=repo/src/router.ts&line=1`);
    assert.equal(prefixedRes.status, 200);
    const baseRes = await fetch(`${started.url}/api/file?path=router.ts&line=1`);
    assert.equal(baseRes.status, 200);

    // Path traversal & sensitive files are blocked with 403
    fs.writeFileSync(path.join(repoDir, '.env'), 'SECRET=123\n');
    const escRes = await fetch(`${started.url}/api/file?path=../../etc/passwd`);
    assert.equal(escRes.status, 403);
    const envRes = await fetch(`${started.url}/api/file?path=.env`);
    assert.equal(envRes.status, 403);
  } finally {
    if (started) {
      await new Promise((resolve) => started.server.close(resolve));
    }
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
