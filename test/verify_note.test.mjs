import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { verifyNote } from '../scripts/verify_note.mjs';
import { parseFrontmatter } from '../scripts/lib/frontmatter.mjs';
import { loadAtlasDataset } from '../scripts/build_html.mjs';

function makeTempRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vibedebt-verify-test-'));
  const repoDir = path.join(root, 'repo');
  const atlasDir = path.join(root, 'atlas');
  const homeDir = path.join(root, 'home');
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'src', 'a.ts'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(repoDir, 'src', 'b.ts'), 'export const b = 2;\n');

  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  execFileSync('git', ['add', '.'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

  return { root, repoDir, atlasDir, homeDir };
}

test('draft -> verified lifecycle preserves human text, keeps verified on no-op sync, and reopens draft on changed auto-block', () => {
  const { root, repoDir, atlasDir, homeDir } = makeTempRepo();
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'verify-demo' });

    const createdA = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'mod-a',
      title: 'Module: A',
      sourceFiles: ['src/a.ts'],
      autoContent: '## Responsibility\nOwns A.',
    });
    const createdB = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'mod-b',
      title: 'Module: B',
      sourceFiles: ['src/b.ts'],
      autoContent: '## Responsibility\nOwns B.',
    });

    assert.equal(createdA.status, 'draft');
    assert.equal(createdB.status, 'draft');

    // Add a personal note that must stay untouched across verify/unverify
    fs.appendFileSync(createdA.notePath, '\n- Keep this guardrail untouched\n', 'utf8');
    const bodyBeforeVerify = parseFrontmatter(fs.readFileSync(createdA.notePath, 'utf8')).body;

    // 1. Verify single note by slug
    const verified = verifyNote({ repoPath: repoDir, target: 'mod-a' });
    assert.equal(verified.updatedCount, 1);
    assert.equal(verified.status, 'verified');
    assert.ok(verified.updated[0].verifiedAt);

    const afterVerify = parseFrontmatter(fs.readFileSync(createdA.notePath, 'utf8'));
    assert.equal(afterVerify.data.status, 'verified');
    assert.equal(afterVerify.body, bodyBeforeVerify);

    // Dataset reflects 1 verified / 1 draft
    const ds1 = loadAtlasDataset({ repoPath: repoDir });
    assert.equal(ds1.stats.verified, 1);
    assert.equal(ds1.stats.draft, 1);

    // 2. Re-sync identical auto-block -> stays verified
    const noOpSync = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'mod-a',
      title: 'Module: A',
      sourceFiles: ['src/a.ts'],
      autoContent: '## Responsibility\nOwns A.',
    });
    assert.equal(noOpSync.status, 'verified');

    // 3. Re-sync changed auto-block -> automatically reopens as draft
    const changedSync = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'mod-a',
      title: 'Module: A',
      sourceFiles: ['src/a.ts'],
      autoContent: '## Responsibility\nOwns A with new retry boundary.',
    });
    assert.equal(changedSync.status, 'draft');
    const afterChanged = parseFrontmatter(fs.readFileSync(createdA.notePath, 'utf8'));
    assert.equal(afterChanged.data.status, 'draft');
    assert.equal(afterChanged.data.verified_at, undefined);
    assert.match(afterChanged.body, /Keep this guardrail untouched/);

    // 4. Verify --all marks both notes verified
    const allRes = verifyNote({ repoPath: repoDir, all: true });
    assert.equal(allRes.updatedCount, 2);
    const ds2 = loadAtlasDataset({ repoPath: repoDir });
    assert.equal(ds2.stats.verified, 2);
    assert.equal(ds2.stats.draft, 0);

    // 5. Unverify flips single note back to draft
    const unverified = verifyNote({ repoPath: repoDir, target: 'mod-b', unverify: true });
    assert.equal(unverified.status, 'draft');
    const ds3 = loadAtlasDataset({ repoPath: repoDir });
    assert.equal(ds3.stats.verified, 1);
    assert.equal(ds3.stats.draft, 1);
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
