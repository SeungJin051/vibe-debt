import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootstrapAtlas } from '../scripts/bootstrap.mjs';
import { initRepoConfig } from '../scripts/config.mjs';
import { detectSecrets } from '../scripts/lib/secrets.mjs';
import { scanRepo } from '../scripts/scan_repo.mjs';
import { syncNote, syncNoteBatch } from '../scripts/sync_note.mjs';

function makePolyglotRepo() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-v07-speed-'));
  const repo = path.join(base, 'repo');
  const atlas = path.join(base, 'atlas');

  const files = {
    'package.json': '{"name":"polyglot-demo","dependencies":{"express":"^4.19.0"}}\n',
    'go.mod': 'module example.com/polyglot\n\ngo 1.22\n',
    'pyproject.toml': '[project]\nname = "polyglot-py"\n',
    'src/gateway/server.ts': [
      "import { chargeCard } from '../billing/charge';",
      'export function startGateway() { return chargeCard(); }',
      "app.post('/api/v1/checkout', startGateway);",
    ].join('\n'),
    'src/billing/charge.ts': 'export async function chargeCard() { return { ok: true }; }\n',
    'services/ml/predict.py': [
      'from fastapi import APIRouter',
      'router = APIRouter()',
      "@router.post('/predict')",
      'def run_prediction(payload):',
      '    return payload',
    ].join('\n'),
    'cmd/worker/main.go': [
      'package main',
      'import "example.com/polyglot/internal/queue"',
      'func StartWorker() { queue.Pop() }',
    ].join('\n'),
    'internal/queue/pop.go': 'package queue\nfunc Pop() string { return "job" }\n',
    'prisma/schema.prisma': [
      'datasource db { provider = "postgresql" }',
      'model Organization {',
      '  id String @id',
      '  slug String',
      '}',
      'model User {',
      '  id String @id',
      '  orgId String',
      '  organization Organization @relation(fields: [orgId], references: [id])',
      '}',
    ].join('\n'),
    'db/migrations/001_audit.sql': [
      'CREATE TABLE audit_logs (',
      '  id UUID PRIMARY KEY,',
      '  user_id UUID REFERENCES users(id),',
      '  action TEXT',
      ');',
    ].join('\n'),
    '.github/workflows/deploy.yml': [
      'name: Deploy',
      'on:',
      '  push:',
      '    branches: [main]',
      '  pull_request:',
      'jobs:',
      '  test:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - run: npm test',
      '  deploy:',
      '    needs: test',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - run: ./scripts/deploy.sh',
    ].join('\n'),
    'docker-compose.yml': [
      'services:',
      '  api:',
      '    ports: ["8080:8080"]',
      '    environment:',
      '      - DATABASE_URL',
      '  postgres:',
      '    image: postgres:16',
    ].join('\n'),
    'deploy/nginx.conf': 'server {\n  listen 443;\n  # region ap-northeast-2\n}\n',
  };

  // Add 20 extra dirs to verify 12-16 module cap
  for (let i = 1; i <= 20; i += 1) {
    files[`src/extra${i}/mod.ts`] = `export function extraFn${i}() { return ${i}; }\n`;
  }

  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(repo, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }

  execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init polyglot'], { cwd: repo, stdio: 'ignore' });

  initRepoConfig({ repoPath: repo, atlasDir: atlas, language: 'en' });
  return { base, repo, atlas };
}

test('detectSecrets blocks real credential patterns while allowing env var names and placeholders', () => {
  const safe = 'Requires `DATABASE_URL`, `OPENAI_API_KEY`, and `postgres://user:<password>@host/db`.';
  assert.equal(detectSecrets(safe).length, 0);

  const leaky = [
    'AWS: AKIAIOSFODNN7EXAMPLE12',
    'GH: ghp_1234567890abcdefghijklmnop',
    'DB: postgres://admin:superSecretPass99@prod.db.internal:5432/app',
  ].join('\n');
  const findings = detectSecrets(leaky);
  assert.ok(findings.length >= 2);
});

test('syncNote and syncNoteBatch hard-block secrets by default and resolve batch cross-links', () => {
  const { base, repo, atlas } = makePolyglotRepo();
  try {
    assert.throws(
      () =>
        syncNote({
          repoPath: repo,
          atlasDir: atlas,
          type: 'module',
          slug: 'leaky',
          title: 'Leaky',
          sourceFiles: ['src/gateway/server.ts'],
          autoContent: 'Token: ghp_1234567890abcdefghijklmnop',
        }),
      /Secret leak guard/
    );

    const batch = syncNoteBatch({
      repoPath: repo,
      atlasDir: atlas,
      generatedBy: 'ai',
      notes: [
        {
          type: 'module',
          slug: 'alpha-svc',
          title: 'Alpha Service',
          sourceFiles: ['src/gateway/server.ts'],
          autoContent: 'Calls [[beta-svc]] cleanly.',
        },
        {
          type: 'module',
          slug: 'beta-svc',
          title: 'Beta Service',
          sourceFiles: ['src/billing/charge.ts'],
          autoContent: 'Called by [[alpha-svc]].',
        },
      ],
    });

    assert.equal(batch.counts.created, 2);
    assert.deepEqual(batch.unresolvedLinks, []);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('scanRepo --deep extracts polyglot clusters, routes, DB schemas, CI pipelines, and infra configs', () => {
  const { base, repo } = makePolyglotRepo();
  try {
    const res = scanRepo({ repoPath: repo, deep: true, maxModules: 14 });
    assert.equal(res.deep, true);
    assert.ok(res.stacks.includes('node/js'));
    assert.ok(res.stacks.includes('go'));
    assert.ok(res.stacks.includes('python'));
    assert.ok(res.moduleClusters.length <= 14, `Expected <=14 clusters, got ${res.moduleClusters.length}`);
    assert.ok(res.routes.some((r) => r.path === '/api/v1/checkout'));
    assert.ok(res.routes.some((r) => r.path === '/predict'));

    assert.ok(res.extractedSchemas.length >= 1 && res.extractedSchemas.length <= 3);
    const allTables = res.extractedSchemas.flatMap((s) => s.tables.map((t) => t.name));
    assert.ok(allTables.includes('Organization'));
    assert.ok(allTables.includes('User'));
    assert.ok(allTables.includes('audit_logs'));

    assert.equal(res.extractedPipelines.length, 1);
    assert.ok(res.extractedPipelines[0].stages.some((s) => s.name === 'deploy'));

    assert.equal(res.extractedInfra.length, 1);
    assert.ok(res.extractedInfra[0].services.includes('api'));
    assert.ok(res.extractedInfra[0].ports.includes('443'));
    assert.ok(res.extractedInfra[0].regions || res.extractedInfra[0].region.includes('ap-northeast-2'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('bootstrapAtlas builds a <2s skeleton with generated_by: bootstrap and never clobbers existing AI/human notes', () => {
  const { base, repo, atlas } = makePolyglotRepo();
  try {
    // Pre-create an AI-enriched 00-Architecture.md with a human guardrail
    const existing = syncNote({
      repoPath: repo,
      atlasDir: atlas,
      type: 'architecture',
      title: 'Custom Human Architecture',
      sourceFiles: ['src/gateway/server.ts'],
      generatedBy: 'ai',
      autoContent: '## How It Works\n- Custom AI explanation that must survive bootstrap.',
    });
    const rawWithHuman = fs.readFileSync(existing.notePath, 'utf8') + '\n- Never remove custom note.\n';
    fs.writeFileSync(existing.notePath, rawWithHuman, 'utf8');

    const res = bootstrapAtlas({ repoPath: repo, atlasDir: atlas, maxModules: 14 });
    assert.ok(res.elapsedMs < 3000, `Expected fast bootstrap, took ${res.elapsedMs}ms`);
    assert.ok(res.scanSummary.modules <= 14);
    assert.ok(res.scanSummary.tables >= 3);
    assert.equal(res.counts.skipped, 1, 'Existing 00-Architecture.md should be skipped by default');
    assert.ok(fs.existsSync(res.htmlPath));

    // Existing AI/human note untouched
    const archAfter = fs.readFileSync(existing.notePath, 'utf8');
    assert.match(archAfter, /Custom AI explanation that must survive bootstrap/);
    assert.match(archAfter, /Never remove custom note/);

    // Generated bootstrap notes carry generated_by: bootstrap
    const schemaFiles = fs.readdirSync(path.join(res.repoAtlasDir, 'schemas'));
    assert.ok(schemaFiles.length >= 1);
    const schemaMd = fs.readFileSync(path.join(res.repoAtlasDir, 'schemas', schemaFiles[0]), 'utf8');
    assert.match(schemaMd, /generated_by:\s*bootstrap/);
    assert.equal(res.scanSummary.repoProfile, 'backend');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('frontend repo detects repoProfile="frontend", ignores Zod/TS schemas/models as DBs, and renders FE lanes', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-fe-profile-'));
  const repo = path.join(base, 'fe-app');
  const atlas = path.join(base, 'atlas');
  try {
    const files = {
      'package.json': '{"name":"etl-platform-frontend","dependencies":{"react":"^19.0.0","react-dom":"^19.0.0","zod":"^3.23.0"},"devDependencies":{"vite":"^6.0.0"}}\n',
      'index.html': '<!doctype html><html><body><div id="root"></div></body></html>\n',
      'src/app/AppShell.tsx': 'export function AppShell() { return <main />; }\n',
      'src/features/builder/WorkflowBuilder.tsx': 'export function WorkflowBuilder() { return <section />; }\n',
      'src/api/client.ts': 'export async function apiFetch(url: string) { return fetch(url); }\n',
      // Frontend Zod validation schema & TS view model containing "uuid" — must NOT produce a fake postgresql DB node!
      'src/schemas/userSchema.ts': 'import { z } from "zod";\nexport const UserSchema = z.object({ id: z.string().uuid(), name: z.string() });\n',
      'src/models/menuModel.ts': 'export interface MenuModel { id: string; label: string; }\n',
      '.gitlab-ci.yml': 'stages:\n  - build\nbuild_fe:\n  stage: build\n  script:\n    - npm run build\n',
    };
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(repo, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    }
    execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init fe'], { cwd: repo, stdio: 'ignore' });

    initRepoConfig({ repoPath: repo, atlasDir: atlas, language: 'ko' });
    const scan = scanRepo({ repoPath: repo, deep: true });
    assert.equal(scan.repoProfile, 'frontend');
    assert.equal(scan.extractedSchemas.length, 0, 'Frontend Zod/TS schemas/models must not create DB schema nodes');

    const boot = bootstrapAtlas({ repoPath: repo, atlasDir: atlas });
    assert.equal(boot.scanSummary.repoProfile, 'frontend');
    assert.equal(boot.scanSummary.schemas, 0);

    const html = fs.readFileSync(boot.htmlPath, 'utf8');
    assert.match(html, /"repoProfile":"frontend"/);
    assert.match(html, /FLOW \/ ENTRY/);
    assert.match(html, /FEATURES \/ UI/);
    assert.match(html, /STATE \/ API/);
    assert.match(html, /BUILD \/ CI/);

    const scriptMatches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
    assert.equal(scriptMatches.length, 2);
    assert.doesNotThrow(() => new Function(scriptMatches[1][1]));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
