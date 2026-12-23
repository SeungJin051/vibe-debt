//! Comprehensive parity + Tree-sitter AST + HTTP/SSE + MCP integration test suite for vibe-debt.

use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use std::process::Command;
use tempfile::TempDir;
use vibe_debt::ast::analyze_source_file;
use vibe_debt::bootstrap::bootstrap_atlas;
use vibe_debt::check::{check_atlas, format_check_report};
use vibe_debt::config::{init_repo_config, ContextOverrides};
use vibe_debt::frontmatter::{
    extract_concepts, extract_connection_contracts, extract_file_line_anchors, extract_flow_steps,
    extract_guardrails, extract_pipeline_stages, extract_schema_graph, extract_wikilinks,
    parse_frontmatter, replace_auto_block, serialize_frontmatter, FmValue, FrontmatterData,
    AUTO_END_MARKER, AUTO_START_MARKER,
};
use vibe_debt::html::{build_atlas_html, load_atlas_dataset, render_atlas_html};
use vibe_debt::mcp::{format_mcp_config, run_stdio_loop, McpDispatcher};
use vibe_debt::scan::{detect_repo_profile, scan_repo};
use vibe_debt::secrets::detect_secrets;
use vibe_debt::serve::read_repo_file_for_preview;
use vibe_debt::setup::setup_agents;
use vibe_debt::stale::check_stale;
use vibe_debt::sync::{sync_note, sync_note_batch, NoteInput, SyncOptions};

fn git(dir: &Path, args: &[&str]) {
    let status = Command::new("git")
        .args(args)
        .current_dir(dir)
        .env("GIT_AUTHOR_NAME", "Test")
        .env("GIT_AUTHOR_EMAIL", "test@example.com")
        .env("GIT_COMMITTER_NAME", "Test")
        .env("GIT_COMMITTER_EMAIL", "test@example.com")
        .status()
        .expect("git command failed");
    assert!(status.success(), "git {:?} failed", args);
}

fn init_git_repo(dir: &Path) {
    git(dir, &["init", "-b", "main"]);
    git(dir, &["config", "user.name", "Test"]);
    git(dir, &["config", "user.email", "test@example.com"]);
}

fn make_note(note_type: &str, slug: &str, title: &str, sources: &[&str], body: &str) -> NoteInput {
    NoteInput {
        note_type: note_type.to_string(),
        slug: slug.to_string(),
        title: title.to_string(),
        layer: vec!["be".to_string()],
        provider: String::new(),
        engine: String::new(),
        region: String::new(),
        env: String::new(),
        trigger: String::new(),
        source_files: sources.iter().map(|s| s.to_string()).collect(),
        tags: vec!["test".to_string()],
        status: String::new(),
        generated_by: "ai".to_string(),
        auto_content: body.to_string(),
    }
}

#[test]
fn test_frontmatter_roundtrip_wikilinks_and_markers() {
    let mut data = FrontmatterData::new();
    data.insert("vibedebt_type".into(), FmValue::Scalar("module".into()));
    data.insert("status".into(), FmValue::Scalar("draft".into()));
    data.insert("layer".into(), FmValue::List(vec!["fe".into(), "boundary".into()]));
    data.insert("source_files".into(), FmValue::List(vec!["src/app.ts".into(), "src/api.ts".into()]));

    let body = format!("# Demo\n\n{AUTO_START_MARKER}\nSee [[auth-module]] and `[[ignored-inline]]`\n```md\n[[ignored-fence]]\n```\n{AUTO_END_MARKER}\n\n## Guardrails\n- Never bypass auth middleware\n");
    let serialized = serialize_frontmatter(&data, &body);
    let parsed = parse_frontmatter(&serialized);
    assert!(parsed.has_frontmatter);
    assert_eq!(parsed.data.get("vibedebt_type").and_then(|v| v.as_str()), Some("module"));
    assert_eq!(parsed.data.get("source_files").map(|v| v.as_list()).unwrap(), vec!["src/app.ts", "src/api.ts"]);

    let links = extract_wikilinks(&parsed.body);
    assert_eq!(links, vec!["auth-module"]);

    let guardrails = extract_guardrails(&parsed.body);
    assert_eq!(guardrails, vec!["Never bypass auth middleware"]);

    let merged = replace_auto_block(&parsed.body, "Updated content").unwrap();
    assert!(merged.contains("Updated content"));
    assert!(merged.contains("Never bypass auth middleware"));
    assert!(replace_auto_block("# No markers here", "x").is_err());
}

#[test]
fn test_schema_pipeline_flow_contracts_and_concepts_extractors() {
    let md = r#"
## Tables
| Table | PK | Key Columns | Relations (FK) |
|---|---|---|---|
| `users` | `id` | `email, role` | — |
| `sessions` | `id` | `token, expires_at` | `user_id -> users.id` |

## Stages
| Stage | Condition | Runs / Tools | Target |
|---|---|---|---|
| `test` | `push` | `cargo test` | `ubuntu-latest` |

## Execution Flow
1. Client sends request to [[api-gateway]] (`src/gateway.ts:42`)
2. Gateway validates token via [[auth-service]] (`src/auth.ts:18`)

## Connection Contracts
| Target | Contract / Purpose | Failure Mode | Anchor |
|---|---|---|---|
| [[auth-service]] | Verifies JWT signature and roles | Returns 401 on expired key | `src/auth.ts:18` |

## Key Concepts & CS Foundations
- **SSE (Server-Sent Events)** — Unidirectional HTTP/1.1 streaming over a persistent response for real-time updates.
- **Zero-Footprint** — Externalized metadata outside the team repo to prevent git noise.
"#;

    let schema = extract_schema_graph(md);
    assert_eq!(schema.tables.len(), 2);
    assert_eq!(schema.relations.len(), 1);
    assert_eq!(schema.relations[0].from_table, "sessions");
    assert_eq!(schema.relations[0].to_table, "users");

    let stages = extract_pipeline_stages(md);
    assert_eq!(stages.len(), 1);
    assert_eq!(stages[0].name, "test");

    let steps = extract_flow_steps(md);
    assert_eq!(steps.len(), 2);
    assert_eq!(steps[0].target, "api-gateway");
    assert_eq!(steps[0].anchor, "src/gateway.ts:42");

    let contracts = extract_connection_contracts(md);
    assert!(contracts.iter().any(|c| c.target == "auth-service" && c.failure.contains("401")));

    let concepts = extract_concepts(md);
    assert_eq!(concepts.len(), 2);
    assert_eq!(concepts[0].term, "SSE (Server-Sent Events)");
    assert!(concepts[0].detail.contains("Unidirectional"));

    let anchors = extract_file_line_anchors(md);
    assert_eq!(anchors.len(), 2);
}

#[test]
fn test_secret_detector_blocks_real_and_allows_placeholders() {
    let real = format!(
        "AWS={} \nGH={}\nURI=postgres://admin:superSecret99@db.prod.local:5432/app",
        "AKIAIOSFODNN7EXAMPLE".replace("EXAMPLE", "REAL123"),
        "ghp_1234567890abcdefghij1234567890"
    );
    let findings = detect_secrets(&real);
    assert!(findings.len() >= 3);

    let safe = "Use env vars DATABASE_URL and OPENAI_API_KEY.\npostgres://user:${DB_PASSWORD}@localhost:5432/dev\nAKIA_YOUR_PLACEHOLDER_KEY";
    assert!(detect_secrets(safe).is_empty());
}

#[test]
fn test_tree_sitter_ast_polyglot_six_languages() {
    // 1. TypeScript
    let ts_src = r#"
import { verifyToken } from './auth';
import express from 'express';

export interface UserPayload { id: string; }
export async function handleLogin(req: any) { return verifyToken(req); }
const app = express();
app.post('/api/login', handleLogin);
"#;
    let ts = analyze_source_file("src/login.ts", ts_src);
    assert!(ts.used_tree_sitter);
    assert!(ts.imports.contains(&"./auth".to_string()));
    assert!(ts.symbols.iter().any(|s| s.name == "UserPayload" && s.line == 5));
    assert!(ts.symbols.iter().any(|s| s.name == "handleLogin" && s.line == 6));
    assert!(ts.routes.iter().any(|r| r.method == "POST" && r.path == "/api/login" && r.line == 8));

    // 2. Python
    let py_src = r#"
from app.db import SessionLocal
import os

@router.get("/v1/health")
def health_check():
    return {"ok": True}

class BillingEngine:
    pass
"#;
    let py = analyze_source_file("app/health.py", py_src);
    assert!(py.used_tree_sitter);
    assert!(py.imports.iter().any(|i| i.contains("app.db")));
    assert!(py.symbols.iter().any(|s| s.name == "health_check" && s.line == 6));
    assert!(py.symbols.iter().any(|s| s.name == "BillingEngine" && s.line == 9));
    assert!(py.routes.iter().any(|r| r.method == "GET" && r.path == "/v1/health"));

    // 3. Go
    let go_src = r#"package api

import (
    "net/http"
    "myrepo/internal/store"
)

type UserService struct{}

func NewUserService() *UserService { return nil }

func register(r *Router) {
    r.GET("/api/users", listUsers)
}
"#;
    let go = analyze_source_file("internal/api/users.go", go_src);
    assert!(go.used_tree_sitter);
    assert!(go.imports.contains(&"myrepo/internal/store".to_string()));
    assert!(go.symbols.iter().any(|s| s.name == "UserService" && s.kind == "struct" && s.line == 8));
    assert!(go.symbols.iter().any(|s| s.name == "NewUserService" && s.line == 10));
    assert!(go.routes.iter().any(|r| r.method == "GET" && r.path == "/api/users"));

    // 4. Rust
    let rs_src = r#"
use crate::config::RepoContext;

pub struct AtlasEngine;

pub fn build_graph() {}

fn router() {
    app.route("/api/dataset", get(handler));
}
"#;
    let rs = analyze_source_file("src/engine.rs", rs_src);
    assert!(rs.used_tree_sitter);
    assert!(rs.imports.iter().any(|i| i.contains("crate::config")));
    assert!(rs.symbols.iter().any(|s| s.name == "AtlasEngine" && s.kind == "struct" && s.line == 4));
    assert!(rs.symbols.iter().any(|s| s.name == "build_graph" && s.kind == "fn" && s.line == 6));
    assert!(rs.routes.iter().any(|r| r.method == "GET" && r.path == "/api/dataset"));

    // 5. Java
    let java_src = r#"
import com.acme.service.OrderService;

public class OrderController {
    @PostMapping("/orders")
    public void createOrder() {}
}
"#;
    let java = analyze_source_file("src/OrderController.java", java_src);
    assert!(java.used_tree_sitter);
    assert!(java.imports.contains(&"com.acme.service.OrderService".to_string()));
    assert!(java.symbols.iter().any(|s| s.name == "OrderController" && s.line == 4));
    assert!(java.routes.iter().any(|r| r.method == "POST" && r.path == "/orders"));
}

#[test]
fn test_zero_footprint_sync_stale_check_bootstrap_and_html_e2e() {
    let tmp = TempDir::new().unwrap();
    let repo_dir = tmp.path().join("demo-repo");
    let atlas_dir = tmp.path().join("external-atlas");
    fs::create_dir_all(repo_dir.join("src/auth")).unwrap();
    fs::create_dir_all(repo_dir.join("src/api")).unwrap();
    fs::create_dir_all(repo_dir.join("db")).unwrap();

    fs::write(
        repo_dir.join("package.json"),
        r#"{"name":"demo-repo","dependencies":{"express":"^4.19.0","react":"^19.0.0"}}"#,
    )
    .unwrap();
    fs::write(
        repo_dir.join("src/auth/token.ts"),
        "export function verifyJwt(token: string) {\n  return token.length > 0;\n}\n",
    )
    .unwrap();
    fs::write(
        repo_dir.join("src/api/server.ts"),
        "import { verifyJwt } from '../auth/token';\nexport function startServer(app: any) {\n  app.get('/api/ping', () => verifyJwt('ok'));\n}\n",
    )
    .unwrap();
    fs::write(
        repo_dir.join("db/schema.sql"),
        "CREATE TABLE users (\n  id SERIAL PRIMARY KEY,\n  email TEXT NOT NULL\n);\nCREATE TABLE sessions (\n  id SERIAL PRIMARY KEY,\n  user_id INT REFERENCES users(id)\n);\n",
    )
    .unwrap();

    init_git_repo(&repo_dir);
    git(&repo_dir, &["add", "."]);
    git(&repo_dir, &["commit", "-m", "initial"]);

    // Zero-footprint guard blocks atlas inside repo
    let bad = init_repo_config(
        &repo_dir,
        Some(&repo_dir.join(".vibedebt").to_string_lossy()),
        None,
        Some("ko"),
        None,
        false,
    );
    assert!(bad.is_err());

    let overrides = ContextOverrides {
        atlas_dir: Some(atlas_dir.to_string_lossy().to_string()),
        repo_slug: Some("demo-repo".to_string()),
        language: Some("ko".to_string()),
        editor_scheme: Some("vscode".to_string()),
    };

    // Bootstrap with AST
    let boot = bootstrap_atlas(&repo_dir, &overrides, false, false, false, 16).unwrap();
    assert_eq!(boot.scan_summary.repo_profile, "fullstack");
    assert!(boot.scan_summary.ast_files_parsed >= 2);
    assert!(boot.scan_summary.tables >= 2);
    assert!(boot.scan_summary.routes >= 1);
    assert!(Path::new(&boot.html_path).exists());

    // Check PASS & enrichment stats
    let chk = check_atlas(&repo_dir, &overrides, None, false, 24);
    assert!(chk.ok, "check errors: {:?}", chk.errors);
    assert!(format_check_report(&chk).contains("PASS"));

    // Verify safe preview endpoint blocks sensitive files and path traversal
    fs::write(repo_dir.join(".env"), "SECRET=123").unwrap();
    let (st_env, _) = read_repo_file_for_preview(&repo_dir, ".env", 1, 0, &[], false);
    assert_eq!(st_env.as_u16(), 403);
    let (st_esc, _) = read_repo_file_for_preview(&repo_dir, "../outside.txt", 1, 0, &[], false);
    assert_eq!(st_esc.as_u16(), 403);
    let (st_ok, body_ok) = read_repo_file_for_preview(&repo_dir, "src/auth/token.ts", 1, 0, &[], false);
    assert_eq!(st_ok.as_u16(), 200);
    assert_eq!(body_ok["path"], "src/auth/token.ts");

    // Non-destructive sync preserves human notes and detects stale after code edit
    let auth_note = make_note(
        "module",
        "auth",
        "Auth Module",
        &["src/auth/token.ts"],
        "## How It Works\nVerifies JWT tokens via `src/auth/token.ts:1`.\n\n## Key Concepts & CS Foundations\n- **JWT** — Stateless signed token.",
    );
    let res = sync_note(&repo_dir, &overrides, &auth_note, &SyncOptions::default()).unwrap();
    assert!(res.note_path.exists());

    // Whitespace-only edit is NOT stale; real code edit IS stale
    fs::write(
        repo_dir.join("src/auth/token.ts"),
        "export function verifyJwt(token: string) {\n    return token.length > 0;\n}\n",
    )
    .unwrap();
    let stale_ws = check_stale(&repo_dir, &overrides, None, None, false, true, 5);
    assert_eq!(stale_ws.stale_count, 0);

    fs::write(
        repo_dir.join("src/auth/token.ts"),
        "export function verifyJwt(token: string) {\n  return token.startsWith('v2.');\n}\n",
    )
    .unwrap();
    let stale_real = check_stale(&repo_dir, &overrides, None, None, false, true, 5);
    assert!(stale_real.stale_count >= 1);

    // HTML output has zero external CDN links and valid embedded viewer
    let ds = load_atlas_dataset(&repo_dir, &overrides, None, false, true, "");
    let html = render_atlas_html(&ds);
    assert!(!html.contains("https://cdn."));
    assert!(!html.contains("unpkg.com"));
    assert!(html.contains("id=\"atlas-data\""));
    assert!(html.contains("id=\"codeBackdrop\""));
    assert!(!html.contains("id=\"leftRail\""));
}

#[test]
fn test_frontend_profile_ignores_zod_models_as_db() {
    let tmp = TempDir::new().unwrap();
    let repo = tmp.path().join("fe-spa");
    fs::create_dir_all(repo.join("src/schemas")).unwrap();
    fs::create_dir_all(repo.join("src/components")).unwrap();
    fs::write(repo.join("package.json"), r#"{"dependencies":{"react":"^19.0.0","vite":"^6.0.0"}}"#).unwrap();
    fs::write(repo.join("index.html"), "<html></html>").unwrap();
    fs::write(repo.join("src/components/App.tsx"), "export function App() { return <div/>; }").unwrap();
    fs::write(repo.join("src/schemas/formSchema.ts"), "export const formSchema = { name: 'string' };").unwrap();

    assert_eq!(detect_repo_profile(&repo, None), "frontend");
    let scan = scan_repo(&repo, 10, true, 16);
    assert_eq!(scan.repo_profile, "frontend");
    assert!(scan.extracted_schemas.unwrap().is_empty());
}

#[test]
fn test_mcp_stdio_read_only_and_write_and_setup_embedded_skills() {
    let tmp = TempDir::new().unwrap();
    let repo = tmp.path().join("mcp-repo");
    let atlas = tmp.path().join("mcp-atlas");
    let fake_home = tmp.path().join("home");
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::create_dir_all(fake_home.join(".claude")).unwrap();
    fs::create_dir_all(fake_home.join(".cursor")).unwrap();
    fs::write(repo.join("src/index.ts"), "export function main() { return 1; }\n").unwrap();

    // Setup installs embedded skills directly without symlinks
    let setup_res = setup_agents(&fake_home, &[], false).unwrap();
    assert_eq!(setup_res.skills_count, 4);
    assert_eq!(setup_res.configured.len(), 2);
    assert!(fake_home.join(".claude/skills/vibedebt-map/SKILL.md").exists());
    assert!(fake_home.join(".cursor/skills/vibedebt-recall/SKILL.md").exists());
    // Idempotent second run
    let setup_res2 = setup_agents(&fake_home, &[], false).unwrap();
    assert!(setup_res2.configured[0].installed.iter().all(|i| i.action == "up-to-date"));

    // MCP read-only mode blocks vibedebt_sync_batch
    let overrides = ContextOverrides {
        atlas_dir: Some(atlas.to_string_lossy().to_string()),
        repo_slug: Some("mcp-repo".to_string()),
        ..Default::default()
    };
    let ro = McpDispatcher::new(repo.clone(), overrides.clone(), false);
    let list_resp = ro.handle_message(&json!({"jsonrpc":"2.0","id":1,"method":"tools/list"})).unwrap();
    let tools = list_resp["result"]["tools"].as_array().unwrap();
    assert_eq!(tools.len(), 3);

    let blocked = ro.handle_message(&json!({
        "jsonrpc":"2.0","id":2,"method":"tools/call",
        "params":{"name":"vibedebt_sync_batch","arguments":{"notes":[]}}
    })).unwrap();
    assert_eq!(blocked["result"]["isError"], true);

    // MCP --write mode succeeds over stdio NDJSON loop
    let rw = McpDispatcher::new(repo.clone(), overrides, true);
    let input_msgs = [
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}).to_string(),
        json!({
            "jsonrpc":"2.0","id":2,"method":"tools/call",
            "params":{"name":"vibedebt_sync_batch","arguments":{"notes":[{
                "type":"architecture","slug":"00-Architecture","title":"MCP Repo",
                "sourceFiles":["src/index.ts"],"autoContent":"## Overview\nEntry via `src/index.ts:1`."
            }]}}
        }).to_string(),
    ].join("\n") + "\n";

    let mut out_buf = Vec::new();
    run_stdio_loop(&rw, input_msgs.as_bytes(), &mut out_buf).unwrap();
    let out_str = String::from_utf8(out_buf).unwrap();
    let resps: Vec<Value> = out_str.lines().map(|l| serde_json::from_str(l).unwrap()).collect();
    assert_eq!(resps.len(), 2);
    assert_eq!(resps[0]["result"]["serverInfo"]["name"], "vibe-debt");
    assert_eq!(resps[1]["result"]["isError"], false);

    assert!(format_mcp_config("claude", None, false).contains("claude mcp add vibe-debt"));
}

#[test]
fn test_full_atlas_all_note_types_compiles_cleanly() {
    let tmp = TempDir::new().unwrap();
    let repo = tmp.path().join("sample-repo");
    let atlas = tmp.path().join("sample-atlas");
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::write(repo.join("src/index.ts"), "export function dispatch() { return 1; }\n").unwrap();

    let overrides = ContextOverrides {
        atlas_dir: Some(atlas.to_string_lossy().to_string()),
        repo_slug: Some("sample-app".to_string()),
        ..Default::default()
    };

    let notes = vec![
        make_note(
            "architecture",
            "00-Architecture",
            "Architecture: Sample App",
            &["src/index.ts"],
            "## Core Flows\n- [[dispatch-flow]]\n## Modules\n- [[router]]\n## Schema\n- [[app-db]]",
        ),
        make_note(
            "flow",
            "dispatch-flow",
            "Flow: Request Dispatch",
            &["src/index.ts"],
            "## Execution Flow\n1. **Entry** — `src/index.ts:1` routes into [[router]] and writes [[app-db]] per [[RPC Contract]].",
        ),
        make_note(
            "module",
            "router",
            "Module: Router",
            &["src/index.ts"],
            "## Purpose\nRoutes incoming calls to handlers (`src/index.ts:1`).",
        ),
        make_note(
            "schema",
            "app-db",
            "Schema: App DB",
            &["src/index.ts"],
            "## Tables\n| Table | PK | Key Columns | Relations |\n|---|---|---|---|\n| `users` | `id` | `email` | — |\n| `orders` | `id` | `user_id` | `user_id -> users.id` |",
        ),
        make_note(
            "concept",
            "RPC Contract",
            "RPC Contract",
            &[],
            "## Definition\nShared request/response envelope across services.",
        ),
    ];

    sync_note_batch(&repo, &overrides, &notes, &SyncOptions::default()).unwrap();

    let out_html = tmp.path().join("atlas.html");
    let built = build_atlas_html(&repo, &overrides, None, Some(&out_html), true, "").unwrap();
    assert_eq!(built.stats.total, 5);
    assert_eq!(built.stats.tables, 2);
    assert_eq!(built.stats.concepts, 1);
    assert!(out_html.exists());
    let html = fs::read_to_string(&out_html).unwrap();
    assert!(!html.contains("https://cdn."));
}

#[test]
fn test_sync_batch_secret_guard_and_cross_links() {
    let tmp = TempDir::new().unwrap();
    let repo = tmp.path().join("batch-repo");
    let atlas = tmp.path().join("batch-atlas");
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::write(repo.join("src/a.ts"), "export const a = 1;\n").unwrap();
    fs::write(repo.join("src/b.ts"), "export const b = 2;\n").unwrap();

    let overrides = ContextOverrides {
        atlas_dir: Some(atlas.to_string_lossy().to_string()),
        repo_slug: Some("batch-repo".to_string()),
        ..Default::default()
    };

    // Secret leak is hard-blocked by default
    let leaky = vec![make_note(
        "module",
        "leaky",
        "Leaky",
        &["src/a.ts"],
        "token = ghp_1234567890abcdefghij1234567890",
    )];
    assert!(sync_note_batch(&repo, &overrides, &leaky, &SyncOptions::default()).is_err());

    // Mutual cross-links resolve cleanly within a single batch
    let notes = vec![
        make_note("module", "mod-a", "Mod A", &["src/a.ts"], "Calls [[mod-b]]."),
        make_note("module", "mod-b", "Mod B", &["src/b.ts"], "Called by [[mod-a]]."),
    ];
    let res = sync_note_batch(&repo, &overrides, &notes, &SyncOptions::default()).unwrap();
    assert_eq!(res.counts.created, 2);
    assert!(res.unresolved_links.is_empty());
}

#[tokio::test]
async fn test_live_axum_http_sse_and_host_guard() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use vibe_debt::serve::{bind_local_listener, build_router, ServeOptions};

    let tmp = TempDir::new().unwrap();
    let repo = tmp.path().join("srv-repo");
    let atlas = tmp.path().join("srv-atlas");
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::write(repo.join("src/app.ts"), "export function runApp() { return 42; }\n").unwrap();
    fs::write(repo.join(".env"), "API_KEY=secret").unwrap();

    let overrides = ContextOverrides {
        atlas_dir: Some(atlas.to_string_lossy().to_string()),
        repo_slug: Some("srv-repo".to_string()),
        ..Default::default()
    };
    bootstrap_atlas(&repo, &overrides, false, false, false, 16).unwrap();

    let (router, _watcher) = build_router(ServeOptions {
        repo_path: repo.clone(),
        overrides,
        skip_stale: true,
        watch: false,
    });
    let (listener, port) = bind_local_listener(0, 0).await.unwrap();
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    async fn http_get(port: u16, path: &str, host: &str) -> String {
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        let req = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n");
        stream.write_all(req.as_bytes()).await.unwrap();
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.unwrap();
        String::from_utf8_lossy(&buf).to_string()
    }

    let idx = http_get(port, "/", &format!("127.0.0.1:{port}")).await;
    assert!(idx.starts_with("HTTP/1.1 200"));
    assert!(idx.contains("id=\"atlas-data\""));

    let ds = http_get(port, "/api/dataset", &format!("127.0.0.1:{port}")).await;
    assert!(ds.starts_with("HTTP/1.1 200"));
    assert!(ds.contains("\"liveApi\":true"));

    let file_ok = http_get(port, "/api/file?path=src/app.ts&line=1", &format!("127.0.0.1:{port}")).await;
    assert!(file_ok.starts_with("HTTP/1.1 200"));
    assert!(file_ok.contains("runApp"));

    let file_env = http_get(port, "/api/file?path=.env&line=1", &format!("127.0.0.1:{port}")).await;
    assert!(file_env.starts_with("HTTP/1.1 403"));

    let evil = http_get(port, "/api/dataset", "evil.attacker.com").await;
    assert!(evil.starts_with("HTTP/1.1 403"));

    // Verify SSE endpoint streams initial connected event
    let mut sse_stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .unwrap();
    let sse_req = format!("GET /api/events HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n");
    sse_stream.write_all(sse_req.as_bytes()).await.unwrap();
    let mut sse_buf = vec![0u8; 512];
    let n = tokio::time::timeout(
        std::time::Duration::from_secs(2),
        sse_stream.read(&mut sse_buf),
    )
    .await
    .unwrap()
    .unwrap();
    let sse_head = String::from_utf8_lossy(&sse_buf[..n]);
    assert!(sse_head.contains("text/event-stream"));
    assert!(sse_head.contains("event: connected"));

    handle.abort();
}

#[test]
fn test_polyglot_large_repo_parallel_ast_speed() {
    let tmp = TempDir::new().unwrap();
    let repo = tmp.path().join("big-monorepo");
    let atlas = tmp.path().join("big-atlas");

    // Generate 1,200 multi-language source files across 12 services
    for svc in 0..12 {
        let dir = repo.join(format!("services/svc-{svc}/src"));
        fs::create_dir_all(&dir).unwrap();
        for i in 0..100 {
            match i % 5 {
                0 => fs::write(
                    dir.join(format!("mod_{i}.ts")),
                    format!("import {{ helper }} from './mod_{}';\nexport function handle_{i}(x: number) {{ return x + {i}; }}\n", (i + 1) % 100),
                ).unwrap(),
                1 => fs::write(
                    dir.join(format!("worker_{i}.py")),
                    format!("from os import path\ndef process_{i}(payload):\n    return payload\n"),
                ).unwrap(),
                2 => fs::write(
                    dir.join(format!("svc_{i}.go")),
                    format!("package svc\nfunc Serve_{i}() int {{ return {i} }}\n"),
                ).unwrap(),
                3 => fs::write(
                    dir.join(format!("core_{i}.rs")),
                    format!("pub fn compute_{i}(n: usize) -> usize {{ n + {i} }}\n"),
                ).unwrap(),
                _ => fs::write(
                    dir.join(format!("Ctrl_{i}.java")),
                    format!("public class Ctrl_{i} {{ public void run() {{}} }}\n"),
                ).unwrap(),
            }
        }
    }

    let overrides = ContextOverrides {
        atlas_dir: Some(atlas.to_string_lossy().to_string()),
        repo_slug: Some("big-monorepo".to_string()),
        ..Default::default()
    };

    let res = bootstrap_atlas(&repo, &overrides, false, false, false, 16).unwrap();
    assert_eq!(res.scan_summary.total_files, 1200);
    assert!(res.scan_summary.ast_files_parsed >= 400);
    assert!(res.scan_summary.modules >= 10);
    println!(
        "1,200-file polyglot AST bootstrap completed in {} ms (AST parsed: {} files)",
        res.elapsed_ms, res.scan_summary.ast_files_parsed
    );
}

#[test]
fn test_korean_multibyte_titles_and_schemas_no_panic() {
    use vibe_debt::shared::{floor_utf8_slice, normalize_key};

    // Exact regression: Korean char (3 bytes) + ASCII ')' (1 byte) previously panicked at len-3
    assert_eq!(normalize_key("실행 흐름 (결과 추적)"), "실행 흐름 (결과 추적)");
    assert_eq!(normalize_key("게이트웨이 배포 (발행·롤백·동기화)"), "게이트웨이 배포 (발행·롤백·동기화)");
    assert_eq!(normalize_key("한글노트.MD"), "한글노트");
    assert_eq!(normalize_key("한"), "한");
    assert_eq!(floor_utf8_slice("가나다라", 4), "가");
    assert_eq!(floor_utf8_slice("가나다라", 6), "가나");

    let tmp = TempDir::new().unwrap();
    let repo = tmp.path().join("ko-repo");
    let atlas = tmp.path().join("ko-atlas");
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::create_dir_all(repo.join("db")).unwrap();
    fs::write(repo.join("src/deploy.ts"), "export function deployGateway() { return true; }\n").unwrap();

    // Schema with >4500 bytes of Korean comments to exercise floor_utf8_slice at 1500 and 4000 byte boundaries
    let mut big_sql = String::new();
    for i in 0..200 {
        big_sql.push_str(&format!("-- 한글 주석 테스트 라인 {i} 게이트웨이 배포 결과 추적\n"));
    }
    big_sql.push_str("CREATE TABLE deployments (id SERIAL PRIMARY KEY, status TEXT NOT NULL);\n");
    fs::write(repo.join("db/schema.sql"), big_sql).unwrap();

    let scan = scan_repo(&repo, 10, true, 16);
    assert_eq!(scan.extracted_schemas.unwrap()[0].table_count, 1);

    let overrides = ContextOverrides {
        atlas_dir: Some(atlas.to_string_lossy().to_string()),
        repo_slug: Some("ko-repo".to_string()),
        language: Some("ko".to_string()),
        ..Default::default()
    };

    let notes = vec![
        make_note(
            "architecture",
            "00-Architecture",
            "아키텍처 개요 (전체 결과 추적)",
            &["src/deploy.ts"],
            "## 시스템 개요\n[[gateway-deploy]] 모듈을 통해 게이트웨이 배포 결과를 추적합니다.",
        ),
        make_note(
            "module",
            "gateway-deploy",
            "모듈: 게이트웨이 배포 (발행, 롤백, 결과 추적)",
            &["src/deploy.ts"],
            "## 동작 원리\n배포 상태를 `src/deploy.ts:1`에서 처리합니다.",
        ),
    ];

    let batch = sync_note_batch(&repo, &overrides, &notes, &SyncOptions::default()).unwrap();
    assert_eq!(batch.counts.created, 2);

    let built = build_atlas_html(&repo, &overrides, None, None, true, "").unwrap();
    assert_eq!(built.stats.total, 2);

    let chk = check_atlas(&repo, &overrides, None, true, 24);
    assert!(chk.ok, "unexpected check issues: {:?} {:?}", chk.errors, chk.warnings);
}

#[test]
fn test_polyglot_aliases_spring_nestjs_go_python_rust() {
    // 1. Vite + TS aliases + NestJS @Controller/@Get combined routes
    let tmp_ts = TempDir::new().unwrap();
    let ts_repo = tmp_ts.path();
    fs::create_dir_all(ts_repo.join("src/features/checkout")).unwrap();
    fs::create_dir_all(ts_repo.join("src/features/billing")).unwrap();
    fs::write(
        ts_repo.join("tsconfig.json"),
        r#"{
          // comment allowed in JSONC
          "compilerOptions": {
            "baseUrl": ".",
            "paths": {
              "@features/*": ["src/features/*"],
              "@/*": ["src/*"],
            }
          }
        }"#,
    )
    .unwrap();
    fs::write(
        ts_repo.join("src/features/billing/billing.service.ts"),
        "export class BillingService { charge() { return true; } }\n",
    )
    .unwrap();
    fs::write(
        ts_repo.join("src/features/checkout/checkout.controller.ts"),
        r#"
import { BillingService } from '@features/billing/billing.service';

@Controller('api/checkout')
export class CheckoutController {
  @Post(':orderId')
  submit() { return new BillingService().charge(); }
}
"#,
    )
    .unwrap();
    let ts_scan = scan_repo(ts_repo, 10, true, 16);
    let ts_clusters = ts_scan.module_clusters.unwrap();
    let checkout_mod = ts_clusters.iter().find(|c| c.slug == "checkout").expect("checkout cluster");
    assert!(
        checkout_mod.imports.contains(&"billing".to_string()),
        "expected @features/ alias edge checkout -> billing, got {:?}",
        checkout_mod.imports
    );
    let ts_routes = ts_scan.routes.unwrap();
    assert!(
        ts_routes.iter().any(|r| r.method == "POST" && r.path == "/api/checkout/:orderId"),
        "expected combined NestJS route POST /api/checkout/:orderId, got {:?}",
        ts_routes
    );

    // 2. Java Spring Boot domain clustering + package import + @RequestMapping + @PostMapping
    let tmp_java = TempDir::new().unwrap();
    let java_repo = tmp_java.path();
    fs::create_dir_all(java_repo.join("src/main/java/com/acme/shop/orders")).unwrap();
    fs::create_dir_all(java_repo.join("src/main/java/com/acme/shop/billing")).unwrap();
    fs::write(
        java_repo.join("src/main/java/com/acme/shop/billing/BillingService.java"),
        "package com.acme.shop.billing;\npublic class BillingService { public void charge() {} }\n",
    )
    .unwrap();
    fs::write(
        java_repo.join("src/main/java/com/acme/shop/orders/OrderController.java"),
        r#"package com.acme.shop.orders;
import com.acme.shop.billing.BillingService;

@RestController
@RequestMapping("/api/v1/orders")
public class OrderController {
    @PostMapping("/create")
    public void createOrder() {}
}
"#,
    )
    .unwrap();
    let java_scan = scan_repo(java_repo, 10, true, 16);
    let java_clusters = java_scan.module_clusters.unwrap();
    let orders_mod = java_clusters.iter().find(|c| c.slug == "orders").expect("Spring orders domain cluster");
    assert!(
        orders_mod.imports.contains(&"billing".to_string()),
        "expected Java Spring package edge orders -> billing, got {:?}",
        orders_mod.imports
    );
    let java_routes = java_scan.routes.unwrap();
    assert!(
        java_routes.iter().any(|r| r.method == "POST" && r.path == "/api/v1/orders/create"),
        "expected combined Spring route POST /api/v1/orders/create, got {:?}",
        java_routes
    );

    // 3. Go go.mod module-prefixed internal imports
    let tmp_go = TempDir::new().unwrap();
    let go_repo = tmp_go.path();
    fs::create_dir_all(go_repo.join("cmd/gateway")).unwrap();
    fs::create_dir_all(go_repo.join("internal/auth")).unwrap();
    fs::write(go_repo.join("go.mod"), "module github.com/acme/gateway\n\ngo 1.23\n").unwrap();
    fs::write(go_repo.join("internal/auth/jwt.go"), "package auth\nfunc Verify() bool { return true }\n").unwrap();
    fs::write(
        go_repo.join("cmd/gateway/main.go"),
        "package main\nimport \"github.com/acme/gateway/internal/auth\"\nfunc Main() { _ = auth.Verify() }\n",
    )
    .unwrap();
    let go_scan = scan_repo(go_repo, 10, true, 16);
    let go_clusters = go_scan.module_clusters.unwrap();
    let gw_mod = go_clusters.iter().find(|c| c.dir == "cmd/gateway").expect("go gateway cluster");
    let auth_slug = go_clusters.iter().find(|c| c.dir == "internal/auth").expect("go auth cluster").slug.clone();
    assert!(
        gw_mod.imports.contains(&auth_slug),
        "expected Go go.mod edge {} -> {}, got {:?}",
        gw_mod.slug,
        auth_slug,
        gw_mod.imports
    );

    // 4. Python relative & absolute dotted imports
    let tmp_py = TempDir::new().unwrap();
    let py_repo = tmp_py.path();
    fs::create_dir_all(py_repo.join("app/api")).unwrap();
    fs::create_dir_all(py_repo.join("app/db")).unwrap();
    fs::write(py_repo.join("app/db/repo.py"), "def fetch_user():\n    return {}\n").unwrap();
    fs::write(
        py_repo.join("app/api/routes.py"),
        "from ..db.repo import fetch_user\ndef get_user():\n    return fetch_user()\n",
    )
    .unwrap();
    let py_scan = scan_repo(py_repo, 10, true, 16);
    let py_clusters = py_scan.module_clusters.unwrap();
    let api_mod = py_clusters.iter().find(|c| c.dir == "app/api").expect("py api cluster");
    let db_slug = py_clusters.iter().find(|c| c.dir == "app/db").expect("py db cluster").slug.clone();
    assert!(
        api_mod.imports.contains(&db_slug),
        "expected Python relative edge {} -> {}, got {:?}",
        api_mod.slug,
        db_slug,
        api_mod.imports
    );
}

#[test]
fn test_update_version_comparison_and_target() {
    use vibe_debt::update::{current_target_spec, is_newer_version};
    assert!(is_newer_version("1.0.0", "1.0.1"));
    assert!(is_newer_version("1.0.0", "v1.1.0"));
    assert!(is_newer_version("1.9.9", "2.0.0"));
    assert!(!is_newer_version("1.0.0", "v1.0.0"));
    assert!(!is_newer_version("1.2.0", "1.1.9"));
    assert!(current_target_spec().is_ok());
}

#[test]
fn test_spring_multimodule_gradle_maven_and_large_cluster_coverage() {
    let tmp = TempDir::new().unwrap();

    // 1. Multi-module Gradle Spring Boot repo (like modules/api-workflow, common, domain, sso-editor)
    let gradle_repo = tmp.path().join("spring-gradle");
    fs::create_dir_all(gradle_repo.join("modules/common/src/main/java/com/acme/common")).unwrap();
    fs::create_dir_all(gradle_repo.join("modules/domain/src/main/java/com/acme/domain")).unwrap();
    fs::create_dir_all(gradle_repo.join("modules/api-workflow/src/main/java/com/acme/workflow/controller")).unwrap();
    fs::create_dir_all(gradle_repo.join("modules/sso-editor/src/main/java/com/acme/sso")).unwrap();

    fs::write(
        gradle_repo.join("modules/common/build.gradle"),
        "plugins { id 'java-library' }\n",
    )
    .unwrap();
    fs::write(
        gradle_repo.join("modules/common/src/main/java/com/acme/common/ErrorCodes.java"),
        "package com.acme.common;\npublic class ErrorCodes { public static final String NOT_FOUND = \"404\"; }\n",
    )
    .unwrap();

    // Create 65 Java files in modules/domain (exceeds old 40-file cap!)
    fs::write(
        gradle_repo.join("modules/domain/build.gradle.kts"),
        "dependencies {\n    implementation(project(\":modules:common\"))\n}\n",
    )
    .unwrap();
    for i in 0..65 {
        fs::write(
            gradle_repo.join(format!("modules/domain/src/main/java/com/acme/domain/Entity{i:02}.java")),
            format!("package com.acme.domain;\npublic class Entity{i:02} {{ public int id() {{ return {i}; }} }}\n"),
        )
        .unwrap();
    }

    // api-workflow uses Gradle type-safe accessor for domain + static import from common + imports Entity64 (past #40)
    fs::write(
        gradle_repo.join("modules/api-workflow/build.gradle.kts"),
        "dependencies {\n    implementation(projects.modules.domain)\n}\n",
    )
    .unwrap();
    fs::write(
        gradle_repo.join("modules/api-workflow/src/main/java/com/acme/workflow/controller/WorkflowController.java"),
        r#"package com.acme.workflow.controller;
import static com.acme.common.ErrorCodes.NOT_FOUND;
import com.acme.domain.Entity64;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/workflows")
public class WorkflowController {
    @GetMapping("/{id}")
    public Entity64 getOne() { return new Entity64(); }
}
"#,
    )
    .unwrap();

    fs::write(
        gradle_repo.join("modules/sso-editor/build.gradle"),
        "dependencies {\n    implementation project(':modules:common')\n}\n",
    )
    .unwrap();
    fs::write(
        gradle_repo.join("modules/sso-editor/src/main/java/com/acme/sso/SsoEditorService.java"),
        "package com.acme.sso;\npublic class SsoEditorService {}\n",
    )
    .unwrap();

    let scan = scan_repo(&gradle_repo, 10, true, 16);
    assert_eq!(scan.repo_profile, "backend");
    let clusters = scan.module_clusters.unwrap();
    let slugs: Vec<&str> = clusters.iter().map(|c| c.slug.as_str()).collect();
    assert!(slugs.contains(&"api-workflow"), "clean slug expected, got {:?}", slugs);
    assert!(slugs.contains(&"common"), "clean slug expected, got {:?}", slugs);
    assert!(slugs.contains(&"domain"), "clean slug expected, got {:?}", slugs);
    assert!(slugs.contains(&"sso-editor"), "clean slug expected, got {:?}", slugs);

    let wf = clusters.iter().find(|c| c.slug == "api-workflow").unwrap();
    assert!(wf.imports.contains(&"domain".to_string()), "api-workflow -> domain missing: {:?}", wf.imports);
    assert!(wf.imports.contains(&"common".to_string()), "api-workflow -> common (static import) missing: {:?}", wf.imports);

    let dom = clusters.iter().find(|c| c.slug == "domain").unwrap();
    assert!(dom.imports.contains(&"common".to_string()), "Gradle project(':modules:common') missing: {:?}", dom.imports);
    let parsed_count = scan.ast_files_parsed.unwrap_or(0);
    assert!(parsed_count >= 68, "expected all 68+ Java files parsed beyond 40 cap, got {parsed_count}");

    let sso = clusters.iter().find(|c| c.slug == "sso-editor").unwrap();
    assert_ne!(sso.layer, "fe", "backend Spring module sso-editor must not be classified as FE");
    assert!(sso.imports.contains(&"common".to_string()), "sso-editor -> common Gradle edge missing: {:?}", sso.imports);

    // 2. Multi-module Maven pom.xml dependency graph
    let mvn_repo = tmp.path().join("spring-maven");
    fs::create_dir_all(mvn_repo.join("modules/core-lib/src/main/java/com/acme/core")).unwrap();
    fs::create_dir_all(mvn_repo.join("modules/order-app/src/main/java/com/acme/order")).unwrap();
    fs::write(
        mvn_repo.join("modules/core-lib/pom.xml"),
        "<project><parent><artifactId>parent-pom</artifactId></parent><artifactId>acme-core-lib</artifactId></project>",
    )
    .unwrap();
    fs::write(
        mvn_repo.join("modules/core-lib/src/main/java/com/acme/core/CoreBean.java"),
        "package com.acme.core;\npublic class CoreBean {}\n",
    )
    .unwrap();
    fs::write(
        mvn_repo.join("modules/order-app/pom.xml"),
        "<project><parent><artifactId>parent-pom</artifactId></parent><artifactId>acme-order-app</artifactId><dependencies><dependency><groupId>com.acme</groupId><artifactId>acme-core-lib</artifactId></dependency></dependencies></project>",
    )
    .unwrap();
    fs::write(
        mvn_repo.join("modules/order-app/src/main/java/com/acme/order/OrderApp.java"),
        "package com.acme.order;\npublic class OrderApp {}\n",
    )
    .unwrap();

    let mvn_scan = scan_repo(&mvn_repo, 10, true, 16);
    let mvn_clusters = mvn_scan.module_clusters.unwrap();
    let order_mod = mvn_clusters.iter().find(|c| c.slug == "order-app").expect("order-app cluster");
    assert!(
        order_mod.imports.contains(&"core-lib".to_string()),
        "expected Maven pom.xml edge order-app -> core-lib, got {:?}",
        order_mod.imports
    );
}

#[test]
fn test_unlimited_modules_and_no_bootstrap_orphan_noise() {
    let tmp = TempDir::new().unwrap();
    let repo = tmp.path().join("many-modules-repo");
    let atlas = tmp.path().join("many-modules-atlas");

    // Create 28 distinct Gradle subprojects (> old 20/24 caps)
    for i in 0..28 {
        let dir = repo.join(format!("modules/svc-{i:02}/src/main/java/com/acme/svc{i:02}"));
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join(format!("Svc{i:02}App.java")),
            format!("package com.acme.svc{i:02};\npublic class Svc{i:02}App {{}}\n"),
        )
        .unwrap();
    }

    let overrides = ContextOverrides {
        atlas_dir: Some(atlas.to_string_lossy().to_string()),
        repo_slug: Some("many-modules".to_string()),
        ..Default::default()
    };

    // max_modules = 0 (default): all 28 modules kept without folding into misc
    let boot = bootstrap_atlas(&repo, &overrides, false, false, true, 0).unwrap();
    assert_eq!(boot.scan_summary.modules, 28);

    // Default check (max_notes = 0): zero too_many_notes warnings and zero orphan_module warnings on bootstrap skeletons
    let report = check_atlas(&repo, &overrides, None, false, 0);
    assert!(report.ok);
    assert!(
        !report.warnings.iter().any(|w| w.code == "too_many_notes"),
        "unexpected too_many_notes warning: {:?}",
        report.warnings
    );
    assert!(
        !report.warnings.iter().any(|w| w.code == "orphan_module"),
        "bootstrap skeletons should not trigger orphan_module noise: {:?}",
        report.warnings
    );

    // Explicit --max-notes 20 still works as opt-in warning
    let capped = check_atlas(&repo, &overrides, None, false, 20);
    assert!(capped.warnings.iter().any(|w| w.code == "too_many_notes"));
}




