//! Deterministic, zero-LLM fast Atlas skeleton builder (`vibe-debt bootstrap`).
//! Uses native `tree-sitter` + `rayon` AST scanning to generate accurate module notes,
//! DB schemas, CI/CD pipelines, infra topology, and `00-Architecture.md`, then compiles `atlas.html`.

use crate::ast::RouteInfo;
use crate::config::{is_sub_path, resolve_repo_context, ContextOverrides};
use crate::html::build_atlas_html;
use crate::scan::{
    scan_repo, ExtractedInfra, ExtractedPipeline, ExtractedSchema, ModuleCluster, ScanReport,
};
use crate::sync::{
    sync_note_batch, BatchCounts, NoteInput, SyncOptions, UnresolvedLinkItem,
};
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;
use std::time::Instant;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapScanSummary {
    pub repo_profile: String,
    pub total_files: usize,
    pub ast_files_parsed: usize,
    pub stacks: Vec<String>,
    pub modules: usize,
    pub schemas: usize,
    pub tables: usize,
    pub pipelines: usize,
    pub infra: usize,
    pub routes: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapResult {
    pub repo_root: String,
    pub repo_slug: String,
    pub atlas_dir: String,
    pub repo_atlas_dir: String,
    pub language: String,
    pub force: bool,
    pub elapsed_ms: u128,
    pub scan_summary: BootstrapScanSummary,
    pub counts: BatchCounts,
    pub total_notes_processed: usize,
    pub unresolved_links: Vec<UnresolvedLinkItem>,
    pub html_path: String,
    pub node_count: usize,
}

fn title_case(slug: &str) -> String {
    slug.split(['-', '_', '/'])
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn build_schema_note(schema: &ExtractedSchema, all_modules: &[ModuleCluster], language: &str) -> NoteInput {
    let is_ko = language == "ko";
    let rows: Vec<String> = if !schema.tables.is_empty() {
        schema
            .tables
            .iter()
            .map(|t| {
                let cols = if t.columns.is_empty() {
                    "—".to_string()
                } else {
                    t.columns.iter().map(|c| format!("`{c}`")).collect::<Vec<_>>().join(", ")
                };
                let fks = if t.fks.is_empty() {
                    "—".to_string()
                } else {
                    t.fks.iter().map(|f| format!("`{f}`")).collect::<Vec<_>>().join(", ")
                };
                let pk = if t.pk.is_empty() { "id" } else { &t.pk };
                format!("| `{}` | `{pk}` | {cols} | {fks} |", t.name)
            })
            .collect()
    } else {
        let first = schema.source_files.first().map(|s| s.as_str()).unwrap_or("schema");
        vec![format!("| `(detected-schema)` | `id` | See `{first}` | — |")]
    };

    let mut db_mods: Vec<&ModuleCluster> = all_modules
        .iter()
        .filter(|m| {
            let low = format!("{} {}", m.slug, m.dir).to_lowercase();
            ["db", "data", "store", "repo", "model", "prisma", "drizzle", "sql", "auth", "api", "be"]
                .iter()
                .any(|k| low.contains(k))
        })
        .take(4)
        .collect();
    if db_mods.is_empty() {
        db_mods = all_modules.iter().take(2).collect();
    }

    let first_files = schema
        .source_files
        .iter()
        .take(4)
        .cloned()
        .collect::<Vec<_>>()
        .join("`, `");

    let mut lines = vec![
        (if is_ko { "## 동작 요약 (How It Works)" } else { "## How It Works" }).to_string(),
        if is_ko {
            format!("- 정적 스키마 분석(`vibe-debt bootstrap`)으로 `{first_files}`에서 테이블 **{}개**, FK **{}개**를 자동 추출했습니다.", schema.table_count, schema.fk_count)
        } else {
            format!("- Deterministically extracted **{} tables** and **{} foreign keys** from `{first_files}` via `vibe-debt bootstrap`.", schema.table_count, schema.fk_count)
        },
        String::new(),
        "## Tables".to_string(),
        "| Table | PK | Key Columns | Relations (FK) |".to_string(),
        "|---|---|---|---|".to_string(),
    ];
    lines.extend(rows);

    if !db_mods.is_empty() {
        lines.push(String::new());
        lines.push("## Connection Contracts".to_string());
        lines.push("| Target | Contract / Purpose | Failure Mode | Anchor |".to_string());
        lines.push("|---|---|---|---|".to_string());
        for m in db_mods {
            let anchor = schema
                .source_files
                .first()
                .or_else(|| m.files.first())
                .map(|s| s.as_str())
                .unwrap_or("");
            if is_ko {
                lines.push(format!("| [[{}]] | 스키마 데이터 읽기/쓰기 후보 모듈 (정적 추정) | 마이그레이션 누락 또는 컬럼 드리프트 시 런타임 쿼리 실패 | `{anchor}` |", m.slug));
            } else {
                lines.push(format!("| [[{}]] | Candidate module accessing schema tables (static inference) | Runtime query failure on schema/migration drift | `{anchor}` |", m.slug));
            }
        }
    }

    NoteInput {
        note_type: "schema".to_string(),
        slug: schema.slug.clone(),
        title: schema.title.clone(),
        layer: vec!["infra".to_string()],
        provider: String::new(),
        engine: schema.engine.clone(),
        region: String::new(),
        env: String::new(),
        trigger: String::new(),
        source_files: schema.source_files.clone(),
        tags: vec!["bootstrap".to_string(), "schema".to_string(), schema.engine.clone()],
        status: String::new(),
        generated_by: "bootstrap".to_string(),
        auto_content: lines.join("\n"),
    }
}

fn build_pipeline_note(
    pipe: &ExtractedPipeline,
    infra_notes: &[NoteInput],
    all_modules: &[ModuleCluster],
    language: &str,
) -> NoteInput {
    let is_ko = language == "ko";
    let first_file = pipe.source_files.first().map(|s| s.as_str()).unwrap_or("ci");
    let stage_rows: Vec<String> = if !pipe.stages.is_empty() {
        pipe.stages
            .iter()
            .map(|s| {
                let cond = if s.condition.is_empty() { &pipe.trigger } else { &s.condition };
                let runs = if s.runs.is_empty() { "steps" } else { &s.runs };
                let tgt = if s.target.is_empty() { "runner" } else { &s.target };
                format!("| `{}` | `{cond}` | `{runs}` | `{tgt}` |", s.name)
            })
            .collect()
    } else {
        vec![format!("| `pipeline` | `{}` | `{first_file}` | `{}` |", pipe.trigger, pipe.provider)]
    };

    let mut lines = vec![
        (if is_ko { "## 동작 요약 (How It Works)" } else { "## How It Works" }).to_string(),
        if is_ko {
            format!("- `{first_file}`에서 자동 추출된 **{}** 파이프라인입니다 (트리거: `{}`).", pipe.provider, pipe.trigger)
        } else {
            format!("- Deterministically extracted **{}** pipeline from `{first_file}` (trigger: `{}`).", pipe.provider, pipe.trigger)
        },
        String::new(),
        "## Stages".to_string(),
        "| Stage | Condition | Runs / Tools | Target |".to_string(),
        "|---|---|---|---|".to_string(),
    ];
    lines.extend(stage_rows);

    let target_slug = infra_notes
        .first()
        .map(|n| n.slug.as_str())
        .or_else(|| all_modules.first().map(|m| m.slug.as_str()));
    if let Some(slug) = target_slug {
        lines.push(String::new());
        lines.push("## Connection Contracts".to_string());
        lines.push("| Target | Contract / Purpose | Failure Mode | Anchor |".to_string());
        lines.push("|---|---|---|---|".to_string());
        if is_ko {
            lines.push(format!("| [[{slug}]] | 빌드/테스트 통과 후 대상 런타임·애플리케이션 배포 연동 | 시크릿/권한 만료 또는 빌드·헬스체크 실패 시 배포 중단 | `{first_file}` |"));
        } else {
            lines.push(format!("| [[{slug}]] | Builds, validates, and delivers target runtime/application artifacts | Deploy aborts on expired credentials or failed build/health checks | `{first_file}` |"));
        }
    }

    NoteInput {
        note_type: "pipeline".to_string(),
        slug: pipe.slug.clone(),
        title: pipe.title.clone(),
        layer: vec!["infra".to_string()],
        provider: pipe.provider.clone(),
        engine: String::new(),
        region: String::new(),
        env: String::new(),
        trigger: pipe.trigger.clone(),
        source_files: pipe.source_files.clone(),
        tags: vec!["bootstrap".to_string(), "cicd".to_string(), pipe.provider.clone()],
        status: String::new(),
        generated_by: "bootstrap".to_string(),
        auto_content: lines.join("\n"),
    }
}

fn build_infra_note(infra: &ExtractedInfra, schema_notes: &[NoteInput], language: &str) -> NoteInput {
    let is_ko = language == "ko";
    let svcs = if infra.services.is_empty() {
        "See config files".to_string()
    } else {
        infra.services.iter().map(|s| format!("`{s}`")).collect::<Vec<_>>().join(", ")
    };
    let ports = if infra.ports.is_empty() {
        "Not explicitly declared".to_string()
    } else {
        infra.ports.iter().map(|p| format!("`{p}`")).collect::<Vec<_>>().join(", ")
    };
    let region = if infra.region.is_empty() {
        "Not declared in repo files"
    } else {
        &infra.region
    };
    let envs = if infra.env_var_names.is_empty() {
        "None detected".to_string()
    } else {
        infra.env_var_names.iter().map(|e| format!("`{e}`")).collect::<Vec<_>>().join(", ")
    };

    let mut lines = vec![
        (if is_ko { "## 동작 요약 (How It Works)" } else { "## How It Works" }).to_string(),
        if is_ko {
            format!("- 선언적 인프라 설정 파일 {}개에서 런타임 토폴로지를 정적 추출했습니다.", infra.source_files.len())
        } else {
            format!("- Deterministically extracted runtime topology from {} declarative infrastructure config file(s).", infra.source_files.len())
        },
        String::new(),
        "## Topology & Runtime".to_string(),
        format!("- **Providers**: {}", if infra.provider.is_empty() { "config" } else { &infra.provider }),
        format!("- **Services**: {svcs}"),
        format!("- **Ports**: {ports}"),
        format!("- **Regions**: {region}"),
        format!("- **Env Var Names (Names Only)**: {envs}"),
    ];

    if !schema_notes.is_empty() {
        let first_file = infra.source_files.first().map(|s| s.as_str()).unwrap_or("");
        lines.push(String::new());
        lines.push("## Connection Contracts".to_string());
        lines.push("| Target | Contract / Purpose | Failure Mode | Anchor |".to_string());
        lines.push("|---|---|---|---|".to_string());
        for sc in schema_notes {
            if is_ko {
                lines.push(format!("| [[{}]] | 런타임 컨테이너/서비스가 연결하는 데이터베이스 스키마 | 연결 풀 고갈 또는 환경변수 누락 시 기동 실패 | `{first_file}` |", sc.slug));
            } else {
                lines.push(format!("| [[{}]] | Database schema backed by this runtime topology | Startup failure on missing DB env vars or pool exhaustion | `{first_file}` |", sc.slug));
            }
        }
    }

    NoteInput {
        note_type: "infra".to_string(),
        slug: infra.slug.clone(),
        title: infra.title.clone(),
        layer: vec!["infra".to_string()],
        provider: infra.provider.clone(),
        engine: String::new(),
        region: infra.region.clone(),
        env: String::new(),
        trigger: String::new(),
        source_files: infra.source_files.clone(),
        tags: vec!["bootstrap".to_string(), "infra".to_string()],
        status: String::new(),
        generated_by: "bootstrap".to_string(),
        auto_content: lines.join("\n"),
    }
}

fn build_module_note(
    cluster: &ModuleCluster,
    routes: &[RouteInfo],
    valid_slugs: &HashSet<String>,
    language: &str,
) -> NoteInput {
    let is_ko = language == "ko";
    let mod_routes: Vec<&RouteInfo> = routes
        .iter()
        .filter(|r| r.cluster_slug == cluster.slug)
        .take(8)
        .collect();
    let import_targets: Vec<&String> = cluster
        .imports
        .iter()
        .filter(|s| valid_slugs.contains(*s))
        .collect();

    let mut lines = vec![
        (if is_ko { "## 동작 요약 (How It Works)" } else { "## How It Works" }).to_string(),
        if is_ko {
            format!("- `{}` 영역의 논리 모듈 스켈레톤입니다 (소스 파일 **{}개**, 추정 레이어: `{}`). AI 실행 흐름 분석(`vibedebt-map`)을 실행하면 핵심 유스케이스와 실패 모드가 보강됩니다.", cluster.dir, cluster.file_count, cluster.layer)
        } else {
            format!("- Logical module skeleton for `{}` (**{} source files**, inferred layer: `{}`). Run `vibedebt-map` to enrich with end-to-end execution flows and hidden failure modes.", cluster.dir, cluster.file_count, cluster.layer)
        },
    ];

    if !mod_routes.is_empty() {
        lines.push(String::new());
        lines.push("## Detected Entrypoints / Routes".to_string());
        for r in mod_routes {
            lines.push(format!("- `{} {}` (`{}:{}`)", r.method, r.path, r.file, r.line));
        }
    }

    if !cluster.symbols.is_empty() {
        lines.push(String::new());
        lines.push("## Key Symbols".to_string());
        for s in cluster.symbols.iter().take(12) {
            lines.push(format!("- `{}` ({}) — `{}:{}`", s.name, s.kind, s.file, s.line));
        }
    }

    if !import_targets.is_empty() {
        let anchor = cluster.files.first().map(|s| s.as_str()).unwrap_or(&cluster.dir);
        lines.push(String::new());
        lines.push("## Connection Contracts".to_string());
        lines.push("| Target | Contract / Purpose | Failure Mode | Anchor |".to_string());
        lines.push("|---|---|---|---|".to_string());
        for target in import_targets {
            if is_ko {
                lines.push(format!("| [[{target}]] | `{}`에서 AST import로 직접 의존 | 대상 모듈 시그니처/계약 변경 시 빌드 또는 런타임 오류 전파 | `{anchor}` |", cluster.dir));
            } else {
                lines.push(format!("| [[{target}]] | Direct AST import dependency from `{}` | Breaking signature/contract change propagates build or runtime failures | `{anchor}` |", cluster.dir));
            }
        }
    }

    NoteInput {
        note_type: "module".to_string(),
        slug: cluster.slug.clone(),
        title: format!("Module: {}", title_case(&cluster.slug)),
        layer: vec![cluster.layer.clone()],
        provider: String::new(),
        engine: String::new(),
        region: String::new(),
        env: String::new(),
        trigger: String::new(),
        source_files: cluster.files.iter().take(10).cloned().collect(),
        tags: vec!["bootstrap".to_string(), "module".to_string(), cluster.layer.clone()],
        status: String::new(),
        generated_by: "bootstrap".to_string(),
        auto_content: lines.join("\n"),
    }
}

fn build_architecture_note(
    scan: &ScanReport,
    module_notes: &[NoteInput],
    schema_notes: &[NoteInput],
    pipeline_notes: &[NoteInput],
    infra_notes: &[NoteInput],
    repo_slug: &str,
    language: &str,
) -> NoteInput {
    let is_ko = language == "ko";
    let mut anchor_files = Vec::new();
    anchor_files.extend(scan.manifests.iter().take(3).cloned());
    anchor_files.extend(scan.entrypoints.iter().take(5).cloned());
    anchor_files.extend(scan.schema_files.iter().take(2).cloned());
    anchor_files.truncate(10);

    let profile = &scan.repo_profile;
    let stacks_str = if scan.stacks.is_empty() {
        if is_ko { "미감지".to_string() } else { "none".to_string() }
    } else {
        scan.stacks.iter().map(|s| format!("`{s}`")).collect::<Vec<_>>().join(", ")
    };

    let mut lines = vec![
        (if is_ko { "## 시스템 개요 (How It Works)" } else { "## How It Works" }).to_string(),
        if is_ko {
            format!("- **{repo_slug}** 저장소의 초기 Atlas 스켈레톤입니다 (`vibe-debt bootstrap`, 프로필: `{profile}`). 총 **{}개** 파일, 감지 스택: {stacks_str}.", scan.total_files)
        } else {
            format!("- Initial Atlas skeleton for **{repo_slug}** generated deterministically via `vibe-debt bootstrap` (profile: `{profile}`). Total files: **{}**, detected stacks: {stacks_str}.", scan.total_files)
        },
        if is_ko {
            "- 네이티브 `tree-sitter` AST + 병렬 스캔으로 생성되었으며, `vibedebt-map`으로 핵심 실행 흐름(`flow`)을 추가하면 구조를 빠르게 이해할 수 있습니다.".to_string()
        } else {
            "- Generated via native `tree-sitter` AST + parallel scanning. Enrich core execution flows (`flow`) with `vibedebt-map` for deep architectural understanding.".to_string()
        },
    ];

    if !module_notes.is_empty() {
        lines.push(String::new());
        lines.push("## Modules".to_string());
        for m in module_notes {
            let first = m.source_files.first().map(|s| s.as_str()).unwrap_or(&m.slug);
            lines.push(format!("- [[{}]] — `{first}` ({})", m.slug, m.layer.join(", ")));
        }
    }

    if !schema_notes.is_empty() || !infra_notes.is_empty() || !pipeline_notes.is_empty() {
        lines.push(String::new());
        lines.push("## Infrastructure, Data & Delivery".to_string());
        for sc in schema_notes {
            lines.push(format!("- [[{}]] — {}", sc.slug, sc.title));
        }
        for inf in infra_notes {
            lines.push(format!("- [[{}]] — {}", inf.slug, inf.title));
        }
        for pp in pipeline_notes {
            lines.push(format!("- [[{}]] — {}", pp.slug, pp.title));
        }
    }

    if !scan.hotspots.is_empty() {
        lines.push(String::new());
        lines.push("## Recent Churn Hotspots".to_string());
        for h in scan.hotspots.iter().take(6) {
            lines.push(format!("- `{}` ({} recent commits)", h.file, h.commits));
        }
    }

    let arch_layers = match profile.as_str() {
        "frontend" => vec!["fe".to_string(), "boundary".to_string()],
        "library" => vec!["fe".to_string(), "be".to_string()],
        _ => vec!["boundary".to_string(), "be".to_string()],
    };

    NoteInput {
        note_type: "architecture".to_string(),
        slug: "00-Architecture".to_string(),
        title: format!("{repo_slug} Architecture"),
        layer: arch_layers,
        provider: String::new(),
        engine: String::new(),
        region: String::new(),
        env: String::new(),
        trigger: String::new(),
        source_files: anchor_files,
        tags: vec!["bootstrap".to_string(), "architecture".to_string(), profile.clone()],
        status: String::new(),
        generated_by: "bootstrap".to_string(),
        auto_content: lines.join("\n"),
    }
}

pub fn bootstrap_atlas(
    repo_path: &Path,
    overrides: &ContextOverrides,
    force: bool,
    allow_inside_repo: bool,
    skip_html: bool,
    max_modules: usize,
) -> Result<BootstrapResult, String> {
    let started = Instant::now();
    let ctx = resolve_repo_context(repo_path, overrides);

    if !allow_inside_repo && is_sub_path(&ctx.repo_root, &ctx.atlas_dir) {
        return Err(format!(
            "Zero-footprint guard: refusing to write Atlas ({}) inside repository ({}).",
            ctx.atlas_dir.display(),
            ctx.repo_root.display()
        ));
    }

    let clamped = max_modules.clamp(4, 20);
    let scan = scan_repo(&ctx.repo_root, 40, true, clamped);
    let clusters = scan.module_clusters.as_deref().unwrap_or(&[]);
    let routes = scan.routes.as_deref().unwrap_or(&[]);
    let schemas = scan.extracted_schemas.as_deref().unwrap_or(&[]);
    let pipelines = scan.extracted_pipelines.as_deref().unwrap_or(&[]);
    let infras = scan.extracted_infra.as_deref().unwrap_or(&[]);

    let valid_slugs: HashSet<String> = clusters.iter().map(|c| c.slug.clone()).collect();
    let schema_notes: Vec<NoteInput> = schemas
        .iter()
        .map(|s| build_schema_note(s, clusters, &ctx.language))
        .collect();
    let infra_notes: Vec<NoteInput> = infras
        .iter()
        .map(|i| build_infra_note(i, &schema_notes, &ctx.language))
        .collect();
    let pipeline_notes: Vec<NoteInput> = pipelines
        .iter()
        .map(|p| build_pipeline_note(p, &infra_notes, clusters, &ctx.language))
        .collect();
    let module_notes: Vec<NoteInput> = clusters
        .iter()
        .map(|c| build_module_note(c, routes, &valid_slugs, &ctx.language))
        .collect();
    let arch_note = build_architecture_note(
        &scan,
        &module_notes,
        &schema_notes,
        &pipeline_notes,
        &infra_notes,
        &ctx.repo_slug,
        &ctx.language,
    );

    let mut all_notes = vec![arch_note];
    all_notes.extend(module_notes.iter().cloned());
    all_notes.extend(schema_notes.iter().cloned());
    all_notes.extend(infra_notes.iter().cloned());
    all_notes.extend(pipeline_notes.iter().cloned());

    let sync_opts = SyncOptions {
        allow_missing_files: false,
        allow_inside_repo,
        allow_secrets: false,
        only_missing: !force,
        default_generated_by: "bootstrap".to_string(),
    };
    let batch_res = sync_note_batch(&ctx.repo_root, overrides, &all_notes, &sync_opts)?;

    let (html_path, node_count) = if !skip_html {
        let built = build_atlas_html(
            &ctx.repo_root,
            overrides,
            Some(&ctx),
            None,
            false,
            &scan.repo_profile,
        )?;
        (built.output_path.to_string_lossy().to_string(), built.stats.total)
    } else {
        (String::new(), 0)
    };

    Ok(BootstrapResult {
        repo_root: ctx.repo_root.to_string_lossy().to_string(),
        repo_slug: ctx.repo_slug,
        atlas_dir: ctx.atlas_dir.to_string_lossy().to_string(),
        repo_atlas_dir: ctx.repo_atlas_dir.to_string_lossy().to_string(),
        language: ctx.language,
        force,
        elapsed_ms: started.elapsed().as_millis(),
        scan_summary: BootstrapScanSummary {
            repo_profile: scan.repo_profile,
            total_files: scan.total_files,
            ast_files_parsed: scan.ast_files_parsed.unwrap_or(0),
            stacks: scan.stacks,
            modules: module_notes.len(),
            schemas: schema_notes.len(),
            tables: schemas.iter().map(|s| s.table_count).sum(),
            pipelines: pipeline_notes.len(),
            infra: infra_notes.len(),
            routes: routes.len(),
        },
        counts: batch_res.counts,
        total_notes_processed: batch_res.total,
        unresolved_links: batch_res.unresolved_links,
        html_path,
        node_count,
    })
}
