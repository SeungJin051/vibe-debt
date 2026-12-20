import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initRepoConfig } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { buildStudyPrompt, runTutorCli } from '../scripts/study_note.mjs';
import { startAtlasServer } from '../scripts/serve_atlas.mjs';
import { appendTakeawayToBody } from '../scripts/lib/frontmatter.mjs';

function makeRepo(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const repoDir = path.join(root, 'repo');
  const atlasDir = path.join(root, 'atlas');
  const homeDir = path.join(root, 'home');
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'src', 'router.ts'), 'export function dispatch() { return 1; }\n');
  fs.writeFileSync(path.join(repoDir, 'src', 'client.ts'), 'export function invoke() { return 2; }\n');

  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  execFileSync('git', ['add', '.'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

  return { root, repoDir, atlasDir, homeDir };
}

test('buildStudyPrompt prioritizes draft flows/active files and supports EN & KO prompts', () => {
  const { root, repoDir, atlasDir, homeDir } = makeRepo('vibedebt-study-prompt-');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;

  try {
    initRepoConfig({ repoPath: repoDir, atlasDir, slug: 'study-demo', language: 'ko' });

    syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'verified-client',
      title: 'Module: Client',
      status: 'verified',
      sourceFiles: ['src/client.ts'],
      autoContent: '## 역할\n클라이언트 호출.',
    });

    syncNote({
      repoPath: repoDir,
      type: 'flow',
      slug: 'dispatch-flow',
      title: 'Flow: Dispatch',
      sourceFiles: ['src/router.ts'],
      autoContent: '## 흐름\n`src/router.ts:1` 호출.',
    });

    // Without explicit target, auto-picks the unverified draft flow
    const autoKo = buildStudyPrompt({ repoPath: repoDir });
    assert.equal(autoKo.node.slug, 'dispatch-flow');
    assert.equal(autoKo.language, 'ko');
    assert.match(autoKo.prompt, /\[vibedebt 학습 요청\]/);
    assert.match(autoKo.prompt, /src\/router\.ts/);
    assert.match(autoKo.prompt, /퀴즈 금지/);

    // Explicit EN follow-up question
    const enQ = buildStudyPrompt({
      repoPath: repoDir,
      target: 'dispatch-flow',
      language: 'en',
      question: 'Why does dispatch avoid sticky state?',
    });
    assert.equal(enQ.language, 'en');
    assert.match(enQ.prompt, /Why does dispatch avoid sticky state\?/);
    assert.match(enQ.prompt, /No quizzes/);

    // appendTakeawayToBody writes under My Notes without touching auto block
    const body = '# Note\n\n<!-- vibedebt:auto:start -->\nAuto\n<!-- vibedebt:auto:end -->\n\n## My Notes & Trade-offs\n\n## Guardrails\n- Keep clean\n';
    const next = appendTakeawayToBody(body, 'Stateless dispatch avoids sticky sessions');
    assert.match(next, /## My Notes & Trade-offs\n- Stateless dispatch avoids sticky sessions\n\n## Guardrails/);
  } finally {
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('provider-agnostic custom tutor CLI + serve /api/study and /api/takeaway close the debt loop', async () => {
  const { root, repoDir, atlasDir, homeDir } = makeRepo('vibedebt-study-serve-');
  const prevHome = process.env.VIBEDEBT_HOME;
  process.env.VIBEDEBT_HOME = homeDir;
  let started = null;

  try {
    // Write a tiny provider-agnostic mock CLI script (reads stdin prompt, returns Markdown briefing)
    const mockCli = path.join(root, 'mock-tutor.mjs');
    fs.writeFileSync(
      mockCli,
      `import fs from 'node:fs';\nconst input = fs.readFileSync(0, 'utf8');\nprocess.stdout.write('## 2-Min Briefing\\n- Grounded in \`src/router.ts:1\`\\n- Prompt chars: ' + input.length + '\\n');\n`,
      'utf8'
    );
    const customCmd = `${process.execPath} ${mockCli}`;

    // Direct runTutorCli verification
    const direct = await runTutorCli({
      prompt: 'Explain router',
      provider: 'custom',
      tutorCommand: customCmd,
      cwd: repoDir,
    });
    assert.equal(direct.provider, 'custom');
    assert.match(direct.answer, /2-Min Briefing/);

    initRepoConfig({
      repoPath: repoDir,
      atlasDir,
      slug: 'study-live',
      tutorProvider: 'custom',
      tutorCommand: customCmd,
    });

    const note = syncNote({
      repoPath: repoDir,
      type: 'module',
      slug: 'router',
      title: 'Module: router',
      sourceFiles: ['src/router.ts'],
      autoContent: '## Responsibility\nDispatches calls at `src/router.ts:1`.',
    });

    started = await startAtlasServer({ port: 0, repoPath: repoDir });

    // 1. Live HTML compiles with valid JS syntax & includes custom tutor option
    const html = await (await fetch(`${started.url}/`)).text();
    const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/g)];
    assert.doesNotThrow(() => new Function(scripts[1][1]));
    assert.match(html, /"id":"custom"/);

    // 2. GET /api/tutors reports custom CLI
    const tutorsJson = await (await fetch(`${started.url}/api/tutors`)).json();
    assert.equal(tutorsJson.configured, 'custom');
    assert.ok(tutorsJson.available.some((a) => a.id === 'custom'));

    // 3. POST /api/study invokes provider-agnostic custom CLI and returns briefing
    const studyJson = await (
      await fetch(`${started.url}/api/study`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'router', provider: 'custom', language: 'en' }),
      })
    ).json();
    assert.equal(studyJson.ok, true);
    assert.equal(studyJson.provider, 'custom');
    assert.match(studyJson.answer, /src\/router\.ts:1/);

    // 4. POST /api/takeaway writes user's 1-line summary into My Notes & marks verified atomically
    const takeawayJson = await (
      await fetch(`${started.url}/api/takeaway`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: 'router',
          summary: 'dispatch() keeps routing stateless behind the gateway',
          verify: true,
        }),
      })
    ).json();
    assert.equal(takeawayJson.ok, true);
    assert.equal(takeawayJson.dataset.stats.verified, 1);

    const finalMd = fs.readFileSync(note.notePath, 'utf8');
    assert.match(finalMd, /status: verified/);
    assert.match(finalMd, /dispatch\(\) keeps routing stateless behind the gateway/);
    assert.match(finalMd, /Dispatches calls at `src\/router\.ts:1`\./);
  } finally {
    if (started) {
      await new Promise((resolve) => started.server.close(resolve));
    }
    process.env.VIBEDEBT_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
