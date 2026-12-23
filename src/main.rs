//! Unified single-binary CLI for vibe-debt.
//! Porcelain commands: vibe-debt | bootstrap | build | check | status | setup | mcp
//! Agent/plumbing commands (`vibe-debt help --all`): init | scan | stale | sync-note | sync-batch | serve | recall

use clap::{Args, Parser, Subcommand};
use serde_json::{json, Value};
use std::env;
use std::fs;
use std::io::{self, IsTerminal, Read};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use vibe_debt::bootstrap::bootstrap_atlas;
use vibe_debt::check::{check_atlas, format_check_report};
use vibe_debt::config::{home_dir, init_repo_config, resolve_repo_context, ContextOverrides};
use vibe_debt::html::{build_atlas_html, load_atlas_dataset};
use vibe_debt::mcp::{format_mcp_config, run_stdio_loop, McpDispatcher};
use vibe_debt::scan::scan_repo;
use vibe_debt::serve::{bind_local_listener, build_router, ServeOptions};
use vibe_debt::setup::{format_setup_summary, setup_agents};
use vibe_debt::shared::{split_csv, VERSION};
use vibe_debt::stale::check_stale;
use vibe_debt::sync::{sync_note, sync_note_batch, NoteInput, SyncOptions};
use vibe_debt::update::{format_update_summary, run_self_update};

#[derive(Parser)]
#[command(name = "vibe-debt", version = VERSION, disable_help_flag = true, disable_help_subcommand = true)]
struct Cli {
    #[arg(short = 'h', long = "help", global = true)]
    help: bool,

    #[arg(long = "all", global = true)]
    all: bool,

    #[command(flatten)]
    open_opts: OpenArgs,

    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Args, Clone, Default)]
struct CommonRepoArgs {
    #[arg(long)]
    repo: Option<PathBuf>,
    #[arg(long, alias = "vault")]
    atlas: Option<String>,
    #[arg(long = "repo-slug")]
    repo_slug: Option<String>,
    #[arg(long, alias = "language")]
    lang: Option<String>,
    #[arg(long)]
    editor: Option<String>,
}

impl CommonRepoArgs {
    fn repo_path(&self, positional: Option<&PathBuf>) -> PathBuf {
        self.repo
            .clone()
            .or_else(|| positional.cloned())
            .unwrap_or_else(|| env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
    }

    fn overrides(&self) -> ContextOverrides {
        ContextOverrides {
            atlas_dir: self.atlas.clone(),
            repo_slug: self.repo_slug.clone(),
            language: self.lang.clone(),
            editor_scheme: self.editor.clone(),
        }
    }
}

#[derive(Args, Clone, Default)]
struct OpenArgs {
    #[command(flatten)]
    common: CommonRepoArgs,
    #[arg(long, default_value_t = 4173)]
    port: u16,
    #[arg(long)]
    app: bool,
    #[arg(long = "no-open")]
    no_open: bool,
    #[arg(long = "skip-stale")]
    skip_stale: bool,
    #[arg(long = "allow-inside-repo")]
    allow_inside_repo: bool,
}

#[derive(Subcommand)]
#[allow(clippy::large_enum_variant)]
enum Commands {
    Help {
        #[arg(long)]
        all: bool,
    },
    Open(OpenArgs),
    Serve(OpenArgs),
    Setup {
        #[arg(long)]
        home: Option<PathBuf>,
        #[arg(long)]
        agents: Option<String>,
        #[arg(long = "dry-run")]
        dry_run: bool,
        #[arg(long)]
        json: bool,
    },
    Update {
        #[arg(long)]
        check: bool,
        #[arg(long)]
        force: bool,
        #[arg(long)]
        version: Option<String>,
        #[arg(long = "no-setup")]
        no_setup: bool,
        #[arg(long)]
        json: bool,
    },
    Init {
        #[command(flatten)]
        common: CommonRepoArgs,
        #[arg(long)]
        slug: Option<String>,
        #[arg(long = "allow-inside-repo")]
        allow_inside_repo: bool,
    },
    Bootstrap {
        #[command(flatten)]
        common: CommonRepoArgs,
        repo_pos: Option<PathBuf>,
        #[arg(long)]
        force: bool,
        #[arg(long = "allow-inside-repo")]
        allow_inside_repo: bool,
        #[arg(long = "no-html")]
        no_html: bool,
        #[arg(long = "max-modules", default_value_t = 16)]
        max_modules: usize,
    },
    Scan {
        #[arg(long)]
        repo: Option<PathBuf>,
        repo_pos: Option<PathBuf>,
        #[arg(long, default_value_t = 40)]
        window: usize,
        #[arg(long)]
        deep: bool,
        #[arg(long = "max-modules", default_value_t = 16)]
        max_modules: usize,
    },
    Check {
        #[command(flatten)]
        common: CommonRepoArgs,
        repo_pos: Option<PathBuf>,
        #[arg(long)]
        strict: bool,
        #[arg(long)]
        json: bool,
        #[arg(long = "max-notes", default_value_t = 24)]
        max_notes: usize,
    },
    Mcp {
        #[command(flatten)]
        common: CommonRepoArgs,
        #[arg(long)]
        write: bool,
        #[arg(long = "print-config")]
        print_config: Option<String>,
    },
    #[command(alias = "stale")]
    Status {
        #[command(flatten)]
        common: CommonRepoArgs,
    },
    SyncNote {
        #[command(flatten)]
        common: CommonRepoArgs,
        #[arg(long = "type")]
        note_type: String,
        #[arg(long, default_value = "")]
        slug: String,
        #[arg(long, default_value = "")]
        title: String,
        #[arg(long, default_value = "")]
        layer: String,
        #[arg(long, default_value = "")]
        provider: String,
        #[arg(long, default_value = "")]
        engine: String,
        #[arg(long, default_value = "")]
        region: String,
        #[arg(long, default_value = "")]
        env: String,
        #[arg(long, default_value = "")]
        trigger: String,
        #[arg(long = "source-files", default_value = "")]
        source_files: String,
        #[arg(long, default_value = "")]
        tags: String,
        #[arg(long, default_value = "")]
        status: String,
        #[arg(long = "generated-by", default_value = "")]
        generated_by: String,
        #[arg(long = "body-file")]
        body_file: Option<PathBuf>,
        #[arg(long)]
        body: Option<String>,
        #[arg(long = "allow-missing-files")]
        allow_missing_files: bool,
        #[arg(long = "allow-inside-repo")]
        allow_inside_repo: bool,
        #[arg(long = "allow-secrets")]
        allow_secrets: bool,
        #[arg(long = "only-missing")]
        only_missing: bool,
        #[arg(long = "no-html")]
        no_html: bool,
    },
    SyncBatch {
        #[command(flatten)]
        common: CommonRepoArgs,
        #[arg(long)]
        file: Option<PathBuf>,
        #[arg(long = "generated-by", default_value = "")]
        generated_by: String,
        #[arg(long = "allow-missing-files")]
        allow_missing_files: bool,
        #[arg(long = "allow-inside-repo")]
        allow_inside_repo: bool,
        #[arg(long = "allow-secrets")]
        allow_secrets: bool,
        #[arg(long = "only-missing")]
        only_missing: bool,
        #[arg(long = "no-html")]
        no_html: bool,
    },
    Build {
        #[command(flatten)]
        common: CommonRepoArgs,
        #[arg(long)]
        out: Option<PathBuf>,
        #[arg(long = "skip-stale")]
        skip_stale: bool,
    },
    Recall {
        #[command(flatten)]
        common: CommonRepoArgs,
        #[arg(long)]
        query: Option<String>,
        query_pos: Option<String>,
    },
}

fn print_help(show_all: bool) {
    if !show_all {
        println!(
            "vibe-debt v{VERSION} — Zero-footprint Rust + tree-sitter architecture ontology & codebase atlas

Quick Start:
  vibe-debt                     Open live read-only Atlas for current repo (auto-init + browser + live-reload)
  vibe-debt bootstrap           Generate <1s AST-backed Atlas skeleton (modules, symbols, routes, DB, CI/CD, infra)
  vibe-debt build               Compile standalone offline atlas.html
  vibe-debt check               Audit Atlas links, file:line anchors, markers, and secret leaks
  vibe-debt status              Check git-verified stale notes against recent code changes
  vibe-debt setup               Install embedded skills into AI agents (Antigravity / Claude / Codex / Cursor)
  vibe-debt update              Self-update binary from GitHub Releases and refresh embedded skills
  vibe-debt mcp                 Start stdio MCP server (read-only by default; --print-config)

Options for default launch:
  --lang <en|ko>                Atlas UI & template language
  --editor <vscode|cursor>      Click file:line anchors to open in IDE
  --app                         Open Atlas in a dedicated chromeless browser window (macOS Chrome)
  --no-open                     Start live server without opening browser

Run \"vibe-debt help --all\" to see all agent & plumbing commands."
        );
        return;
    }

    println!(
        "vibe-debt v{VERSION} — Full CLI Reference (Human + Agent Plumbing)

Human Commands:
  vibe-debt [open] [--repo <dir>] [--port <4173>] [--lang <en|ko>] [--editor <vscode|cursor>] [--app] [--no-open]
  vibe-debt bootstrap [--repo <dir>] [--atlas <dir>] [--lang <en|ko>] [--max-modules <16>] [--force] [--no-html]
  vibe-debt build [--repo <dir>] [--atlas <dir>] [--repo-slug <slug>] [--lang <en|ko>] [--editor <scheme>] [--out <file>]
  vibe-debt check [--repo <dir>] [--atlas <dir>] [--strict] [--json]
  vibe-debt status [--repo <dir>] [--atlas <dir>]
  vibe-debt setup [--agents <antigravity,claude,codex,cursor>] [--dry-run] [--json]
  vibe-debt mcp [--repo <dir>] [--atlas <dir>] [--write] [--print-config <claude|codex|cursor|antigravity|json>]

Agent & Plumbing Commands:
  vibe-debt init [--repo <dir>] [--atlas <dir>] [--slug <name>] [--lang <en|ko>] [--editor <vscode|cursor>]
  vibe-debt scan [--repo <dir>] [--window <commits>] [--deep] [--max-modules <16>]
  vibe-debt stale [--repo <dir>] [--atlas <dir>]
  vibe-debt sync-note --type <architecture|flow|module|infra|schema|pipeline|concept> --title <title>
                      [--slug <slug>] [--layer <fe,be,boundary,infra>] [--source-files <a,b>]
                      [--provider <name>] [--engine <db>] [--region <region>] [--env <prod>] [--trigger <expr>]
                      [--tags <t1,t2>] [--generated-by <ai|bootstrap>] [--lang <en|ko>]
                      [--body-file <file>] [--only-missing] [--allow-secrets] [--no-html]
  vibe-debt sync-batch [--repo <dir>] [--file <notes.json>] [--only-missing] [--allow-secrets] [--no-html]
  vibe-debt serve [--repo <dir>] [--atlas <dir>] [--repo-slug <slug>] [--port <4173>] [--lang <en|ko>] [--editor <scheme>] [--no-open]
  vibe-debt recall [--repo <dir>] [--query <keyword>]"
    );
}

fn read_stdin_if_piped() -> String {
    if io::stdin().is_terminal() {
        return String::new();
    }
    let mut s = String::new();
    let _ = io::stdin().read_to_string(&mut s);
    s
}

fn print_json(val: &impl serde::Serialize) {
    println!("{}", serde_json::to_string_pretty(val).unwrap_or_default());
}

fn open_browser(url: &str, app_window: bool) {
    if env::var("CI").is_ok() || env::var("VIBEDEBT_NO_OPEN").as_deref() == Ok("1") {
        return;
    }
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        if app_window {
            c.args(["-na", "Google Chrome", "--args", &format!("--app={url}")]);
        } else {
            c.arg(url);
        }
        c
    };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let _ = app_window;
        let mut c = Command::new("cmd");
        c.args(["/c", "start", "", url]);
        c
    };
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let mut cmd = {
        let _ = app_window;
        let mut c = Command::new("xdg-open");
        c.arg(url);
        c
    };
    let _ = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

async fn run_live_server(opts: OpenArgs, is_default_launch: bool) -> Result<(), String> {
    let repo_path = opts.common.repo_path(None);
    let overrides = opts.common.overrides();
    let mut ctx = resolve_repo_context(&repo_path, &overrides);
    if is_default_launch && !ctx.configured && overrides.atlas_dir.is_none() && overrides.repo_slug.is_none() {
        init_repo_config(
            &repo_path,
            overrides.atlas_dir.as_deref(),
            overrides.repo_slug.as_deref(),
            overrides.language.as_deref(),
            overrides.editor_scheme.as_deref(),
            opts.allow_inside_repo,
        )?;
        ctx = resolve_repo_context(&repo_path, &overrides);
    }

    let serve_opts = ServeOptions {
        repo_path: ctx.repo_root.clone(),
        overrides: ContextOverrides {
            atlas_dir: Some(ctx.atlas_dir.to_string_lossy().to_string()),
            repo_slug: Some(ctx.repo_slug.clone()),
            language: overrides.language,
            editor_scheme: overrides.editor_scheme,
        },
        skip_stale: opts.skip_stale,
        watch: true,
    };

    let (router, _watcher) = build_router(serve_opts);
    let (listener, actual_port) = bind_local_listener(opts.port, 15).await?;
    let url = format!("http://127.0.0.1:{actual_port}");

    if is_default_launch && !opts.no_open {
        open_browser(&url, opts.app);
    }
    println!(
        "vibe-debt Atlas → {url}\nAtlas folder    → {}\nLive auto-sync enabled (Ctrl+C to stop).",
        ctx.repo_atlas_dir.display()
    );

    axum::serve(listener, router)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .map_err(|e| e.to_string())
}

#[tokio::main]
async fn main() {
    let cli = Cli::parse();
    if cli.help {
        print_help(cli.all);
        return;
    }

    let res: Result<(), String> = match cli.command {
        Some(Commands::Help { all }) => {
            print_help(all || cli.all);
            Ok(())
        }
        None => run_live_server(cli.open_opts, true).await,
        Some(Commands::Open(opts)) => run_live_server(opts, true).await,
        Some(Commands::Serve(opts)) => run_live_server(opts, false).await,
        Some(Commands::Setup { home, agents, dry_run, json }) => {
            let home_path = home.unwrap_or_else(home_dir);
            let agent_list = agents.as_deref().map(split_csv).unwrap_or_default();
            setup_agents(&home_path, &agent_list, dry_run).map(|r| {
                if json {
                    print_json(&r);
                } else {
                    println!("{}", format_setup_summary(&r));
                }
            })
        }
        Some(Commands::Update {
            check,
            force,
            version,
            no_setup,
            json,
        }) => run_self_update(check, force, version.as_deref(), no_setup).map(|r| {
            if json {
                print_json(&r);
            } else {
                println!("{}", format_update_summary(&r));
            }
        }),
        Some(Commands::Init { common, slug, allow_inside_repo }) => {
            let rp = common.repo_path(None);
            init_repo_config(
                &rp,
                common.atlas.as_deref(),
                slug.as_deref().or(common.repo_slug.as_deref()),
                common.lang.as_deref(),
                common.editor.as_deref(),
                allow_inside_repo,
            )
            .map(|r| print_json(&r))
        }
        Some(Commands::Bootstrap {
            common,
            repo_pos,
            force,
            allow_inside_repo,
            no_html,
            max_modules,
        }) => {
            let rp = common.repo_path(repo_pos.as_ref());
            let overrides = common.overrides();
            let pre_ctx = resolve_repo_context(&rp, &overrides);
            if !pre_ctx.configured && overrides.atlas_dir.is_none() && overrides.repo_slug.is_none() {
                if let Err(e) = init_repo_config(
                    &rp,
                    None,
                    None,
                    overrides.language.as_deref(),
                    overrides.editor_scheme.as_deref(),
                    allow_inside_repo,
                ) {
                    eprintln!("{e}");
                    std::process::exit(1);
                }
            }
            bootstrap_atlas(&rp, &overrides, force, allow_inside_repo, no_html, max_modules)
                .map(|r| print_json(&r))
        }
        Some(Commands::Scan {
            repo,
            repo_pos,
            window,
            deep,
            max_modules,
        }) => {
            let rp = repo
                .or(repo_pos)
                .unwrap_or_else(|| env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
            let report = scan_repo(&rp, window, deep, max_modules);
            print_json(&report);
            Ok(())
        }
        Some(Commands::Check {
            common,
            repo_pos,
            strict,
            json,
            max_notes,
        }) => {
            let rp = common.repo_path(repo_pos.as_ref());
            let report = check_atlas(&rp, &common.overrides(), None, strict, max_notes);
            if json {
                print_json(&report);
            } else {
                println!("{}", format_check_report(&report));
            }
            if !report.ok {
                std::process::exit(1);
            }
            Ok(())
        }
        Some(Commands::Mcp {
            common,
            write,
            print_config,
        }) => {
            if let Some(target) = print_config {
                println!("{}", format_mcp_config(&target, common.repo.as_deref(), write));
                Ok(())
            } else {
                let rp = common.repo_path(None);
                let dispatcher = McpDispatcher::new(rp, common.overrides(), write);
                run_stdio_loop(&dispatcher, io::stdin().lock(), io::stdout().lock())
                    .map_err(|e| e.to_string())
            }
        }
        Some(Commands::Status { common }) => {
            let rp = common.repo_path(None);
            let report = check_stale(&rp, &common.overrides(), None, None, true, true, 5);
            print_json(&report);
            Ok(())
        }
        Some(Commands::SyncNote {
            common,
            note_type,
            slug,
            title,
            layer,
            provider,
            engine,
            region,
            env,
            trigger,
            source_files,
            tags,
            status,
            generated_by,
            body_file,
            body,
            allow_missing_files,
            allow_inside_repo,
            allow_secrets,
            only_missing,
            no_html,
        }) => {
            let auto_content = if let Some(bf) = body_file {
                fs::read_to_string(&bf).map_err(|e| e.to_string())
            } else if let Some(b) = body {
                Ok(b)
            } else {
                Ok(read_stdin_if_piped())
            };
            auto_content.and_then(|content| {
                if content.trim().is_empty() {
                    return Err("No auto-block content provided. Use --body-file, --body, or stdin.".to_string());
                }
                let rp = common.repo_path(None);
                let overrides = common.overrides();
                let input = NoteInput {
                    note_type,
                    slug,
                    title,
                    layer: split_csv(&layer),
                    provider,
                    engine,
                    region,
                    env,
                    trigger,
                    source_files: split_csv(&source_files),
                    tags: split_csv(&tags),
                    status,
                    generated_by,
                    auto_content: content,
                };
                let opts = SyncOptions {
                    allow_missing_files,
                    allow_inside_repo,
                    allow_secrets,
                    only_missing,
                    default_generated_by: String::new(),
                };
                let res = sync_note(&rp, &overrides, &input, &opts)?;
                let atlas_html = if no_html {
                    None
                } else {
                    let mut ov = overrides.clone();
                    ov.repo_slug = Some(res.repo_slug.clone());
                    Some(
                        build_atlas_html(&rp, &ov, None, None, false, "")?
                            .output_path
                            .to_string_lossy()
                            .to_string(),
                    )
                };
                let mut val = serde_json::to_value(&res).map_err(|e| e.to_string())?;
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("atlasHtml".to_string(), json!(atlas_html));
                }
                print_json(&val);
                Ok(())
            })
        }
        Some(Commands::SyncBatch {
            common,
            file,
            generated_by,
            allow_missing_files,
            allow_inside_repo,
            allow_secrets,
            only_missing,
            no_html,
        }) => {
            let raw_res = if let Some(f) = file {
                fs::read_to_string(&f).map_err(|e| e.to_string())
            } else {
                Ok(read_stdin_if_piped())
            };
            raw_res.and_then(|raw| {
                if raw.trim().is_empty() {
                    return Err("No batch JSON provided. Pass --file <notes.json> or pipe a JSON array via stdin.".to_string());
                }
                let parsed: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
                let arr_val = if parsed.is_array() {
                    parsed
                } else {
                    parsed.get("notes").cloned().unwrap_or(Value::Null)
                };
                let notes: Vec<NoteInput> = serde_json::from_value(arr_val).map_err(|e| e.to_string())?;
                let rp = common.repo_path(None);
                let overrides = common.overrides();
                let opts = SyncOptions {
                    allow_missing_files,
                    allow_inside_repo,
                    allow_secrets,
                    only_missing,
                    default_generated_by: generated_by,
                };
                let batch = sync_note_batch(&rp, &overrides, &notes, &opts)?;
                let atlas_html = if no_html {
                    None
                } else {
                    let mut ov = overrides.clone();
                    ov.repo_slug = Some(batch.repo_slug.clone());
                    Some(
                        build_atlas_html(&rp, &ov, None, None, false, "")?
                            .output_path
                            .to_string_lossy()
                            .to_string(),
                    )
                };
                let mut val = serde_json::to_value(&batch).map_err(|e| e.to_string())?;
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("atlasHtml".to_string(), json!(atlas_html));
                }
                print_json(&val);
                Ok(())
            })
        }
        Some(Commands::Build {
            common,
            out,
            skip_stale,
        }) => {
            let rp = common.repo_path(None);
            build_atlas_html(&rp, &common.overrides(), None, out.as_deref(), skip_stale, "")
                .map(|r| print_json(&r))
        }
        Some(Commands::Recall {
            common,
            query,
            query_pos,
        }) => {
            let rp = common.repo_path(None);
            let ctx = resolve_repo_context(&rp, &common.overrides());
            let dataset = load_atlas_dataset(&ctx.repo_root, &common.overrides(), Some(&ctx), false, false, "");
            let q = query.or(query_pos).unwrap_or_default().trim().to_lowercase();
            let matched: Vec<Value> = dataset
                .nodes
                .iter()
                .filter(|n| {
                    if q.is_empty() {
                        return true;
                    }
                    let hay = format!(
                        "{} {} {} {} {}",
                        n.title,
                        n.slug,
                        n.summary,
                        n.tags.join(" "),
                        n.source_files.join(" ")
                    )
                    .to_lowercase();
                    hay.contains(&q)
                })
                .map(|n| {
                    json!({
                        "type": n.note_type,
                        "title": n.title,
                        "relPath": n.rel_path,
                        "layers": n.layers,
                        "stale": n.stale,
                        "sourceFiles": n.source_files,
                        "summary": n.summary
                    })
                })
                .collect();
            print_json(&json!({
                "repoSlug": dataset.repo_slug,
                "repoProfile": dataset.repo_profile,
                "repoAtlasDir": dataset.repo_atlas_dir,
                "matchedCount": matched.len(),
                "notes": matched
            }));
            Ok(())
        }
    };

    if let Err(err) = res {
        eprintln!("{err}");
        std::process::exit(1);
    }
}
