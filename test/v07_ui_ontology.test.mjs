import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildAtlasHtml, loadAtlasDataset } from '../scripts/build_html.mjs';
import { initRepoConfig } from '../scripts/config.mjs';
import { extractConcepts, extractConnectionContracts, extractFlowSteps } from '../scripts/lib/frontmatter.mjs';
import { syncNoteBatch } from '../scripts/sync_note.mjs';

function make40NodeFixture() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-v07-ui-'));
  const repo = path.join(base, 'repo');
  const atlas = path.join(base, 'atlas');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'app.ts'), 'export function main() { return true; }\n');
  execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repo, stdio: 'ignore' });
  initRepoConfig({ repoPath: repo, atlasDir: atlas, language: 'ko' });

  const notes = [
    {
      type: 'architecture',
      slug: '00-Architecture',
      title: 'Scale System Architecture',
      layer: ['boundary', 'be'],
      sourceFiles: ['src/app.ts'],
      status: 'verified',
      autoContent: [
        '## How It Works',
        '- 40-node topology test covering [[flow-1]] and [[mod-1]].',
        '',
        '## Connection Contracts',
        '| Target | Contract / Purpose | Failure Mode | Anchor |',
        '|---|---|---|---|',
        '| [[mod-1]] | Primary request dispatcher | Throws 503 if worker pool exhausted | `src/app.ts:1` |',
      ].join('\n'),
    },
  ];

  for (let i = 1; i <= 32; i += 1) {
    const next = i < 32 ? `[[mod-${i + 1}]]` : '[[schema-core]]';
    notes.push({
      type: 'module',
      slug: `mod-${i}`,
      title: `Module ${i}`,
      layer: [i <= 8 ? 'fe' : i <= 16 ? 'boundary' : 'be'],
      sourceFiles: ['src/app.ts'],
      status: i % 3 === 0 ? 'verified' : 'draft',
      autoContent: [
        '## How It Works',
        `- Handles domain slice #${i} and forwards payload to ${next}.`,
        '',
        '## Connection Contracts',
        '| Target | Contract / Purpose | Failure Mode | Anchor |',
        '|---|---|---|---|',
        `| ${next} | Passes validated DTO #${i} | Silent drop on schema mismatch | \`src/app.ts:1\` |`,
      ].join('\n'),
    });
  }

  for (let f = 1; f <= 5; f += 1) {
    notes.push({
      type: 'flow',
      slug: `flow-${f}`,
      title: `Flow ${f}: End-to-End Request`,
      layer: ['fe', 'boundary', 'be'],
      sourceFiles: ['src/app.ts'],
      autoContent: [
        '## How It Works',
        `- Traces flow #${f} across FE -> Boundary -> BE.`,
        '',
        '## Execution Flow',
        `1. Entry in [[mod-${f}]] validates client input (\`src/app.ts:1\`)`,
        `2. Dispatches through [[mod-${f + 8}]] gateway boundary`,
        `3. Persists state in [[schema-core]]`,
      ].join('\n'),
    });
  }

  notes.push(
    {
      type: 'schema',
      slug: 'schema-core',
      title: 'Schema: Core Postgres',
      layer: ['infra'],
      engine: 'postgresql',
      sourceFiles: ['src/app.ts'],
      autoContent: [
        '## Tables',
        '| Table | PK | Key Columns | Relations (FK) |',
        '|---|---|---|---|',
        '| `orgs` | `id` | `slug` | — |',
        '| `users` | `id` | `org_id`, `email` | `org_id -> orgs.id` |',
      ].join('\n'),
    },
    {
      type: 'pipeline',
      slug: 'pipe-ci',
      title: 'Pipeline: CI Deploy',
      layer: ['infra'],
      provider: 'github-actions',
      sourceFiles: ['src/app.ts'],
      autoContent: [
        '## Stages',
        '| Stage | Condition | Runs / Tools | Target |',
        '|---|---|---|---|',
        '| `Test` | `PR` | `npm test` | `ubuntu-latest` |',
      ].join('\n'),
    }
  );

  syncNoteBatch({ repoPath: repo, atlasDir: atlas, notes, generatedBy: 'ai' });
  return { base, repo, atlas };
}

test('extractFlowSteps and extractConnectionContracts parse markdown contracts accurately', () => {
  const md = [
    '## Execution Flow',
    '1. Client calls [[api-gateway]] with bearer token (`src/client.ts:12`)',
    '2. Gateway routes to [[billing-worker]] (`src/router.ts:45`)',
    '',
    '## Connection Contracts',
    '| Target | Contract / Purpose | Failure Mode | Anchor |',
    '|---|---|---|---|',
    '| [[api-gateway]] | Sends signed JSON payload | 401 on expired JWT | `src/client.ts:12` |',
  ].join('\n');

  const steps = extractFlowSteps(md);
  assert.equal(steps.length, 2);
  assert.equal(steps[0].target, 'api-gateway');
  assert.equal(steps[1].target, 'billing-worker');

  const contracts = extractConnectionContracts(md);
  assert.equal(contracts.length, 2);
  const gw = contracts.find((c) => c.target === 'api-gateway');
  assert.ok(gw);
  assert.match(gw.contract, /signed JSON/);
  assert.match(gw.failure, /401/);
  const bw = contracts.find((c) => c.target === 'billing-worker');
  assert.ok(bw && bw.contract.includes('Gateway routes'));
});

test('Phase 1 Obsidian+Linear 50:50 UI compiles cleanly for 40 nodes with zero external CDNs and valid JS', () => {
  const { base, repo, atlas } = make40NodeFixture();
  try {
    const dataset = loadAtlasDataset({ repoPath: repo, atlasDir: atlas, language: 'ko' });
    assert.equal(dataset.nodes.length, 40);
    assert.equal(dataset.unresolvedLinks.length, 0);

    // Edges carry Connection Contract metadata
    const contractEdge = dataset.edges.find((e) => e.contract && e.contract.includes('Primary request dispatcher'));
    assert.ok(contractEdge, 'Expected edge to carry parsed Connection Contract');
    assert.match(contractEdge.failure, /503/);

    // Flow node carries resolved flowSteps
    const flow1 = dataset.nodes.find((n) => n.slug === 'flow-1');
    assert.ok(flow1 && flow1.flowSteps.length === 3);
    assert.ok(flow1.flowSteps[0].targetId, 'Expected flow step targetId to resolve');

    const res = buildAtlasHtml({ repoPath: repo, atlasDir: atlas, language: 'ko' });
    const html = fs.readFileSync(res.outputPath, 'utf8');

    // Zero external scripts/links
    assert.doesNotMatch(html, /<script[^>]+src=["']https?:/i);
    assert.doesNotMatch(html, /<link[^>]+href=["']https?:/i);

    // Hybrid compact pill nodes + real hash history + clickable edges + read-only single pane + scrollbars
    assert.match(html, /obs-node/);
    assert.match(html, /hashchange/);
    assert.match(html, /selectEdge/);
    assert.match(html, /brief-box/);
    assert.match(html, /md-table-wrap/);
    assert.match(html, /::-webkit-scrollbar/);
    assert.doesNotMatch(html, /메모 &amp; 규칙/);
    assert.doesNotMatch(html, /repay-dock/);
    assert.doesNotMatch(html, /2분 브리핑/);
    assert.doesNotMatch(html, /오늘 갚을 이해 부채/);

    // Script parses cleanly under Node new Function
    const scriptMatches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
    assert.equal(scriptMatches.length, 2);
    assert.doesNotThrow(() => new Function(scriptMatches[1][1]));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('Quick Briefing preserves full untruncated overview prose and extracts CS concepts', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-brief-cs-'));
  const repo = path.join(base, 'repo');
  const atlas = path.join(base, 'atlas');
  try {
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'src', 'main.jsx'), 'export function mountApp() {}\n');
    execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: repo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repo, stdio: 'ignore' });

    initRepoConfig({ repoPath: repo, atlasDir: atlas, language: 'ko' });
    const longOverview =
      'React 19 + Vite SPA(JavaScript). `main.jsx`가 빌드 타깃별 manifest·위젯 registry·i18n을 `mountApp`에 주입하고, 라우트는 manifest feature flag로 켜고 끈다. 모든 API 호출은 단일 HTTP 클라이언트 경계에서 인증 토큰을 자동 부착하며, 실패 시 구조화된 에러 코드로 변환해 UI가 일관된 복구 흐름을 유지하도록 설계되어 있다.';
    assert.ok(longOverview.length > 180);

    const md = [
      '## System Overview',
      longOverview,
      '',
      '## 핵심 개념 & CS 지식',
      '- **Composition Root / Dependency Injection** — 앱 진입점(`main.jsx`)에서 manifest와 registry를 한 번만 조립해 주입하면 하위 모듈이 전역 싱글턴에 결합되지 않아 멀티 타깃 빌드와 단위 테스트가 쉬워진다.',
      '- **Feature Flag & Runtime Routing** — 배포 바이너리를 여러 개로 분기하지 않고 런타임 메타데이터로 라우트 노출을 제어하는 전략이다.',
    ].join('\n');

    const parsedConcepts = extractConcepts(md);
    assert.equal(parsedConcepts.length, 2);
    assert.equal(parsedConcepts[0].term, 'Composition Root / Dependency Injection');
    assert.match(parsedConcepts[0].detail, /멀티 타깃 빌드와 단위 테스트가 쉬워진다\./);

    syncNoteBatch({
      repoPath: repo,
      atlasDir: atlas,
      notes: [
        {
          type: 'architecture',
          slug: '00-Architecture',
          title: 'SPA Architecture',
          layer: ['fe'],
          sourceFiles: ['src/main.jsx'],
          autoContent: md,
        },
      ],
    });

    const dataset = loadAtlasDataset({ repoPath: repo, atlasDir: atlas, language: 'ko' });
    const arch = dataset.nodes[0];
    assert.equal(arch.summary, longOverview, 'Summary must not be truncated with ...');
    assert.ok(!arch.summary.endsWith('...'));
    assert.equal(arch.concepts.length, 2);

    const built = buildAtlasHtml({ repoPath: repo, atlasDir: atlas, language: 'ko' });
    const html = fs.readFileSync(built.outputPath, 'utf8');
    assert.match(html, /일관된 복구 흐름을 유지하도록 설계되어 있다\./);
    assert.match(html, /Composition Root \/ Dependency Injection/);
    assert.match(html, /cs-block/);
    const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
    assert.doesNotThrow(() => new Function(scripts[1][1]));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
