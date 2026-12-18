import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';

function makeTempWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-sync-test-'));
  const repoDir = path.join(root, 'team-repo');
  const atlasDir = path.join(root, 'external-atlas');
  const homeDir = path.join(root, 'home-vibedebt');
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'src', 'router.ts'), 'export function dispatch() {}\n');

  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  execFileSync('git', ['add', '.'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

  return { root, repoDir, atlasDir, homeDir };
}

test('zero-footprint guard blocks initializing or writing Atlas inside team repo', () => {
  const { root, repoDir, homeDir } = makeTempWorkspace();
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    assert.throws(
      () => initRepoConfig({ repoPath: repoDir, atlasDir: path.join(repoDir, 'docs-atlas') }),
      /Zero-footprint guard/
    );
    assert.throws(
      () =>
        syncNote({
          repoPath: repoDir,
          atlasDir: path.join(repoDir, 'nested'),
          type: 'module',
          slug: 'router',
          title: 'Module: router',
          sourceFiles: ['src/router.ts'],
          autoContent: '## Responsibility\nTest',
        }),
      /Zero-footprint guard/
    );
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('syncNote verifies source_files exist on disk and preserves human notes across updates', () => {
  const { root, repoDir, atlasDir, homeDir } = makeTempWorkspace();
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'demo-repo' });

    // 1. Hallucinated file must fail
    assert.throws(
      () =>
        syncNote({
          repoPath: repoDir,
          type: 'module',
          slug: 'router',
          title: 'Module: router',
          sourceFiles: ['src/does-not-exist.ts'],
          autoContent: '## Responsibility\nFake',
        }),
      /Source file verification failed/
    );

    // 2. Real file succeeds and detects unresolved wikilink
    const created = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'router',
      title: 'Module: router',
      layer: ['be'],
      sourceFiles: ['src/router.ts'],
      tags: ['mcp'],
      autoContent: '## Responsibility\nDispatches [[MCP Protocol]] calls.',
    });

    assert.equal(created.action, 'created');
    assert.deepEqual(created.unresolvedLinks, ['MCP Protocol']);
    // Ensure team repo stays completely clean (zero untracked files)
    const gitStatus = execFileSync('git', ['status', '--porcelain'], {
      cwd: repoDir,
      encoding: 'utf8',
    });
    assert.equal(gitStatus.trim(), '');

    // 3. Human edits notes & guardrails
    const humanAddition = '\n- Do not call legacyFetch() inside router.ts\n';
    fs.appendFileSync(created.notePath, humanAddition, 'utf8');

    // 4. Create the linked concept note, then re-sync module
    syncNote({
      repoPath: repoDir,
      type: 'concept',
      title: 'MCP Protocol',
      autoContent: '## Core Mechanism\nJSON-RPC 2.0 protocol for tool calls.',
    });

    const updated = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'router',
      title: 'Module: router',
      layer: ['be', 'boundary'],
      sourceFiles: ['src/router.ts'],
      tags: ['mcp', 'routing'],
      autoContent: '## Responsibility\nUpdated auto block linking [[MCP Protocol]].',
    });

    assert.equal(updated.action, 'updated');
    assert.deepEqual(updated.unresolvedLinks, []);

    const finalContent = fs.readFileSync(created.notePath, 'utf8');
    assert.match(finalContent, /Updated auto block/);
    assert.match(finalContent, /Do not call legacyFetch\(\) inside router\.ts/);

    // 5. Corrupted markers must refuse overwrite
    fs.writeFileSync(created.notePath, '# Manually rewritten without markers\nImportant text\n');
    assert.throws(
      () =>
        syncNote({
          repoPath: repoDir,
          type: 'module',
          slug: 'router',
          title: 'Module: router',
          sourceFiles: ['src/router.ts'],
          autoContent: 'Should not overwrite',
        }),
      /Missing or malformed auto markers/
    );
    assert.match(fs.readFileSync(created.notePath, 'utf8'), /Important text/);
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
