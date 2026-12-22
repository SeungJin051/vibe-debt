import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { startAtlasServer } from '../scripts/serve_atlas.mjs';
import { setupAgents } from '../scripts/setup_agents.mjs';
import { buildAtlasHtml } from '../scripts/build_html.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '../bin/vibedebt.mjs');

function makeTempRepo() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-v06-'));
  const repo = path.join(base, 'repo');
  const atlas = path.join(base, 'atlas');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const ok = true;\n');
  execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repo, stdio: 'ignore' });
  return { base, repo, atlas };
}

test('setupAgents auto-detects installed agent dirs, symlinks skills idempotently, and supports dry-run', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-home-'));
  try {
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.cursor'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.gemini'), { recursive: true });

    const dry = setupAgents({ homeDir: fakeHome, dryRun: true });
    assert.deepEqual(dry.detectedAgents.sort(), ['antigravity', 'claude', 'cursor']);
    assert.equal(dry.configured.length, 3);
    assert.equal(dry.configured[0].installed[0].action, 'would-link');
    assert.equal(fs.existsSync(path.join(fakeHome, '.claude', 'skills', 'vibedebt-map')), false);

    const first = setupAgents({ homeDir: fakeHome, dryRun: false });
    assert.equal(first.skillsCount, 4);
    assert.ok(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'plugins', 'vibedebt', 'plugin.json')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.claude', 'skills', 'vibedebt-map', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.cursor', 'skills', 'vibedebt-infra', 'SKILL.md')));

    const second = setupAgents({ homeDir: fakeHome, dryRun: false });
    const claudeEntry = second.configured.find((c) => c.agent === 'claude');
    assert.ok(claudeEntry.installed.every((i) => i.action === 'already-linked'));
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('vibedebt --help shows clean porcelain commands while help --all exposes plumbing', () => {
  const shortHelp = execFileSync(process.execPath, [CLI_PATH, '--help'], { encoding: 'utf8' });
  assert.match(shortHelp, /vibedebt v0\.7\.0/);
  assert.match(shortHelp, /vibedebt setup/);
  assert.match(shortHelp, /vibedebt help --all/);
  assert.doesNotMatch(shortHelp, /sync-note/);

  const fullHelp = execFileSync(process.execPath, [CLI_PATH, 'help', '--all'], { encoding: 'utf8' });
  assert.match(fullHelp, /sync-note/);
  assert.match(fullHelp, /sync-batch/);
  assert.match(fullHelp, /recall/);
});

test('serve_atlas supports SSE /api/events live-reload, auto-port fallback, and v0.6 Atlas UI features', async () => {
  const { base, repo, atlas } = makeTempRepo();
  let primary = null;
  let secondary = null;
  try {
    initRepoConfig({ repoPath: repo, atlasDir: atlas, slug: 'v06-app', language: 'ko' });
    // Build empty-graph HTML first to verify onboarding card exists & compiles
    const emptyBuilt = buildAtlasHtml({ repoPath: repo, atlasDir: atlas, repoSlug: 'v06-app' });
    const emptyHtml = fs.readFileSync(emptyBuilt.outputPath, 'utf8');
    assert.match(emptyHtml, /onboarding-card/);
    assert.match(emptyHtml, /id="splitter"/);
    assert.match(emptyHtml, /id="livePill"/);
    assert.match(emptyHtml, /isEditableElement/);
    const scripts = [...emptyHtml.matchAll(/<script(?:[^>]*)>([\s\S]*?)<\/script>/g)];
    assert.doesNotThrow(() => new Function(scripts[1][1]));

    syncNote({
      repoPath: repo,
      atlasDir: atlas,
      repoSlug: 'v06-app',
      type: 'flow',
      slug: 'checkout-flow',
      title: 'Flow: Checkout',
      sourceFiles: ['src/index.ts'],
      autoContent: '## Execution Flow\n1. Calls `src/index.ts:1`.',
    });

    primary = await startAtlasServer({ repoPath: repo, atlasDir: atlas, repoSlug: 'v06-app', port: 0 });
    // Port fallback: request the exact occupied port of primary
    secondary = await startAtlasServer({
      repoPath: repo,
      atlasDir: atlas,
      repoSlug: 'v06-app',
      port: primary.port,
      allowPortFallback: true,
    });
    assert.notEqual(secondary.port, primary.port);
    assert.equal(secondary.port, primary.port + 1);

    // Connect to SSE /api/events and trigger a file-watch update via syncNote
    const sseReceived = await new Promise((resolve, reject) => {
      const req = http.get(`${primary.url}/api/events`, (res) => {
        assert.equal(res.statusCode, 200);
        assert.match(res.headers['content-type'], /text\/event-stream/);
        let buf = '';
        res.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          if (buf.includes('event: connected') && !buf.includes('triggered')) {
            buf += 'triggered';
            setTimeout(() => {
              try {
                syncNote({
                  repoPath: repo,
                  atlasDir: atlas,
                  repoSlug: 'v06-app',
                  type: 'flow',
                  slug: 'checkout-flow',
                  title: 'Flow: Checkout (Updated)',
                  sourceFiles: ['src/index.ts'],
                  autoContent: '## Execution Flow\n1. Updated call to `src/index.ts:1`.',
                });
              } catch (err) {
                reject(err);
              }
            }, 40);
          }
          if (buf.includes('event: update')) {
            req.destroy();
            resolve(buf);
          }
        });
      });
      req.on('error', (err) => {
        if (err.code !== 'ECONNRESET') reject(err);
      });
      setTimeout(() => {
        req.destroy();
        reject(new Error('Timed out waiting for SSE update event'));
      }, 3000);
    });

    assert.match(sseReceived, /event: connected/);
    assert.match(sseReceived, /event: update/);
  } finally {
    if (secondary) await new Promise((r) => secondary.server.close(r));
    if (primary) await new Promise((r) => primary.server.close(r));
    fs.rmSync(base, { recursive: true, force: true });
  }
});
