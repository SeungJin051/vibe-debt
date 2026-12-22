#!/usr/bin/env node
/**
 * Deterministic, zero-LLM fast Atlas skeleton builder (`vibedebt bootstrap`).
 * Scans any polyglot repository in <2s, generates logical module notes (capped at 12-16),
 * 1-3 schema notes (with all tables & FKs), CI/CD pipeline notes, infra topology notes,
 * and `00-Architecture.md` with `generated_by: bootstrap`, then compiles `atlas.html`.
 *
 * Safe by default (`--only-missing` / `force: false`): never overwrites existing
 * AI-enriched notes or human sections.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAtlasHtml } from './build_html.mjs';
import { isSubPath, resolveRepoContext } from './config.mjs';
import { scanRepo } from './scan_repo.mjs';
import { syncNoteBatch } from './sync_note.mjs';

function titleCase(slug) {
  return String(slug || '')
    .split(/[-_/]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function buildSchemaNote(schema, allModules, language) {
  const isKo = language === 'ko';
  const rows =
    schema.tables.length > 0
      ? schema.tables.map((t) => {
          const cols = t.columns.length > 0 ? t.columns.map((c) => `\`${c}\``).join(', ') : '—';
          const fks = t.fks.length > 0 ? t.fks.map((f) => `\`${f}\``).join(', ') : '—';
          return `| \`${t.name}\` | \`${t.pk || 'id'}\` | ${cols} | ${fks} |`;
        })
      : [`| \`(detected-schema)\` | \`id\` | See \`${schema.sourceFiles[0] || 'schema'}\` | — |`];

  const matchedDbModules = allModules
    .filter((m) => /(db|data|store|repo|model|prisma|drizzle|sql|auth|api|be)/i.test(`${m.slug} ${m.dir}`))
    .slice(0, 4);
  const dbModules = matchedDbModules.length > 0 ? matchedDbModules : allModules.slice(0, 2);

  const lines = [
    isKo ? '## 동작 요약 (How It Works)' : '## How It Works',
    isKo
      ? `- 정적 스키마 분석(\`vibedebt bootstrap\`)으로 \`${schema.sourceFiles.slice(0, 4).join('`, `')}\`에서 테이블 **${schema.tableCount}개**, FK **${schema.fkCount}개**를 자동 추출했습니다.`
      : `- Deterministically extracted **${schema.tableCount} tables** and **${schema.fkCount} foreign keys** from \`${schema.sourceFiles.slice(0, 4).join('`, `')}\` via \`vibedebt bootstrap\`.`,
    '',
    '## Tables',
    '| Table | PK | Key Columns | Relations (FK) |',
    '|---|---|---|---|',
    ...rows,
  ];

  if (dbModules.length > 0) {
    lines.push(
      '',
      '## Connection Contracts',
      '| Target | Contract / Purpose | Failure Mode | Anchor |',
      '|---|---|---|---|',
      ...dbModules.map(
        (m) =>
          `| [[${m.slug}]] | ${isKo ? '스키마 데이터 읽기/쓰기 후보 모듈 (정적 추정)' : 'Candidate module accessing schema tables (static inference)'} | ${isKo ? '마이그레이션 누락 또는 컬럼 드리프트 시 런타임 쿼리 실패' : 'Runtime query failure on schema/migration drift'} | \`${schema.sourceFiles[0] || m.files[0] || ''}\` |`
      )
    );
  }

  return {
    type: 'schema',
    slug: schema.slug,
    title: schema.title,
    layer: ['infra'],
    engine: schema.engine,
    sourceFiles: schema.sourceFiles,
    tags: ['bootstrap', 'schema', schema.engine],
    autoContent: lines.join('\n'),
  };
}

function buildPipelineNote(pipe, infraNotes, allModules, language) {
  const isKo = language === 'ko';
  const stageRows =
    pipe.stages.length > 0
      ? pipe.stages.map(
          (s) => `| \`${s.name}\` | \`${s.condition || pipe.trigger}\` | \`${s.runs || 'steps'}\` | \`${s.target || 'runner'}\` |`
        )
      : [`| \`pipeline\` | \`${pipe.trigger}\` | \`${pipe.sourceFiles[0]}\` | \`${pipe.provider}\` |`];

  const lines = [
    isKo ? '## 동작 요약 (How It Works)' : '## How It Works',
    isKo
      ? `- \`${pipe.sourceFiles[0]}\`에서 자동 추출된 **${pipe.provider}** 파이프라인입니다 (트리거: \`${pipe.trigger}\`).`
      : `- Deterministically extracted **${pipe.provider}** pipeline from \`${pipe.sourceFiles[0]}\` (trigger: \`${pipe.trigger}\`).`,
    '',
    '## Stages',
    '| Stage | Condition | Runs / Tools | Target |',
    '|---|---|---|---|',
    ...stageRows,
  ];

  const pipeTargets = infraNotes.length > 0 ? [infraNotes[0]] : allModules.slice(0, 1);
  if (pipeTargets.length > 0) {
    lines.push(
      '',
      '## Connection Contracts',
      '| Target | Contract / Purpose | Failure Mode | Anchor |',
      '|---|---|---|---|',
      ...pipeTargets.map(
        (target) =>
          `| [[${target.slug}]] | ${isKo ? '빌드/테스트 통과 후 대상 런타임·애플리케이션 배포 연동' : 'Builds, validates, and delivers target runtime/application artifacts'} | ${isKo ? '시크릿/권한 만료 또는 빌드·헬스체크 실패 시 배포 중단' : 'Deploy aborts on expired credentials or failed build/health checks'} | \`${pipe.sourceFiles[0]}\` |`
      )
    );
  }

  return {
    type: 'pipeline',
    slug: pipe.slug,
    title: pipe.title,
    layer: ['infra'],
    provider: pipe.provider,
    trigger: pipe.trigger,
    sourceFiles: pipe.sourceFiles,
    tags: ['bootstrap', 'cicd', pipe.provider],
    autoContent: lines.join('\n'),
  };
}

function buildInfraNote(infra, schemaNotes, language) {
  const isKo = language === 'ko';
  const lines = [
    isKo ? '## 동작 요약 (How It Works)' : '## How It Works',
    isKo
      ? `- 선언적 인프라 설정 파일 ${infra.sourceFiles.length}개에서 런타임 토폴로지를 정적 추출했습니다.`
      : `- Deterministically extracted runtime topology from ${infra.sourceFiles.length} declarative infrastructure config file(s).`,
    '',
    '## Topology & Runtime',
    `- **Providers**: ${infra.provider || 'config'}`,
    `- **Services**: ${infra.services.length > 0 ? infra.services.map((s) => `\`${s}\``).join(', ') : 'See config files'}`,
    `- **Ports**: ${infra.ports.length > 0 ? infra.ports.map((p) => `\`${p}\``).join(', ') : 'Not explicitly declared'}`,
    `- **Regions**: ${infra.region || 'Not declared in repo files'}`,
    `- **Env Var Names (Names Only)**: ${infra.envVarNames.length > 0 ? infra.envVarNames.map((e) => `\`${e}\``).join(', ') : 'None detected'}`,
  ];

  if (schemaNotes.length > 0) {
    lines.push(
      '',
      '## Connection Contracts',
      '| Target | Contract / Purpose | Failure Mode | Anchor |',
      '|---|---|---|---|',
      ...schemaNotes.map(
        (sc) =>
          `| [[${sc.slug}]] | ${isKo ? '런타임 컨테이너/서비스가 연결하는 데이터베이스 스키마' : 'Database schema backed by this runtime topology'} | ${isKo ? '연결 풀 고갈 또는 환경변수 누락 시 기동 실패' : 'Startup failure on missing DB env vars or pool exhaustion'} | \`${infra.sourceFiles[0]}\` |`
      )
    );
  }

  return {
    type: 'infra',
    slug: infra.slug,
    title: infra.title,
    layer: ['infra'],
    provider: infra.provider,
    region: infra.region,
    sourceFiles: infra.sourceFiles,
    tags: ['bootstrap', 'infra'],
    autoContent: lines.join('\n'),
  };
}

function buildModuleNote(cluster, routes, validSlugs, language) {
  const isKo = language === 'ko';
  const modRoutes = routes.filter((r) => r.clusterSlug === cluster.slug).slice(0, 8);
  const importTargets = cluster.imports.filter((slug) => validSlugs.has(slug));

  const lines = [
    isKo ? '## 동작 요약 (How It Works)' : '## How It Works',
    isKo
      ? `- \`${cluster.dir}\` 영역의 논리 모듈 스켈레톤입니다 (소스 파일 **${cluster.fileCount}개**, 추정 레이어: \`${cluster.layer}\`). AI 실행 흐름 분석(\`vibedebt-map\`)을 실행하면 핵심 유스케이스와 실패 모드가 보강됩니다.`
      : `- Logical module skeleton for \`${cluster.dir}\` (**${cluster.fileCount} source files**, inferred layer: \`${cluster.layer}\`). Run \`vibedebt-map\` to enrich with end-to-end execution flows and hidden failure modes.`,
  ];

  if (modRoutes.length > 0) {
    lines.push(
      '',
      '## Detected Entrypoints / Routes',
      ...modRoutes.map((r) => `- \`${r.method} ${r.path}\` (\`${r.file}:${r.line}\`)`)
    );
  }

  if (cluster.symbols.length > 0) {
    lines.push(
      '',
      '## Key Symbols',
      ...cluster.symbols.slice(0, 10).map((s) => `- \`${s.name}\` (${s.kind}) — \`${s.file}:${s.line}\``)
    );
  }

  if (importTargets.length > 0) {
    lines.push(
      '',
      '## Connection Contracts',
      '| Target | Contract / Purpose | Failure Mode | Anchor |',
      '|---|---|---|---|',
      ...importTargets.map(
        (target) =>
          `| [[${target}]] | ${isKo ? `\`${cluster.dir}\`에서 정적 import로 직접 의존` : `Static import dependency from \`${cluster.dir}\``} | ${isKo ? '대상 모듈 시그니처/계약 변경 시 런타임 또는 빌드 오류 전파' : 'Breaking signature/contract change propagates build or runtime failures'} | \`${cluster.files[0] || cluster.dir}\` |`
      )
    );
  }

  return {
    type: 'module',
    slug: cluster.slug,
    title: `Module: ${titleCase(cluster.slug)}`,
    layer: [cluster.layer],
    sourceFiles: cluster.files.slice(0, 10),
    tags: ['bootstrap', 'module', cluster.layer],
    autoContent: lines.join('\n'),
  };
}

function buildArchitectureNote(scan, moduleNotes, schemaNotes, pipelineNotes, infraNotes, repoSlug, language) {
  const isKo = language === 'ko';
  const anchorFiles = [
    ...scan.manifests.slice(0, 3),
    ...scan.entrypoints.slice(0, 5),
    ...scan.schemaFiles.slice(0, 2),
  ].slice(0, 10);

  const profileLabel = scan.repoProfile || 'fullstack';
  const lines = [
    isKo ? '## 시스템 개요 (How It Works)' : '## How It Works',
    isKo
      ? `- **${repoSlug}** 저장소의 초기 Atlas 스켈레톤입니다 (\`vibedebt bootstrap\`, 프로필: \`${profileLabel}\`). 총 **${scan.totalFiles}개** 파일, 감지 스택: ${scan.stacks.length > 0 ? scan.stacks.map((s) => `\`${s}\``).join(', ') : '미감지'}.`
      : `- Initial Atlas skeleton for **${repoSlug}** generated deterministically via \`vibedebt bootstrap\` (profile: \`${profileLabel}\`). Total files: **${scan.totalFiles}**, detected stacks: ${scan.stacks.length > 0 ? scan.stacks.map((s) => `\`${s}\``).join(', ') : 'none'}.`,
    isKo
      ? `- 이 스켈레톤은 정적 코드/스키마/인프라 파싱으로 ~1-2초 만에 생성되었으며, \`vibedebt-map\`으로 핵심 실행 흐름(\`flow\`)을 추가하면 구조를 빠르게 이해할 수 있습니다.`
      : `- Generated in ~1-2s via static code/schema/infra extraction. Enrich core execution flows (\`flow\`) with \`vibedebt-map\` for deep architectural understanding.`,
  ];

  if (moduleNotes.length > 0) {
    lines.push(
      '',
      '## Modules',
      ...moduleNotes.map((m) => `- [[${m.slug}]] — \`${m.sourceFiles[0] || m.slug}\` (${m.layer.join(', ')})`)
    );
  }

  if (schemaNotes.length > 0 || infraNotes.length > 0 || pipelineNotes.length > 0) {
    lines.push('', '## Infrastructure, Data & Delivery');
    for (const sc of schemaNotes) lines.push(`- [[${sc.slug}]] — ${sc.title}`);
    for (const inf of infraNotes) lines.push(`- [[${inf.slug}]] — ${inf.title}`);
    for (const pp of pipelineNotes) lines.push(`- [[${pp.slug}]] — ${pp.title}`);
  }

  if (scan.hotspots && scan.hotspots.length > 0) {
    lines.push(
      '',
      '## Recent Churn Hotspots',
      ...scan.hotspots.slice(0, 6).map((h) => `- \`${h.file}\` (${h.commits} recent commits)`)
    );
  }

  const archLayers =
    profileLabel === 'frontend'
      ? ['fe', 'boundary']
      : profileLabel === 'library'
        ? ['fe', 'be']
        : ['boundary', 'be'];

  return {
    type: 'architecture',
    slug: '00-Architecture',
    title: `${repoSlug} Architecture`,
    layer: archLayers,
    sourceFiles: anchorFiles,
    tags: ['bootstrap', 'architecture', profileLabel],
    autoContent: lines.join('\n'),
  };
}

export function bootstrapAtlas({
  repoPath = process.cwd(),
  atlasDir = '',
  repoSlug = '',
  language = '',
  force = false,
  allowInsideRepo = false,
  skipHtml = false,
  maxModules = 16,
} = {}) {
  const startedAt = Date.now();
  const ctx = resolveRepoContext(repoPath, {
    atlasDir: atlasDir || undefined,
    repoSlug: repoSlug || undefined,
    language: language || undefined,
  });

  if (!allowInsideRepo && isSubPath(ctx.repoRoot, ctx.atlasDir)) {
    throw new Error(
      `Zero-footprint guard: refusing to write Atlas (${ctx.atlasDir}) inside repository (${ctx.repoRoot}).`
    );
  }

  const clampedMaxModules = Math.max(4, Math.min(20, Number(maxModules) || 16));
  const scan = scanRepo({
    repoPath: ctx.repoRoot,
    deep: true,
    maxModules: clampedMaxModules,
  });

  const validModuleSlugs = new Set(scan.moduleClusters.map((c) => c.slug));
  const schemaNotes = scan.extractedSchemas.map((sc) =>
    buildSchemaNote(sc, scan.moduleClusters, ctx.language)
  );
  const infraNotes = scan.extractedInfra.map((inf) =>
    buildInfraNote(inf, schemaNotes, ctx.language)
  );
  const pipelineNotes = scan.extractedPipelines.map((pp) =>
    buildPipelineNote(pp, infraNotes, scan.moduleClusters, ctx.language)
  );
  const moduleNotes = scan.moduleClusters.map((cluster) =>
    buildModuleNote(cluster, scan.routes, validModuleSlugs, ctx.language)
  );
  const archNote = buildArchitectureNote(
    scan,
    moduleNotes,
    schemaNotes,
    pipelineNotes,
    infraNotes,
    ctx.repoSlug,
    ctx.language
  );

  const allNotes = [archNote, ...moduleNotes, ...schemaNotes, ...infraNotes, ...pipelineNotes];

  const batchResult = syncNoteBatch({
    repoPath: ctx.repoRoot,
    atlasDir: ctx.atlasDir,
    repoSlug: ctx.repoSlug,
    language: ctx.language,
    notes: allNotes,
    allowInsideRepo,
    onlyMissing: !force,
    generatedBy: 'bootstrap',
  });

  let htmlResult = null;
  if (!skipHtml) {
    htmlResult = buildAtlasHtml({
      repoPath: ctx.repoRoot,
      atlasDir: ctx.atlasDir,
      repoSlug: ctx.repoSlug,
      language: ctx.language,
    });
  }

  return {
    repoRoot: ctx.repoRoot,
    repoSlug: ctx.repoSlug,
    atlasDir: ctx.atlasDir,
    repoAtlasDir: ctx.repoAtlasDir,
    language: ctx.language,
    force,
    elapsedMs: Date.now() - startedAt,
    scanSummary: {
      repoProfile: scan.repoProfile,
      totalFiles: scan.totalFiles,
      stacks: scan.stacks,
      modules: moduleNotes.length,
      schemas: schemaNotes.length,
      tables: scan.extractedSchemas.reduce((s, x) => s + x.tableCount, 0),
      pipelines: pipelineNotes.length,
      infra: infraNotes.length,
      routes: scan.routes.length,
    },
    counts: batchResult.counts,
    totalNotesProcessed: batchResult.total,
    unresolvedLinks: batchResult.unresolvedLinks,
    htmlPath: htmlResult ? htmlResult.outputPath : '',
    nodeCount: htmlResult ? htmlResult.stats.total : 0,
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
    const res = bootstrapAtlas({
      repoPath: args.repo || args._[0] || process.cwd(),
      atlasDir: args.atlas || args.vault || '',
      repoSlug: args['repo-slug'] || '',
      language: args.lang || args.language || '',
      force: Boolean(args.force),
      allowInsideRepo: Boolean(args['allow-inside-repo']),
      skipHtml: Boolean(args['no-html']),
      maxModules: args['max-modules'] ? Number(args['max-modules']) : 16,
    });
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
