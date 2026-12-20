#!/usr/bin/env node
/**
 * Zero-dependency local live server (`vibedebt serve`) using built-in node:http.
 * Binds strictly to 127.0.0.1 and enables 1-click Verify / Unverify and inline
 * Guardrail authoring directly inside atlas.html while keeping Markdown as the
 * single source of truth.
 */

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAtlasHtml, loadAtlasDataset, renderAtlasHtml } from './build_html.mjs';
import { addGuardrail, verifyNote } from './verify_note.mjs';

const MAX_BODY_BYTES = 32 * 1024;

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

export function createAtlasServer({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  language = '',
  editorScheme = '',
  skipStale = false,
} = {}) {
  const opts = { repoPath, atlasDir, repoSlug, language, editorScheme, skipStale };

  return http.createServer(async (req, res) => {
    if (!isAllowedLocalHost(req.headers.host)) {
      sendJson(res, 403, { error: 'Forbidden host' });
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');

    try {
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/atlas.html')) {
        const dataset = loadAtlasDataset({ ...opts, liveApi: true });
        const html = renderAtlasHtml(dataset);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/dataset') {
        const dataset = loadAtlasDataset({ ...opts, liveApi: true });
        sendJson(res, 200, dataset);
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
        const dataset = loadAtlasDataset({ ...opts, liveApi: true });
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
        const dataset = loadAtlasDataset({ ...opts, liveApi: true });
        sendJson(res, 200, { ok: true, result, dataset });
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 400, { error: err.message || 'Bad request' });
    }
  });
}

export function startAtlasServer({ port = 4173, host = '127.0.0.1', ...options } = {}) {
  const server = createAtlasServer(options);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server,
        host,
        port: actualPort,
        url: `http://${host}:${actualPort}`,
      });
    });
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

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  const port = args.port ? Number(args.port) : 4173;
  startAtlasServer({
    port: Number.isFinite(port) ? port : 4173,
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || args.vault || '',
    repoSlug: args['repo-slug'] || '',
    language: args.lang || args.language || '',
    editorScheme: args.editor || '',
    skipStale: Boolean(args['skip-stale']),
  })
    .then(({ url }) => {
      console.log(`vibedebt live Atlas listening at ${url} (Press Ctrl+C to stop)`);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
