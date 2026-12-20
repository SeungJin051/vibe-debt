import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { checkStale } from '../scripts/check_stale.mjs';
import { buildSessionInjection } from '../scripts/inject_context.mjs';
import { scanRepo } from '../scripts/scan_repo.mjs';
import { startAtlasServer } from '../scripts/serve_atlas.mjs';
import {
  appendGuardrailToBody,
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

  const body = '# Note\n\n<!-- vibedebt:auto:start -->\nAuto\n<!-- vibedebt:auto:end -->\n\n## Guardrails\n- Rule 1\n';
  const next = appendGuardrailToBody(body, 'Rule 2');
  assert.match(next, /- Rule 1\n- Rule 2\n/);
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

test('inject_context prioritizes guardrails matching actively edited working-tree files', () => {
  const { root, repoDir, atlasDir, homeDir } = setupRepo('vibedebt-rank-test-');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    fs.writeFileSync(path.join(repoDir, 'src', 'alpha.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(repoDir, 'src', 'zebra.ts'), 'export const z = 2;\n');
    gitInitCommit(repoDir);
    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'rank-demo' });

    const alphaNote = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'alpha-mod',
      title: 'Alpha Mod',
      sourceFiles: ['src/alpha.ts'],
      autoContent: '## Info\nAlpha',
    });
    const zebraNote = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'zebra-mod',
      title: 'Zebra Mod',
      sourceFiles: ['src/zebra.ts'],
      autoContent: '## Info\nZebra',
    });

    fs.appendFileSync(alphaNote.notePath, '\n- Alpha unrelated rule\n', 'utf8');
    fs.appendFileSync(zebraNote.notePath, '\n- Zebra critical active rule\n', 'utf8');

    // Edit src/zebra.ts -> Zebra guardrail must jump ahead of Alpha even though Alpha sorts first alphabetically
    fs.writeFileSync(path.join(repoDir, 'src', 'zebra.ts'), 'export const z = 99;\n');
    const out = buildSessionInjection({ cwd: repoDir });
    const msg = out.injectSteps[0].systemMessage.systemMessage;
    const zebraIdx = msg.indexOf('[active] [Zebra Mod] Zebra critical active rule');
    const alphaIdx = msg.indexOf('[Alpha Mod] Alpha unrelated rule');
    assert.ok(zebraIdx !== -1, 'Expected active tag on Zebra guardrail');
    assert.ok(alphaIdx !== -1);
    assert.ok(zebraIdx < alphaIdx, 'Active working-tree guardrail must appear before unrelated guardrails');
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

test('vibedebt serve serves live Atlas HTML and persists 1-click verify + inline guardrails to Markdown', async () => {
  const { root, repoDir, atlasDir, homeDir } = setupRepo('vibedebt-serve-test-');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;
  let started = null;

  try {
    fs.writeFileSync(path.join(repoDir, 'src', 'router.ts'), 'export function dispatch() {}\n');
    gitInitCommit(repoDir);
    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'serve-demo', editorScheme: 'cursor' });

    const note = syncNote({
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

    // 2. POST /api/verify marks note verified on disk
    const verifyRes = await fetch(`${started.url}/api/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'router', unverify: false }),
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = await verifyRes.json();
    assert.equal(verifyJson.ok, true);
    assert.equal(verifyJson.dataset.stats.verified, 1);
    assert.match(fs.readFileSync(note.notePath, 'utf8'), /status: verified/);

    // 3. POST /api/guardrail appends rule without touching auto-block
    const grRes = await fetch(`${started.url}/api/guardrail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'router', rule: 'Never bypass timeout middleware' }),
    });
    assert.equal(grRes.status, 200);
    const grJson = await grRes.json();
    assert.equal(grJson.ok, true);
    assert.equal(grJson.dataset.stats.guardrails, 1);
    const mdAfter = fs.readFileSync(note.notePath, 'utf8');
    assert.match(mdAfter, /Never bypass timeout middleware/);
    assert.match(mdAfter, /Dispatches calls at `src\/router\.ts:1`\./);
  } finally {
    if (started) {
      await new Promise((resolve) => started.server.close(resolve));
    }
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
