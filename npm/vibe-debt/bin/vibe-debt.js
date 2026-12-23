#!/usr/bin/env node
/**
 * Thin npx launcher for the vibe-debt single Rust binary.
 * Resolves cached binary in ~/.vibedebt/bin/ or downloads the matching
 * GitHub Release binary once on first run, then forwards all arguments & stdio.
 */

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const pkg = require('../package.json');

const REPO = 'SeungJin051/vibe-debt';
const VERSION = pkg.version;

function resolveTarget() {
  const key = `${process.platform}-${process.arch}`;
  const map = {
    'darwin-arm64': { target: 'aarch64-apple-darwin', ext: '', archive: 'tar.gz' },
    'darwin-x64': { target: 'x86_64-apple-darwin', ext: '', archive: 'tar.gz' },
    'linux-x64': { target: 'x86_64-unknown-linux-gnu', ext: '', archive: 'tar.gz' },
    'linux-arm64': { target: 'aarch64-unknown-linux-gnu', ext: '', archive: 'tar.gz' },
    'win32-x64': { target: 'x86_64-pc-windows-msvc', ext: '.exe', archive: 'zip' },
  };
  const spec = map[key];
  if (!spec) {
    console.error(`Unsupported platform for vibe-debt binary: ${key}`);
    process.exit(1);
  }
  return spec;
}

function downloadFile(url, dest, redirects = 5) {
  return new Promise((resolve, reject) => {
    if (redirects <= 0) return reject(new Error('Too many redirects'));
    https
      .get(url, { headers: { 'User-Agent': `vibe-debt-npx/${VERSION}` } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return resolve(downloadFile(res.headers.location, dest, redirects - 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
        }
        const out = fs.createWriteStream(dest);
        res.pipe(out);
        out.on('finish', () => out.close(resolve));
        out.on('error', reject);
      })
      .on('error', reject);
  });
}

async function ensureBinary() {
  const { target, ext, archive } = resolveTarget();
  const cacheDir = path.join(os.homedir(), '.vibedebt', 'bin', `v${VERSION}-${target}`);
  const binPath = path.join(cacheDir, `vibe-debt${ext}`);
  if (fs.existsSync(binPath)) return binPath;

  fs.mkdirSync(cacheDir, { recursive: true });
  const archiveName = `vibe-debt-${target}.${archive}`;
  const archivePath = path.join(cacheDir, archiveName);
  const url = `https://github.com/${REPO}/releases/download/v${VERSION}/${archiveName}`;

  process.stderr.write(`Downloading vibe-debt v${VERSION} (${target})...\n`);
  await downloadFile(url, archivePath);

  if (archive === 'tar.gz') {
    execFileSync('tar', ['-xzf', archivePath, '-C', cacheDir], { stdio: 'ignore' });
  } else {
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Expand-Archive -Force '${archivePath}' '${cacheDir}'`],
      { stdio: 'ignore' }
    );
  }
  try { fs.unlinkSync(archivePath); } catch {}
  if (process.platform !== 'win32') fs.chmodSync(binPath, 0o755);
  return binPath;
}

ensureBinary()
  .then((binPath) => {
    const res = spawnSync(binPath, process.argv.slice(2), { stdio: 'inherit' });
    process.exit(res.status ?? 1);
  })
  .catch((err) => {
    console.error(`Failed to launch vibe-debt: ${err.message}`);
    process.exit(1);
  });
