#!/usr/bin/env node
/**
 * Unified zero-dependency CLI entrypoint for vibedebt.
 * Human commands (porcelain): vibedebt | bootstrap | desk | check | setup | study | status | verify | mcp
 * Agent/plumbing commands (`vibedebt help --all`): init | scan | stale | sync-note | sync-batch | takeaway | guardrail | build | serve | recall
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { bootstrapAtlas } from '../scripts/bootstrap.mjs';
import { buildAtlasHtml, loadAtlasDataset } from '../scripts/build_html.mjs';
import { checkAtlas, formatCheckReport } from '../scripts/check_atlas.mjs';
import { checkStale } from '../scripts/check_stale.mjs';
import { initRepoConfig, resolveRepoContext } from '../scripts/config.mjs';
import { buildDesk, formatDeskReport } from '../scripts/desk.mjs';
import { formatMcpConfig, startMcpServer } from '../scripts/mcp_server.mjs';
import { scanRepo } from '../scripts/scan_repo.mjs';
import { startAtlasServer } from '../scripts/serve_atlas.mjs';
import { setupAgents } from '../scripts/setup_agents.mjs';
import { buildStudyPrompt, detectAvailableTutors, runTutorCli } from '../scripts/study_note.mjs';
import { syncNote, syncNoteBatch } from '../scripts/sync_note.mjs';
import { addGuardrail, addTakeaway, verifyNote } from '../scripts/verify_note.mjs';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else if (token === '-h') {
      args.h = true;
    } else {
      args._.push(token);
    }
  }
  return args;
}

function splitCsv(value) {
  if (!value || typeof value !== 'string') return [];
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

function readStdinSync() {
  if (process.stdin.isTTY) return '';
  return fs.readFileSync(0, 'utf8');
}

function openBrowser(url, { appWindow = false } = {}) {
  if (process.env.CI || process.env.VIBEDEBT_NO_OPEN === '1') return false;
  let cmd = '';
  let args = [];
  if (process.platform === 'darwin') {
    if (appWindow) {
      cmd = 'open';
      args = ['-na', 'Google Chrome', '--args', `--app=${url}`];
    } else {
      cmd = 'open';
      args = [url];
    }
  } else if (process.platform === 'win32') {
    cmd = 'cmd';
    args = ['/c', 'start', '', url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {
      // Headless or browser opener unavailable; URL is already printed
    });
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
  const lines = [];
  lines.push(`vibedebt setup (${res.dryRun ? 'dry-run' : 'complete'})`);
  lines.push(`Plugin: ${res.pluginRoot} (${res.skillsCount} skills)`);
  if (res.configured.length === 0) {
    lines.push('No agent config dirs (~/.gemini, ~/.claude, ~/.codex, ~/.cursor) detected yet.');
    lines.push('Tip: pass --agents claude,cursor to create and link them explicitly.');
  } else {
    for (const item of res.configured) {
      const counts = item.installed.map((x) => `${x.skill || item.mode}:${x.action}`).join(', ');
      lines.push(`- ${item.label}: ${counts}`);
    }
  }
  const tutors = (res.availableTutors || []).map((t) => t.id).join(', ');
  lines.push(`Detected local tutor CLIs: ${tutors || 'none (Copy Study Prompt works with any AI)'}`);
  lines.push('MCP server: run `vibedebt mcp --print-config claude|codex|cursor|antigravity` for zero-dep setup.');
  lines.push('Next step: cd into any repo and run `vibedebt bootstrap && vibedebt`.');
  return lines.join('\n');
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || '';

if (cmd === 'help' || args.help || args.h) {
  printHelp(Boolean(args.all));
  process.exit(0);
}

(async () => {
  try {
    if (!cmd || cmd === 'open' || cmd === 'serve') {
      const repoPath = args.repo || process.cwd();
      const atlasDir = args.atlas || args.vault || '';
      const repoSlug = args['repo-slug'] || '';
      const isDefaultLaunch = !cmd || cmd === 'open';

      let ctx = resolveRepoContext(repoPath, {
        atlasDir,
        repoSlug,
        language: args.lang || args.language || '',
        editorScheme: args.editor || '',
        tutorProvider: args.tutor || '',
        tutorCommand: args['tutor-cmd'] || '',
      });

      if (isDefaultLaunch && !ctx.configured && !atlasDir && !repoSlug) {
        initRepoConfig({
          repoPath,
          atlasDir,
          language: args.lang || args.language || '',
          editorScheme: args.editor || '',
          tutorProvider: args.tutor || '',
          tutorCommand: args['tutor-cmd'] || '',
          allowInsideRepo: Boolean(args['allow-inside-repo']),
        });
        ctx = resolveRepoContext(repoPath, {
          atlasDir,
          repoSlug,
          language: args.lang || args.language || '',
          editorScheme: args.editor || '',
          tutorProvider: args.tutor || '',
          tutorCommand: args['tutor-cmd'] || '',
        });
      }

      const port = args.port ? Number(args.port) : 4173;
      const { url } = await startAtlasServer({
        port: Number.isFinite(port) ? port : 4173,
        repoPath: ctx.repoRoot,
        atlasDir: ctx.atlasDir,
        repoSlug: ctx.repoSlug,
        language: args.lang || args.language || '',
        editorScheme: args.editor || '',
        tutorProvider: args.tutor || '',
        tutorCommand: args['tutor-cmd'] || '',
        skipStale: Boolean(args['skip-stale']),
      });

      if (isDefaultLaunch && !args['no-open']) {
        openBrowser(url, { appWindow: Boolean(args.app) });
      }

      console.log(`vibedebt Atlas → ${url}`);
      console.log(`Atlas folder   → ${ctx.repoAtlasDir}`);
      console.log('Live auto-sync enabled (Ctrl+C to stop).');
    } else if (cmd === 'setup') {
      const res = setupAgents({
        homeDir: args.home || undefined,
        agents: splitCsv(args.agents),
        dryRun: Boolean(args['dry-run']),
      });
      if (args.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(formatSetupSummary(res));
      }
    } else if (cmd === 'init') {
      const res = initRepoConfig({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        slug: args.slug || '',
        language: args.lang || args.language || '',
        editorScheme: args.editor || '',
        tutorProvider: args.tutor || '',
        tutorCommand: args['tutor-cmd'] || '',
        allowInsideRepo: Boolean(args['allow-inside-repo']),
      });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'bootstrap') {
      const repoPath = args.repo || args._[1] || process.cwd();
      const atlasDir = args.atlas || args.vault || '';
      const repoSlug = args['repo-slug'] || '';
      const preCtx = resolveRepoContext(repoPath, { atlasDir, repoSlug });
      if (!preCtx.configured && !atlasDir && !repoSlug) {
        initRepoConfig({
          repoPath,
          language: args.lang || args.language || '',
          allowInsideRepo: Boolean(args['allow-inside-repo']),
        });
      }
      const res = bootstrapAtlas({
        repoPath,
        atlasDir,
        repoSlug,
        language: args.lang || args.language || '',
        force: Boolean(args.force),
        allowInsideRepo: Boolean(args['allow-inside-repo']),
        skipHtml: Boolean(args['no-html']),
        maxModules: args['max-modules'] ? Number(args['max-modules']) : 16,
      });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'scan') {
      const res = scanRepo({
        repoPath: args.repo || args._[1] || process.cwd(),
        hotspotWindow: args.window ? Number(args.window) : 40,
        deep: Boolean(args.deep),
        maxModules: args['max-modules'] ? Number(args['max-modules']) : 16,
      });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'check') {
      const report = checkAtlas({
        repoPath: args.repo || args._[1] || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        strict: Boolean(args.strict),
      });
      if (args.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(formatCheckReport(report));
      }
      process.exit(report.ok ? 0 : 1);
    } else if (cmd === 'desk') {
      const desk = buildDesk({
        repoPath: args.repo || args._[1] || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        limit: args.limit ? Number(args.limit) : 3,
      });
      if (args.json) {
        console.log(JSON.stringify(desk, null, 2));
      } else {
        console.log(formatDeskReport(desk));
      }
    } else if (cmd === 'mcp') {
      if (args['print-config']) {
        const target = typeof args['print-config'] === 'string' ? args['print-config'] : 'json';
        console.log(
          formatMcpConfig({
            target,
            repoPath: typeof args.repo === 'string' ? args.repo : '',
            write: Boolean(args.write),
          })
        );
        process.exit(0);
      }
      startMcpServer({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        allowWrite: Boolean(args.write),
      });
    } else if (cmd === 'status' || cmd === 'stale') {
      const res = checkStale({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
      });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'sync-note') {
      const autoContent = args['body-file']
        ? fs.readFileSync(path.resolve(args['body-file']), 'utf8')
        : typeof args.body === 'string'
          ? args.body
          : readStdinSync();

      if (!autoContent.trim()) {
        throw new Error('No auto-block content provided. Use --body-file, --body, or stdin.');
      }

      const syncRes = syncNote({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        language: args.lang || args.language || '',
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

      let htmlRes = null;
      if (!args['no-html']) {
        htmlRes = buildAtlasHtml({
          repoPath: args.repo || process.cwd(),
          atlasDir: args.atlas || args.vault || '',
          repoSlug: syncRes.repoSlug,
          language: args.lang || args.language || '',
          editorScheme: args.editor || '',
        });
      }

      console.log(JSON.stringify({ ...syncRes, atlasHtml: htmlRes?.outputPath || null }, null, 2));
    } else if (cmd === 'sync-batch') {
      const rawJson = args.file
        ? fs.readFileSync(path.resolve(args.file), 'utf8')
        : readStdinSync();
      if (!rawJson.trim()) {
        throw new Error('No batch JSON provided. Pass --file <notes.json> or pipe a JSON array via stdin.');
      }
      const parsed = JSON.parse(rawJson);
      const notes = Array.isArray(parsed) ? parsed : parsed.notes;
      const batchRes = syncNoteBatch({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        language: args.lang || args.language || '',
        notes,
        allowMissingFiles: Boolean(args['allow-missing-files']),
        allowInsideRepo: Boolean(args['allow-inside-repo']),
        allowSecrets: Boolean(args['allow-secrets']),
        onlyMissing: Boolean(args['only-missing']),
        generatedBy: typeof args['generated-by'] === 'string' ? args['generated-by'] : '',
      });

      let htmlRes = null;
      if (!args['no-html']) {
        htmlRes = buildAtlasHtml({
          repoPath: args.repo || process.cwd(),
          atlasDir: args.atlas || args.vault || '',
          repoSlug: batchRes.repoSlug,
          language: args.lang || args.language || '',
          editorScheme: args.editor || '',
        });
      }

      console.log(JSON.stringify({ ...batchRes, atlasHtml: htmlRes?.outputPath || null }, null, 2));
    } else if (cmd === 'study') {
      const ctx = resolveRepoContext(args.repo || process.cwd(), {
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        language: args.lang || args.language || '',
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
        const tutorRes = await runTutorCli({
          prompt: built.prompt,
          provider: ctx.tutorProvider,
          tutorCommand: ctx.tutorCommand,
          cwd: ctx.repoRoot,
        });
        console.log(JSON.stringify({ ...built, tutor: tutorRes }, null, 2));
      } else {
        console.log(
          JSON.stringify(
            {
              ...built,
              availableTutors: detectAvailableTutors({ tutorCommand: ctx.tutorCommand }),
            },
            null,
            2
          )
        );
      }
    } else if (cmd === 'takeaway') {
      const target = args.target || args._[1] || '';
      const summary = typeof args.summary === 'string' ? args.summary : args._.slice(2).join(' ');
      const res = addTakeaway({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        target,
        summary,
        verify: Boolean(args.verify),
      });

      let htmlRes = null;
      if (!args['no-html']) {
        htmlRes = buildAtlasHtml({
          repoPath: args.repo || process.cwd(),
          atlasDir: args.atlas || args.vault || '',
          repoSlug: res.repoSlug,
          language: args.lang || args.language || '',
          editorScheme: args.editor || '',
        });
      }

      console.log(JSON.stringify({ ...res, atlasHtml: htmlRes?.outputPath || null }, null, 2));
    } else if (cmd === 'verify') {
      const verifyRes = verifyNote({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        target: args.target || args._[1] || '',
        all: Boolean(args.all),
        includeConcepts: Boolean(args['include-concepts']),
        unverify: Boolean(args.unverify || args.draft),
      });

      let htmlRes = null;
      if (!args['no-html']) {
        htmlRes = buildAtlasHtml({
          repoPath: args.repo || process.cwd(),
          atlasDir: args.atlas || args.vault || '',
          repoSlug: verifyRes.repoSlug,
          language: args.lang || args.language || '',
          editorScheme: args.editor || '',
        });
      }

      console.log(JSON.stringify({ ...verifyRes, atlasHtml: htmlRes?.outputPath || null }, null, 2));
    } else if (cmd === 'guardrail') {
      const target = args.target || args._[1] || '';
      const rule = typeof args.rule === 'string' ? args.rule : args._.slice(2).join(' ');
      const res = addGuardrail({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        target,
        rule,
      });

      let htmlRes = null;
      if (!args['no-html']) {
        htmlRes = buildAtlasHtml({
          repoPath: args.repo || process.cwd(),
          atlasDir: args.atlas || args.vault || '',
          repoSlug: res.repoSlug,
          language: args.lang || args.language || '',
          editorScheme: args.editor || '',
        });
      }

      console.log(JSON.stringify({ ...res, atlasHtml: htmlRes?.outputPath || null }, null, 2));
    } else if (cmd === 'build') {
      const res = buildAtlasHtml({
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        language: args.lang || args.language || '',
        editorScheme: args.editor || '',
        outputPath: args.out || '',
        skipStale: Boolean(args['skip-stale']),
      });
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'recall') {
      const ctx = resolveRepoContext(args.repo || process.cwd(), {
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
      });
      const dataset = loadAtlasDataset({
        repoPath: ctx.repoRoot,
        atlasDir: ctx.atlasDir,
        repoSlug: ctx.repoSlug,
      });
      const q = (args.query || args._[1] || '').toLowerCase();
      const matched = q
        ? dataset.nodes.filter((n) =>
            [n.title, n.slug, n.summary, ...n.tags, ...n.sourceFiles, ...n.guardrails]
              .join(' ')
              .toLowerCase()
              .includes(q)
          )
        : dataset.nodes;

      console.log(
        JSON.stringify(
          {
            repoSlug: dataset.repoSlug,
            repoAtlasDir: dataset.repoAtlasDir,
            matchedCount: matched.length,
            notes: matched.map((n) => ({
              type: n.type,
              status: n.status,
              title: n.title,
              relPath: n.relPath,
              layers: n.layers,
              stale: n.stale,
              sourceFiles: n.sourceFiles,
              guardrails: n.guardrails,
              summary: n.summary,
            })),
          },
          null,
          2
        )
      );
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
