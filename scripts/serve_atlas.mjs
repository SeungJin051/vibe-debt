#!/usr/bin/env node
/**
 * Zero-dependency read-only live preview server (`vibedebt` / `vibedebt serve`) using node:http.
 * Binds strictly to 127.0.0.1 with mtime-fingerprinted in-memory dataset/HTML caching
 * and SSE auto-sync (`GET /api/events`) whenever Markdown Atlas notes change on disk.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { loadAtlasDataset, renderAtlasHtml } from './build_html.mjs';
import { checkAtlas } from './check_atlas.mjs';
import { resolveRepoContext } from './config.mjs';
import { ATLAS_SUBDIRS, computeMarkdownFingerprint, runCli } from './lib/shared.mjs';

function isAllowedLocalHost(hostHeader) {
  return !hostHeader || /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(hostHeader.trim());
}

const SENSITIVE_FILE_RE =
  /(?:^|\/)(?:\.env(?:\..+)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|\.npmrc|\.netrc|\.pypirc|credentials(?:\.[^/]+)?|secrets?\.(?:json|ya?ml|toml|env))|\.(?:pem|key|p12|pfx|jks|keystore)$/i;

function isInsideRoot(rootDir, absPath) {
  const rel = path.relative(rootDir, absPath);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function readRepoFileForPreview(repoRoot, rawPath, { line = 0, endLine = 0, hints = [], full = false } = {}) {
  const clean = String(rawPath || '').trim().replace(/\\/g, '/').replace(/^\.?\//, '');
  if (!clean) return { status: 400, body: { error: 'Missing path parameter.' } };

  const rootReal = fs.existsSync(repoRoot) ? fs.realpathSync(repoRoot) : path.resolve(repoRoot);
  const rootBase = path.basename(rootReal);
  const candidates = [clean];
  if (clean.startsWith(`${rootBase}/`)) {
    candidates.push(clean.slice(rootBase.length + 1));
  }
  const cleanBase = path.basename(clean);
  for (const h of hints) {
    const hc = String(h || '').trim().replace(/\\/g, '/').replace(/^\.?\//, '');
    if (!hc) continue;
    if (hc === clean || hc.endsWith(`/${clean}`)) candidates.push(hc);
    else if (!clean.includes('/') && path.basename(hc) === cleanBase) candidates.push(hc);
  }

  let matchedAbs = '';
  let matchedRel = '';
  let blockedReason = '';

  for (const cand of [...new Set(candidates)]) {
    const abs = path.resolve(rootReal, cand);
    if (!isInsideRoot(rootReal, abs)) {
      blockedReason = 'Path escapes repository root.';
      continue;
    }
    const relPosix = path.relative(rootReal, abs).replace(/\\/g, '/');
    if (SENSITIVE_FILE_RE.test(relPosix)) {
      return { status: 403, body: { error: `Access to sensitive file is blocked: ${relPosix}` } };
    }
    if (!fs.existsSync(abs)) continue;
    let stat;
    try { stat = fs.statSync(abs); } catch { continue; }
    if (!stat.isFile()) continue;
    const realAbs = fs.realpathSync(abs);
    if (!isInsideRoot(rootReal, realAbs)) {
      return { status: 403, body: { error: 'Symlink target escapes repository root.' } };
    }
    matchedAbs = realAbs;
    matchedRel = relPosix;
    break;
  }

  if (!matchedAbs) {
    if (blockedReason) return { status: 403, body: { error: blockedReason } };
    return { status: 404, body: { error: `File not found in repository: ${clean}` } };
  }

  const stat = fs.statSync(matchedAbs);
  if (stat.size > 1024 * 1024) {
    return { status: 413, body: { error: `File too large to preview (${Math.round(stat.size / 1024)} KB).` } };
  }

  const buf = fs.readFileSync(matchedAbs);
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return { status: 415, body: { error: 'Binary file cannot be previewed.' } };
  }

  const allLines = buf.toString('utf8').replace(/\r\n/g, '\n').split('\n');
  const totalLines = allLines.length;
  const targetLine = Number.isFinite(line) && line > 0 ? Math.min(line, totalLines) : 0;
  const targetEndLine = Number.isFinite(endLine) && endLine >= targetLine ? Math.min(endLine, totalLines) : targetLine;

  let startLine = 1;
  let sliceEnd = totalLines;
  let truncated = false;
  if (!full && totalLines > 400) {
    const center = targetLine || 1;
    startLine = Math.max(1, center - 120);
    sliceEnd = Math.min(totalLines, Math.max(center + 160, startLine + 280));
    truncated = startLine > 1 || sliceEnd < totalLines;
  }

  return {
    status: 200,
    body: {
      ok: true,
      path: matchedRel,
      line: targetLine,
      endLine: targetEndLine,
      totalLines,
      startLine,
      sliceEnd,
      truncated,
      content: allLines.slice(startLine - 1, sliceEnd).join('\n'),
    },
  };
}

function sendJson(res, statusCode, payload, preSerialized = '') {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(preSerialized || JSON.stringify(payload));
}

function createAtlasWatcher(ctx, onChange) {
  const watchers = [];
  const watchDirs = [ctx.repoAtlasDir, ...ATLAS_SUBDIRS.map((sub) => path.join(ctx.repoAtlasDir, sub)), ctx.conceptsDir];
  let debounceTimer = null;

  const trigger = (filename) => {
    if (filename && !String(filename).endsWith('.md')) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      onChange(String(filename || ''));
    }, 120);
  };

  for (const dir of watchDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      const watcher = fs.watch(dir, { persistent: false }, (_ev, filename) => trigger(filename));
      watcher.on('error', () => {});
      watchers.push(watcher);
    } catch {}
  }

  return {
    close() {
      if (debounceTimer) clearTimeout(debounceTimer);
      for (const w of watchers) {
        try { w.close(); } catch {}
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
  skipStale = false,
  watch = true,
} = {}) {
  const opts = { repoPath, atlasDir, repoSlug, language, editorScheme, skipStale };
  const sseClients = new Set();

  const resolveCtx = () =>
    resolveRepoContext(opts.repoPath, {
      atlasDir: opts.atlasDir || undefined,
      repoSlug: opts.repoSlug || undefined,
      language: opts.language || undefined,
      editorScheme: opts.editorScheme || undefined,
    });

  let snapCache = null;

  function loadSnapshot(force = false) {
    const ctx = snapCache && !force ? snapCache.ctx : resolveCtx();
    const fp = computeMarkdownFingerprint([ctx.repoAtlasDir, ctx.conceptsDir]);
    if (!force && snapCache && snapCache.fp === fp) return snapCache;
    const freshCtx = force ? resolveCtx() : ctx;
    const dataset = loadAtlasDataset({ ...opts, ctx: freshCtx, liveApi: true });
    snapCache = { fp, ctx: freshCtx, dataset, html: '', json: '' };
    return snapCache;
  }

  function broadcastUpdate(reason = 'change') {
    snapCache = null;
    if (sseClients.size === 0) return;
    const payload = `event: update\ndata: ${JSON.stringify({ reason, at: Date.now() })}\n\n`;
    for (const client of sseClients) {
      try { client.write(payload); } catch { sseClients.delete(client); }
    }
  }

  let watcher = null;
  if (watch) {
    try { watcher = createAtlasWatcher(resolveCtx(), (file) => broadcastUpdate(file || 'fs')); } catch {}
  }

  const server = http.createServer((req, res) => {
    if (!isAllowedLocalHost(req.headers.host)) return sendJson(res, 403, { error: 'Forbidden host' });
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    try {
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/atlas.html')) {
        const snap = loadSnapshot();
        if (!snap.html) snap.html = renderAtlasHtml(snap.dataset);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(snap.html);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
        res.write(`event: connected\ndata: ${JSON.stringify({ live: true })}\n\n`);
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/dataset') {
        const snap = loadSnapshot();
        if (!snap.json) snap.json = JSON.stringify(snap.dataset);
        sendJson(res, 200, null, snap.json);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/check') {
        const strict = url.searchParams.get('strict') === '1' || url.searchParams.get('strict') === 'true';
        sendJson(res, 200, checkAtlas({ repoPath: opts.repoPath, atlasDir: opts.atlasDir, repoSlug: opts.repoSlug, strict }));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/file') {
        const snap = loadSnapshot();
        const rawPath = url.searchParams.get('path') || '';
        const line = Number(url.searchParams.get('line') || 0);
        const endLine = Number(url.searchParams.get('endLine') || 0);
        const full = url.searchParams.get('full') === '1';
        const queryHints = (url.searchParams.get('hints') || '').split(',').map((s) => s.trim()).filter(Boolean);
        const allSourceHints = (snap.dataset.nodes || []).flatMap((n) => n.sourceFiles || []);
        const result = readRepoFileForPreview(snap.ctx.repoRoot, rawPath, {
          line,
          endLine,
          full,
          hints: [...queryHints, ...allSourceHints],
        });
        sendJson(res, result.status, result.body);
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
      try { client.end(); } catch {}
    }
    sseClients.clear();
  });

  return server;
}

export function startAtlasServer({ port = 4173, host = '127.0.0.1', allowPortFallback = true, maxPortAttempts = 15, ...options } = {}) {
  const server = createAtlasServer(options);
  return new Promise((resolve, reject) => {
    let attempt = 0;
    const tryListen = (candidatePort) => {
      const onError = (err) => {
        if (err?.code === 'EADDRINUSE' && allowPortFallback && candidatePort > 0 && attempt < maxPortAttempts) {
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
        resolve({ server, host, port: actualPort, url: `http://${host}:${actualPort}` });
      });
    };
    tryListen(port);
  });
}

runCli(import.meta.url, async (args) => {
  const port = args.port ? Number(args.port) : 4173;
  const { url } = await startAtlasServer({
    repoPath: args.repo || process.cwd(),
    atlasDir: args.atlas || '',
    repoSlug: args['repo-slug'] || '',
    language: args.lang || '',
    editorScheme: args.editor || '',
    skipStale: Boolean(args['skip-stale']),
    port,
  });
  console.log(`vibedebt live Atlas running at ${url} (live-reload enabled, Ctrl+C to stop)`);
});
