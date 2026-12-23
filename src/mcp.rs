//! Stdio JSON-RPC 2.0 MCP server (`vibe-debt mcp`).
//! Default mode is strictly READ-ONLY (`vibedebt_recall`, `vibedebt_scan`, `vibedebt_check`).
//! Pass `--write` to additionally expose `vibedebt_sync_batch`.

use crate::check::check_atlas;
use crate::config::{resolve_repo_context, ContextOverrides};
use crate::html::{build_atlas_html, load_atlas_dataset};
use crate::scan::scan_repo;
use crate::shared::VERSION;
use crate::sync::{sync_note_batch, NoteInput, SyncOptions};
use serde_json::{json, Value};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};

const SUPPORTED_PROTOCOL_VERSION: &str = "2024-11-05";

pub struct McpDispatcher {
    pub default_repo: PathBuf,
    pub overrides: ContextOverrides,
    pub allow_write: bool,
}

impl McpDispatcher {
    pub fn new(default_repo: PathBuf, overrides: ContextOverrides, allow_write: bool) -> Self {
        Self {
            default_repo,
            overrides,
            allow_write,
        }
    }

    pub fn exposed_tools(&self) -> Vec<Value> {
        let ro = json!({ "readOnlyHint": true, "destructiveHint": false });
        let mut tools = vec![
            json!({
                "name": "vibedebt_recall",
                "description": "Search the external vibe-debt Atlas for matching architecture notes, flows, Connection Contracts, and source files.",
                "annotations": ro,
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string", "description": "Keyword, file path, slug, or concept to search." },
                        "repoPath": { "type": "string", "description": "Optional repository path override." }
                    }
                }
            }),
            json!({
                "name": "vibedebt_scan",
                "description": "Fast native tree-sitter + rayon repository scanner with repoProfile detection. Set deep=true for AST symbols, import graphs, routes, DB schemas, CI/CD, and infra.",
                "annotations": ro,
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "repoPath": { "type": "string", "description": "Optional repository path override." },
                        "deep": { "type": "boolean", "description": "Enable deep tree-sitter AST polyglot extraction." },
                        "maxModules": { "type": "number", "description": "Cap for logical module clusters (default 16)." }
                    }
                }
            }),
            json!({
                "name": "vibedebt_check",
                "description": "Run deterministic Atlas integrity checks: frontmatter, markers, source_files, line anchors, [[Wikilinks]], secret leaks, and orphan modules.",
                "annotations": ro,
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "repoPath": { "type": "string", "description": "Optional repository path override." },
                        "strict": { "type": "boolean", "description": "Treat warnings as failures." }
                    }
                }
            }),
        ];

        if self.allow_write {
            tools.push(json!({
                "name": "vibedebt_sync_batch",
                "description": "Batch-create or safely update external Atlas notes in one call (secret-guarded, proves source_files exist, rebuilds atlas.html once).",
                "annotations": { "readOnlyHint": false, "destructiveHint": false },
                "inputSchema": {
                    "type": "object",
                    "required": ["notes"],
                    "properties": {
                        "repoPath": { "type": "string", "description": "Optional repository path override." },
                        "notes": { "type": "array", "description": "Array of note descriptors ({ type, slug, title, layer, sourceFiles, tags, autoContent }).", "items": { "type": "object" } },
                        "onlyMissing": { "type": "boolean", "description": "Skip existing notes if true." },
                        "rebuildHtml": { "type": "boolean", "description": "Rebuild atlas.html after batch write (default true)." }
                    }
                }
            }));
        }
        tools
    }

    fn run_tool(&self, name: &str, args: &Value) -> Result<Value, String> {
        let target_repo = args
            .get("repoPath")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| self.default_repo.clone());

        match name {
            "vibedebt_recall" => {
                let ctx = resolve_repo_context(&target_repo, &self.overrides);
                let dataset = load_atlas_dataset(&ctx.repo_root, &self.overrides, Some(&ctx), false, false, "");
                let q = args
                    .get("query")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_lowercase();
                let matched: Vec<Value> = dataset
                    .nodes
                    .iter()
                    .filter(|n| {
                        if q.is_empty() {
                            return true;
                        }
                        let mut hay = format!("{} {} {} ", n.title, n.slug, n.summary);
                        for t in &n.tags {
                            hay.push_str(t);
                            hay.push(' ');
                        }
                        for sf in &n.source_files {
                            hay.push_str(sf);
                            hay.push(' ');
                        }
                        for cc in &n.connection_contracts {
                            hay.push_str(&cc.target);
                            hay.push(' ');
                            hay.push_str(&cc.contract);
                            hay.push(' ');
                            hay.push_str(&cc.failure);
                            hay.push(' ');
                        }
                        hay.to_lowercase().contains(&q)
                    })
                    .map(|n| {
                        json!({
                            "id": n.id,
                            "type": n.note_type,
                            "generatedBy": n.generated_by,
                            "title": n.title,
                            "slug": n.slug,
                            "relPath": n.rel_path,
                            "layers": n.layers,
                            "stale": n.stale,
                            "sourceFiles": n.source_files,
                            "connectionContracts": n.connection_contracts,
                            "summary": n.summary
                        })
                    })
                    .collect();
                Ok(json!({
                    "repoSlug": dataset.repo_slug,
                    "repoProfile": dataset.repo_profile,
                    "repoAtlasDir": dataset.repo_atlas_dir,
                    "matchedCount": matched.len(),
                    "notes": matched
                }))
            }
            "vibedebt_scan" => {
                let deep = args.get("deep").and_then(|v| v.as_bool()).unwrap_or(false);
                let max_modules = args
                    .get("maxModules")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as usize)
                    .unwrap_or(0);
                let report = scan_repo(&target_repo, 40, deep, max_modules);
                serde_json::to_value(report).map_err(|e| e.to_string())
            }
            "vibedebt_check" => {
                let strict = args.get("strict").and_then(|v| v.as_bool()).unwrap_or(false);
                let max_notes = args
                    .get("maxNotes")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as usize)
                    .unwrap_or(0);
                let report = check_atlas(&target_repo, &self.overrides, None, strict, max_notes);
                serde_json::to_value(report).map_err(|e| e.to_string())
            }
            "vibedebt_sync_batch" => {
                if !self.allow_write {
                    return Err("Tool \"vibedebt_sync_batch\" is disabled in default read-only MCP mode. Restart with `vibe-debt mcp --write` to enable write tools.".to_string());
                }
                let raw_notes = args
                    .get("notes")
                    .ok_or_else(|| "Missing required parameter: notes".to_string())?;
                let notes: Vec<NoteInput> =
                    serde_json::from_value(raw_notes.clone()).map_err(|e| format!("Invalid notes payload: {e}"))?;
                let only_missing = args.get("onlyMissing").and_then(|v| v.as_bool()).unwrap_or(false);
                let rebuild_html = args.get("rebuildHtml").and_then(|v| v.as_bool()).unwrap_or(true);
                let opts = SyncOptions {
                    only_missing,
                    default_generated_by: "ai".to_string(),
                    ..Default::default()
                };
                let batch = sync_note_batch(&target_repo, &self.overrides, &notes, &opts)?;
                let atlas_html = if rebuild_html {
                    let mut ov = self.overrides.clone();
                    ov.repo_slug = Some(batch.repo_slug.clone());
                    Some(
                        build_atlas_html(&target_repo, &ov, None, None, false, "")?
                            .output_path
                            .to_string_lossy()
                            .to_string(),
                    )
                } else {
                    None
                };
                let mut val = serde_json::to_value(batch).map_err(|e| e.to_string())?;
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("atlasHtml".to_string(), json!(atlas_html));
                }
                Ok(val)
            }
            other => Err(format!("Unknown tool: {other}")),
        }
    }

    pub fn handle_message(&self, msg: &Value) -> Option<Value> {
        let Some(obj) = msg.as_object() else {
            return Some(json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32600, "message": "Invalid JSON-RPC request." }
            }));
        };
        let id = obj.get("id").cloned().unwrap_or(Value::Null);
        let is_notification = !obj.contains_key("id") || obj.get("id") == Some(&Value::Null);
        let method = obj.get("method").and_then(|v| v.as_str()).unwrap_or("");
        let params = obj.get("params").cloned().unwrap_or_else(|| json!({}));

        if method == "notifications/initialized" || method == "notifications/cancelled" {
            return None;
        }

        match method {
            "initialize" => {
                let proto = params
                    .get("protocolVersion")
                    .and_then(|v| v.as_str())
                    .unwrap_or(SUPPORTED_PROTOCOL_VERSION);
                Some(json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "protocolVersion": proto,
                        "capabilities": { "tools": { "listChanged": false } },
                        "serverInfo": { "name": "vibe-debt", "version": VERSION }
                    }
                }))
            }
            "ping" => Some(json!({ "jsonrpc": "2.0", "id": id, "result": {} })),
            "tools/list" => Some(json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": { "tools": self.exposed_tools() }
            })),
            "tools/call" => {
                let tool_name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let tool_args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                match self.run_tool(tool_name, &tool_args) {
                    Ok(data) => Some(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": {
                            "content": [{ "type": "text", "text": serde_json::to_string_pretty(&data).unwrap_or_default() }],
                            "isError": false
                        }
                    })),
                    Err(err_msg) => Some(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": {
                            "content": [{ "type": "text", "text": err_msg }],
                            "isError": true
                        }
                    })),
                }
            }
            _ => {
                if is_notification {
                    None
                } else {
                    Some(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "error": { "code": -32601, "message": format!("Method not found: {method}") }
                    }))
                }
            }
        }
    }
}

pub fn format_mcp_config(target: &str, repo_path: Option<&Path>, write: bool) -> String {
    let mut args = vec!["mcp".to_string()];
    if let Some(rp) = repo_path {
        args.push("--repo".to_string());
        args.push(crate::config::resolve_path(rp).to_string_lossy().to_string());
    }
    if write {
        args.push("--write".to_string());
    }

    let mcp_json = json!({
        "mcpServers": {
            "vibe-debt": {
                "command": "vibe-debt",
                "args": args
            }
        }
    });
    let pretty = serde_json::to_string_pretty(&mcp_json).unwrap_or_default();

    match target.to_lowercase().as_str() {
        "claude" => {
            let cli_args = args.join(" ");
            format!("# Claude Code (CLI):\nclaude mcp add vibe-debt -- vibe-debt {cli_args}\n\n# Or add to ~/.claude.json / .mcp.json:\n{pretty}")
        }
        "codex" => {
            let arr = args
                .iter()
                .map(|a| serde_json::to_string(a).unwrap_or_default())
                .collect::<Vec<_>>()
                .join(", ");
            format!("# Codex CLI (~/.codex/config.toml):\n[mcp_servers.vibe-debt]\ncommand = \"vibe-debt\"\nargs = [{arr}]")
        }
        "cursor" => format!("# Cursor (~/.cursor/mcp.json):\n{pretty}"),
        "antigravity" => format!("# Antigravity (~/.gemini/antigravity/mcp_config.json):\n{pretty}"),
        _ => pretty,
    }
}

pub fn run_stdio_loop<R: Read, W: Write>(dispatcher: &McpDispatcher, reader: R, mut writer: W) -> io::Result<()> {
    let mut buf_reader = BufReader::new(reader);
    let mut use_content_length = false;

    loop {
        let mut line = String::new();
        let n = buf_reader.read_line(&mut line)?;
        if n == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let body_str = if trimmed.to_ascii_lowercase().starts_with("content-length:") {
            use_content_length = true;
            let len: usize = trimmed
                .split(':')
                .nth(1)
                .and_then(|s| s.trim().parse().ok())
                .unwrap_or(0);
            // Consume remaining headers until empty line
            loop {
                let mut h = String::new();
                let hn = buf_reader.read_line(&mut h)?;
                if hn == 0 || h.trim().is_empty() {
                    break;
                }
            }
            let mut body_buf = vec![0u8; len];
            buf_reader.read_exact(&mut body_buf)?;
            String::from_utf8_lossy(&body_buf).to_string()
        } else {
            trimmed.to_string()
        };

        let resp_opt = match serde_json::from_str::<Value>(&body_str) {
            Ok(msg) => dispatcher.handle_message(&msg),
            Err(_) => Some(json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32700, "message": "Parse error" }
            })),
        };

        if let Some(resp) = resp_opt {
            let encoded = serde_json::to_string(&resp).unwrap_or_default();
            if use_content_length {
                write!(writer, "Content-Length: {}\r\n\r\n{}", encoded.len(), encoded)?;
            } else {
                writeln!(writer, "{encoded}")?;
            }
            writer.flush()?;
        }
    }
    Ok(())
}
