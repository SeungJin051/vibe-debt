#!/usr/bin/env node
/**
 * Deterministic, zero-dependency fast repository pre-scanner (`vibedebt scan`).
 * Gives AI agents an instant factual radar of stacks, entrypoints, infra/DB/CI-CD
 * files, top directories, and git churn hotspots before tracing code.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFileHotspots, getHeadShortSha, getRepoRoot, listRepoFilesFast } from './lib/git.mjs';

const IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'target',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'coverage',
  '.turbo',
]);

const STACK_MANIFESTS = {
  'package.json': 'node/js',
  'tsconfig.json': 'typescript',
  'go.mod': 'go',
  'cargo.toml': 'rust',
  'pyproject.toml': 'python',
  'requirements.txt': 'python',
  'pom.xml': 'java/maven',
  'build.gradle': 'java/gradle',
  'build.gradle.kts': 'kotlin/gradle',
  'gemfile': 'ruby',
  'composer.json': 'php',
};

function fallbackWalkFiles(rootDir, maxFiles = 10000) {
  const out = [];
  function walk(curr) {
    if (out.length >= maxFiles) return;
    let entries;
    try {
      entries = fs.readdirSync(curr, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= maxFiles) return;
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name)) continue;
        walk(path.join(curr, entry.name));
      } else if (entry.isFile()) {
        const rel = path.relative(rootDir, path.join(curr, entry.name)).replace(/\\/g, '/');
        out.push(rel);
      }
    }
  }
  walk(rootDir);
  return out.sort();
}

function isEntrypoint(rel) {
  const lower = rel.toLowerCase();
  const base = path.basename(lower);
  if (/^(index|main|server|app|cli)\.(ts|tsx|js|mjs|cjs|py|go|rs|rb|java|kt)$/.test(base)) {
    return lower.split('/').length <= 4;
  }
  if (/(^|\/)(bin\/[^/]+\.(ts|js|mjs|cjs|sh|py)|cmd\/[^/]+\/main\.go|src\/routes\/|app\/api\/.*route\.(ts|js))$/.test(lower)) {
    return true;
  }
  return false;
}

function isInfraFile(rel) {
  const lower = rel.toLowerCase();
  const base = path.basename(lower);
  return (
    /nginx.*\.conf$/.test(base) ||
    base === 'caddyfile' ||
    /^dockerfile(\..+)?$/.test(base) ||
    /^docker-compose.*\.ya?ml$/.test(base) ||
    /^compose.*\.ya?ml$/.test(base) ||
    base.endsWith('.tf') ||
    base === 'fly.toml' ||
    base === 'vercel.json' ||
    base === 'railway.json' ||
    base === 'serverless.yml' ||
    base === 'serverless.yaml' ||
    base === 'chart.yaml' ||
    /(^|\/)(k8s|kubernetes|helm|deploy|infra|terraform)\/.*\.(ya?ml|tf|conf)$/.test(lower)
  );
}

function isSchemaFile(rel) {
  const lower = rel.toLowerCase();
  const base = path.basename(lower);
  return (
    base === 'schema.prisma' ||
    base === 'schema.rb' ||
    base.endsWith('.prisma') ||
    /(^|\/)(migrations?|drizzle|alembic|schemas?)\/.*\.(sql|ts|js|py)$/.test(lower) ||
    /(^|\/)db\/.*\.sql$/.test(lower)
  );
}

function isPipelineFile(rel) {
  const lower = rel.toLowerCase();
  const base = path.basename(lower);
  return (
    /^\.github\/workflows\/.+\.ya?ml$/.test(lower) ||
    base === '.gitlab-ci.yml' ||
    base === 'jenkinsfile' ||
    lower === '.circleci/config.yml' ||
    base === 'cloudbuild.yaml' ||
    base === 'cloudbuild.yml'
  );
}

export function scanRepo({ repoPath = process.cwd(), hotspotWindow = 40 } = {}) {
  const resolved = path.resolve(repoPath);
  const repoRoot = getRepoRoot(resolved) ?? resolved;
  const files = listRepoFilesFast(repoRoot) ?? fallbackWalkFiles(repoRoot);

  const stacks = new Set();
  const manifests = [];
  const entrypoints = [];
  const infraFiles = [];
  const schemaFiles = [];
  const pipelineFiles = [];
  const topDirCounts = new Map();

  for (const rel of files) {
    const base = path.basename(rel).toLowerCase();
    const topDir = rel.includes('/') ? rel.split('/')[0] : '.';
    topDirCounts.set(topDir, (topDirCounts.get(topDir) || 0) + 1);

    if (STACK_MANIFESTS[base]) {
      stacks.add(STACK_MANIFESTS[base]);
      if (manifests.length < 20) manifests.push(rel);
    }
    if (isEntrypoint(rel) && entrypoints.length < 25) {
      entrypoints.push(rel);
    }
    if (isInfraFile(rel) && infraFiles.length < 30) {
      infraFiles.push(rel);
    }
    if (isSchemaFile(rel) && schemaFiles.length < 30) {
      schemaFiles.push(rel);
    }
    if (isPipelineFile(rel) && pipelineFiles.length < 20) {
      pipelineFiles.push(rel);
    }
  }

  const topDirectories = [...topDirCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([dir, fileCount]) => ({ dir, fileCount }));

  const hotspots = getFileHotspots(repoRoot, hotspotWindow, 10);

  return {
    repoRoot,
    headCommit: getHeadShortSha(repoRoot),
    totalFiles: files.length,
    stacks: [...stacks].sort(),
    manifests,
    topDirectories,
    entrypoints,
    infraFiles,
    schemaFiles,
    pipelineFiles,
    hotspots,
  };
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
  try {
    const res = scanRepo({
      repoPath: args.repo || args._[0] || process.cwd(),
      hotspotWindow: args.window ? Number(args.window) : 40,
    });
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
