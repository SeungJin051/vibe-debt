#!/usr/bin/env node
/**
 * Deterministic, zero-dependency fast repository pre-scanner (`vibedebt scan`).
 * Gives AI agents an instant factual radar of stacks, entrypoints, infra/DB/CI-CD
 * files, top directories, and git churn hotspots before tracing code.
 *
 * With `--deep`, performs fast polyglot AST-lite extraction across TS/JS, Python,
 * Go, Rust, Java/Kotlin, Ruby, PHP, SQL/Prisma/Drizzle/SQLAlchemy/Django/JPA/Rails
 * schemas, CI/CD pipelines, and Docker/Nginx/K8s/Terraform infra configs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFileHotspots, getHeadShortSha, getRepoRoot, listRepoFilesFast, sanitizeSlug } from './lib/git.mjs';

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

const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte',
  '.py', '.go', '.rs', '.java', '.kt', '.rb', '.php',
]);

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
  if (/^(index|main|server|app|cli)\.(ts|tsx|js|mjs|cjs|py|go|rs|rb|java|kt|php)$/.test(base)) {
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
    base === 'models.py' ||
    base.endsWith('.prisma') ||
    /(^|\/)(migrations?|drizzle|alembic|schemas?|sql|entities|models)\/.*\.(sql|ts|js|py|java|kt)$/.test(lower) ||
    /(^|\/)db\/.*\.(sql|ts|js|py|rb)$/.test(lower)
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

function isTestOrGeneratedFile(rel) {
  const lower = rel.toLowerCase();
  return (
    lower.endsWith('.d.ts') ||
    lower.endsWith('.min.js') ||
    /(^|\/)(tests?|__tests__|__mocks__|specs?|fixtures?|examples?|e2e|mocks)\//.test(lower) ||
    /\.(test|spec|stories)\.[a-z]+$/.test(lower) ||
    /_test\.go$/.test(lower) ||
    /^test_.*\.py$/.test(path.basename(lower))
  );
}

function readSafeSnippet(repoRoot, rel, maxBytes = 80000) {
  try {
    const full = path.join(repoRoot, rel);
    const stat = fs.statSync(full);
    if (!stat.isFile()) return '';
    if (stat.size <= maxBytes) return fs.readFileSync(full, 'utf8');
    const fd = fs.openSync(full, 'r');
    try {
      const buf = Buffer.alloc(maxBytes);
      const bytesRead = fs.readSync(fd, buf, 0, maxBytes, 0);
      return buf.subarray(0, bytesRead).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

export function detectRepoProfile(repoRoot, prelistedFiles = null) {
  if (!repoRoot || !fs.existsSync(repoRoot)) return 'fullstack';
  const files = prelistedFiles || listRepoFilesFast(repoRoot) || fallbackWalkFiles(repoRoot);
  if (!files || files.length === 0) return 'library';

  const pkgPaths = ['package.json', ...files.filter((f) => /^(apps|packages|services)\/[^/]+\/package\.json$/i.test(f)).slice(0, 4)];
  let pkgText = '';
  for (const rel of pkgPaths) {
    const snippet = readSafeSnippet(repoRoot, rel, 16000);
    if (snippet) pkgText += '\n' + snippet;
  }

  const uiFileCount = files.filter((f) => /\.(tsx|jsx|vue|svelte|astro)$/i.test(f)).length;
  const hasIndexHtml = files.some((f) => /(^|\/)index\.html$/i.test(f));
  const hasFePkg = /"(react|react-dom|react-native|expo|vue|nuxt|svelte|next|@angular\/core|solid-js|preact|astro)"/i.test(pkgText);
  const hasViteWeb = /"vite"/i.test(pkgText) && (hasIndexHtml || uiFileCount > 0);
  const hasFrontend = hasFePkg || hasViteWeb || uiFileCount >= 2;

  const backendLangCount = files.filter(
    (f) => /\.(go|rs|py|java|kt|rb|php|cs)$/i.test(f) && !isTestOrGeneratedFile(f)
  ).length;
  const hasBePkg = /"(express|fastify|koa|@nestjs\/core|hono|elysia|@trpc\/server|prisma|@prisma\/client|drizzle-orm|typeorm|sequelize|mongoose|pg|mysql2|better-sqlite3|firebase-admin)"/i.test(pkgText);
  const hasServerRoutesDir = files.some((f) =>
    /(^|\/)(app\/api|pages\/api|apps\/(api|server|backend)|services\/[^/]+|server|backend|cmd)\/.*\.(ts|js|mjs|cjs|py|go|rs|java|kt|rb)$/i.test(f)
  );
  const hasRealDbFile = files.some((f) => {
    const low = f.toLowerCase();
    return low.endsWith('.prisma') || low.endsWith('schema.rb') || low.endsWith('.sql');
  });
  const hasBackend = backendLangCount >= 2 || hasBePkg || hasServerRoutesDir || hasRealDbFile;

  if (hasFrontend && hasBackend) return 'fullstack';
  if (hasFrontend) return 'frontend';
  if (hasBackend) return 'backend';
  return 'library';
}

function inferLayerFromDir(dir, files = [], repoProfile = 'fullstack') {
  const lower = `${dir} ${files.slice(0, 8).join(' ')}`.toLowerCase();
  const hasUiFiles = files.some((f) => /\.(tsx|jsx|vue|svelte|css|scss)$/i.test(f));

  if (repoProfile === 'frontend') {
    if (/(^|\/|_|-)(infra|deploy|k8s|terraform|docker|build|ci|config|profiles?|targets?|scripts|vite|webpack)(\/|_| |-|$)/.test(lower)) {
      return 'infra';
    }
    if (
      /(^|\/|_|-)(api|client|auth|manifest|store|stores|state|hooks?|sdk|http|fetch|query|queries|services?|graphql|rpc|socket|cache|session|token)(\/|_| |-|$)/.test(lower) &&
      !hasUiFiles
    ) {
      return 'boundary';
    }
    return 'fe';
  }

  if (repoProfile === 'library') {
    if (/(^|\/|_|-)(infra|deploy|docker|ci|build|scripts)(\/|_| |-|$)/.test(lower)) return 'infra';
    if (/(^|\/|_|-)(bin|cli|cmd|commands?|entry|public|index)(\/|_| |-|$)/.test(lower)) return 'fe';
    if (/(^|\/|_|-)(adapters?|io|fs|http|client|plugins?|providers?|storage|transport)(\/|_| |-|$)/.test(lower)) return 'boundary';
    return 'be';
  }

  if (/(^|\/|_|-)(gateway|boundary|routes?|controllers?|handlers?|rpc|graphql|api|proxy|middleware|edge|auth|manifest|client)(\/|_| |-|$)/.test(lower) && !hasUiFiles) {
    return 'boundary';
  }
  if (/(^|\/|_|-)(infra|deploy|k8s|terraform|docker|migrations?|prisma|drizzle|schema|db|database)(\/|_| |-|$)/.test(lower)) {
    return 'infra';
  }
  if (
    hasUiFiles ||
    /(^|\/|_|-)(fe|frontend|web|ui|components|pages|views|hooks|stores|styles|widgets|console|shell|router|features|screens|layouts|dialogs|modals|panels|editor|canvas|builder|dashboard|menu|nav|theme)(\/|_| |-|$)/.test(lower)
  ) {
    return 'fe';
  }
  if (/(^|\/|_|-)(gateway|boundary|routes?|controllers?|handlers?|rpc|graphql|api|proxy|middleware|edge)(\/|_| |-|$)/.test(lower)) {
    return 'boundary';
  }
  return 'be';
}

function clusterKeyForFile(rel) {
  const parts = rel.split('/');
  if (parts.length === 1) return 'root';
  const top = parts[0].toLowerCase();
  if (['apps', 'packages', 'services', 'crates', 'modules'].includes(top) && parts.length >= 2) {
    return parts.length >= 4 && ['src', 'lib', 'app'].includes(parts[2].toLowerCase())
      ? `${parts[0]}/${parts[1]}/${parts[3]}`
      : `${parts[0]}/${parts[1]}`;
  }
  if (['src', 'lib', 'app', 'internal', 'pkg', 'cmd', 'scripts', 'server', 'backend', 'frontend'].includes(top)) {
    return parts.length >= 3 ? `${parts[0]}/${parts[1]}` : parts[0];
  }
  return parts[0];
}

function extractSymbolsFromCode(rel, content) {
  const ext = path.extname(rel).toLowerCase();
  const symbols = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    let m = null;

    if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
      m = line.match(/^\s*export\s+(?:default\s+)?(?:async\s+)?(function|class|const|let|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
      if (m) symbols.push({ name: m[2], kind: m[1], file: rel, line: i + 1 });
    } else if (ext === '.py') {
      m = line.match(/^(?:async\s+)?(def|class)\s+([A-Za-z][A-Za-z0-9_]*)/);
      if (m && !m[2].startsWith('_')) symbols.push({ name: m[2], kind: m[1], file: rel, line: i + 1 });
    } else if (ext === '.go') {
      m = line.match(/^func\s+(?:\([^)]+\)\s*)?([A-Z][A-Za-z0-9_]*)\s*\(/);
      if (m) symbols.push({ name: m[1], kind: 'func', file: rel, line: i + 1 });
      else {
        m = line.match(/^type\s+([A-Z][A-Za-z0-9_]*)\s+(struct|interface)/);
        if (m) symbols.push({ name: m[1], kind: m[2], file: rel, line: i + 1 });
      }
    } else if (ext === '.rs') {
      m = line.match(/^\s*pub(?:\([^)]+\))?\s+(?:async\s+)?(fn|struct|enum|trait|type)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (m) symbols.push({ name: m[2], kind: m[1], file: rel, line: i + 1 });
    } else if (ext === '.java' || ext === '.kt') {
      m = line.match(/^\s*(?:public|open|data|sealed|abstract)?\s*(class|interface|object|record|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (m) symbols.push({ name: m[2], kind: m[1], file: rel, line: i + 1 });
    } else if (ext === '.rb') {
      m = line.match(/^\s*(class|module|def)\s+([A-Za-z_][A-Za-z0-9_:!?]*)/);
      if (m && !m[2].startsWith('_')) symbols.push({ name: m[2], kind: m[1], file: rel, line: i + 1 });
    } else if (ext === '.php') {
      m = line.match(/^\s*(?:final\s+|abstract\s+)?(class|interface|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (m) symbols.push({ name: m[2], kind: m[1], file: rel, line: i + 1 });
      else {
        m = line.match(/^\s*public\s+(?:static\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)/);
        if (m && !m[1].startsWith('__')) symbols.push({ name: m[1], kind: 'function', file: rel, line: i + 1 });
      }
    }

    if (symbols.length >= 16) break;
  }

  return symbols;
}

function extractRawImports(rel, content) {
  const ext = path.extname(rel).toLowerCase();
  const specs = new Set();

  if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
    const re = /(?:import\s+[^'"]*?from\s+|export\s+[^'"]*?from\s+|import\s*\(|require\s*\()\s*['"]([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(content)) !== null) specs.add(m[1]);
  } else if (ext === '.py') {
    const re = /^\s*(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))/gm;
    let m;
    while ((m = re.exec(content)) !== null) specs.add(m[1] || m[2]);
  } else if (ext === '.go') {
    const re = /"([^"\n]+)"/g;
    const importBlock = content.match(/import\s*(?:\([\s\S]*?\)|"[^"\n]+")/g) || [];
    for (const blk of importBlock) {
      let m;
      while ((m = re.exec(blk)) !== null) specs.add(m[1]);
    }
  } else if (ext === '.rs') {
    const re = /^\s*(?:use\s+(?:crate|super)::([A-Za-z0-9_:]+)|mod\s+([A-Za-z0-9_]+))/gm;
    let m;
    while ((m = re.exec(content)) !== null) specs.add(m[1] || m[2]);
  } else if (ext === '.java' || ext === '.kt') {
    const re = /^\s*import\s+([A-Za-z0-9_.]+)/gm;
    let m;
    while ((m = re.exec(content)) !== null) specs.add(m[1]);
  } else if (ext === '.rb' || ext === '.php') {
    const re = /(?:require_relative|require|use)\s+['"]?([A-Za-z0-9_./\\-]+)['"]?/g;
    let m;
    while ((m = re.exec(content)) !== null) specs.add(m[1]);
  }

  return [...specs];
}

function extractRoutesFromCode(rel, content, clusterSlug) {
  const routes = [];
  const lower = rel.toLowerCase();

  // Next.js App Router: app/api/.../route.ts
  const nextMatch = lower.match(/(?:^|\/)app\/(api\/.+)\/route\.(ts|tsx|js|mjs)$/);
  if (nextMatch) {
    const methods = [...content.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS)\b/g)].map(
      (m) => m[1]
    );
    const routePath = '/' + nextMatch[1];
    for (const method of methods.length > 0 ? methods : ['HANDLER']) {
      routes.push({ method, path: routePath, file: rel, line: 1, clusterSlug });
    }
    return routes;
  }

  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    let m;
    // Express / Fastify / Hono / Koa / Go Gin/Echo
    if ((m = line.match(/\b(?:app|router|server|api|r|e|group)\.(get|post|put|patch|delete|GET|POST|PUT|PATCH|DELETE|HandleFunc)\s*\(\s*['"`]([^'"`\n]+)['"`]/))) {
      routes.push({ method: m[1].toUpperCase(), path: m[2], file: rel, line: i + 1, clusterSlug });
    } else if ((m = line.match(/@(?:app|router|bp)\.(get|post|put|patch|delete|route)\s*\(\s*['"]([^'"\n]+)['"]/i))) {
      routes.push({ method: m[1].toUpperCase(), path: m[2], file: rel, line: i + 1, clusterSlug });
    } else if ((m = line.match(/@(Get|Post|Put|Patch|Delete|Request)Mapping\s*\(\s*(?:value\s*=\s*)?["']([^"'\n]+)["']/))) {
      routes.push({ method: m[1].toUpperCase(), path: m[2], file: rel, line: i + 1, clusterSlug });
    } else if ((m = line.match(/\b(?:path|re_path)\s*\(\s*['"]([^'"\n]+)['"]/)) && lower.endsWith('urls.py')) {
      routes.push({ method: 'ROUTE', path: '/' + m[1].replace(/^\/+/, ''), file: rel, line: i + 1, clusterSlug });
    }
    if (routes.length >= 12) break;
  }
  return routes;
}

function extractModuleClustersAndRoutes(repoRoot, allFiles, maxModules = 16, repoProfile = 'fullstack') {
  const codeFiles = allFiles.filter((rel) => {
    const ext = path.extname(rel).toLowerCase();
    return CODE_EXTENSIONS.has(ext) && !isTestOrGeneratedFile(rel);
  });

  if (codeFiles.length === 0) {
    return { moduleClusters: [], routes: [] };
  }

  const rawGroups = new Map();
  for (const rel of codeFiles) {
    const key = clusterKeyForFile(rel);
    if (!rawGroups.has(key)) rawGroups.set(key, []);
    rawGroups.get(key).push(rel);
  }

  // Collapse if > maxModules by merging smallest sub-clusters into their top-level dir.
  if (rawGroups.size > maxModules) {
    const sorted = [...rawGroups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    const kept = new Map(sorted.slice(0, maxModules - 1));
    const overflow = sorted.slice(maxModules - 1);
    for (const [key, files] of overflow) {
      const parent = key.includes('/') ? key.split('/')[0] : 'other';
      const targetKey = kept.has(parent) ? parent : 'misc-modules';
      if (!kept.has(targetKey)) kept.set(targetKey, []);
      kept.get(targetKey).push(...files);
    }
    rawGroups.clear();
    for (const [k, v] of kept.entries()) rawGroups.set(k, v);
  }

  // Build initial cluster records with unique slugs.
  const usedSlugs = new Set();
  const clusters = [];
  const fileToSlug = new Map();
  const dirToSlug = new Map();

  for (const [dir, files] of [...rawGroups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    let baseSlug = sanitizeSlug(dir.replace(/^(src|lib|app|internal|pkg)\//i, '').replace(/\//g, '-')) || 'core';
    if (baseSlug.length < 2) baseSlug = `mod-${baseSlug}`;
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(slug);

    const cluster = {
      slug,
      dir,
      layer: inferLayerFromDir(dir, files, repoProfile),
      fileCount: files.length,
      files: files.slice(0, 12),
      allFiles: files,
      symbols: [],
      imports: [],
    };
    clusters.push(cluster);
    dirToSlug.set(dir.toLowerCase(), slug);
    for (const f of files) fileToSlug.set(f, slug);
  }

  const routes = [];
  const filesPerClusterLimit = Math.max(4, Math.floor(180 / Math.max(1, clusters.length)));

  for (const cluster of clusters) {
    const importTargets = new Set();
    const sampled = cluster.allFiles.slice(0, filesPerClusterLimit);

    for (const rel of sampled) {
      const content = readSafeSnippet(repoRoot, rel, 60000);
      if (!content) continue;

      if (cluster.symbols.length < 10) {
        const syms = extractSymbolsFromCode(rel, content);
        for (const s of syms) {
          if (cluster.symbols.length >= 10) break;
          if (!cluster.symbols.some((x) => x.name === s.name)) cluster.symbols.push(s);
        }
      }

      if (routes.length < 60) {
        const foundRoutes = extractRoutesFromCode(rel, content, cluster.slug);
        for (const rt of foundRoutes) {
          if (routes.length < 60) routes.push(rt);
        }
      }

      const specs = extractRawImports(rel, content);
      for (const spec of specs) {
        if (spec.startsWith('.')) {
          const resolvedRel = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
          for (const candidate of [
            resolvedRel,
            ...['.ts', '.tsx', '.js', '.mjs', '.cjs', '.py', '/index.ts', '/index.js', '/index.mjs'].map((e) => resolvedRel + e),
          ]) {
            const targetSlug = fileToSlug.get(candidate);
            if (targetSlug && targetSlug !== cluster.slug) {
              importTargets.add(targetSlug);
              break;
            }
          }
          // Check prefix match against cluster dirs
          for (const other of clusters) {
            if (other.slug !== cluster.slug && (resolvedRel === other.dir || resolvedRel.startsWith(`${other.dir}/`))) {
              importTargets.add(other.slug);
            }
          }
        } else {
          const normSpec = spec.replace(/\\/g, '/').replace(/\./g, '/').toLowerCase();
          for (const other of clusters) {
            if (other.slug === cluster.slug) continue;
            const otherTail = other.dir.split('/').pop().toLowerCase();
            if (
              otherTail.length >= 3 &&
              (normSpec === other.dir.toLowerCase() ||
                normSpec.endsWith(`/${otherTail}`) ||
                normSpec.includes(`/${otherTail}/`))
            ) {
              importTargets.add(other.slug);
            }
          }
        }
      }
    }

    cluster.imports = [...importTargets].sort();
  }

  return {
    moduleClusters: clusters.map(({ allFiles: _omit, ...rest }) => rest),
    routes,
  };
}

function upsertTable(tableMap, table) {
  if (!table || !table.name) return;
  const key = table.name.toLowerCase();
  const prev = tableMap.get(key);
  if (!prev) {
    tableMap.set(key, {
      name: table.name,
      pk: table.pk || 'id',
      columns: [...new Set((table.columns || []).filter(Boolean))].slice(0, 10),
      fks: [...new Set((table.fks || []).filter(Boolean))],
      sourceFile: table.sourceFile || '',
    });
    return;
  }
  if (table.pk && prev.pk === 'id') prev.pk = table.pk;
  prev.columns = [...new Set([...prev.columns, ...(table.columns || [])])].slice(0, 10);
  prev.fks = [...new Set([...prev.fks, ...(table.fks || [])])];
}

function parsePrismaSchema(rel, content, tableMap) {
  const modelRe = /model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)\n\}/g;
  let m;
  while ((m = modelRe.exec(content)) !== null) {
    const name = m[1];
    const body = m[2];
    let pk = 'id';
    const columns = [];
    const fks = [];
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('//') || line.startsWith('@@')) continue;
      const fm = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_?[\]]*)/);
      if (!fm) continue;
      const [, fieldName, fieldType] = fm;
      if (/@id\b/.test(line)) pk = `${fieldName} (${fieldType})`;
      const relMatch = line.match(/@relation\([^)]*fields:\s*\[([^\]]+)\][^)]*references:\s*\[([^\]]+)\]/);
      if (relMatch) {
        const fromCol = relMatch[1].split(',')[0].trim();
        const toCol = relMatch[2].split(',')[0].trim();
        const targetModel = fieldType.replace(/[?[\]]/g, '');
        fks.push(`${fromCol} -> ${targetModel}.${toCol}`);
      } else if (!/^[A-Z]/.test(fieldType)) {
        columns.push(fieldName);
      }
    }
    upsertTable(tableMap, { name, pk, columns, fks, sourceFile: rel });
  }
}

function parseSqlSchema(rel, content, tableMap) {
  const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["`[\w]+\.)?["`[]?([A-Za-z_][A-Za-z0-9_]*)["`\]]?\s*\(([\s\S]*?)\)\s*;/gi;
  let m;
  while ((m = createRe.exec(content)) !== null) {
    const name = m[1];
    const body = m[2];
    let pk = 'id';
    const columns = [];
    const fks = [];
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim().replace(/,$/, '');
      if (!line || line.startsWith('--')) continue;

      const tblPk = line.match(/^PRIMARY\s+KEY\s*\(([^)]+)\)/i);
      if (tblPk) {
        pk = tblPk[1].replace(/["`[\]]/g, '').trim();
        continue;
      }
      const tblFk = line.match(/FOREIGN\s+KEY\s*\(["`[]?([A-Za-z0-9_]+)["`\]]?\)\s+REFERENCES\s+(?:["`[\w]+\.)?["`[]?([A-Za-z0-9_]+)["`\]]?\s*\(["`[]?([A-Za-z0-9_]+)["`\]]?\)/i);
      if (tblFk) {
        fks.push(`${tblFk[1]} -> ${tblFk[2]}.${tblFk[3]}`);
        continue;
      }
      if (/^(CONSTRAINT|UNIQUE|CHECK|INDEX|KEY)\b/i.test(line)) continue;

      const colMatch = line.match(/^["`[]?([A-Za-z_][A-Za-z0-9_]*)["`\]]?\s+([A-Za-z0-9_()]+)/);
      if (colMatch) {
        const colName = colMatch[1];
        const colType = colMatch[2].toLowerCase();
        if (/PRIMARY\s+KEY/i.test(line)) pk = `${colName} (${colType})`;
        else columns.push(colName);
        const inlineRef = line.match(/REFERENCES\s+(?:["`[\w]+\.)?["`[]?([A-Za-z0-9_]+)["`\]]?\s*\(["`[]?([A-Za-z0-9_]+)["`\]]?\)/i);
        if (inlineRef) {
          fks.push(`${colName} -> ${inlineRef[1]}.${inlineRef[2]}`);
        }
      }
    }
    upsertTable(tableMap, { name, pk, columns, fks, sourceFile: rel });
  }
}

function parseDrizzleSchema(rel, content, tableMap) {
  const re = /(?:pgTable|mysqlTable|sqliteTable)\s*\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*,\s*\{([\s\S]*?)\n\s*\}/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    const name = m[1];
    const body = m[2];
    let pk = 'id';
    const columns = [];
    const fks = [];
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      const cm = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:/);
      if (!cm) continue;
      const col = cm[1];
      if (/\.primaryKey\(/.test(line)) pk = col;
      else columns.push(col);
      const ref = line.match(/\.references\(\s*\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)/);
      if (ref) fks.push(`${col} -> ${ref[1]}.${ref[2]}`);
    }
    upsertTable(tableMap, { name, pk, columns, fks, sourceFile: rel });
  }
}

function parsePythonModels(rel, content, tableMap) {
  const classBlocks = content.split(/(?=^class\s+[A-Za-z_])/m);
  for (const blk of classBlocks) {
    const cm = blk.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)\s*:/);
    if (!cm) continue;
    const clsName = cm[1];
    const parents = cm[2];
    if (!/(Model|Base|DeclarativeBase|SQLModel|db\.Model)/i.test(parents)) continue;
    const tn = blk.match(/__tablename__\s*=\s*['"]([A-Za-z0-9_]+)['"]/);
    const name = tn ? tn[1] : clsName.toLowerCase();
    let pk = 'id';
    const columns = [];
    const fks = [];
    for (const rawLine of blk.split(/\r?\n/).slice(1)) {
      if (/^\S/.test(rawLine) && rawLine.trim()) break;
      const line = rawLine.trim();
      const fm = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*(.+)$/);
      if (!fm || fm[1].startsWith('_')) continue;
      const [, col, rhs] = fm;
      if (/primary_key\s*=\s*True/.test(rhs)) pk = col;
      else if (/(Column|mapped_column|Field|models\.)/.test(rhs)) columns.push(col);
      const sqFk = rhs.match(/ForeignKey\(\s*['"]([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)['"]/);
      if (sqFk) fks.push(`${col} -> ${sqFk[1]}.${sqFk[2]}`);
      else {
        const djFk = rhs.match(/models\.ForeignKey\(\s*['"]?([A-Za-z0-9_]+)['"]?/);
        if (djFk) fks.push(`${col} -> ${djFk[1].toLowerCase()}.id`);
      }
    }
    upsertTable(tableMap, { name, pk, columns, fks, sourceFile: rel });
  }
}

function parseRailsSchema(rel, content, tableMap) {
  const createRe = /create_table\s+"([A-Za-z0-9_]+)"[\s\S]*?do\s*\|t\|([\s\S]*?)end/g;
  let m;
  while ((m = createRe.exec(content)) !== null) {
    const name = m[1];
    const body = m[2];
    const columns = [];
    for (const line of body.split(/\r?\n/)) {
      const cm = line.match(/t\.[a-z_]+\s+"([A-Za-z0-9_]+)"/);
      if (cm) columns.push(cm[1]);
    }
    upsertTable(tableMap, { name, pk: 'id', columns, fks: [], sourceFile: rel });
  }
  const fkRe = /add_foreign_key\s+"([A-Za-z0-9_]+)"\s*,\s*"([A-Za-z0-9_]+)"(?:\s*,\s*column:\s*"([A-Za-z0-9_]+)")?/g;
  while ((m = fkRe.exec(content)) !== null) {
    const [, fromTbl, toTbl, col] = m;
    const fkCol = col || `${toTbl.replace(/s$/, '')}_id`;
    upsertTable(tableMap, { name: fromTbl, pk: 'id', columns: [], fks: [`${fkCol} -> ${toTbl}.id`], sourceFile: rel });
  }
}

function parseJpaEntities(rel, content, tableMap) {
  if (!/@Entity\b/.test(content)) return;
  const tblMatch = content.match(/@Table\s*\([^)]*name\s*=\s*"([^"]+)"/);
  const clsMatch = content.match(/class\s+([A-Za-z_][A-Za-z0-9_]*)/);
  if (!clsMatch) return;
  const name = tblMatch ? tblMatch[1] : clsMatch[1].toLowerCase();
  const columns = [];
  const fks = [];
  let pk = 'id';
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (/@Id\b/.test(lines[i]) && lines[i + 1]) {
      const fm = lines[i + 1].match(/(?:private|val|var)\s+(?:[A-Za-z0-9_<>?]+\s+)?([A-Za-z_][A-Za-z0-9_]*)/);
      if (fm) pk = fm[1];
    }
    const jc = lines[i].match(/@JoinColumn\s*\([^)]*name\s*=\s*"([^"]+)"/);
    if (jc && lines[i + 1]) {
      const fm = lines[i + 1].match(/(?:private|val|var)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (fm) fks.push(`${jc[1]} -> ${fm[1].toLowerCase()}.id`);
    }
  }
  upsertTable(tableMap, { name, pk, columns, fks, sourceFile: rel });
}

function inferSchemaEngine(files, combinedText) {
  const joined = `${files.join(' ')} ${combinedText.slice(0, 4000)}`.toLowerCase();
  if (/provider\s*=\s*"postgresql"|postgres|pgtable|pg_catalog|timestamptz|bigserial|jsonb/.test(joined)) return 'postgresql';
  if (/provider\s*=\s*"mysql"|mysqltable|mariadb|auto_increment/.test(joined)) return 'mysql';
  if (/provider\s*=\s*"sqlite"|sqlitetable|sqlite/.test(joined)) return 'sqlite';
  if (/mongodb|mongoose/.test(joined)) return 'mongodb';
  return 'sql';
}

function hasRealDbDeclaration(rel, content) {
  const lower = rel.toLowerCase();
  if (lower.endsWith('.prisma') || lower.endsWith('schema.rb') || lower.endsWith('.sql')) {
    return true;
  }
  return /\b(CREATE\s+TABLE|pgTable|mysqlTable|sqliteTable|@Entity|models\.Model|DeclarativeBase|declarative_base|mongoose\.Schema|new\s+Schema\s*\(|defineTable\s*\()/i.test(
    content
  );
}

function extractSchemas(repoRoot, schemaFiles) {
  if (schemaFiles.length === 0) return [];

  // Group schema files by top-level bucket (max 3 schema notes; all tables preserved).
  const buckets = new Map();
  for (const rel of schemaFiles) {
    const parts = rel.split('/');
    let bucketKey = 'main-db';
    if (['apps', 'packages', 'services'].includes(parts[0]) && parts.length >= 2) {
      bucketKey = `${parts[1]}-db`;
    } else if (parts.length >= 2 && !['prisma', 'db', 'migrations', 'drizzle', 'sql', 'alembic'].includes(parts[0].toLowerCase())) {
      bucketKey = `${parts[0]}-db`;
    }
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
    buckets.get(bucketKey).push(rel);
  }

  // Cap at 3 schema buckets while keeping ALL source files and tables.
  if (buckets.size > 3) {
    const sorted = [...buckets.entries()].sort((a, b) => b[1].length - a[1].length);
    const kept = sorted.slice(0, 3);
    for (const [, extraFiles] of sorted.slice(3)) {
      kept[0][1].push(...extraFiles);
    }
    buckets.clear();
    for (const [k, v] of kept) buckets.set(k, v);
  }

  const out = [];
  for (const [bucketKey, files] of buckets.entries()) {
    const tableMap = new Map();
    const verifiedFiles = [];
    let sampleText = '';
    for (const rel of files) {
      const content = readSafeSnippet(repoRoot, rel, 120000);
      if (!content) continue;
      const lower = rel.toLowerCase();
      const beforeCount = tableMap.size;
      if (lower.endsWith('.prisma')) parsePrismaSchema(rel, content, tableMap);
      else if (lower.endsWith('.sql')) parseSqlSchema(rel, content, tableMap);
      else if (lower.endsWith('.ts') || lower.endsWith('.js')) parseDrizzleSchema(rel, content, tableMap);
      else if (lower.endsWith('.py')) parsePythonModels(rel, content, tableMap);
      else if (lower.endsWith('schema.rb')) parseRailsSchema(rel, content, tableMap);
      else if (lower.endsWith('.java') || lower.endsWith('.kt')) parseJpaEntities(rel, content, tableMap);

      if (tableMap.size > beforeCount || hasRealDbDeclaration(rel, content)) {
        verifiedFiles.push(rel);
        sampleText += '\n' + content.slice(0, 1500);
      }
    }

    const tables = [...tableMap.values()];
    if (tables.length === 0 && verifiedFiles.length === 0) continue;

    const engine = inferSchemaEngine(verifiedFiles, sampleText);
    const slug = sanitizeSlug(`schema-${bucketKey}`);
    const label = bucketKey === 'main-db' ? 'Main Database' : bucketKey.replace(/-/g, ' ');
    out.push({
      slug,
      title: `Schema: ${label} (${engine})`,
      engine,
      sourceFiles: verifiedFiles.slice(0, 15),
      tableCount: tables.length,
      fkCount: tables.reduce((sum, t) => sum + t.fks.length, 0),
      tables,
    });
  }

  return out;
}

function extractPipelines(repoRoot, pipelineFiles) {
  const pipelines = [];
  for (const rel of pipelineFiles.slice(0, 8)) {
    const content = readSafeSnippet(repoRoot, rel, 60000);
    if (!content) continue;
    const lower = rel.toLowerCase();
    const base = path.basename(rel, path.extname(rel));
    let provider = 'ci';
    let trigger = 'push';
    const stages = [];

    if (lower.startsWith('.github/workflows/')) {
      provider = 'github-actions';
      const triggers = [];
      if (/\bpush:/m.test(content)) triggers.push('push');
      if (/\bpull_request:/m.test(content)) triggers.push('pull_request');
      if (/\bschedule:/m.test(content)) triggers.push('schedule');
      if (/\bworkflow_dispatch:/m.test(content)) triggers.push('manual');
      if (triggers.length > 0) trigger = triggers.join(', ');

      const jobsIdx = content.search(/^jobs:\s*$/m);
      if (jobsIdx !== -1) {
        const jobsSection = content.slice(jobsIdx + 5);
        const lines = jobsSection.split(/\r?\n/);
        let currentJob = null;
        for (const line of lines) {
          if (/^\S/.test(line) && line.trim() && !line.trim().startsWith('#')) break;
          const jm = line.match(/^  ([A-Za-z0-9_-]+):\s*$/);
          if (jm) {
            currentJob = { name: jm[1], condition: trigger, runs: [], target: 'runner' };
            stages.push(currentJob);
            continue;
          }
          if (!currentJob) continue;
          const rOn = line.match(/^\s+runs-on:\s*(.+)$/);
          if (rOn) currentJob.target = rOn[1].trim().replace(/['"]/g, '');
          const needs = line.match(/^\s+needs:\s*(.+)$/);
          if (needs) currentJob.condition = `after ${needs[1].trim()}`;
          const runCmd = line.match(/^\s+(?:-\s+)?run:\s*(.+)$/);
          if (runCmd && currentJob.runs.length < 3) {
            const cmd = runCmd[1].trim();
            if (cmd && cmd !== '|' && cmd !== '>') currentJob.runs.push(cmd.slice(0, 60));
          }
        }
      }
    } else if (lower.endsWith('.gitlab-ci.yml')) {
      provider = 'gitlab-ci';
      const stageRe = /^([A-Za-z0-9_-]+):\s*$/gm;
      let m;
      while ((m = stageRe.exec(content)) !== null) {
        if (['stages', 'variables', 'default', 'include', 'workflow'].includes(m[1])) continue;
        stages.push({ name: m[1], condition: 'pipeline', runs: [], target: 'gitlab-runner' });
        if (stages.length >= 10) break;
      }
    } else if (lower.endsWith('jenkinsfile')) {
      provider = 'jenkins';
      const stRe = /stage\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
      let m;
      while ((m = stRe.exec(content)) !== null) {
        stages.push({ name: m[1], condition: 'pipeline', runs: [], target: 'jenkins' });
      }
    } else if (lower.includes('cloudbuild')) {
      provider = 'cloud-build';
      const stRe = /-\s+name:\s*['"]?([^\s'"]+)['"]?/g;
      let m;
      while ((m = stRe.exec(content)) !== null) {
        stages.push({ name: path.basename(m[1]), condition: 'trigger', runs: [m[1]], target: 'gcp' });
      }
    } else {
      provider = 'circleci';
    }

    pipelines.push({
      slug: sanitizeSlug(`pipeline-${base}`),
      title: `Pipeline: ${base} (${provider})`,
      provider,
      trigger,
      sourceFiles: [rel],
      stages: stages.map((s) => ({
        name: s.name,
        condition: s.condition,
        runs: Array.isArray(s.runs) ? (s.runs.join(' && ') || 'configured steps') : s.runs,
        target: s.target,
      })),
    });
  }

  return pipelines;
}

function extractInfra(repoRoot, infraFiles) {
  if (infraFiles.length === 0) return [];
  const services = new Set();
  const ports = new Set();
  const regions = new Set();
  const envVarNames = new Set();
  const providers = new Set();

  for (const rel of infraFiles.slice(0, 20)) {
    const content = readSafeSnippet(repoRoot, rel, 60000);
    if (!content) continue;
    const lower = rel.toLowerCase();
    const base = path.basename(lower);

    if (base.startsWith('dockerfile')) providers.add('docker');
    if (base.includes('compose')) providers.add('docker-compose');
    if (base.includes('nginx')) providers.add('nginx');
    if (base === 'caddyfile') providers.add('caddy');
    if (base.endsWith('.tf')) providers.add('terraform');
    if (lower.includes('k8s') || lower.includes('kubernetes') || lower.includes('helm')) providers.add('kubernetes');
    if (base === 'fly.toml') providers.add('fly.io');
    if (base === 'vercel.json') providers.add('vercel');
    if (base === 'railway.json') providers.add('railway');

    // Docker Compose services
    if (base.includes('compose')) {
      const svcIdx = content.search(/^services:\s*$/m);
      if (svcIdx !== -1) {
        for (const line of content.slice(svcIdx + 9).split(/\r?\n/)) {
          if (/^\S/.test(line) && line.trim()) break;
          const sm = line.match(/^  ([A-Za-z0-9_-]+):\s*$/);
          if (sm) services.add(sm[1]);
        }
      }
    }

    // Ports (EXPOSE / listen / containerPort / targetPort)
    for (const m of content.matchAll(/(?:EXPOSE|listen|containerPort:|port:)\s+(\d{2,5})/gi)) {
      ports.add(m[1]);
    }

    // Regions (AWS/GCP/Fly style region literals)
    for (const m of content.matchAll(/\b((?:us|eu|ap|sa|ca|me|af)-(?:north|south|east|west|central|northeast|southeast|northwest|southwest)-[1-4]|asia-northeast[1-3]|us-central1|europe-west[1-4])\b/g)) {
      regions.add(m[1]);
    }

    // Env var NAMES only (never values)
    for (const m of content.matchAll(/\$\{?([A-Z][A-Z0-9_]{2,})\}?|\bENV\s+([A-Z][A-Z0-9_]{2,})|-\s+name:\s*([A-Z][A-Z0-9_]{2,})/g)) {
      const name = m[1] || m[2] || m[3];
      if (name && !/^(PATH|HOME|USER|PWD|NODE_ENV)$/.test(name)) envVarNames.add(name);
    }
  }

  return [
    {
      slug: 'infra-runtime-topology',
      title: `Infra: Runtime & Edge (${[...providers].slice(0, 3).join(' / ') || 'config'})`,
      provider: [...providers].sort().join(' / ') || 'infra',
      region: [...regions].sort().join(', '),
      services: [...services].sort().slice(0, 20),
      ports: [...ports].sort().slice(0, 12),
      envVarNames: [...envVarNames].sort().slice(0, 25),
      sourceFiles: infraFiles.slice(0, 15),
    },
  ];
}

export function scanRepo({ repoPath = process.cwd(), hotspotWindow = 40, deep = false, maxModules = 16 } = {}) {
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
    if (isSchemaFile(rel) && schemaFiles.length < 40) {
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
  const repoProfile = detectRepoProfile(repoRoot, files);

  const baseResult = {
    repoRoot,
    headCommit: getHeadShortSha(repoRoot),
    repoProfile,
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

  if (!deep) {
    return baseResult;
  }

  const { moduleClusters, routes } = extractModuleClustersAndRoutes(repoRoot, files, maxModules, repoProfile);
  const extractedSchemas = extractSchemas(repoRoot, schemaFiles);
  const extractedPipelines = extractPipelines(repoRoot, pipelineFiles);
  const extractedInfra = extractInfra(repoRoot, infraFiles);

  return {
    ...baseResult,
    deep: true,
    moduleClusters,
    routes,
    extractedSchemas,
    extractedPipelines,
    extractedInfra,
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
      deep: Boolean(args.deep),
      maxModules: args['max-modules'] ? Number(args['max-modules']) : 16,
    });
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
