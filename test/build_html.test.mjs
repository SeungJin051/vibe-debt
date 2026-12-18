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
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
