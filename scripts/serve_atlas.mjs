#!/usr/bin/env node
/**
 * Zero-dependency local live server (`vibedebt` / `vibedebt serve`) using built-in node:http.
 * Binds strictly to 127.0.0.1 and enables:
 * - Real-time SSE auto-sync (`GET /api/events`) when Markdown notes change on disk
 * - 1-click Verify / Unverify, inline Guardrail authoring, and Takeaway persistence
 * - Provider-agnostic Study & Repay CLI bridge (`POST /api/study`)
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAtlasHtml, loadAtlasDataset, renderAtlasHtml } from './build_html.mjs';
import { checkAtlas } from './check_atlas.mjs';
import { resolveRepoContext } from './config.mjs';
import { buildDesk } from './desk.mjs';
import { buildStudyPrompt, detectAvailableTutors, runTutorCli } from './study_note.mjs';
import { addGuardrail, addTakeaway, verifyNote } from './verify_note.mjs';

const MAX_BODY_BYTES = 32 * 1024;
const ATLAS_SUBDIRS = ['flows', 'modules', 'infra', 'schemas', 'pipelines'];

function isAllowedLocalHost(hostHeader) {
  if (!hostHeader) return true;
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(hostHeader.trim());
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function createAtlasWatcher(ctx, onChange) {
  const watchers = [];
  const watchDirs = [
    ctx.repoAtlasDir,
    ...ATLAS_SUBDIRS.map((sub) => path.join(ctx.repoAtlasDir, sub)),
    ctx.conceptsDir,
  ];
  let debounceTimer = null;

  const trigger = (filename) => {
    if (filename && !String(filename).endsWith('.md')) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      onChange(String(filename || ''));
    }, 140);
  };

  for (const dir of watchDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      const watcher = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
        trigger(filename);
      });
      watcher.on('error', () => {
        // Ignore transient directory rename/removal errors
      });
      watchers.push(watcher);
    } catch {
      // Ignore platforms or restricted directories where fs.watch is unavailable
    }
  }

  return {
    close() {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      for (const w of watchers) {
        try {
          w.close();
        } catch {
          // ignore
        }
      }
      watchers.length = 0;
    },
  };
}

export function createAtlasServer({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  language = '',
  editorScheme = '',
  tutorProvider = '',
  tutorCommand = '',
  skipStale = false,
  watch = true,
} = {}) {
  const opts = { repoPath, atlasDir, repoSlug, language, editorScheme, skipStale };
  const sseClients = new Set();

  function loadLiveDataset() {
    const ctx = resolveRepoContext(opts.repoPath, {
      atlasDir: opts.atlasDir || undefined,
      repoSlug: opts.repoSlug || undefined,
      language: opts.language || undefined,
      editorScheme: opts.editorScheme || undefined,
      tutorProvider: tutorProvider || undefined,
      tutorCommand: tutorCommand || undefined,
    });
    const dataset = loadAtlasDataset({ ...opts, liveApi: true });
    dataset.tutorProvider = ctx.tutorProvider;
    dataset.availableTutors = detectAvailableTutors({ tutorCommand: ctx.tutorCommand });
    return { ctx, dataset };
  }

  function broadcastUpdate(reason = 'change') {
    if (sseClients.size === 0) return;
    const payload = `event: update\ndata: ${JSON.stringify({ reason, at: Date.now() })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  let watcher = null;
  if (watch) {
    try {
      const ctx = resolveRepoContext(opts.repoPath, {
        atlasDir: opts.atlasDir || undefined,
        repoSlug: opts.repoSlug || undefined,
      });
      watcher = createAtlasWatcher(ctx, (file) => broadcastUpdate(file || 'fs'));
    } catch {
      watcher = null;
    }
  }

  const server = http.createServer(async (req, res) => {
    if (!isAllowedLocalHost(req.headers.host)) {
      sendJson(res, 403, { error: 'Forbidden host' });
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');

    try {
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/atlas.html')) {
        const { dataset } = loadLiveDataset();
        const html = renderAtlasHtml(dataset);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ live: true })}\n\n`);
        sseClients.add(res);
        req.on('close', () => {
          sseClients.delete(res);
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/dataset') {
        const { dataset } = loadLiveDataset();
        sendJson(res, 200, dataset);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/tutors') {
        const { ctx, dataset } = loadLiveDataset();
        sendJson(res, 200, {
          configured: ctx.tutorProvider,
          available: dataset.availableTutors,
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/desk') {
        const limitParam = Number(url.searchParams.get('limit') || 3);
        const desk = buildDesk({
          repoPath: opts.repoPath,
          atlasDir: opts.atlasDir,
          repoSlug: opts.repoSlug,
          limit: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 3,
        });
        sendJson(res, 200, desk);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/check') {
        const strict = url.searchParams.get('strict') === '1' || url.searchParams.get('strict') === 'true';
        const report = checkAtlas({
          repoPath: opts.repoPath,
          atlasDir: opts.atlasDir,
          repoSlug: opts.repoSlug,
          strict,
        });
        sendJson(res, 200, report);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/verify') {
        const body = await readJsonBody(req);
        const target = typeof body.target === 'string' ? body.target : '';
        const unverify = Boolean(body.unverify);
        const result = verifyNote({
          repoPath: opts.repoPath,
          atlasDir: opts.atlasDir,
          repoSlug: opts.repoSlug,
          target,
          unverify,
        });
        buildAtlasHtml(opts);
        const { dataset } = loadLiveDataset();
        broadcastUpdate('verify');
        sendJson(res, 200, { ok: true, result, dataset });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/guardrail') {
        const body = await readJsonBody(req);
        const target = typeof body.target === 'string' ? body.target : '';
        const rule = typeof body.rule === 'string' ? body.rule : '';
        const result = addGuardrail({
          repoPath: opts.repoPath,
          atlasDir: opts.atlasDir,
          repoSlug: opts.repoSlug,
          target,
          rule,
        });
        buildAtlasHtml(opts);
        const { dataset } = loadLiveDataset();
        broadcastUpdate('guardrail');
        sendJson(res, 200, { ok: true, result, dataset });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/takeaway') {
        const body = await readJsonBody(req);
        const target = typeof body.target === 'string' ? body.target : '';
        const summary = typeof body.summary === 'string' ? body.summary : '';
        const verify = body.verify !== false;
        const result = addTakeaway({
          repoPath: opts.repoPath,
          atlasDir: opts.atlasDir,
          repoSlug: opts.repoSlug,
          target,
          summary,
          verify,
        });
        buildAtlasHtml(opts);
        const { dataset } = loadLiveDataset();
        broadcastUpdate('takeaway');
        sendJson(res, 200, { ok: true, result, dataset });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/study') {
        const body = await readJsonBody(req);
        const target = typeof body.target === 'string' ? body.target : '';
        const question = typeof body.question === 'string' ? body.question : '';
        const reqLang = typeof body.language === 'string' ? body.language : opts.language;
        const { ctx } = loadLiveDataset();
        const provider =
          typeof body.provider === 'string' && body.provider.trim()
            ? body.provider.trim()
            : ctx.tutorProvider;

        const built = buildStudyPrompt({
          repoPath: ctx.repoRoot,
          atlasDir: ctx.atlasDir,
          repoSlug: ctx.repoSlug,
          target,
          language: reqLang || ctx.language,
          question,
          skipStale: opts.skipStale,
        });

        try {
          const tutorRes = await runTutorCli({
            prompt: built.prompt,
            provider,
            tutorCommand: ctx.tutorCommand,
            cwd: ctx.repoRoot,
          });
          sendJson(res, 200, {
            ok: true,
            provider: tutorRes.provider,
            command: tutorRes.command,
            answer: tutorRes.answer,
            prompt: built.prompt,
          });
        } catch (cliErr) {
          sendJson(res, 200, {
            ok: false,
            error: cliErr.message,
            fallbackPrompt: built.prompt,
          });
        }
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 400, { error: err.message || 'Bad request' });
    }
  });

  server.on('close', () => {
    if (watcher) watcher.close();
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  });

  return server;
}

export function startAtlasServer({
  port = 4173,
  host = '127.0.0.1',
  allowPortFallback = true,
  maxPortAttempts = 15,
  ...options
} = {}) {
  const server = createAtlasServer(options);

  return new Promise((resolve, reject) => {
    let attempt = 0;

    const tryListen = (candidatePort) => {
      const onError = (err) => {
        if (
          err &&
          err.code === 'EADDRINUSE' &&
          allowPortFallback &&
          candidatePort > 0 &&
          attempt < maxPortAttempts
        ) {
          attempt += 1;
          tryListen(candidatePort + 1);
          return;
        }
        reject(err);
      };

      server.once('error', onError);
      server.listen(candidatePort, host, () => {
        server.removeListener('error', onError);
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : candidatePort;
        resolve({
          server,
          host,
          port: actualPort,
          url: `http://${host}:${actualPort}`,
        });
      });
    };

    tryListen(port);
  });
}

function parseCliArgs(argv) {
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

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const args = parseCliArgs(process.argv.slice(2));
  const port = args.port ? Number(args.port) : 4173;
  startAtlasServer({
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || '',
    repoSlug: args['repo-slug'] || '',
    language: args.lang || '',
    editorScheme: args.editor || '',
    tutorProvider: args.tutor || '',
    tutorCommand: args['tutor-cmd'] || '',
    skipStale: Boolean(args['skip-stale']),
    port,
  })
    .then(({ url }) => {
      console.log(`vibedebt live Atlas running at ${url} (live-reload enabled, Ctrl+C to stop)`);
    })
    .catch((err) => {
      console.error(`[vibedebt serve] ${err.message}`);
      process.exit(1);
    });
}
