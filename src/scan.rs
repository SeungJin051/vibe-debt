//! Fast parallel polyglot repository scanner (`vibe-debt scan`).
//! Uses `ignore` + `rayon` + native `tree-sitter` AST extraction for exact symbols,
//! import graphs, HTTP routes, DB schemas, CI/CD pipelines, and infra configs.

use crate::ast::{analyze_source_file, CodeSymbol, RouteInfo};
use crate::git::{get_file_hotspots, get_head_short_sha, get_repo_root, list_repo_files_fast, sanitize_slug, FileHotspot};
use ignore::WalkBuilder;
use rayon::prelude::*;
use regex::Regex;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirCount {
    pub dir: String,
    pub file_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModuleCluster {
    pub slug: String,
    pub dir: String,
    pub layer: String,
    pub file_count: usize,
    pub files: Vec<String>,
    pub symbols: Vec<CodeSymbol>,
    pub imports: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedTable {
    pub name: String,
    pub pk: String,
    pub columns: Vec<String>,
    pub fks: Vec<String>,
    pub source_file: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedSchema {
    pub slug: String,
    pub title: String,
    pub engine: String,
    pub source_files: Vec<String>,
    pub table_count: usize,
    pub fk_count: usize,
    pub tables: Vec<ExtractedTable>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedStage {
    pub name: String,
    pub condition: String,
    pub runs: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedPipeline {
    pub slug: String,
    pub title: String,
    pub provider: String,
    pub trigger: String,
    pub source_files: Vec<String>,
    pub stages: Vec<ExtractedStage>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedInfra {
    pub slug: String,
    pub title: String,
    pub provider: String,
    pub region: String,
    pub services: Vec<String>,
    pub ports: Vec<String>,
    pub env_var_names: Vec<String>,
    pub source_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub repo_root: String,
    pub head_commit: String,
    pub repo_profile: String,
    pub total_files: usize,
    pub stacks: Vec<String>,
    pub manifests: Vec<String>,
    pub top_directories: Vec<DirCount>,
    pub entrypoints: Vec<String>,
    pub infra_files: Vec<String>,
    pub schema_files: Vec<String>,
    pub pipeline_files: Vec<String>,
    pub hotspots: Vec<FileHotspot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deep: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ast_files_parsed: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub module_clusters: Option<Vec<ModuleCluster>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub routes: Option<Vec<RouteInfo>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extracted_schemas: Option<Vec<ExtractedSchema>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extracted_pipelines: Option<Vec<ExtractedPipeline>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extracted_infra: Option<Vec<ExtractedInfra>>,
}

const IGNORE_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".svelte-kit",
    "target",
    "vendor",
    "__pycache__",
    ".venv",
    "venv",
    "coverage",
    ".turbo",
];

fn stack_for_manifest(base_lower: &str) -> Option<&'static str> {
    match base_lower {
        "package.json" => Some("node/js"),
        "tsconfig.json" => Some("typescript"),
        "go.mod" => Some("go"),
        "cargo.toml" => Some("rust"),
        "pyproject.toml" | "requirements.txt" => Some("python"),
        "pom.xml" => Some("java/maven"),
        "build.gradle" => Some("java/gradle"),
        "build.gradle.kts" => Some("kotlin/gradle"),
        "gemfile" => Some("ruby"),
        "composer.json" => Some("php"),
        _ => None,
    }
}

fn is_code_file(rel: &str) -> bool {
    matches!(
        Path::new(rel)
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .as_deref(),
        Some(
            "ts" | "tsx"
                | "mts"
                | "cts"
                | "js"
                | "jsx"
                | "mjs"
                | "cjs"
                | "vue"
                | "svelte"
                | "py"
                | "go"
                | "rs"
                | "java"
                | "kt"
                | "rb"
                | "php"
        )
    )
}

fn walk_repo_files(root: &Path, max_files: usize) -> Vec<String> {
    let mut out = Vec::new();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_global(false)
        .git_exclude(true)
        .filter_entry(|e| {
            if e.file_type().map(|ft| ft.is_dir()).unwrap_or(false) {
                if let Some(name) = e.file_name().to_str() {
                    return !IGNORE_DIRS.contains(&name);
                }
            }
            true
        })
        .build();

    for entry in walker.flatten() {
        if out.len() >= max_files {
            break;
        }
        if entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
            if let Ok(rel) = entry.path().strip_prefix(root) {
                let s = rel.to_string_lossy().replace('\\', "/");
                if !s.is_empty() {
                    out.push(s);
                }
            }
        }
    }
    out.sort();
    out
}

fn is_entrypoint(rel: &str) -> bool {
    static BASE_RE: OnceLock<Regex> = OnceLock::new();
    static PATH_RE: OnceLock<Regex> = OnceLock::new();
    let lower = rel.to_lowercase();
    let base = Path::new(&lower)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let base_re = BASE_RE.get_or_init(|| {
        Regex::new(r"^(?:index|main|server|app|cli)\.(?:ts|tsx|js|mjs|cjs|py|go|rs|rb|java|kt|php)$")
            .unwrap()
    });
    if base_re.is_match(base) && lower.split('/').count() <= 4 {
        return true;
    }
    let path_re = PATH_RE.get_or_init(|| {
        Regex::new(r"(?:^|/)(?:bin/[^/]+\.(?:ts|js|mjs|cjs|sh|py)|cmd/[^/]+/main\.go|src/routes/|app/api/.*route\.(?:ts|js))$").unwrap()
    });
    path_re.is_match(&lower)
}

fn is_infra_file(rel: &str) -> bool {
    static INFRA_RE: OnceLock<Regex> = OnceLock::new();
    static DIR_RE: OnceLock<Regex> = OnceLock::new();
    let lower = rel.to_lowercase();
    let base = Path::new(&lower)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let infra_re = INFRA_RE.get_or_init(|| {
        Regex::new(r"^(?:nginx.*\.conf|caddyfile|dockerfile(?:\..+)?|docker-compose.*\.ya?ml|compose.*\.ya?ml|fly\.toml|vercel\.json|railway\.json|serverless\.ya?ml|chart\.yaml)$").unwrap()
    });
    if infra_re.is_match(base) || base.ends_with(".tf") {
        return true;
    }
    let dir_re = DIR_RE.get_or_init(|| {
        Regex::new(r"(?:^|/)(?:k8s|kubernetes|helm|deploy|infra|terraform)/.*\.(?:ya?ml|tf|conf)$")
            .unwrap()
    });
    dir_re.is_match(&lower)
}

fn is_schema_file(rel: &str) -> bool {
    static DIR_RE: OnceLock<Regex> = OnceLock::new();
    static DB_RE: OnceLock<Regex> = OnceLock::new();
    let lower = rel.to_lowercase();
    let base = Path::new(&lower)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    if matches!(base, "schema.prisma" | "schema.rb" | "models.py") || base.ends_with(".prisma") {
        return true;
    }
    let dir_re = DIR_RE.get_or_init(|| {
        Regex::new(r"(?:^|/)(?:migrations?|drizzle|alembic|schemas?|sql|entities|models)/.*\.(?:sql|ts|js|py|java|kt)$").unwrap()
    });
    let db_re = DB_RE.get_or_init(|| Regex::new(r"(?:^|/)db/.*\.(?:sql|ts|js|py|rb)$").unwrap());
    dir_re.is_match(&lower) || db_re.is_match(&lower)
}

fn is_pipeline_file(rel: &str) -> bool {
    static GHA_RE: OnceLock<Regex> = OnceLock::new();
    let lower = rel.to_lowercase();
    let base = Path::new(&lower)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let gha = GHA_RE.get_or_init(|| Regex::new(r"^\.github/workflows/.+\.ya?ml$").unwrap());
    gha.is_match(&lower)
        || matches!(
            base,
            ".gitlab-ci.yml" | "jenkinsfile" | "cloudbuild.yaml" | "cloudbuild.yml"
        )
        || lower == ".circleci/config.yml"
}

fn is_test_or_generated(rel: &str) -> bool {
    static TEST_DIR: OnceLock<Regex> = OnceLock::new();
    static TEST_EXT: OnceLock<Regex> = OnceLock::new();
    let lower = rel.to_lowercase();
    if lower.ends_with(".d.ts") || lower.ends_with(".min.js") || lower.ends_with("_test.go") {
        return true;
    }
    let base = Path::new(&lower)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    if base.starts_with("test_") && base.ends_with(".py") {
        return true;
    }
    let dir_re = TEST_DIR.get_or_init(|| {
        Regex::new(r"(?:^|/)(?:tests?|__tests__|__mocks__|specs?|fixtures?|examples?|e2e|mocks)/")
            .unwrap()
    });
    let ext_re = TEST_EXT.get_or_init(|| Regex::new(r"\.(?:test|spec|stories)\.[a-z]+$").unwrap());
    dir_re.is_match(&lower) || ext_re.is_match(&lower)
}

fn read_safe_snippet(repo_root: &Path, rel: &str, max_bytes: usize) -> String {
    let full = repo_root.join(rel);
    let Ok(mut file) = fs::File::open(&full) else {
        return String::new();
    };
    let mut buf = vec![0u8; max_bytes];
    let Ok(n) = file.read(&mut buf) else {
        return String::new();
    };
    buf.truncate(n);
    String::from_utf8_lossy(&buf).to_string()
}

pub fn detect_repo_profile(repo_root: &Path, prelisted_files: Option<&[String]>) -> String {
    if !repo_root.exists() {
        return "fullstack".to_string();
    }
    let owned;
    let files: &[String] = match prelisted_files {
        Some(f) => f,
        None => {
            owned = list_repo_files_fast(repo_root).unwrap_or_else(|| walk_repo_files(repo_root, 20_000));
            &owned
        }
    };
    if files.is_empty() {
        return "library".to_string();
    }

    static SUB_PKG: OnceLock<Regex> = OnceLock::new();
    let sub_pkg_re = SUB_PKG
        .get_or_init(|| Regex::new(r"(?i)^(?:apps|packages|services)/[^/]+/package\.json$").unwrap());
    let mut pkg_paths = vec!["package.json".to_string()];
    for f in files.iter().filter(|f| sub_pkg_re.is_match(f)).take(4) {
        pkg_paths.push(f.clone());
    }
    let mut pkg_text = String::new();
    for rel in pkg_paths {
        let s = read_safe_snippet(repo_root, &rel, 16_000);
        if !s.is_empty() {
            pkg_text.push('\n');
            pkg_text.push_str(&s);
        }
    }

    static UI_EXT: OnceLock<Regex> = OnceLock::new();
    static FE_PKG: OnceLock<Regex> = OnceLock::new();
    static BE_LANG: OnceLock<Regex> = OnceLock::new();
    static BE_PKG: OnceLock<Regex> = OnceLock::new();
    static SRV_DIR: OnceLock<Regex> = OnceLock::new();

    let ui_ext = UI_EXT.get_or_init(|| Regex::new(r"(?i)\.(?:tsx|jsx|vue|svelte|astro)$").unwrap());
    let fe_pkg = FE_PKG.get_or_init(|| {
        Regex::new(r#"(?i)"(?:react|react-dom|react-native|expo|vue|nuxt|svelte|next|@angular/core|solid-js|preact|astro)""#).unwrap()
    });
    let be_lang = BE_LANG.get_or_init(|| Regex::new(r"(?i)\.(?:go|rs|py|java|kt|rb|php|cs)$").unwrap());
    let be_pkg = BE_PKG.get_or_init(|| {
        Regex::new(r#"(?i)"(?:express|fastify|koa|@nestjs/core|hono|elysia|@trpc/server|prisma|@prisma/client|drizzle-orm|typeorm|sequelize|mongoose|pg|mysql2|better-sqlite3|firebase-admin)""#).unwrap()
    });
    let srv_dir = SRV_DIR.get_or_init(|| {
        Regex::new(r"(?i)(?:^|/)(?:app/api|pages/api|apps/(?:api|server|backend)|services/[^/]+|server|backend|cmd)/.*\.(?:ts|js|mjs|cjs|py|go|rs|java|kt|rb)$").unwrap()
    });

    let ui_count = files.iter().filter(|f| ui_ext.is_match(f)).count();
    let has_index_html = files.iter().any(|f| {
        let low = f.to_lowercase();
        low == "index.html" || low.ends_with("/index.html")
    });
    let has_vite_web = pkg_text.to_lowercase().contains("\"vite\"") && (has_index_html || ui_count > 0);
    let has_frontend = fe_pkg.is_match(&pkg_text) || has_vite_web || ui_count >= 2;

    let backend_lang_count = files
        .iter()
        .filter(|f| be_lang.is_match(f) && !is_test_or_generated(f))
        .count();
    let has_real_db = files.iter().any(|f| {
        let low = f.to_lowercase();
        low.ends_with(".prisma") || low.ends_with("schema.rb") || low.ends_with(".sql")
    });
    let has_backend = backend_lang_count >= 2
        || be_pkg.is_match(&pkg_text)
        || files.iter().any(|f| srv_dir.is_match(f))
        || has_real_db;

    match (has_frontend, has_backend) {
        (true, true) => "fullstack".to_string(),
        (true, false) => "frontend".to_string(),
        (false, true) => "backend".to_string(),
        (false, false) => "library".to_string(),
    }
}

fn infer_layer_from_dir(dir: &str, files: &[String], repo_profile: &str) -> String {
    let sample = files.iter().take(8).cloned().collect::<Vec<_>>().join(" ");
    let lower = format!("{dir} {sample}").to_lowercase();
    let has_ui = files.iter().any(|f| {
        let low = f.to_lowercase();
        low.ends_with(".tsx")
            || low.ends_with(".jsx")
            || low.ends_with(".vue")
            || low.ends_with(".svelte")
            || low.ends_with(".css")
            || low.ends_with(".scss")
    });

    static FE_INFRA: OnceLock<Regex> = OnceLock::new();
    static FE_BOUND: OnceLock<Regex> = OnceLock::new();
    static LIB_INFRA: OnceLock<Regex> = OnceLock::new();
    static LIB_FE: OnceLock<Regex> = OnceLock::new();
    static LIB_BOUND: OnceLock<Regex> = OnceLock::new();
    static FS_BOUND: OnceLock<Regex> = OnceLock::new();
    static FS_INFRA: OnceLock<Regex> = OnceLock::new();
    static FS_FE: OnceLock<Regex> = OnceLock::new();

    if repo_profile == "frontend" {
        let inf = FE_INFRA.get_or_init(|| Regex::new(r"(?:^|/|_|-)(?:infra|deploy|k8s|terraform|docker|build|ci|config|profiles?|targets?|scripts|vite|webpack)(?:/|_| |-|$)").unwrap());
        if inf.is_match(&lower) {
            return "infra".to_string();
        }
        let bnd = FE_BOUND.get_or_init(|| Regex::new(r"(?:^|/|_|-)(?:api|client|auth|manifest|store|stores|state|hooks?|sdk|http|fetch|query|queries|services?|graphql|rpc|socket|cache|session|token)(?:/|_| |-|$)").unwrap());
        if bnd.is_match(&lower) && !has_ui {
            return "boundary".to_string();
        }
        return "fe".to_string();
    }

    if repo_profile == "library" {
        let inf = LIB_INFRA.get_or_init(|| Regex::new(r"(?:^|/|_|-)(?:infra|deploy|docker|ci|build|scripts)(?:/|_| |-|$)").unwrap());
        if inf.is_match(&lower) {
            return "infra".to_string();
        }
        let fe = LIB_FE.get_or_init(|| Regex::new(r"(?:^|/|_|-)(?:bin|cli|cmd|commands?|entry|public|index)(?:/|_| |-|$)").unwrap());
        if fe.is_match(&lower) {
            return "fe".to_string();
        }
        let bnd = LIB_BOUND.get_or_init(|| Regex::new(r"(?:^|/|_|-)(?:adapters?|io|fs|http|client|plugins?|providers?|storage|transport)(?:/|_| |-|$)").unwrap());
        if bnd.is_match(&lower) {
            return "boundary".to_string();
        }
        return "be".to_string();
    }

    let bnd = FS_BOUND.get_or_init(|| Regex::new(r"(?:^|/|_|-)(?:gateway|boundary|routes?|controllers?|handlers?|rpc|graphql|api|proxy|middleware|edge|auth|manifest|client)(?:/|_| |-|$)").unwrap());
    if bnd.is_match(&lower) && !has_ui {
        return "boundary".to_string();
    }
    let inf = FS_INFRA.get_or_init(|| Regex::new(r"(?:^|/|_|-)(?:infra|deploy|k8s|terraform|docker|migrations?|prisma|drizzle|schema|db|database)(?:/|_| |-|$)").unwrap());
    if inf.is_match(&lower) {
        return "infra".to_string();
    }
    let fe = FS_FE.get_or_init(|| Regex::new(r"(?:^|/|_|-)(?:fe|frontend|web|ui|components|pages|views|hooks|stores|styles|widgets|console|shell|router|features|screens|layouts|dialogs|modals|panels|editor|canvas|builder|dashboard|menu|nav|theme)(?:/|_| |-|$)").unwrap());
    if has_ui || (repo_profile != "backend" && fe.is_match(&lower)) {
        return "fe".to_string();
    }
    if bnd.is_match(&lower) {
        return "boundary".to_string();
    }
    "be".to_string()
}

fn cluster_key_for_file(rel: &str) -> String {
    let parts: Vec<&str> = rel.split('/').collect();
    if parts.len() == 1 {
        return "root".to_string();
    }

    // Java / Kotlin Maven & Gradle layout:
    // - Multi-module (`modules/<submod>/src/main/(java|kotlin)/...`): keep the subproject itself as module boundary
    // - Single-module (`src/main/(java|kotlin)/com/acme/<domain>/...`): cluster by domain package
    if let Some(src_idx) = parts.iter().position(|p| p.eq_ignore_ascii_case("src")) {
        if src_idx + 2 < parts.len()
            && parts[src_idx + 1].eq_ignore_ascii_case("main")
            && (parts[src_idx + 2].eq_ignore_ascii_case("java")
                || parts[src_idx + 2].eq_ignore_ascii_case("kotlin"))
        {
            if src_idx > 0 {
                return parts[..src_idx].join("/");
            }
            let pkg_parts = &parts[src_idx + 3..parts.len() - 1];
            // Skip standard reverse-DNS prefix like com/acme or org/example/app
            let domain_idx = if pkg_parts.len() >= 4
                && matches!(pkg_parts[0].to_lowercase().as_str(), "com" | "org" | "io" | "net" | "dev" | "kr" | "co")
            {
                3
            } else if pkg_parts.len() >= 3
                && matches!(pkg_parts[0].to_lowercase().as_str(), "com" | "org" | "io" | "net" | "dev" | "kr" | "co")
            {
                2
            } else {
                0
            };
            if let Some(domain) = pkg_parts.get(domain_idx) {
                return (*domain).to_string();
            }
            if let Some(last_pkg) = pkg_parts.last() {
                return (*last_pkg).to_string();
            }
        }
    }

    let top = parts[0].to_lowercase();
    if matches!(top.as_str(), "apps" | "packages" | "services" | "crates" | "modules") && parts.len() >= 2 {
        if parts.len() >= 5 && matches!(parts[2].to_lowercase().as_str(), "src" | "lib" | "app") {
            if parts[3].eq_ignore_ascii_case("main") {
                return format!("{}/{}", parts[0], parts[1]);
            }
            if parts.len() >= 6 && matches!(parts[3].to_lowercase().as_str(), "features" | "modules" | "domains") {
                return format!("{}/{}/{}/{}", parts[0], parts[1], parts[3], parts[4]);
            }
            return format!("{}/{}/{}", parts[0], parts[1], parts[3]);
        }
        return format!("{}/{}", parts[0], parts[1]);
    }
    if matches!(
        top.as_str(),
        "src" | "lib" | "app" | "internal" | "pkg" | "cmd" | "scripts" | "server" | "backend" | "frontend"
    ) {
        // Feature-sliced FE & NestJS layout: src/features/<feat>/..., src/modules/<mod>/...
        if parts.len() >= 4 && matches!(parts[1].to_lowercase().as_str(), "features" | "modules" | "domains") {
            return format!("{}/{}/{}", parts[0], parts[1], parts[2]);
        }
        if parts.len() >= 3 {
            return format!("{}/{}", parts[0], parts[1]);
        }
        return parts[0].to_string();
    }
    parts[0].to_string()
}

#[derive(Default)]
struct RepoImportIndex {
    /// (alias_prefix, repo_relative_target_dir) sorted longest-prefix first.
    /// Example: ("@/", "src/"), ("@features/", "src/features/"), ("~/", "src/")
    aliases: Vec<(String, String)>,
    /// baseUrl directories from tsconfig/jsconfig (e.g., "src", "")
    base_urls: Vec<String>,
    /// Go modules from go.mod: (module_path, module_root_dir)
    go_modules: Vec<(String, String)>,
    /// Rust crate normalized names (snake_case) -> crate src root dir
    rust_crates: HashMap<String, String>,
    /// Java/Kotlin exact FQN (e.g. com.acme.billing.BillingService) -> cluster slug
    java_fqn_to_slug: HashMap<String, String>,
    /// Java/Kotlin package (e.g. com.acme.billing) -> cluster slug
    java_pkg_to_slug: HashMap<String, String>,
}

fn strip_jsonc_comments(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = String::with_capacity(raw.len());
    let mut i = 0;
    let mut in_str = false;
    let mut escaped = false;
    while i < bytes.len() {
        let ch = bytes[i] as char;
        if in_str {
            out.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_str = false;
            }
            i += 1;
            continue;
        }
        if ch == '"' {
            in_str = true;
            out.push(ch);
            i += 1;
            continue;
        }
        if ch == '/' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if ch == '/' && i + 1 < bytes.len() && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            continue;
        }
        out.push(ch);
        i += 1;
    }
    static TRAILING_COMMA: OnceLock<Regex> = OnceLock::new();
    let tc = TRAILING_COMMA.get_or_init(|| Regex::new(r",(\s*[}\]])").unwrap());
    tc.replace_all(&out, "$1").to_string()
}

fn clean_rel_prefix(dir: &Path, target: &str) -> String {
    let t = target.trim().trim_start_matches("./").trim_start_matches('/');
    let joined = if dir.as_os_str().is_empty() {
        Path::new(t).to_path_buf()
    } else {
        dir.join(t)
    };
    let norm = crate::config::normalize_path(&joined)
        .to_string_lossy()
        .replace('\\', "/");
    norm.trim_start_matches("./").trim_end_matches('/').to_string()
}

fn build_repo_import_index(repo_root: &Path, files: &[String]) -> RepoImportIndex {
    let mut idx = RepoImportIndex::default();

    // 1. Parse tsconfig*.json / jsconfig.json (baseUrl + paths)
    for rel in files {
        let base = Path::new(rel)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !matches!(
            base.as_str(),
            "tsconfig.json" | "jsconfig.json" | "tsconfig.base.json" | "tsconfig.app.json"
        ) {
            continue;
        }
        let cfg_dir = Path::new(rel).parent().unwrap_or_else(|| Path::new(""));
        let raw = read_safe_snippet(repo_root, rel, 64_000);
        if raw.is_empty() {
            continue;
        }
        let cleaned = strip_jsonc_comments(&raw);
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&cleaned) else {
            continue;
        };
        let Some(co) = val.get("compilerOptions").and_then(|v| v.as_object()) else {
            continue;
        };
        let base_url_raw = co.get("baseUrl").and_then(|v| v.as_str()).unwrap_or("");
        let base_dir_str = if base_url_raw.is_empty() || base_url_raw == "." {
            clean_rel_prefix(cfg_dir, "")
        } else {
            clean_rel_prefix(cfg_dir, base_url_raw)
        };
        if !base_url_raw.is_empty() && !idx.base_urls.contains(&base_dir_str) {
            idx.base_urls.push(base_dir_str.clone());
        }
        if let Some(paths) = co.get("paths").and_then(|v| v.as_object()) {
            for (pat, targets) in paths {
                let Some(first_tgt) = targets
                    .as_array()
                    .and_then(|a| a.first())
                    .and_then(|v| v.as_str())
                else {
                    continue;
                };
                let alias_key = pat.trim_end_matches('*').to_string();
                let tgt_clean = first_tgt.trim_end_matches('*');
                let base_path = if base_dir_str.is_empty() {
                    Path::new("")
                } else {
                    Path::new(&base_dir_str)
                };
                let resolved_tgt = clean_rel_prefix(base_path, tgt_clean);
                if !alias_key.is_empty() && !resolved_tgt.is_empty() {
                    let tgt_with_slash = if alias_key.ends_with('/') {
                        format!("{resolved_tgt}/")
                    } else {
                        resolved_tgt
                    };
                    idx.aliases.push((alias_key, tgt_with_slash));
                }
            }
        }
    }

    // 2. Parse vite.config.* resolve.alias entries
    static VITE_OBJ_ALIAS: OnceLock<Regex> = OnceLock::new();
    static VITE_ARR_ALIAS: OnceLock<Regex> = OnceLock::new();
    let vite_obj = VITE_OBJ_ALIAS.get_or_init(|| {
        Regex::new(r#"['"]([@~][A-Za-z0-9_/-]*)['"]\s*:\s*(?:path\.resolve\s*\([^,]+,\s*['"]([^'"]+)['"]\)|fileURLToPath\s*\(\s*new\s+URL\s*\(\s*['"]([^'"]+)['"]|['"]([^'"]+)['"])"#).unwrap()
    });
    let vite_arr = VITE_ARR_ALIAS.get_or_init(|| {
        Regex::new(r#"find\s*:\s*['"]([@~][A-Za-z0-9_/-]*)['"]\s*,\s*replacement\s*:\s*(?:path\.resolve\s*\([^,]+,\s*['"]([^'"]+)['"]\)|['"]([^'"]+)['"])"#).unwrap()
    });
    for rel in files {
        let base = Path::new(rel)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !base.starts_with("vite.config.") && !base.starts_with("vitest.config.") {
            continue;
        }
        let cfg_dir = Path::new(rel).parent().unwrap_or_else(|| Path::new(""));
        let content = read_safe_snippet(repo_root, rel, 32_000);
        for caps in vite_obj.captures_iter(&content) {
            let alias = caps[1].to_string();
            let raw_tgt = caps
                .get(2)
                .or_else(|| caps.get(3))
                .or_else(|| caps.get(4))
                .map(|m| m.as_str())
                .unwrap_or("");
            let resolved = clean_rel_prefix(cfg_dir, raw_tgt);
            if !resolved.is_empty() {
                let key = if alias.ends_with('/') { alias } else { format!("{alias}/") };
                idx.aliases.push((key, format!("{resolved}/")));
            }
        }
        for caps in vite_arr.captures_iter(&content) {
            let alias = caps[1].to_string();
            let raw_tgt = caps.get(2).or_else(|| caps.get(3)).map(|m| m.as_str()).unwrap_or("");
            let resolved = clean_rel_prefix(cfg_dir, raw_tgt);
            if !resolved.is_empty() {
                let key = if alias.ends_with('/') { alias } else { format!("{alias}/") };
                idx.aliases.push((key, format!("{resolved}/")));
            }
        }
    }

    // Longest alias prefix wins (e.g. "@features/" before "@/")
    idx.aliases.sort_by_key(|(k, _)| std::cmp::Reverse(k.len()));
    idx.aliases.dedup();

    // 3. Parse go.mod module declarations
    static GO_MOD_RE: OnceLock<Regex> = OnceLock::new();
    let go_mod_re = GO_MOD_RE.get_or_init(|| Regex::new(r"(?m)^module\s+([^\s]+)").unwrap());
    for rel in files {
        if Path::new(rel).file_name().and_then(|s| s.to_str()) != Some("go.mod") {
            continue;
        }
        let mod_dir = Path::new(rel)
            .parent()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let content = read_safe_snippet(repo_root, rel, 16_000);
        if let Some(caps) = go_mod_re.captures(&content) {
            idx.go_modules.push((caps[1].trim().to_string(), mod_dir));
        }
    }
    idx.go_modules.sort_by_key(|(m, _)| std::cmp::Reverse(m.len()));

    // 4. Parse Cargo.toml crate names (for Rust workspace cross-crate imports)
    static CARGO_NAME_RE: OnceLock<Regex> = OnceLock::new();
    let cargo_re = CARGO_NAME_RE.get_or_init(|| Regex::new(r#"(?m)^name\s*=\s*"([A-Za-z0-9_-]+)""#).unwrap());
    for rel in files {
        if Path::new(rel).file_name().and_then(|s| s.to_str()) != Some("Cargo.toml") {
            continue;
        }
        let crate_dir = Path::new(rel)
            .parent()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let content = read_safe_snippet(repo_root, rel, 16_000);
        if let Some(caps) = cargo_re.captures(&content) {
            let norm_name = caps[1].replace('-', "_");
            let src_dir = if crate_dir.is_empty() {
                "src".to_string()
            } else {
                format!("{crate_dir}/src")
            };
            idx.rust_crates.insert(norm_name, src_dir);
        }
    }

    idx
}

fn lookup_path_in_repo(
    base_trimmed: &str,
    file_to_slug: &HashMap<String, String>,
    dir_to_slug: &HashMap<String, String>,
) -> Option<String> {
    let clean = base_trimmed.trim_start_matches("./").trim_end_matches('/');
    if clean.is_empty() {
        return None;
    }

    // Handle TypeScript ESM `.js` / `.jsx` / `.mjs` imports pointing to `.ts` / `.tsx` files
    let stem_no_js = clean
        .strip_suffix(".js")
        .or_else(|| clean.strip_suffix(".jsx"))
        .or_else(|| clean.strip_suffix(".mjs"))
        .unwrap_or(clean);

    let candidates = [
        clean.to_string(),
        format!("{stem_no_js}.ts"),
        format!("{stem_no_js}.tsx"),
        format!("{stem_no_js}.js"),
        format!("{stem_no_js}.jsx"),
        format!("{stem_no_js}.mjs"),
        format!("{stem_no_js}.cjs"),
        format!("{stem_no_js}.py"),
        format!("{stem_no_js}.rs"),
        format!("{clean}/index.ts"),
        format!("{clean}/index.tsx"),
        format!("{clean}/index.js"),
        format!("{clean}/index.jsx"),
        format!("{clean}/__init__.py"),
        format!("{clean}/mod.rs"),
    ];
    for c in &candidates {
        if let Some(slug) = file_to_slug.get(c) {
            return Some(slug.clone());
        }
    }

    // Longest matching directory prefix wins
    let mut best: Option<(usize, &String)> = None;
    for (dir, slug) in dir_to_slug {
        if clean == dir || clean.starts_with(&format!("{dir}/")) {
            let len = dir.len();
            if best.map(|(bl, _)| len > bl).unwrap_or(true) {
                best = Some((len, slug));
            }
        }
    }
    best.map(|(_, s)| s.clone())
}

fn resolve_import_to_cluster(
    from_file: &str,
    spec: &str,
    index: &RepoImportIndex,
    file_to_slug: &HashMap<String, String>,
    dir_to_slug: &HashMap<String, String>,
    known_slugs: &HashSet<String>,
) -> Option<String> {
    let from_dir = Path::new(from_file).parent().unwrap_or_else(|| Path::new(""));
    let clean_spec = spec.trim();
    if clean_spec.is_empty() {
        return None;
    }
    let ext = Path::new(from_file)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    // 1. Configured TS/JS/Vite/NestJS path aliases (e.g. @/, @features/, ~/)
    for (prefix, target) in &index.aliases {
        if let Some(rest) = clean_spec.strip_prefix(prefix.as_str()) {
            let expanded = format!("{target}{rest}");
            if let Some(slug) = lookup_path_in_repo(&expanded, file_to_slug, dir_to_slug) {
                return Some(slug);
            }
        }
    }

    // 2. Python relative imports: `.auth`, `..db.models`, `...shared`
    if ext == "py" && clean_spec.starts_with('.') {
        let dots = clean_spec.chars().take_while(|&c| c == '.').count();
        let rest = &clean_spec[dots..];
        let mut base = from_dir.to_path_buf();
        for _ in 1..dots {
            base.pop();
        }
        let target = if rest.is_empty() {
            base
        } else {
            base.join(rest.replace('.', "/"))
        };
        let norm = crate::config::normalize_path(&target)
            .to_string_lossy()
            .replace('\\', "/");
        if let Some(slug) = lookup_path_in_repo(&norm, file_to_slug, dir_to_slug) {
            return Some(slug);
        }
    }

    // 3. Relative JS/TS/CJS imports: ./foo, ../bar/baz
    if clean_spec.starts_with("./") || clean_spec.starts_with("../") || clean_spec == "." || clean_spec == ".." {
        let joined = crate::config::normalize_path(&from_dir.join(clean_spec));
        let base = joined.to_string_lossy().replace('\\', "/");
        if let Some(slug) = lookup_path_in_repo(&base, file_to_slug, dir_to_slug) {
            return Some(slug);
        }
    }

    // 4. Java / Kotlin package & FQN imports (e.g. com.acme.billing.BillingService or com.acme.billing.*)
    if matches!(ext.as_str(), "java" | "kt") {
        if let Some(slug) = index.java_fqn_to_slug.get(clean_spec) {
            return Some(slug.clone());
        }
        let pkg_candidate = clean_spec
            .strip_suffix(".*")
            .or_else(|| clean_spec.rsplit_once('.').map(|(p, _)| p))
            .unwrap_or(clean_spec);
        let mut probe = pkg_candidate;
        loop {
            if let Some(slug) = index.java_pkg_to_slug.get(probe) {
                return Some(slug.clone());
            }
            match probe.rsplit_once('.') {
                Some((parent, _)) if parent.contains('.') => probe = parent,
                _ => break,
            }
        }
    }

    // 5. Go module-prefixed internal imports (using go.mod)
    if ext == "go" {
        for (mod_path, mod_dir) in &index.go_modules {
            if let Some(sub) = clean_spec.strip_prefix(&format!("{mod_path}/")) {
                let rel_target = if mod_dir.is_empty() {
                    sub.to_string()
                } else {
                    format!("{mod_dir}/{sub}")
                };
                if let Some(slug) = lookup_path_in_repo(&rel_target, file_to_slug, dir_to_slug) {
                    return Some(slug);
                }
            }
        }
    }

    // 6. Rust crate:: / super:: / self:: / workspace crate imports
    if ext == "rs" {
        if let Some(rest) = clean_spec.strip_prefix("crate::") {
            // Find enclosing crate's src/ root
            let crate_src = from_file
                .find("/src/")
                .map(|i| &from_file[..i + 4])
                .unwrap_or("src");
            let sub = rest.replace("::", "/");
            if let Some(slug) = lookup_path_in_repo(&format!("{crate_src}/{sub}"), file_to_slug, dir_to_slug) {
                return Some(slug);
            }
            if let Some(first_mod) = rest.split("::").next() {
                if let Some(slug) = lookup_path_in_repo(&format!("{crate_src}/{first_mod}"), file_to_slug, dir_to_slug) {
                    return Some(slug);
                }
            }
        } else if let Some(rest) = clean_spec.strip_prefix("super::") {
            let parent = from_dir.parent().unwrap_or(from_dir);
            let sub = rest.replace("::", "/");
            let joined = crate::config::normalize_path(&parent.join(sub))
                .to_string_lossy()
                .replace('\\', "/");
            if let Some(slug) = lookup_path_in_repo(&joined, file_to_slug, dir_to_slug) {
                return Some(slug);
            }
        } else if let Some(first_crate) = clean_spec.split("::").next() {
            if let Some(src_dir) = index.rust_crates.get(first_crate) {
                if let Some(slug) = lookup_path_in_repo(src_dir, file_to_slug, dir_to_slug) {
                    return Some(slug);
                }
            }
        }
    }

    // 7. TS baseUrl & Python absolute dotted imports
    if matches!(ext.as_str(), "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs") {
        // Default common @/ and ~/ fallback when tsconfig/vite wasn't found
        if let Some(rest) = clean_spec.strip_prefix("@/").or_else(|| clean_spec.strip_prefix("~/")) {
            if let Some(slug) = lookup_path_in_repo(&format!("src/{rest}"), file_to_slug, dir_to_slug) {
                return Some(slug);
            }
        }
        for bu in &index.base_urls {
            let cand = if bu.is_empty() {
                clean_spec.to_string()
            } else {
                format!("{bu}/{clean_spec}")
            };
            if let Some(slug) = lookup_path_in_repo(&cand, file_to_slug, dir_to_slug) {
                return Some(slug);
            }
        }
    } else if ext == "py" {
        let dotted_as_path = clean_spec.replace('.', "/");
        for prefix in ["", "src/"] {
            if let Some(slug) = lookup_path_in_repo(&format!("{prefix}{dotted_as_path}"), file_to_slug, dir_to_slug) {
                return Some(slug);
            }
        }
    }

    // 8. Conservative fallback for repo-internal path specs
    let normalized = clean_spec
        .trim_start_matches("@/")
        .trim_start_matches("~/")
        .trim_start_matches("crate::")
        .trim_start_matches("super::")
        .replace("::", "/")
        .replace('.', "/");
    if let Some(slug) = lookup_path_in_repo(&normalized, file_to_slug, dir_to_slug) {
        return Some(slug);
    }

    for (dir, slug) in dir_to_slug {
        let dir_tail = dir.split('/').next_back().unwrap_or(dir);
        if normalized == *dir
            || normalized.starts_with(&format!("{dir}/"))
            || normalized.ends_with(&format!("/{dir}"))
            || (dir_tail.len() >= 4
                && normalized
                    .split('/')
                    .any(|seg| seg.eq_ignore_ascii_case(dir_tail)))
        {
            return Some(slug.clone());
        }
    }

    for seg in normalized.split('/') {
        let candidate = sanitize_slug(seg);
        if candidate.len() >= 4 && known_slugs.contains(&candidate) {
            return Some(candidate);
        }
    }

    None
}

fn camel_to_kebab(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 4);
    for (i, ch) in s.chars().enumerate() {
        if ch.is_ascii_uppercase() {
            if i > 0 {
                out.push('-');
            }
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push(ch);
        }
    }
    out
}

fn file_priority_score(rel: &str) -> u8 {
    let low = rel.to_lowercase();
    let base = Path::new(&low)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    if base.contains("controller")
        || base.contains("router")
        || base.contains("route")
        || base.contains("handler")
        || base.contains("endpoint")
        || base.contains("gateway")
        || base.starts_with("index.")
        || base.starts_with("main.")
        || base.starts_with("app.")
        || base.starts_with("server.")
        || base.contains("application.")
    {
        return 0;
    }
    if base.contains("service")
        || base.contains("usecase")
        || base.contains("manager")
        || base.contains("worker")
        || base.contains("scheduler")
        || base.contains("client")
        || base.contains("adapter")
        || base.contains("facade")
    {
        return 1;
    }
    if base.contains("repository")
        || base.contains("mapper")
        || base.contains("dao")
        || base.contains("store")
        || base.contains("config")
    {
        return 2;
    }
    3
}

/// Zero-I/O extraction of Java/Kotlin package + FQN from every source file path under
/// `src/main/(java|kotlin)/...`, ensuring 100% cross-module FQN coverage even in huge repos.
fn populate_java_fqn_from_paths(
    file_to_slug: &HashMap<String, String>,
    fqn_map: &mut HashMap<String, String>,
    pkg_owners: &mut HashMap<String, HashSet<String>>,
) {
    for (rel, slug) in file_to_slug {
        let low = rel.to_lowercase();
        if !low.ends_with(".java") && !low.ends_with(".kt") {
            continue;
        }
        let parts: Vec<&str> = rel.split('/').collect();
        let Some(src_idx) = parts.iter().position(|p| p.eq_ignore_ascii_case("src")) else {
            continue;
        };
        if src_idx + 3 >= parts.len()
            || !parts[src_idx + 1].eq_ignore_ascii_case("main")
            || (!parts[src_idx + 2].eq_ignore_ascii_case("java")
                && !parts[src_idx + 2].eq_ignore_ascii_case("kotlin"))
        {
            continue;
        }
        let pkg_parts = &parts[src_idx + 3..parts.len() - 1];
        if pkg_parts.is_empty() {
            continue;
        }
        let pkg = pkg_parts.join(".");
        pkg_owners.entry(pkg.clone()).or_default().insert(slug.clone());
        if let Some(stem) = Path::new(rel).file_stem().and_then(|s| s.to_str()) {
            fqn_map.insert(format!("{pkg}.{stem}"), slug.clone());
        }
    }
}

fn match_subproject_to_slug(
    candidate_path: &str,
    dir_to_slug: &HashMap<String, String>,
    used_slugs: &HashSet<String>,
) -> Option<String> {
    let clean = candidate_path.trim().trim_matches(':').trim_matches('/');
    if clean.is_empty() {
        return None;
    }
    let slash_path = clean.replace(':', "/");
    let kebab_path = slash_path
        .split('/')
        .map(camel_to_kebab)
        .collect::<Vec<_>>()
        .join("/");

    for probe in [slash_path.as_str(), kebab_path.as_str()] {
        if let Some(slug) = dir_to_slug.get(probe) {
            return Some(slug.clone());
        }
        for (dir, slug) in dir_to_slug {
            if dir.eq_ignore_ascii_case(probe)
                || dir.ends_with(&format!("/{probe}"))
                || dir.to_lowercase().ends_with(&format!("/{}", probe.to_lowercase()))
            {
                return Some(slug.clone());
            }
        }
        let tail = probe.split('/').next_back().unwrap_or(probe);
        let tail_slug = sanitize_slug(tail);
        if !tail_slug.is_empty() && used_slugs.contains(&tail_slug) {
            return Some(tail_slug);
        }
    }
    None
}

/// Parse Gradle (`build.gradle`, `build.gradle.kts`) and Maven (`pom.xml`) multi-module
/// build files to extract exact subproject-to-subproject dependency edges.
fn extract_jvm_build_dependencies(
    repo_root: &Path,
    files: &[String],
    dir_to_slug: &HashMap<String, String>,
    used_slugs: &HashSet<String>,
) -> Vec<(String, String)> {
    let mut edges = Vec::new();

    static GRADLE_PROJECT_RE: OnceLock<Regex> = OnceLock::new();
    static GRADLE_ACCESSOR_RE: OnceLock<Regex> = OnceLock::new();
    static POM_PARENT_RE: OnceLock<Regex> = OnceLock::new();
    static POM_DEPS_RE: OnceLock<Regex> = OnceLock::new();
    static POM_ARTIFACT_RE: OnceLock<Regex> = OnceLock::new();

    let gradle_proj_re = GRADLE_PROJECT_RE.get_or_init(|| {
        Regex::new(r#"project\s*\(\s*(?:path\s*[:=]\s*)?['"]([^'"]+)['"]"#).unwrap()
    });
    let gradle_acc_re = GRADLE_ACCESSOR_RE.get_or_init(|| {
        Regex::new(r"\bprojects\.([A-Za-z0-9_.]+)").unwrap()
    });
    let pom_parent_re = POM_PARENT_RE.get_or_init(|| Regex::new(r"(?s)<parent>.*?</parent>").unwrap());
    let pom_deps_re = POM_DEPS_RE.get_or_init(|| Regex::new(r"(?s)<dependencies>.*?</dependencies>").unwrap());
    let pom_art_re = POM_ARTIFACT_RE.get_or_init(|| Regex::new(r"<artifactId>\s*([^<\s]+)\s*</artifactId>").unwrap());

    // 1. Gradle subproject dependencies
    for rel in files {
        let base = Path::new(rel)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if base != "build.gradle" && base != "build.gradle.kts" {
            continue;
        }
        let sub_dir = Path::new(rel)
            .parent()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if sub_dir.is_empty() {
            continue;
        }
        let Some(from_slug) = match_subproject_to_slug(&sub_dir, dir_to_slug, used_slugs) else {
            continue;
        };
        let content = read_safe_snippet(repo_root, rel, 64_000);
        for caps in gradle_proj_re.captures_iter(&content) {
            if let Some(target) = match_subproject_to_slug(&caps[1], dir_to_slug, used_slugs) {
                if target != from_slug {
                    edges.push((from_slug.clone(), target));
                }
            }
        }
        for caps in gradle_acc_re.captures_iter(&content) {
            let path_like = caps[1].replace('.', "/");
            if let Some(target) = match_subproject_to_slug(&path_like, dir_to_slug, used_slugs) {
                if target != from_slug {
                    edges.push((from_slug.clone(), target));
                }
            }
        }
    }

    // 2. Maven multi-module pom.xml dependencies
    let mut artifact_to_slug: HashMap<String, String> = HashMap::new();
    let mut pom_entries: Vec<(String, String)> = Vec::new();
    for rel in files {
        let base = Path::new(rel)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if base != "pom.xml" {
            continue;
        }
        let sub_dir = Path::new(rel)
            .parent()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if sub_dir.is_empty() {
            continue;
        }
        let Some(slug) = match_subproject_to_slug(&sub_dir, dir_to_slug, used_slugs) else {
            continue;
        };
        let content = read_safe_snippet(repo_root, rel, 64_000);
        let without_parent = pom_parent_re.replace_all(&content, "");
        let header_only = pom_deps_re.replace_all(&without_parent, "");
        if let Some(caps) = pom_art_re.captures(&header_only) {
            artifact_to_slug.insert(caps[1].to_string(), slug.clone());
        }
        pom_entries.push((slug, content));
    }

    for (from_slug, content) in pom_entries {
        for dep_block in pom_deps_re.find_iter(&content) {
            for caps in pom_art_re.captures_iter(dep_block.as_str()) {
                let art = &caps[1];
                let target = artifact_to_slug
                    .get(art)
                    .cloned()
                    .or_else(|| match_subproject_to_slug(art, dir_to_slug, used_slugs));
                if let Some(t) = target {
                    if t != from_slug {
                        edges.push((from_slug.clone(), t));
                    }
                }
            }
        }
    }

    edges
}

fn extract_clusters_and_routes(
    repo_root: &Path,
    files: &[String],
    max_modules: usize,
    repo_profile: &str,
) -> (Vec<ModuleCluster>, Vec<RouteInfo>, usize) {
    let code_files: Vec<String> = files
        .iter()
        .filter(|f| is_code_file(f) && !is_test_or_generated(f))
        .cloned()
        .collect();

    let mut groups: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for rel in &code_files {
        let key = cluster_key_for_file(rel);
        groups.entry(key).or_default().push(rel.clone());
    }

    // Sort clusters by file count descending; only fold into `misc` when an explicit cap > 0 is requested
    let mut ranked: Vec<(String, Vec<String>)> = groups.into_iter().collect();
    ranked.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then_with(|| a.0.cmp(&b.0)));

    if max_modules > 0 && ranked.len() > max_modules {
        let keep = max_modules.max(2);
        let mut overflow = Vec::new();
        for (_, extra) in ranked.drain(keep - 1..) {
            overflow.extend(extra);
        }
        ranked.push(("misc".to_string(), overflow));
    }

    // Build slug map (strip redundant monorepo container prefixes for clean node names)
    let mut used_slugs = HashSet::new();
    let mut clusters_meta: Vec<(String, String, Vec<String>)> = Vec::new();
    let mut file_to_slug: HashMap<String, String> = HashMap::new();
    let mut dir_to_slug: HashMap<String, String> = HashMap::new();

    for (dir, mut cfiles) in ranked {
        cfiles.sort_by(|a, b| file_priority_score(a).cmp(&file_priority_score(b)).then_with(|| a.cmp(b)));
        let raw_slug = if dir == "root" {
            "core-root".to_string()
        } else {
            let trimmed = dir
                .strip_prefix("src/features/")
                .or_else(|| dir.strip_prefix("src/modules/"))
                .or_else(|| dir.strip_prefix("src/domains/"))
                .or_else(|| dir.strip_prefix("modules/"))
                .or_else(|| dir.strip_prefix("services/"))
                .or_else(|| dir.strip_prefix("apps/"))
                .or_else(|| dir.strip_prefix("packages/"))
                .or_else(|| dir.strip_prefix("crates/"))
                .or_else(|| dir.strip_prefix("src/"))
                .or_else(|| dir.strip_prefix("lib/"))
                .unwrap_or(&dir);
            sanitize_slug(trimmed)
        };
        let mut slug = raw_slug.clone();
        let mut suffix = 2;
        while !used_slugs.insert(slug.clone()) {
            slug = format!("{raw_slug}-{suffix}");
            suffix += 1;
        }
        dir_to_slug.insert(dir.clone(), slug.clone());
        for f in &cfiles {
            file_to_slug.insert(f.clone(), slug.clone());
        }
        clusters_meta.push((slug, dir, cfiles));
    }

    // Build polyglot import index (tsconfig/vite aliases, go.mod, Cargo.toml)
    let mut import_index = build_repo_import_index(repo_root, files);

    // Zero-I/O 100% Java/Kotlin path-based FQN & package index across all files in the repo
    let mut java_pkg_owners: HashMap<String, HashSet<String>> = HashMap::new();
    populate_java_fqn_from_paths(&file_to_slug, &mut import_index.java_fqn_to_slug, &mut java_pkg_owners);

    // Parallel tree-sitter AST analysis across up to 500 prioritized files per cluster (total cap 10,000)
    let files_to_parse: Vec<(String, String)> = clusters_meta
        .iter()
        .flat_map(|(slug, _, cfiles)| {
            cfiles
                .iter()
                .take(500)
                .map(move |f| (slug.clone(), f.clone()))
        })
        .take(10_000)
        .collect();

    let parsed_results: Vec<(String, String, crate::ast::FileAstFacts)> = files_to_parse
        .par_iter()
        .map(|(slug, rel)| {
            let content = read_safe_snippet(repo_root, rel, 96_000);
            let facts = if content.is_empty() {
                crate::ast::FileAstFacts::default()
            } else {
                analyze_source_file(rel, &content)
            };
            (slug.clone(), rel.clone(), facts)
        })
        .collect();

    let ast_files_parsed = parsed_results.iter().filter(|(_, _, f)| f.used_tree_sitter).count();

    // Merge AST-extracted Java/Kotlin packages & declared symbols into FQN/package index
    for (slug, rel, facts) in &parsed_results {
        if !facts.package_name.is_empty() {
            java_pkg_owners
                .entry(facts.package_name.clone())
                .or_default()
                .insert(slug.clone());
            if let Some(stem) = Path::new(rel).file_stem().and_then(|s| s.to_str()) {
                import_index
                    .java_fqn_to_slug
                    .insert(format!("{}.{stem}", facts.package_name), slug.clone());
            }
            for sym in &facts.symbols {
                if matches!(sym.kind.as_str(), "class" | "interface" | "enum" | "record" | "object") {
                    import_index
                        .java_fqn_to_slug
                        .insert(format!("{}.{}", facts.package_name, sym.name), slug.clone());
                }
            }
        }
    }
    // Only bind unambiguous packages (owned by a single cluster) to avoid false parent-package edges
    for (pkg, owners) in java_pkg_owners {
        if owners.len() == 1 {
            if let Some(only_slug) = owners.into_iter().next() {
                import_index.java_pkg_to_slug.insert(pkg, only_slug);
            }
        }
    }

    let mut symbols_by_slug: HashMap<String, Vec<CodeSymbol>> = HashMap::new();
    let mut import_weights_by_slug: HashMap<String, HashMap<String, usize>> = HashMap::new();
    let mut routes: Vec<RouteInfo> = Vec::new();

    // Seed exact Gradle/Maven subproject dependency graph edges with high confidence weight
    for (from_slug, target_slug) in
        extract_jvm_build_dependencies(repo_root, files, &dir_to_slug, &used_slugs)
    {
        *import_weights_by_slug
            .entry(from_slug)
            .or_default()
            .entry(target_slug)
            .or_insert(0) += 10;
    }

    for (slug, rel, facts) in parsed_results {
        let sym_entry = symbols_by_slug.entry(slug.clone()).or_default();
        for s in facts.symbols {
            if sym_entry.len() < 16 {
                sym_entry.push(s);
            }
        }
        let imp_entry = import_weights_by_slug.entry(slug.clone()).or_default();
        for spec in facts.imports {
            if let Some(target) = resolve_import_to_cluster(
                &rel,
                &spec,
                &import_index,
                &file_to_slug,
                &dir_to_slug,
                &used_slugs,
            ) {
                if target != slug {
                    *imp_entry.entry(target).or_insert(0) += 1;
                }
            }
        }
        for mut r in facts.routes {
            r.cluster_slug = slug.clone();
            if routes.len() < 200 {
                routes.push(r);
            }
        }
    }

    let clusters = clusters_meta
        .into_iter()
        .map(|(slug, dir, cfiles)| {
            let layer = infer_layer_from_dir(&dir, &cfiles, repo_profile);
            let symbols = symbols_by_slug.remove(&slug).unwrap_or_default();
            let mut weighted: Vec<(String, usize)> = import_weights_by_slug
                .remove(&slug)
                .map(|m| m.into_iter().collect())
                .unwrap_or_default();
            weighted.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
            let imports: Vec<String> = weighted.into_iter().take(24).map(|(s, _)| s).collect();
            ModuleCluster {
                slug,
                dir,
                layer,
                file_count: cfiles.len(),
                files: cfiles,
                symbols,
                imports,
            }
        })
        .collect();

    routes.sort_by(|a, b| a.file.cmp(&b.file).then_with(|| a.line.cmp(&b.line)));
    (clusters, routes, ast_files_parsed)
}

fn upsert_table(map: &mut BTreeMap<String, ExtractedTable>, tbl: ExtractedTable) {
    let key = tbl.name.to_lowercase();
    if let Some(existing) = map.get_mut(&key) {
        if existing.pk == "id" && !tbl.pk.is_empty() {
            existing.pk = tbl.pk;
        }
        for c in tbl.columns {
            if !existing.columns.contains(&c) {
                existing.columns.push(c);
            }
        }
        for f in tbl.fks {
            if !existing.fks.contains(&f) {
                existing.fks.push(f);
            }
        }
    } else {
        map.insert(key, tbl);
    }
}

fn parse_prisma_schema(rel: &str, content: &str, map: &mut BTreeMap<String, ExtractedTable>) {
    static MODEL_RE: OnceLock<Regex> = OnceLock::new();
    static FIELD_RE: OnceLock<Regex> = OnceLock::new();
    static REL_RE: OnceLock<Regex> = OnceLock::new();
    let model_re = MODEL_RE.get_or_init(|| Regex::new(r"(?s)model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([^}]*)\}").unwrap());
    let field_re = FIELD_RE.get_or_init(|| Regex::new(r"^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_?\[\]]*)").unwrap());
    let rel_re = REL_RE.get_or_init(|| Regex::new(r"@relation\([^)]*fields:\s*\[([^\]]+)\][^)]*references:\s*\[([^\]]+)\]").unwrap());

    for caps in model_re.captures_iter(content) {
        let name = caps[1].to_string();
        let body = &caps[2];
        let mut pk = "id".to_string();
        let mut columns = Vec::new();
        let mut fks = Vec::new();
        for raw_line in body.lines() {
            let line = raw_line.trim();
            if line.is_empty() || line.starts_with("//") || line.starts_with("@@") {
                continue;
            }
            let Some(fm) = field_re.captures(line) else { continue };
            let field_name = &fm[1];
            let field_type = &fm[2];
            if line.contains("@id") {
                pk = format!("{field_name} ({field_type})");
            }
            if let Some(rc) = rel_re.captures(line) {
                let from_col = rc[1].split(',').next().unwrap_or("").trim();
                let to_col = rc[2].split(',').next().unwrap_or("").trim();
                let target_model = field_type.replace(['?', '[', ']'], "");
                fks.push(format!("{from_col} -> {target_model}.{to_col}"));
            } else if !field_type.chars().next().map(|c| c.is_ascii_uppercase()).unwrap_or(false) {
                columns.push(field_name.to_string());
            }
        }
        upsert_table(
            map,
            ExtractedTable {
                name,
                pk,
                columns,
                fks,
                source_file: rel.to_string(),
            },
        );
    }
}

fn parse_sql_schema(rel: &str, content: &str, map: &mut BTreeMap<String, ExtractedTable>) {
    static CREATE_RE: OnceLock<Regex> = OnceLock::new();
    static PK_RE: OnceLock<Regex> = OnceLock::new();
    static FK_RE: OnceLock<Regex> = OnceLock::new();
    static COL_RE: OnceLock<Regex> = OnceLock::new();
    static REF_RE: OnceLock<Regex> = OnceLock::new();

    let create_re = CREATE_RE.get_or_init(|| {
        Regex::new(r#"(?is)CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["`\[\w]+\.)?["`\[]?([A-Za-z_][A-Za-z0-9_]*)["`\]]?\s*\((.*?)\)\s*;"#).unwrap()
    });
    let pk_re = PK_RE.get_or_init(|| Regex::new(r"(?i)^PRIMARY\s+KEY\s*\(([^)]+)\)").unwrap());
    let fk_re = FK_RE.get_or_init(|| {
        Regex::new(r#"(?i)FOREIGN\s+KEY\s*\(["`\[]?([A-Za-z0-9_]+)["`\]]?\)\s+REFERENCES\s+(?:["`\[\w]+\.)?["`\[]?([A-Za-z0-9_]+)["`\]]?\s*\(["`\[]?([A-Za-z0-9_]+)["`\]]?\)"#).unwrap()
    });
    let col_re = COL_RE.get_or_init(|| {
        Regex::new(r#"^["`\[]?([A-Za-z_][A-Za-z0-9_]*)["`\]]?\s+([A-Za-z0-9_()]+)"#).unwrap()
    });
    let ref_re = REF_RE.get_or_init(|| {
        Regex::new(r#"(?i)REFERENCES\s+(?:["`\[\w]+\.)?["`\[]?([A-Za-z0-9_]+)["`\]]?\s*\(["`\[]?([A-Za-z0-9_]+)["`\]]?\)"#).unwrap()
    });

    for caps in create_re.captures_iter(content) {
        let name = caps[1].to_string();
        let body = &caps[2];
        let mut pk = "id".to_string();
        let mut columns = Vec::new();
        let mut fks = Vec::new();
        for raw_line in body.lines() {
            let line = raw_line.trim().trim_end_matches(',');
            if line.is_empty() || line.starts_with("--") {
                continue;
            }
            if let Some(p) = pk_re.captures(line) {
                pk = p[1].replace(['"', '`', '[', ']'], "").trim().to_string();
                continue;
            }
            if let Some(f) = fk_re.captures(line) {
                fks.push(format!("{} -> {}.{}", &f[1], &f[2], &f[3]));
                continue;
            }
            let upper = line.to_uppercase();
            if upper.starts_with("CONSTRAINT ")
                || upper.starts_with("UNIQUE ")
                || upper.starts_with("CHECK ")
                || upper.starts_with("INDEX ")
                || upper.starts_with("KEY ")
            {
                continue;
            }
            if let Some(cm) = col_re.captures(line) {
                let col_name = cm[1].to_string();
                let col_type = cm[2].to_lowercase();
                if upper.contains("PRIMARY KEY") {
                    pk = format!("{col_name} ({col_type})");
                } else {
                    columns.push(col_name.clone());
                }
                if let Some(rf) = ref_re.captures(line) {
                    fks.push(format!("{col_name} -> {}.{}", &rf[1], &rf[2]));
                }
            }
        }
        upsert_table(
            map,
            ExtractedTable {
                name,
                pk,
                columns,
                fks,
                source_file: rel.to_string(),
            },
        );
    }
}

fn parse_drizzle_schema(rel: &str, content: &str, map: &mut BTreeMap<String, ExtractedTable>) {
    static TBL_RE: OnceLock<Regex> = OnceLock::new();
    static COL_RE: OnceLock<Regex> = OnceLock::new();
    static REF_RE: OnceLock<Regex> = OnceLock::new();
    let tbl_re = TBL_RE.get_or_init(|| {
        Regex::new(r#"(?s)(?:pgTable|mysqlTable|sqliteTable)\s*\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*,\s*\{(.*?)\n\s*\}"#).unwrap()
    });
    let col_re = COL_RE.get_or_init(|| Regex::new(r"^([A-Za-z_][A-Za-z0-9_]*)\s*:").unwrap());
    let ref_re = REF_RE.get_or_init(|| {
        Regex::new(r"\.references\(\s*\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)").unwrap()
    });

    for caps in tbl_re.captures_iter(content) {
        let name = caps[1].to_string();
        let mut pk = "id".to_string();
        let mut columns = Vec::new();
        let mut fks = Vec::new();
        for raw_line in caps[2].lines() {
            let line = raw_line.trim();
            let Some(cm) = col_re.captures(line) else { continue };
            let col = cm[1].to_string();
            if line.contains(".primaryKey(") {
                pk = col.clone();
            } else {
                columns.push(col.clone());
            }
            if let Some(rf) = ref_re.captures(line) {
                fks.push(format!("{col} -> {}.{}", &rf[1], &rf[2]));
            }
        }
        upsert_table(
            map,
            ExtractedTable {
                name,
                pk,
                columns,
                fks,
                source_file: rel.to_string(),
            },
        );
    }
}

fn parse_python_models(rel: &str, content: &str, map: &mut BTreeMap<String, ExtractedTable>) {
    static CLS_RE: OnceLock<Regex> = OnceLock::new();
    static TN_RE: OnceLock<Regex> = OnceLock::new();
    static FLD_RE: OnceLock<Regex> = OnceLock::new();
    static SQ_FK: OnceLock<Regex> = OnceLock::new();
    static DJ_FK: OnceLock<Regex> = OnceLock::new();

    let cls_re = CLS_RE.get_or_init(|| Regex::new(r"^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)\s*:").unwrap());
    let tn_re = TN_RE.get_or_init(|| Regex::new(r#"__tablename__\s*=\s*['"]([A-Za-z0-9_]+)['"]"#).unwrap());
    let fld_re = FLD_RE.get_or_init(|| Regex::new(r"^([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*(.+)$").unwrap());
    let sq_fk = SQ_FK.get_or_init(|| Regex::new(r#"ForeignKey\(\s*['"]([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)['"]"#).unwrap());
    let dj_fk = DJ_FK.get_or_init(|| Regex::new(r#"models\.ForeignKey\(\s*['"]?([A-Za-z0-9_]+)['"]?"#).unwrap());

    let lines: Vec<&str> = content.lines().collect();
    let mut i = 0;
    while i < lines.len() {
        if let Some(cm) = cls_re.captures(lines[i]) {
            let cls_name = &cm[1];
            let parents = cm[2].to_lowercase();
            if parents.contains("model") || parents.contains("base") || parents.contains("declarativebase") {
                let mut block = Vec::new();
                i += 1;
                while i < lines.len() && (lines[i].trim().is_empty() || lines[i].starts_with(' ') || lines[i].starts_with('\t')) {
                    block.push(lines[i]);
                    i += 1;
                }
                let blk_text = block.join("\n");
                let name = tn_re
                    .captures(&blk_text)
                    .map(|c| c[1].to_string())
                    .unwrap_or_else(|| cls_name.to_lowercase());
                let mut pk = "id".to_string();
                let mut columns = Vec::new();
                let mut fks = Vec::new();
                for raw in block {
                    let l = raw.trim();
                    let Some(fm) = fld_re.captures(l) else { continue };
                    if fm[1].starts_with('_') {
                        continue;
                    }
                    let col = fm[1].to_string();
                    let rhs = &fm[2];
                    if rhs.contains("primary_key=True") || rhs.contains("primary_key = True") {
                        pk = col.clone();
                    } else if rhs.contains("Column") || rhs.contains("mapped_column") || rhs.contains("Field") || rhs.contains("models.") {
                        columns.push(col.clone());
                    }
                    if let Some(sf) = sq_fk.captures(rhs) {
                        fks.push(format!("{col} -> {}.{}", &sf[1], &sf[2]));
                    } else if let Some(df) = dj_fk.captures(rhs) {
                        fks.push(format!("{col} -> {}.id", df[1].to_lowercase()));
                    }
                }
                upsert_table(
                    map,
                    ExtractedTable {
                        name,
                        pk,
                        columns,
                        fks,
                        source_file: rel.to_string(),
                    },
                );
                continue;
            }
        }
        i += 1;
    }
}

fn has_real_db_declaration(rel: &str, content: &str) -> bool {
    let lower = rel.to_lowercase();
    if lower.ends_with(".prisma") || lower.ends_with("schema.rb") || lower.ends_with(".sql") {
        return true;
    }
    static DB_RE: OnceLock<Regex> = OnceLock::new();
    let re = DB_RE.get_or_init(|| {
        Regex::new(r"(?i)\b(?:CREATE\s+TABLE|pgTable|mysqlTable|sqliteTable|@Entity|models\.Model|DeclarativeBase|declarative_base|mongoose\.Schema|new\s+Schema\s*\(|defineTable\s*\()").unwrap()
    });
    re.is_match(content)
}

fn infer_schema_engine(files: &[String], sample: &str) -> String {
    let joined = format!(
        "{} {}",
        files.join(" "),
        crate::shared::floor_utf8_slice(sample, 4000)
    )
    .to_lowercase();
    if joined.contains("postgresql") || joined.contains("postgres") || joined.contains("pgtable") || joined.contains("timestamptz") {
        return "postgresql".to_string();
    }
    if joined.contains("mysql") || joined.contains("mariadb") || joined.contains("auto_increment") {
        return "mysql".to_string();
    }
    if joined.contains("sqlite") {
        return "sqlite".to_string();
    }
    if joined.contains("mongodb") || joined.contains("mongoose") {
        return "mongodb".to_string();
    }
    "sql".to_string()
}

fn extract_schemas(repo_root: &Path, schema_files: &[String]) -> Vec<ExtractedSchema> {
    if schema_files.is_empty() {
        return vec![];
    }
    let mut buckets: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for rel in schema_files {
        let parts: Vec<&str> = rel.split('/').collect();
        let key = if parts.len() >= 2 && matches!(parts[0], "apps" | "packages" | "services") {
            format!("{}-db", parts[1])
        } else if parts.len() >= 2
            && !matches!(
                parts[0].to_lowercase().as_str(),
                "prisma" | "db" | "migrations" | "drizzle" | "sql" | "alembic"
            )
        {
            format!("{}-db", parts[0])
        } else {
            "main-db".to_string()
        };
        buckets.entry(key).or_default().push(rel.clone());
    }

    let mut ranked: Vec<(String, Vec<String>)> = buckets.into_iter().collect();
    ranked.sort_by_key(|a| std::cmp::Reverse(a.1.len()));
    if ranked.len() > 3 {
        let extras: Vec<String> = ranked.drain(3..).flat_map(|(_, v)| v).collect();
        ranked[0].1.extend(extras);
    }

    let mut out = Vec::new();
    for (bucket_key, files) in ranked {
        let mut table_map: BTreeMap<String, ExtractedTable> = BTreeMap::new();
        let mut verified_files = Vec::new();
        let mut sample_text = String::new();
        for rel in files {
            let content = read_safe_snippet(repo_root, &rel, 120_000);
            if content.is_empty() {
                continue;
            }
            let lower = rel.to_lowercase();
            let before = table_map.len();
            if lower.ends_with(".prisma") {
                parse_prisma_schema(&rel, &content, &mut table_map);
            } else if lower.ends_with(".sql") {
                parse_sql_schema(&rel, &content, &mut table_map);
            } else if lower.ends_with(".ts") || lower.ends_with(".js") {
                parse_drizzle_schema(&rel, &content, &mut table_map);
            } else if lower.ends_with(".py") {
                parse_python_models(&rel, &content, &mut table_map);
            }
            if table_map.len() > before || has_real_db_declaration(&rel, &content) {
                verified_files.push(rel);
                sample_text.push('\n');
                sample_text.push_str(crate::shared::floor_utf8_slice(&content, 1500));
            }
        }
        let tables: Vec<ExtractedTable> = table_map.into_values().collect();
        if tables.is_empty() && verified_files.is_empty() {
            continue;
        }
        let engine = infer_schema_engine(&verified_files, &sample_text);
        let slug = sanitize_slug(&format!("schema-{bucket_key}"));
        let label = if bucket_key == "main-db" {
            "Main Database".to_string()
        } else {
            bucket_key.replace('-', " ")
        };
        let fk_count = tables.iter().map(|t| t.fks.len()).sum();
        out.push(ExtractedSchema {
            slug,
            title: format!("Schema: {label} ({engine})"),
            engine,
            source_files: verified_files.into_iter().take(15).collect(),
            table_count: tables.len(),
            fk_count,
            tables,
        });
    }
    out
}

fn extract_pipelines(repo_root: &Path, pipeline_files: &[String]) -> Vec<ExtractedPipeline> {
    static JOB_RE: OnceLock<Regex> = OnceLock::new();
    let job_re = JOB_RE.get_or_init(|| Regex::new(r"^  ([A-Za-z0-9_-]+):\s*$").unwrap());

    let mut out = Vec::new();
    for rel in pipeline_files.iter().take(8) {
        let content = read_safe_snippet(repo_root, rel, 60_000);
        if content.is_empty() {
            continue;
        }
        let lower = rel.to_lowercase();
        let base = Path::new(rel)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("ci");
        let mut provider = "ci".to_string();
        let mut trigger = "push".to_string();
        let mut stages: Vec<ExtractedStage> = Vec::new();

        if lower.starts_with(".github/workflows/") {
            provider = "github-actions".to_string();
            let mut trigs = Vec::new();
            if content.contains("push:") {
                trigs.push("push");
            }
            if content.contains("pull_request:") {
                trigs.push("pull_request");
            }
            if content.contains("schedule:") {
                trigs.push("schedule");
            }
            if content.contains("workflow_dispatch:") {
                trigs.push("manual");
            }
            if !trigs.is_empty() {
                trigger = trigs.join(", ");
            }

            if let Some(pos) = content.find("\njobs:").or_else(|| content.starts_with("jobs:").then_some(0)) {
                let mut current: Option<(String, String, Vec<String>, String)> = None;
                for line in content[pos..].lines().skip(1) {
                    if !line.starts_with(' ') && !line.trim().is_empty() && !line.trim().starts_with('#') {
                        break;
                    }
                    if let Some(jc) = job_re.captures(line) {
                        if let Some((n, cond, runs, tgt)) = current.take() {
                            stages.push(ExtractedStage {
                                name: n,
                                condition: cond,
                                runs: if runs.is_empty() { "configured steps".to_string() } else { runs.join(" && ") },
                                target: tgt,
                            });
                        }
                        current = Some((jc[1].to_string(), trigger.clone(), vec![], "runner".to_string()));
                        continue;
                    }
                    if let Some((_, ref mut cond, ref mut runs, ref mut tgt)) = current {
                        let tr = line.trim();
                        if let Some(r) = tr.strip_prefix("runs-on:") {
                            *tgt = r.trim().trim_matches(|c| c == '\'' || c == '"').to_string();
                        } else if let Some(n) = tr.strip_prefix("needs:") {
                            *cond = format!("after {}", n.trim());
                        } else if let Some(cmd) = tr.strip_prefix("- run:").or_else(|| tr.strip_prefix("run:")) {
                            let c = cmd.trim();
                            if !c.is_empty() && c != "|" && c != ">" && runs.len() < 3 {
                                runs.push(c.chars().take(60).collect());
                            }
                        }
                    }
                }
                if let Some((n, cond, runs, tgt)) = current.take() {
                    stages.push(ExtractedStage {
                        name: n,
                        condition: cond,
                        runs: if runs.is_empty() { "configured steps".to_string() } else { runs.join(" && ") },
                        target: tgt,
                    });
                }
            }
        } else if lower.ends_with(".gitlab-ci.yml") {
            provider = "gitlab-ci".to_string();
        } else if lower.ends_with("jenkinsfile") {
            provider = "jenkins".to_string();
        } else if lower.contains("cloudbuild") {
            provider = "cloud-build".to_string();
        }

        out.push(ExtractedPipeline {
            slug: sanitize_slug(&format!("pipeline-{base}")),
            title: format!("Pipeline: {base} ({provider})"),
            provider,
            trigger,
            source_files: vec![rel.clone()],
            stages,
        });
    }
    out
}

fn extract_infra(repo_root: &Path, infra_files: &[String]) -> Vec<ExtractedInfra> {
    if infra_files.is_empty() {
        return vec![];
    }
    static PORT_RE: OnceLock<Regex> = OnceLock::new();
    static REGION_RE: OnceLock<Regex> = OnceLock::new();
    static ENV_RE: OnceLock<Regex> = OnceLock::new();
    static SVC_RE: OnceLock<Regex> = OnceLock::new();

    let port_re = PORT_RE.get_or_init(|| Regex::new(r"(?i)(?:EXPOSE|listen|containerPort:|port:)\s+(\d{2,5})").unwrap());
    let region_re = REGION_RE.get_or_init(|| {
        Regex::new(r"\b((?:us|eu|ap|sa|ca|me|af)-(?:north|south|east|west|central|northeast|southeast|northwest|southwest)-[1-4]|asia-northeast[1-3]|us-central1|europe-west[1-4])\b").unwrap()
    });
    let env_re = ENV_RE.get_or_init(|| {
        Regex::new(r"\$\{?([A-Z][A-Z0-9_]{2,})\}?|\bENV\s+([A-Z][A-Z0-9_]{2,})|-\s+name:\s*([A-Z][A-Z0-9_]{2,})").unwrap()
    });
    let svc_re = SVC_RE.get_or_init(|| Regex::new(r"^  ([A-Za-z0-9_-]+):\s*$").unwrap());

    let mut providers = BTreeSet::new();
    let mut services = BTreeSet::new();
    let mut ports = BTreeSet::new();
    let mut regions = BTreeSet::new();
    let mut envs = BTreeSet::new();

    for rel in infra_files.iter().take(20) {
        let content = read_safe_snippet(repo_root, rel, 60_000);
        if content.is_empty() {
            continue;
        }
        let lower = rel.to_lowercase();
        let base = Path::new(&lower).file_name().and_then(|s| s.to_str()).unwrap_or("");
        if base.starts_with("dockerfile") { providers.insert("docker"); }
        if base.contains("compose") { providers.insert("docker-compose"); }
        if base.contains("nginx") { providers.insert("nginx"); }
        if base == "caddyfile" { providers.insert("caddy"); }
        if base.ends_with(".tf") { providers.insert("terraform"); }
        if lower.contains("k8s") || lower.contains("kubernetes") || lower.contains("helm") { providers.insert("kubernetes"); }
        if base == "fly.toml" { providers.insert("fly.io"); }
        if base == "vercel.json" { providers.insert("vercel"); }
        if base == "railway.json" { providers.insert("railway"); }

        if base.contains("compose") {
            if let Some(pos) = content.find("services:") {
                for line in content[pos + 9..].lines().skip(1) {
                    if !line.starts_with(' ') && !line.trim().is_empty() {
                        break;
                    }
                    if let Some(sc) = svc_re.captures(line) {
                        services.insert(sc[1].to_string());
                    }
                }
            }
        }
        for c in port_re.captures_iter(&content) {
            ports.insert(c[1].to_string());
        }
        for c in region_re.captures_iter(&content) {
            regions.insert(c[1].to_string());
        }
        for c in env_re.captures_iter(&content) {
            if let Some(m) = c.get(1).or_else(|| c.get(2)).or_else(|| c.get(3)) {
                let name = m.as_str();
                if !matches!(name, "PATH" | "HOME" | "USER" | "PWD" | "NODE_ENV") {
                    envs.insert(name.to_string());
                }
            }
        }
    }

    let prov_vec: Vec<&str> = providers.into_iter().collect();
    let title_prov = if prov_vec.is_empty() {
        "config".to_string()
    } else {
        prov_vec.iter().take(3).copied().collect::<Vec<_>>().join(" / ")
    };

    vec![ExtractedInfra {
        slug: "infra-runtime-topology".to_string(),
        title: format!("Infra: Runtime & Edge ({title_prov})"),
        provider: if prov_vec.is_empty() { "infra".to_string() } else { prov_vec.join(" / ") },
        region: regions.into_iter().collect::<Vec<_>>().join(", "),
        services: services.into_iter().take(20).collect(),
        ports: ports.into_iter().take(12).collect(),
        env_var_names: envs.into_iter().take(25).collect(),
        source_files: infra_files.iter().take(15).cloned().collect(),
    }]
}

pub fn scan_repo(repo_path: &Path, hotspot_window: usize, deep: bool, max_modules: usize) -> ScanReport {
    let resolved = crate::config::resolve_path(repo_path);
    let repo_root = get_repo_root(&resolved).unwrap_or(resolved);
    let files = list_repo_files_fast(&repo_root).unwrap_or_else(|| walk_repo_files(&repo_root, 50_000));

    let mut stacks = BTreeSet::new();
    let mut manifests = Vec::new();
    let mut entrypoints = Vec::new();
    let mut infra_files = Vec::new();
    let mut schema_files = Vec::new();
    let mut pipeline_files = Vec::new();
    let mut top_dir_counts: BTreeMap<String, usize> = BTreeMap::new();

    for rel in &files {
        let base = Path::new(rel)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        let top_dir = rel.split('/').next().filter(|_| rel.contains('/')).unwrap_or(".");
        *top_dir_counts.entry(top_dir.to_string()).or_insert(0) += 1;

        if let Some(st) = stack_for_manifest(&base) {
            stacks.insert(st.to_string());
            if manifests.len() < 20 {
                manifests.push(rel.clone());
            }
        }
        if is_entrypoint(rel) && entrypoints.len() < 25 {
            entrypoints.push(rel.clone());
        }
        if is_infra_file(rel) && infra_files.len() < 30 {
            infra_files.push(rel.clone());
        }
        if is_schema_file(rel) && schema_files.len() < 40 {
            schema_files.push(rel.clone());
        }
        if is_pipeline_file(rel) && pipeline_files.len() < 20 {
            pipeline_files.push(rel.clone());
        }
    }

    let mut top_dirs: Vec<DirCount> = top_dir_counts
        .into_iter()
        .map(|(dir, file_count)| DirCount { dir, file_count })
        .collect();
    top_dirs.sort_by(|a, b| b.file_count.cmp(&a.file_count).then_with(|| a.dir.cmp(&b.dir)));
    top_dirs.truncate(12);

    let hotspots = get_file_hotspots(&repo_root, hotspot_window, 10);
    let repo_profile = detect_repo_profile(&repo_root, Some(&files));

    let mut report = ScanReport {
        repo_root: repo_root.to_string_lossy().to_string(),
        head_commit: get_head_short_sha(&repo_root),
        repo_profile: repo_profile.clone(),
        total_files: files.len(),
        stacks: stacks.into_iter().collect(),
        manifests,
        top_directories: top_dirs,
        entrypoints,
        infra_files: infra_files.clone(),
        schema_files: schema_files.clone(),
        pipeline_files: pipeline_files.clone(),
        hotspots,
        deep: None,
        ast_files_parsed: None,
        module_clusters: None,
        routes: None,
        extracted_schemas: None,
        extracted_pipelines: None,
        extracted_infra: None,
    };

    if deep {
        let (clusters, routes, ast_count) =
            extract_clusters_and_routes(&repo_root, &files, max_modules, &repo_profile);
        let schemas = extract_schemas(&repo_root, &schema_files);
        let pipelines = extract_pipelines(&repo_root, &pipeline_files);
        let infra = extract_infra(&repo_root, &infra_files);
        report.deep = Some(true);
        report.ast_files_parsed = Some(ast_count);
        report.module_clusters = Some(clusters);
        report.routes = Some(routes);
        report.extracted_schemas = Some(schemas);
        report.extracted_pipelines = Some(pipelines);
        report.extracted_infra = Some(infra);
    }

    report
}
