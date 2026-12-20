import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { checkStale } from '../scripts/check_stale.mjs';

test('checkStale detects modified working tree files, committed changes, deleted files, and unmapped files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-stale-test-'));
  const repoDir = path.join(root, 'repo');
  const atlasDir = path.join(root, 'atlas');
  const homeDir = path.join(root, 'home');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'src', 'a.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(repoDir, 'src', 'b.ts'), 'export const b = 2;\n');

    execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
    execFileSync('git', ['add', '.'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'initial'], { cwd: repoDir });

    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'stale-demo' });

    syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'mod-a',
      title: 'Module: A',
      sourceFiles: ['src/a.ts'],
      autoContent: '## Responsibility\nHandles A.',
    });

    syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'mod-b',
      title: 'Module: B',
      sourceFiles: ['src/b.ts'],
      autoContent: '## Responsibility\nHandles B.',
    });

    // Fresh immediately after sync
    const fresh = checkStale({ repoPath: repoDir });
    assert.equal(fresh.staleCount, 0);
    assert.equal(fresh.totalNotes, 2);

    // Modify src/a.ts in working tree + create unmapped src/c.ts
    fs.writeFileSync(path.join(repoDir, 'src', 'a.ts'), 'export const a = 42;\n');
    fs.writeFileSync(path.join(repoDir, 'src', 'c.ts'), 'export const c = 3;\n');

    const dirty = checkStale({ repoPath: repoDir });
    assert.equal(dirty.staleCount, 1);
    assert.equal(dirty.staleNotes[0].title, 'Module: A');
    assert.deepEqual(dirty.staleNotes[0].changedFiles, ['src/a.ts']);
    assert.ok(dirty.unmappedChangedFiles.includes('src/c.ts'));

    const fastDirty = checkStale({ repoPath: repoDir, includeUnmapped: false });
    assert.equal(fastDirty.staleCount, 1);
    assert.deepEqual(fastDirty.unmappedChangedFiles, []);

    // Commit change to a.ts and delete b.ts
    fs.unlinkSync(path.join(repoDir, 'src', 'b.ts'));
    execFileSync('git', ['add', '-A'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'update a and delete b'], { cwd: repoDir });

    const afterCommit = checkStale({ repoPath: repoDir });
    assert.equal(afterCommit.staleCount, 2);
    const modB = afterCommit.staleNotes.find((n) => n.title === 'Module: B');
    assert.ok(modB.reasons.includes('deleted_source_files'));
    assert.deepEqual(modB.missingFiles, ['src/b.ts']);
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
