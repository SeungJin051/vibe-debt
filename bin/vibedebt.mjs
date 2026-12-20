#!/usr/bin/env node
/**
 * Unified zero-dependency CLI entrypoint for vibedebt.
 * Subcommands: init | status | stale | sync-note | build | recall
 */

import fs from 'node:fs';
import path from 'node:path';
import { initRepoConfig, resolveRepoContext } from '../scripts/config.mjs';
import { syncNote } from '../scripts/sync_note.mjs';
import { addGuardrail, addTakeaway, verifyNote } from '../scripts/verify_note.mjs';
import { checkStale } from '../scripts/check_stale.mjs';
import { buildAtlasHtml, loadAtlasDataset } from '../scripts/build_html.mjs';
import { scanRepo } from '../scripts/scan_repo.mjs';
import { startAtlasServer } from '../scripts/serve_atlas.mjs';
import { buildStudyPrompt, detectAvailableTutors, runTutorCli } from '../scripts/study_note.mjs';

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

function printHelp() {
  console.log(`vibedebt v0.5.0 — Zero-footprint codebase & infra atlas for AI coding agents

Usage:
  vibedebt init [--repo <dir>] [--atlas <dir>] [--slug <name>] [--lang <en|ko>]
                [--editor <vscode|cursor>] [--tutor <auto|claude|codex|gemini|custom>] [--tutor-cmd "<cmd>"]
  vibedebt scan [--repo <dir>] [--window <commits>]
  vibedebt status [--repo <dir>] [--atlas <dir>]
  vibedebt stale [--repo <dir>] [--atlas <dir>]
  vibedebt sync-note --type <architecture|flow|module|infra|schema|pipeline|concept> --title <title>
                     [--slug <slug>] [--layer <fe,be,boundary,infra>] [--source-files <a,b>]
                     [--provider <name>] [--engine <db>] [--region <region>] [--env <prod>] [--trigger <expr>]
                     [--tags <t1,t2>] [--status <draft|verified>] [--lang <en|ko>]
                     [--body-file <file>] [--no-html]
  vibedebt study [<slug-or-title>] [--lang <en|ko>] [--question "..."] [--run] [--tutor <auto|claude|codex|gemini|custom>]
  vibedebt takeaway <slug-or-title> "<summary>" [--verify] [--no-html]
  vibedebt verify [<slug-or-title> | --all] [--unverify] [--include-concepts] [--no-html]
  vibedebt guardrail <slug-or-title> <rule> [--no-html]
  vibedebt build [--repo <dir>] [--atlas <dir>] [--repo-slug <slug>] [--lang <en|ko>] [--editor <scheme>] [--out <file>]
  vibedebt serve [--repo <dir>] [--atlas <dir>] [--repo-slug <slug>] [--port <4173>]
                 [--lang <en|ko>] [--editor <scheme>] [--tutor <auto|claude|codex|gemini|custom>] [--tutor-cmd "<cmd>"]
  vibedebt recall [--repo <dir>] [--query <keyword>]
`);
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];

if (!cmd || cmd === 'help' || args.help || args.h) {
  printHelp();
  process.exit(0);
}

(async () => {
  try {
    if (cmd === 'init') {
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
    } else if (cmd === 'scan') {
      const res = scanRepo({
        repoPath: args.repo || args._[1] || process.cwd(),
        hotspotWindow: args.window ? Number(args.window) : 40,
      });
      console.log(JSON.stringify(res, null, 2));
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
        autoContent,
        allowMissingFiles: Boolean(args['allow-missing-files']),
        allowInsideRepo: Boolean(args['allow-inside-repo']),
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
    } else if (cmd === 'serve') {
      const port = args.port ? Number(args.port) : 4173;
      const { url } = await startAtlasServer({
        port: Number.isFinite(port) ? port : 4173,
        repoPath: args.repo || process.cwd(),
        atlasDir: args.atlas || args.vault || '',
        repoSlug: args['repo-slug'] || '',
        language: args.lang || args.language || '',
        editorScheme: args.editor || '',
        tutorProvider: args.tutor || '',
        tutorCommand: args['tutor-cmd'] || '',
        skipStale: Boolean(args['skip-stale']),
      });
      console.log(`vibedebt live Atlas listening at ${url} (Press Ctrl+C to stop)`);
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
      printHelp();
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
})();
