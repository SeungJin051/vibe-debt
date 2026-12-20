import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { buildSessionInjection } from '../scripts/inject_context.mjs';

test('inject_context returns empty object for unconfigured repo and valid SessionStart protojson when configured', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-hook-test-'));
  const repoDir = path.join(root, 'repo');
  const atlasDir = path.join(root, 'atlas');
  const homeDir = path.join(root, 'home');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'src', 'gw.ts'), 'export const gw = true;\n');

    execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
    execFileSync('git', ['add', '.'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

    // Unconfigured workspace -> fail-open {}
    const empty = buildSessionInjection({ cwd: repoDir });
    assert.deepEqual(empty, {});

    // Configure & create a note with a guardrail
    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'hook-demo' });
    const note = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'gateway',
      title: 'Module: gateway',
      sourceFiles: ['src/gw.ts'],
      autoContent: '## Responsibility\nGateway router.',
    });
    fs.appendFileSync(note.notePath, '\n- Never bypass errorMapper.ts\n', 'utf8');

    // Modify file so stale summary also appears
    fs.writeFileSync(path.join(repoDir, 'src', 'gw.ts'), 'export const gw = false;\n');

    const res = buildSessionInjection({ cwd: repoDir });
    assert.ok(Array.isArray(res.injectSteps));
    assert.equal(res.injectSteps.length, 1);

    const msg = res.injectSteps[0].systemMessage.systemMessage;
    assert.match(msg, /\[vibedebt\] External Atlas active for "hook-demo"/);
    assert.match(msg, /0 verified \/ 1 draft/);
    assert.match(msg, /Unverified draft notes \(1\)/);
    assert.match(msg, /Never bypass errorMapper\.ts/);
    assert.match(msg, /Stale Atlas notes \(1\)/);

    // Also test real CLI stdin/stdout contract
    const rawOut = execFileSync(
      'node',
      [path.resolve('scripts/inject_context.mjs')],
      {
        cwd: path.resolve('.'),
        input: JSON.stringify({ cwd: repoDir, hookEventName: 'SessionStart' }),
        encoding: 'utf8',
        env: { ...process.env, VIBEDEBT_HOME: homeDir },
      }
    );
    const parsedOut = JSON.parse(rawOut);
    assert.ok(parsedOut.injectSteps[0].systemMessage.systemMessage.includes('Never bypass errorMapper.ts'));
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
