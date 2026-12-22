#!/usr/bin/env node
/**
 * Unified zero-dependency CLI entrypoint for vibedebt with lazy per-command imports.
 * Human commands (porcelain): vibedebt | bootstrap | desk | check | setup | study | status | verify | mcp
 * Agent/plumbing commands (`vibedebt help --all`): init | scan | stale | sync-note | sync-batch | takeaway | guardrail | build | serve | recall
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseCliArgs, splitCsv } from '../scripts/lib/shared.mjs';

const readStdinSync = () => (process.stdin.isTTY ? '' : fs.readFileSync(0, 'utf8'));
const printJson = (obj) => console.log(JSON.stringify(obj, null, 2));

function commonOpts(args, posRepo = '') {
  return {
    repoPath: args.repo || posRepo || process.cwd(),
    atlasDir: args.atlas || args.vault || '',
    repoSlug: args['repo-slug'] || '',
    language: args.lang || args.language || '',
    editorScheme: args.editor || '',
  };
}

async function maybeBuildHtml(args, repoSlug) {
  if (args['no-html']) return null;
  const { buildAtlasHtml } = await import('../scripts/build_html.mjs');
  return buildAtlasHtml({ ...commonOpts(args), repoSlug }).outputPath;
}

function openBrowser(url, { appWindow = false } = {}) {
  if (process.env.CI || process.env.VIBEDEBT_NO_OPEN === '1') return false;
  let cmd = 'xdg-open';
  let args = [url];
  if (process.platform === 'darwin') {
    cmd = 'open';
    args = appWindow ? ['-na', 'Google Chrome', '--args', `--app=${url}`] : [url];
  } else if (process.platform === 'win32') {
    cmd = 'cmd';
    args = ['/c', 'start', '', url];
  }
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function printHelp(showAll = false) {
  if (!showAll) {
    console.log(`vibedebt v0.7.0 — Zero-footprint architecture atlas & comprehension debt tracker

Quick Start:
  vibedebt                     Open live Atlas for current repo (auto-init + browser + live-reload)
  vibedebt bootstrap           Generate 2-second Atlas skeleton (modules, DB schemas, CI/CD, infra)
  vibedebt desk                Daily debt triage: stale notes, active guardrails, top 3 study queue
  vibedebt check               Audit Atlas links, file:line anchors, markers, and secret leaks
  vibedebt setup               Link skills into detected AI agents (Antigravity / Claude / Codex / Cursor)
  vibedebt study [<slug>]      Get a quiz-free 2-min briefing prompt (or --run with any local AI CLI)
  vibedebt status              Check draft count and git-verified stale notes
  vibedebt verify <slug>       Mark a note owned (verified) without touching its text
  vibedebt mcp                 Start zero-dep stdio MCP server (read-only by default; --print-config)

Options for default launch:
  --lang <en|ko>               Atlas UI & template language
  --editor <vscode|cursor>     Click file:line anchors to open in IDE
  --tutor <auto|claude|codex|gemini|custom>   Default AI CLI for Study panel
  --app                        Open Atlas in a dedicated chromeless browser window (macOS Chrome)
  --no-open                    Start live server without opening browser

Run "vibedebt help --all" to see all agent & plumbing commands.`);
    return;
  }

  console.log(`vibedebt v0.7.0 — Full CLI Reference (Human + Agent Plumbing)

Human Commands:
  vibedebt [open] [--repo <dir>] [--port <4173>] [--lang <en|ko>] [--editor <vscode|cursor>]
                  [--tutor <auto|claude|codex|gemini|custom>] [--tutor-cmd "<cmd>"] [--app] [--no-open]
  vibedebt bootstrap [--repo <dir>] [--atlas <dir>] [--lang <en|ko>] [--max-modules <16>] [--force] [--no-html]
  vibedebt desk [--repo <dir>] [--atlas <dir>] [--limit <3>] [--json]
  vibedebt check [--repo <dir>] [--atlas <dir>] [--strict] [--json]
  vibedebt setup [--agents <antigravity,claude,codex,cursor>] [--dry-run] [--json]
  vibedebt study [<slug-or-title>] [--lang <en|ko>] [--question "..."] [--run]
                 [--tutor <auto|claude|codex|gemini|custom>] [--tutor-cmd "<cmd>"]
  vibedebt status [--repo <dir>] [--atlas <dir>]
  vibedebt verify [<slug-or-title> | --all] [--unverify] [--include-concepts] [--no-html]
  vibedebt mcp [--repo <dir>] [--atlas <dir>] [--write] [--print-config <claude|codex|cursor|antigravity|json>]

Agent & Plumbing Commands:
  vibedebt init [--repo <dir>] [--atlas <dir>] [--slug <name>] [--lang <en|ko>]
                [--editor <vscode|cursor>] [--tutor <...>] [--tutor-cmd "<cmd>"]
  vibedebt scan [--repo <dir>] [--window <commits>] [--deep] [--max-modules <16>]
  vibedebt stale [--repo <dir>] [--atlas <dir>]
  vibedebt sync-note --type <architecture|flow|module|infra|schema|pipeline|concept> --title <title>
                     [--slug <slug>] [--layer <fe,be,boundary,infra>] [--source-files <a,b>]
                     [--provider <name>] [--engine <db>] [--region <region>] [--env <prod>] [--trigger <expr>]
                     [--tags <t1,t2>] [--status <draft|verified>] [--generated-by <ai|bootstrap>] [--lang <en|ko>]
                     [--body-file <file>] [--only-missing] [--allow-secrets] [--no-html]
  vibedebt sync-batch [--repo <dir>] [--file <notes.json>] [--only-missing] [--allow-secrets] [--no-html]
  vibedebt takeaway <slug-or-title> "<summary>" [--verify] [--no-html]
  vibedebt guardrail <slug-or-title> <rule> [--no-html]
  vibedebt build [--repo <dir>] [--atlas <dir>] [--repo-slug <slug>] [--lang <en|ko>] [--editor <scheme>] [--out <file>]
  vibedebt serve [--repo <dir>] [--atlas <dir>] [--repo-slug <slug>] [--port <4173>]
                 [--lang <en|ko>] [--editor <scheme>] [--tutor <...>] [--tutor-cmd "<cmd>"] [--no-open]
  vibedebt recall [--repo <dir>] [--query <keyword>]`);
}

function formatSetupSummary(res) {
  const lines = [
    `vibedebt setup (${res.dryRun ? 'dry-run' : 'complete'})`,
    `Plugin: ${res.pluginRoot} (${res.skillsCount} skills)`,
  ];
  if (res.configured.length === 0) {
    lines.push('No agent config dirs (~/.gemini, ~/.claude, ~/.codex, ~/.cursor) detected yet.');
    lines.push('Tip: pass --agents claude,cursor to create and link them explicitly.');
  } else {
    for (const item of res.configured) {
      lines.push(`- ${item.label}: ${item.installed.map((x) => `${x.skill || item.mode}:${x.action}`).join(', ')}`);
    }
  }
  const tutors = (res.availableTutors || []).map((t) => t.id).join(', ');
  lines.push(
    `Detected local tutor CLIs: ${tutors || 'none (Copy Study Prompt works with any AI)'}`,
    'MCP server: run `vibedebt mcp --print-config claude|codex|cursor|antigravity` for zero-dep setup.',
    'Next step: cd into any repo and run `vibedebt bootstrap && vibedebt`.'
  );
  return lines.join('\n');
}

const args = parseCliArgs(process.argv.slice(2));
const cmd = args._[0] || '';

if (cmd === 'help' || args.help || args.h) {
  printHelp(Boolean(args.all));
  process.exit(0);
}

(async () => {
  try {
    if (!cmd || cmd === 'open' || cmd === 'serve') {
      const [{ initRepoConfig, resolveRepoContext }, { startAtlasServer }] = await Promise.all([
        import('../scripts/config.mjs'),
        import('../scripts/serve_atlas.mjs'),
      ]);
      const base = commonOpts(args);
      const isDefaultLaunch = !cmd || cmd === 'open';
      const ctxOpts = {
        atlasDir: base.atlasDir,
        repoSlug: base.repoSlug,
        language: base.language,
        editorScheme: base.editorScheme,
        tutorProvider: args.tutor || '',
        tutorCommand: args['tutor-cmd'] || '',
      };

      let ctx = resolveRepoContext(base.repoPath, ctxOpts);
      if (isDefaultLaunch && !ctx.configured && !base.atlasDir && !base.repoSlug) {
        initRepoConfig({
          repoPath: base.repoPath,
          ...ctxOpts,
          allowInsideRepo: Boolean(args['allow-inside-repo']),
        });
        ctx = resolveRepoContext(base.repoPath, ctxOpts);
      }

      const port = args.port ? Number(args.port) : 4173;
      const { url } = await startAtlasServer({
        port: Number.isFinite(port) ? port : 4173,
        repoPath: ctx.repoRoot,
        atlasDir: ctx.atlasDir,
        repoSlug: ctx.repoSlug,
        language: base.language,
        editorScheme: base.editorScheme,
        tutorProvider: args.tutor || '',
        tutorCommand: args['tutor-cmd'] || '',
        skipStale: Boolean(args['skip-stale']),
      });

      if (isDefaultLaunch && !args['no-open']) openBrowser(url, { appWindow: Boolean(args.app) });
      console.log(`vibedebt Atlas → ${url}\nAtlas folder   → ${ctx.repoAtlasDir}\nLive auto-sync enabled (Ctrl+C to stop).`);
    } else if (cmd === 'setup') {
      const { setupAgents } = await import('../scripts/setup_agents.mjs');
      const res = setupAgents({ homeDir: args.home || undefined, agents: splitCsv(args.agents), dryRun: Boolean(args['dry-run']) });
      console.log(args.json ? JSON.stringify(res, null, 2) : formatSetupSummary(res));
    } else if (cmd === 'init') {
      const { initRepoConfig } = await import('../scripts/config.mjs');
      const base = commonOpts(args);
      printJson(
        initRepoConfig({
          repoPath: base.repoPath,
          atlasDir: base.atlasDir,
          slug: args.slug || '',
          language: base.language,
          editorScheme: base.editorScheme,
          tutorProvider: args.tutor || '',
          tutorCommand: args['tutor-cmd'] || '',
          allowInsideRepo: Boolean(args['allow-inside-repo']),
        })
      );
    } else if (cmd === 'bootstrap') {
      const [{ initRepoConfig, resolveRepoContext }, { bootstrapAtlas }] = await Promise.all([
        import('../scripts/config.mjs'),
        import('../scripts/bootstrap.mjs'),
      ]);
      const base = commonOpts(args, args._[1]);
      const preCtx = resolveRepoContext(base.repoPath, { atlasDir: base.atlasDir, repoSlug: base.repoSlug });
      if (!preCtx.configured && !base.atlasDir && !base.repoSlug) {
        initRepoConfig({ repoPath: base.repoPath, language: base.language, allowInsideRepo: Boolean(args['allow-inside-repo']) });
      }
      printJson(
        bootstrapAtlas({
          repoPath: base.repoPath,
          atlasDir: base.atlasDir,
          repoSlug: base.repoSlug,
          language: base.language,
          force: Boolean(args.force),
          allowInsideRepo: Boolean(args['allow-inside-repo']),
          skipHtml: Boolean(args['no-html']),
          maxModules: args['max-modules'] ? Number(args['max-modules']) : 16,
        })
      );
    } else if (cmd === 'scan') {
      const { scanRepo } = await import('../scripts/scan_repo.mjs');
      printJson(
        scanRepo({
          repoPath: args.repo || args._[1] || process.cwd(),
          hotspotWindow: args.window ? Number(args.window) : 40,
          deep: Boolean(args.deep),
          maxModules: args['max-modules'] ? Number(args['max-modules']) : 16,
        })
      );
    } else if (cmd === 'check') {
      const { checkAtlas, formatCheckReport } = await import('../scripts/check_atlas.mjs');
      const base = commonOpts(args, args._[1]);
      const report = checkAtlas({ repoPath: base.repoPath, atlasDir: base.atlasDir, repoSlug: base.repoSlug, strict: Boolean(args.strict) });
      console.log(args.json ? JSON.stringify(report, null, 2) : formatCheckReport(report));
      process.exit(report.ok ? 0 : 1);
    } else if (cmd === 'desk') {
      const { buildDesk, formatDeskReport } = await import('../scripts/desk.mjs');
      const base = commonOpts(args, args._[1]);
      const desk = buildDesk({ repoPath: base.repoPath, atlasDir: base.atlasDir, repoSlug: base.repoSlug, limit: args.limit ? Number(args.limit) : 3 });
      console.log(args.json ? JSON.stringify(desk, null, 2) : formatDeskReport(desk));
    } else if (cmd === 'mcp') {
      const { formatMcpConfig, startMcpServer } = await import('../scripts/mcp_server.mjs');
      if (args['print-config']) {
        console.log(
          formatMcpConfig({
            target: typeof args['print-config'] === 'string' ? args['print-config'] : 'json',
            repoPath: typeof args.repo === 'string' ? args.repo : '',
            write: Boolean(args.write),
          })
        );
        process.exit(0);
      }
      const base = commonOpts(args);
      startMcpServer({ repoPath: base.repoPath, atlasDir: base.atlasDir, repoSlug: base.repoSlug, allowWrite: Boolean(args.write) });
    } else if (cmd === 'status' || cmd === 'stale') {
      const { checkStale } = await import('../scripts/check_stale.mjs');
      const base = commonOpts(args);
      printJson(checkStale({ repoPath: base.repoPath, atlasDir: base.atlasDir, repoSlug: base.repoSlug }));
    } else if (cmd === 'sync-note') {
      const { syncNote } = await import('../scripts/sync_note.mjs');
      const autoContent = args['body-file']
        ? fs.readFileSync(path.resolve(args['body-file']), 'utf8')
        : typeof args.body === 'string'
          ? args.body
          : readStdinSync();
      if (!autoContent.trim()) throw new Error('No auto-block content provided. Use --body-file, --body, or stdin.');

      const syncRes = syncNote({
        ...commonOpts(args),
        type: args.type,
        slug: args.slug || '',
        title: args.title || '',
        layer: splitCsv(args.layer),
        provider: typeof args.provider === 'string' ? args.provider : '',
        engine: typeof args.engine === 'string' ? args.engine : '',
        region: typeof args.region === 'string' ? args.region : '',
        env: typeof args.env === 'string' ? args.env : '',
        trigger: typeof args.trigger === 'string' ? args.trigger : '',
        sourceFiles: splitCsv(args['source-files']),
        tags: splitCsv(args.tags),
        status: typeof args.status === 'string' ? args.status : '',
        generatedBy: typeof args['generated-by'] === 'string' ? args['generated-by'] : '',
        autoContent,
        allowMissingFiles: Boolean(args['allow-missing-files']),
        allowInsideRepo: Boolean(args['allow-inside-repo']),
        allowSecrets: Boolean(args['allow-secrets']),
        onlyMissing: Boolean(args['only-missing']),
      });
      printJson({ ...syncRes, atlasHtml: await maybeBuildHtml(args, syncRes.repoSlug) });
    } else if (cmd === 'sync-batch') {
      const { syncNoteBatch } = await import('../scripts/sync_note.mjs');
      const rawJson = args.file ? fs.readFileSync(path.resolve(args.file), 'utf8') : readStdinSync();
      if (!rawJson.trim()) throw new Error('No batch JSON provided. Pass --file <notes.json> or pipe a JSON array via stdin.');
      const parsed = JSON.parse(rawJson);
      const batchRes = syncNoteBatch({
        ...commonOpts(args),
        notes: Array.isArray(parsed) ? parsed : parsed.notes,
        allowMissingFiles: Boolean(args['allow-missing-files']),
        allowInsideRepo: Boolean(args['allow-inside-repo']),
        allowSecrets: Boolean(args['allow-secrets']),
        onlyMissing: Boolean(args['only-missing']),
        generatedBy: typeof args['generated-by'] === 'string' ? args['generated-by'] : '',
      });
      printJson({ ...batchRes, atlasHtml: await maybeBuildHtml(args, batchRes.repoSlug) });
    } else if (cmd === 'study') {
      const [{ resolveRepoContext }, { buildStudyPrompt, detectAvailableTutors, runTutorCli }] = await Promise.all([
        import('../scripts/config.mjs'),
        import('../scripts/study_note.mjs'),
      ]);
      const base = commonOpts(args);
      const ctx = resolveRepoContext(base.repoPath, {
        atlasDir: base.atlasDir,
        repoSlug: base.repoSlug,
        language: base.language,
        tutorProvider: args.tutor || '',
        tutorCommand: args['tutor-cmd'] || '',
      });
      const built = buildStudyPrompt({
        repoPath: ctx.repoRoot,
        atlasDir: ctx.atlasDir,
        repoSlug: ctx.repoSlug,
        target: args.target || args._[1] || '',
        language: ctx.language,
        question: typeof args.question === 'string' ? args.question : '',
        skipStale: Boolean(args['skip-stale']),
      });
      if (args.run) {
        const tutor = await runTutorCli({ prompt: built.prompt, provider: ctx.tutorProvider, tutorCommand: ctx.tutorCommand, cwd: ctx.repoRoot });
        printJson({ ...built, tutor });
      } else {
        printJson({ ...built, availableTutors: detectAvailableTutors({ tutorCommand: ctx.tutorCommand }) });
      }
    } else if (cmd === 'takeaway' || cmd === 'verify' || cmd === 'guardrail') {
      const { addGuardrail, addTakeaway, verifyNote } = await import('../scripts/verify_note.mjs');
      const base = commonOpts(args);
      const target = args.target || args._[1] || '';
      const res =
        cmd === 'takeaway'
          ? addTakeaway({
              repoPath: base.repoPath,
              atlasDir: base.atlasDir,
              repoSlug: base.repoSlug,
              target,
              summary: typeof args.summary === 'string' ? args.summary : args._.slice(2).join(' '),
              verify: Boolean(args.verify),
            })
          : cmd === 'guardrail'
            ? addGuardrail({
                repoPath: base.repoPath,
                atlasDir: base.atlasDir,
                repoSlug: base.repoSlug,
                target,
                rule: typeof args.rule === 'string' ? args.rule : args._.slice(2).join(' '),
              })
            : verifyNote({
                repoPath: base.repoPath,
                atlasDir: base.atlasDir,
                repoSlug: base.repoSlug,
                target,
                all: Boolean(args.all),
                includeConcepts: Boolean(args['include-concepts']),
                unverify: Boolean(args.unverify || args.draft),
              });
      printJson({ ...res, atlasHtml: await maybeBuildHtml(args, res.repoSlug) });
    } else if (cmd === 'build') {
      const { buildAtlasHtml } = await import('../scripts/build_html.mjs');
      printJson(buildAtlasHtml({ ...commonOpts(args), outputPath: args.out || '', skipStale: Boolean(args['skip-stale']) }));
    } else if (cmd === 'recall') {
      const [{ resolveRepoContext }, { loadAtlasDataset }] = await Promise.all([
        import('../scripts/config.mjs'),
        import('../scripts/build_html.mjs'),
      ]);
      const base = commonOpts(args);
      const ctx = resolveRepoContext(base.repoPath, { atlasDir: base.atlasDir, repoSlug: base.repoSlug });
      const dataset = loadAtlasDataset({ repoPath: ctx.repoRoot, atlasDir: ctx.atlasDir, repoSlug: ctx.repoSlug, ctx });
      const q = (args.query || args._[1] || '').toLowerCase();
      const matched = q
        ? dataset.nodes.filter((n) => [n.title, n.slug, n.summary, ...n.tags, ...n.sourceFiles, ...n.guardrails].join(' ').toLowerCase().includes(q))
        : dataset.nodes;
      printJson({
        repoSlug: dataset.repoSlug,
        repoAtlasDir: dataset.repoAtlasDir,
        matchedCount: matched.length,
        notes: matched.map(({ type, status, title, relPath, layers, stale, sourceFiles, guardrails, summary }) => ({
          type, status, title, relPath, layers, stale, sourceFiles, guardrails, summary,
        })),
      });
    } else {
      console.error(`Unknown command: ${cmd}`);
      printHelp(false);
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
})();
