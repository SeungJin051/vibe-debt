import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { buildAtlasHtml, loadAtlasDataset } from '../scripts/build_html.mjs';

test('buildAtlasHtml compiles self-contained offline HTML with safe JSON escaping and edges', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-html-test-'));
  const repoDir = path.join(root, 'repo');
  const atlasDir = path.join(root, 'atlas');
  const homeDir = path.join(root, 'home');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'src', 'client.ts'), 'export const x = 1;\n');
    fs.writeFileSync(path.join(repoDir, 'src', 'server.ts'), 'export const y = 2;\n');

    execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
    execFileSync('git', ['add', '.'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'html-demo' });

    syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'fe-client',
      title: 'FE Client',
      layer: ['fe'],
      sourceFiles: ['src/client.ts'],
      autoContent: '## Responsibility\nCalls [[be-server]] using `</script>` edge payload.',
    });

    const serverNote = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'be-server',
      title: 'BE Server',
      layer: ['be', 'boundary'],
      sourceFiles: ['src/server.ts'],
      autoContent: '## Responsibility\nImplements [[MCP Protocol]].',
    });

    fs.appendFileSync(serverNote.notePath, '\n- Never swallow upstream error codes\n', 'utf8');

    syncNote({
      repoPath: repoDir,
      type: 'concept',
      title: 'MCP Protocol',
      autoContent: '## Core Mechanism\nJSON-RPC 2.0 tool calling.',
    });

    const dataset = loadAtlasDataset({ repoPath: repoDir });
    assert.equal(dataset.stats.modules, 2);
    assert.equal(dataset.stats.concepts, 1);
    assert.equal(dataset.stats.guardrails, 1);
    assert.equal(dataset.edges.length, 2);

    const built = buildAtlasHtml({ repoPath: repoDir });
    assert.ok(fs.existsSync(built.outputPath));

    const html = fs.readFileSync(built.outputPath, 'utf8');
    assert.match(html, /<!DOCTYPE html>/);
    // Must not depend on external CDNs
    assert.doesNotMatch(html, /<script[^>]+src="https?:/i);
    assert.doesNotMatch(html, /<link[^>]+href="https?:/i);
    // Embedded script tag injection must be safely escaped
    assert.doesNotMatch(html, /<\/script>` edge payload/);
    assert.match(html, /\\u003c\/script\\u003e/);
    // Inline app script must be syntactically valid JavaScript
    const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 2);
    assert.doesNotThrow(() => JSON.parse(scripts[0][1]));
    assert.doesNotThrow(() => new Function(scripts[1][1]));
    assert.match(html, /id="langBtn"/);
    assert.match(html, /<html lang="en"/);
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('EN/KO language config persists, scaffolds Korean human sections, and compiles <html lang="ko">', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-i18n-test-'));
  const repoDir = path.join(root, 'repo');
  const atlasDir = path.join(root, 'atlas');
  const homeDir = path.join(root, 'home');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'src', 'index.ts'), 'export const ok = true;\n');

    execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
    execFileSync('git', ['add', '.'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

    const cfg = initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'ko-demo', language: 'ko' });
    assert.equal(cfg.language, 'ko');

    const created = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'core-entry',
      title: 'Core Entry',
      layer: ['be'],
      sourceFiles: ['src/index.ts'],
      autoContent: '## 역할\n엔트리 포인트.',
    });
    assert.equal(created.language, 'ko');
    const md = fs.readFileSync(created.notePath, 'utf8');
    assert.match(md, /## 레거시 주의점 \(Guardrails\)/);
    assert.match(md, /## 내 메모 & 트레이드오프/);

    const dataset = loadAtlasDataset({ repoPath: repoDir });
    assert.equal(dataset.language, 'ko');

    const built = buildAtlasHtml({ repoPath: repoDir });
    assert.equal(built.language, 'ko');
    const html = fs.readFileSync(built.outputPath, 'utf8');
    assert.match(html, /<html lang="ko"/);
    assert.match(html, /기능, 파일명, 키워드 검색\.\.\./);
    const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/g)];
    assert.doesNotThrow(() => new Function(scripts[1][1]));
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v0.3 infra, schema (ERD tables/FKs), and pipeline notes sync and compile cleanly', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-infra-test-'));
  const repoDir = path.join(root, 'repo');
  const atlasDir = path.join(root, 'atlas');
  const homeDir = path.join(root, 'home');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    fs.mkdirSync(path.join(repoDir, 'deploy'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'deploy', 'nginx.conf'), 'server { listen 80; }\n');
    fs.writeFileSync(path.join(repoDir, 'deploy', 'schema.sql'), 'CREATE TABLE users (id uuid);\n');
    fs.writeFileSync(path.join(repoDir, '.github', 'workflows', 'deploy.yml'), 'name: deploy\n');

    execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
    execFileSync('git', ['add', '.'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'infra-demo' });

    const infraRes = syncNote({
      repoPath: repoDir,
      type: 'infra',
      slug: 'edge-nginx',
      title: 'Infra: Edge Nginx',
      provider: 'nginx / eks',
      region: 'ap-northeast-2',
      env: 'prod',
      sourceFiles: ['deploy/nginx.conf'],
      autoContent: '## Topology\nProxies traffic in ap-northeast-2.',
    });
    assert.match(infraRes.notePath, /\/infra\/edge-nginx\.md$/);

    const schemaRes = syncNote({
      repoPath: repoDir,
      type: 'schema',
      slug: 'main-pg',
      title: 'Schema: Main Postgres',
      engine: 'postgresql-16',
      region: 'ap-northeast-2',
      env: 'prod',
      sourceFiles: ['deploy/schema.sql'],
      autoContent: [
        '## Tables',
        '| Table | PK | Key Columns | Relations (FK) |',
        '|---|---|---|---|',
        '| `orgs` | `id (uuid)` | `slug`, `region` | — |',
        '| `users` | `id (uuid)` | `org_id`, `email` | `org_id -> orgs.id` |',
      ].join('\n'),
    });
    assert.match(schemaRes.notePath, /\/schemas\/main-pg\.md$/);

    const pipeRes = syncNote({
      repoPath: repoDir,
      type: 'pipeline',
      slug: 'ci-deploy',
      title: 'Pipeline: CI Deploy',
      provider: 'github-actions',
      region: 'ap-northeast-2',
      trigger: 'push(main)',
      sourceFiles: ['.github/workflows/deploy.yml'],
      autoContent: [
        '## Stages',
        '| Stage | Condition | Runs / Tools | Target |',
        '|---|---|---|---|',
        '| `Test` | `PR, push` | `npm test` | `ubuntu-latest` |',
        '| `Deploy` | `push(main)` | `helm upgrade` -> [[edge-nginx]] | `ap-northeast-2` |',
      ].join('\n'),
    });
    assert.match(pipeRes.notePath, /\/pipelines\/ci-deploy\.md$/);
    assert.deepEqual(pipeRes.unresolvedLinks, []);

    const dataset = loadAtlasDataset({ repoPath: repoDir });
    assert.equal(dataset.stats.infra, 1);
    assert.equal(dataset.stats.schemas, 1);
    assert.equal(dataset.stats.pipelines, 1);
    assert.equal(dataset.stats.tables, 2);

    const schemaNode = dataset.nodes.find((n) => n.type === 'schema');
    assert.equal(schemaNode.tableCount, 2);
    assert.equal(schemaNode.schemaGraph.relations.length, 1);
    assert.deepEqual(schemaNode.schemaGraph.relations[0], {
      fromTable: 'users',
      fromColumn: 'org_id',
      toTable: 'orgs',
      toColumn: 'id',
    });

    const pipeNode = dataset.nodes.find((n) => n.type === 'pipeline');
    assert.equal(pipeNode.pipelineStages.length, 2);
    assert.equal(pipeNode.pipelineStages[1].name, 'Deploy');

    const built = buildAtlasHtml({ repoPath: repoDir });
    const html = fs.readFileSync(built.outputPath, 'utf8');
    assert.match(html, /id="tabGraph"/);
    assert.match(html, /id="tabDocs"/);
    assert.match(html, /obs-node/);
    assert.match(html, /renderSchemaErdSvg/);
    assert.match(html, /renderPipelineTrackHtml/);
    const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/g)];
    assert.doesNotThrow(() => new Function(scripts[1][1]));
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
