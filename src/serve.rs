//! Local read-only live preview server (`vibe-debt` / `vibe-debt serve`) powered by axum.
//! Binds strictly to 127.0.0.1 with mtime-fingerprinted in-memory dataset/HTML caching,
//! SSE auto-sync (`GET /api/events`), and hardened source preview (`GET /api/file`).

use crate::check::check_atlas;
use crate::config::{resolve_repo_context, ContextOverrides, RepoContext};
use crate::html::{load_atlas_dataset, render_atlas_html, AtlasDataset};
use crate::shared::{compute_markdown_fingerprint, ATLAS_SUBDIRS};
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::convert::Infallible;
use std::fs;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::net::TcpListener;
use tokio::sync::broadcast;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;

#[derive(Debug, Clone)]
pub struct ServeOptions {
    pub repo_path: PathBuf,
    pub overrides: ContextOverrides,
    pub skip_stale: bool,
    pub watch: bool,
}

struct CachedSnapshot {
    fp: String,
    ctx: RepoContext,
    dataset: AtlasDataset,
    html: Option<String>,
    json: Option<String>,
}

struct AppState {
    opts: ServeOptions,
    cache: Mutex<Option<CachedSnapshot>>,
    tx: broadcast::Sender<String>,
}

fn is_allowed_local_host(headers: &HeaderMap) -> bool {
    static HOST_RE: OnceLock<Regex> = OnceLock::new();
    let re = HOST_RE.get_or_init(|| Regex::new(r"(?i)^(?:127\.0\.0\.1|localhost)(?::\d+)?$").unwrap());
    match headers.get(header::HOST).and_then(|v| v.to_str().ok()) {
        None => true,
        Some(h) => re.is_match(h.trim()),
    }
}

fn is_sensitive_file(rel_posix: &str) -> bool {
    static SENS_RE: OnceLock<Regex> = OnceLock::new();
    let re = SENS_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:^|/)(?:\.env(?:\..+)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|\.npmrc|\.netrc|\.pypirc|credentials(?:\.[^/]+)?|secrets?\.(?:json|ya?ml|toml|env))|\.(?:pem|key|p12|pfx|jks|keystore)$").unwrap()
    });
    re.is_match(rel_posix)
}

fn is_strictly_inside(root_real: &Path, abs_path: &Path) -> bool {
    abs_path != root_real && abs_path.starts_with(root_real)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePreviewResponse {
    pub ok: bool,
    pub path: String,
    pub line: usize,
    pub end_line: usize,
    pub total_lines: usize,
    pub start_line: usize,
    pub slice_end: usize,
    pub truncated: bool,
    pub content: String,
}

pub fn read_repo_file_for_preview(
    repo_root: &Path,
    raw_path: &str,
    line: usize,
    end_line: usize,
    hints: &[String],
    full: bool,
) -> (StatusCode, Value) {
    let clean = raw_path
        .trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_start_matches('/')
        .to_string();
    if clean.is_empty() {
        return (StatusCode::BAD_REQUEST, json!({ "error": "Missing path parameter." }));
    }

    let root_real = fs::canonicalize(repo_root).unwrap_or_else(|_| crate::config::resolve_path(repo_root));
    let root_base = root_real
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");

    let mut candidates = vec![clean.clone()];
    if !root_base.is_empty() {
        let prefix = format!("{root_base}/");
        if let Some(stripped) = clean.strip_prefix(&prefix) {
            candidates.push(stripped.to_string());
        }
    }
    let clean_base = Path::new(&clean)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    for h in hints {
        let hc = h
            .trim()
            .replace('\\', "/")
            .trim_start_matches("./")
            .trim_start_matches('/')
            .to_string();
        if hc.is_empty() {
            continue;
        }
        if hc == clean || hc.ends_with(&format!("/{clean}")) {
            candidates.push(hc);
        } else if !clean.contains('/') {
            let hbase = Path::new(&hc).file_name().and_then(|s| s.to_str()).unwrap_or("");
            if hbase == clean_base {
                candidates.push(hc);
            }
        }
    }

    let mut seen = HashSet::new();
    let mut matched_abs: Option<PathBuf> = None;
    let mut matched_rel = String::new();
    let mut blocked_reason = String::new();

    for cand in candidates {
        if !seen.insert(cand.clone()) {
            continue;
        }
        let abs = crate::config::normalize_path(&root_real.join(&cand));
        if !is_strictly_inside(&root_real, &abs) {
            blocked_reason = "Path escapes repository root.".to_string();
            continue;
        }
        let rel_posix = abs
            .strip_prefix(&root_real)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if is_sensitive_file(&rel_posix) {
            return (
                StatusCode::FORBIDDEN,
                json!({ "error": format!("Access to sensitive file is blocked: {rel_posix}") }),
            );
        }
        if !abs.exists() {
            continue;
        }
        let Ok(meta) = fs::metadata(&abs) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(real_abs) = fs::canonicalize(&abs) else {
            continue;
        };
        if !is_strictly_inside(&root_real, &real_abs) {
            return (
                StatusCode::FORBIDDEN,
                json!({ "error": "Symlink target escapes repository root." }),
            );
        }
        matched_abs = Some(real_abs);
        matched_rel = rel_posix;
        break;
    }

    let Some(abs_path) = matched_abs else {
        if !blocked_reason.is_empty() {
            return (StatusCode::FORBIDDEN, json!({ "error": blocked_reason }));
        }
        return (
            StatusCode::NOT_FOUND,
            json!({ "error": format!("File not found in repository: {clean}") }),
        );
    };

    let Ok(meta) = fs::metadata(&abs_path) else {
        return (StatusCode::NOT_FOUND, json!({ "error": "File unreadable." }));
    };
    if meta.len() > 1024 * 1024 {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            json!({ "error": format!("File too large to preview ({} KB).", meta.len() / 1024) }),
        );
    }

    let Ok(bytes) = fs::read(&abs_path) else {
        return (StatusCode::INTERNAL_SERVER_ERROR, json!({ "error": "Failed to read file." }));
    };
    let sample_len = bytes.len().min(8192);
    if bytes[..sample_len].contains(&0u8) {
        return (
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            json!({ "error": "Binary file cannot be previewed." }),
        );
    }

    let text = String::from_utf8_lossy(&bytes).replace("\r\n", "\n");
    let all_lines: Vec<&str> = text.split('\n').collect();
    let total_lines = all_lines.len();
    let target_line = if line > 0 { line.min(total_lines) } else { 0 };
    let target_end = if end_line >= target_line {
        end_line.min(total_lines)
    } else {
        target_line
    };

    let mut start_line = 1usize;
    let mut slice_end = total_lines;
    let mut truncated = false;
    if !full && total_lines > 400 {
        let center = if target_line > 0 { target_line } else { 1 };
        start_line = center.saturating_sub(120).max(1);
        slice_end = (center + 160).max(start_line + 280).min(total_lines);
        truncated = start_line > 1 || slice_end < total_lines;
    }

    let content = all_lines[start_line - 1..slice_end].join("\n");
    let resp = FilePreviewResponse {
        ok: true,
        path: matched_rel,
        line: target_line,
        end_line: target_end,
        total_lines,
        start_line,
        slice_end,
        truncated,
        content,
    };
    (StatusCode::OK, serde_json::to_value(resp).unwrap_or_default())
}

impl AppState {
    fn resolve_ctx(&self) -> RepoContext {
        resolve_repo_context(&self.opts.repo_path, &self.opts.overrides)
    }

    fn with_snapshot<F, R>(&self, f: F) -> R
    where
        F: FnOnce(&mut CachedSnapshot) -> R,
    {
        let mut guard = self.cache.lock().unwrap();
        let need_reload = match guard.as_ref() {
            None => true,
            Some(snap) => {
                let fp = compute_markdown_fingerprint(&[
                    snap.ctx.repo_atlas_dir.as_path(),
                    snap.ctx.concepts_dir.as_path(),
                ]);
                fp != snap.fp
            }
        };
        if need_reload {
            let ctx = self.resolve_ctx();
            let fp = compute_markdown_fingerprint(&[
                ctx.repo_atlas_dir.as_path(),
                ctx.concepts_dir.as_path(),
            ]);
            let dataset = load_atlas_dataset(
                &self.opts.repo_path,
                &self.opts.overrides,
                Some(&ctx),
                true,
                self.opts.skip_stale,
                "",
            );
            *guard = Some(CachedSnapshot {
                fp,
                ctx,
                dataset,
                html: None,
                json: None,
            });
        }
        f(guard.as_mut().unwrap())
    }
}

fn forbidden_host() -> Response {
    (
        StatusCode::FORBIDDEN,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "error": "Forbidden host" })),
    )
        .into_response()
}

async fn handle_index(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !is_allowed_local_host(&headers) {
        return forbidden_host();
    }
    let html = state.with_snapshot(|snap| {
        if snap.html.is_none() {
            snap.html = Some(render_atlas_html(&snap.dataset));
        }
        snap.html.clone().unwrap()
    });
    (
        StatusCode::OK,
        [(header::CACHE_CONTROL, "no-store")],
        Html(html),
    )
        .into_response()
}

async fn handle_dataset(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !is_allowed_local_host(&headers) {
        return forbidden_host();
    }
    let body = state.with_snapshot(|snap| {
        if snap.json.is_none() {
            snap.json = Some(serde_json::to_string(&snap.dataset).unwrap_or_else(|_| "{}".to_string()));
        }
        snap.json.clone().unwrap()
    });
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/json; charset=utf-8"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        body,
    )
        .into_response()
}

#[derive(Deserialize)]
struct CheckQuery {
    strict: Option<String>,
}

async fn handle_check(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<CheckQuery>,
) -> Response {
    if !is_allowed_local_host(&headers) {
        return forbidden_host();
    }
    let strict = matches!(q.strict.as_deref(), Some("1") | Some("true"));
    let report = check_atlas(&state.opts.repo_path, &state.opts.overrides, None, strict, 24);
    (
        StatusCode::OK,
        [(header::CACHE_CONTROL, "no-store")],
        Json(report),
    )
        .into_response()
}

#[derive(Deserialize)]
struct FileQuery {
    path: Option<String>,
    line: Option<usize>,
    #[serde(rename = "endLine")]
    end_line: Option<usize>,
    full: Option<String>,
    hints: Option<String>,
}

async fn handle_file(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<FileQuery>,
) -> Response {
    if !is_allowed_local_host(&headers) {
        return forbidden_host();
    }
    let (repo_root, node_hints) = state.with_snapshot(|snap| {
        let hints: Vec<String> = snap
            .dataset
            .nodes
            .iter()
            .flat_map(|n| n.source_files.iter().cloned())
            .collect();
        (snap.ctx.repo_root.clone(), hints)
    });

    let mut all_hints: Vec<String> = q
        .hints
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    all_hints.extend(node_hints);

    let full = q.full.as_deref() == Some("1");
    let (status, body) = read_repo_file_for_preview(
        &repo_root,
        q.path.as_deref().unwrap_or(""),
        q.line.unwrap_or(0),
        q.end_line.unwrap_or(0),
        &all_hints,
        full,
    );
    (status, [(header::CACHE_CONTROL, "no-store")], Json(body)).into_response()
}

async fn handle_events(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !is_allowed_local_host(&headers) {
        return forbidden_host();
    }
    let rx = state.tx.subscribe();
    let init_event = tokio_stream::once(Ok::<Event, Infallible>(
        Event::default()
            .event("connected")
            .data(json!({ "live": true }).to_string()),
    ));
    let updates = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(payload) => Some(Ok::<Event, Infallible>(
            Event::default().event("update").data(payload),
        )),
        Err(_) => None,
    });
    let stream = init_event.chain(updates);
    Sse::new(stream)
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(20)))
        .into_response()
}

pub fn build_router(opts: ServeOptions) -> (Router, Option<RecommendedWatcher>) {
    let (tx, _) = broadcast::channel::<String>(32);
    let state = Arc::new(AppState {
        opts: opts.clone(),
        cache: Mutex::new(None),
        tx: tx.clone(),
    });

    let watcher = if opts.watch {
        let ctx = state.resolve_ctx();
        let state_ref = Arc::clone(&state);
        let tx_ref = tx.clone();
        let last_emit = Arc::new(Mutex::new(0u128));
        let mut w = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            if let Ok(ev) = res {
                let is_md = ev.paths.is_empty()
                    || ev
                        .paths
                        .iter()
                        .any(|p| p.extension().and_then(|e| e.to_str()) == Some("md"));
                if !is_md {
                    return;
                }
                let now_ms = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_millis())
                    .unwrap_or(0);
                let mut last = last_emit.lock().unwrap();
                if now_ms.saturating_sub(*last) < 120 {
                    return;
                }
                *last = now_ms;
                if let Ok(mut guard) = state_ref.cache.lock() {
                    *guard = None;
                }
                let payload = json!({ "reason": "fs", "at": now_ms }).to_string();
                let _ = tx_ref.send(payload);
            }
        })
        .ok();

        if let Some(ref mut watcher) = w {
            let mut dirs = vec![ctx.repo_atlas_dir.clone(), ctx.concepts_dir.clone()];
            for sub in ATLAS_SUBDIRS {
                dirs.push(ctx.repo_atlas_dir.join(sub));
            }
            for d in dirs {
                if d.exists() {
                    let _ = watcher.watch(&d, RecursiveMode::NonRecursive);
                }
            }
        }
        w
    } else {
        None
    };

    let router = Router::new()
        .route("/", get(handle_index))
        .route("/atlas.html", get(handle_index))
        .route("/api/dataset", get(handle_dataset))
        .route("/api/check", get(handle_check))
        .route("/api/file", get(handle_file))
        .route("/api/events", get(handle_events))
        .with_state(state);

    (router, watcher)
}

pub async fn bind_local_listener(port: u16, max_attempts: u16) -> Result<(TcpListener, u16), String> {
    if port == 0 {
        let addr = SocketAddr::from(([127, 0, 0, 1], 0));
        let listener = TcpListener::bind(addr).await.map_err(|e| e.to_string())?;
        let actual = listener.local_addr().map_err(|e| e.to_string())?.port();
        return Ok((listener, actual));
    }
    for attempt in 0..=max_attempts {
        let candidate = port.saturating_add(attempt);
        let addr = SocketAddr::from(([127, 0, 0, 1], candidate));
        match TcpListener::bind(addr).await {
            Ok(listener) => return Ok((listener, candidate)),
            Err(e) if e.kind() == std::io::ErrorKind::AddrInUse && attempt < max_attempts => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err(format!("Unable to bind any port starting at {port}"))
}
