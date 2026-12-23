//! Self-contained machine-local installer (`vibe-debt setup`).
//! Embeds all 4 skills + rules via `include_str!` and writes them directly into detected
//! AI agent directories (~/.claude, ~/.cursor, ~/.codex, ~/.gemini) so installs never break
//! even when launched via ephemeral `npx` caches or single-binary installs.

use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const EMBEDDED_SKILLS: &[(&str, &[(&str, &str)])] = &[
    (
        "vibedebt-map",
        &[
            ("SKILL.md", include_str!("../skills/vibedebt-map/SKILL.md")),
            (
                "references/note-schemas.md",
                include_str!("../skills/vibedebt-map/references/note-schemas.md"),
            ),
        ],
    ),
    (
        "vibedebt-sync",
        &[("SKILL.md", include_str!("../skills/vibedebt-sync/SKILL.md"))],
    ),
    (
        "vibedebt-infra",
        &[("SKILL.md", include_str!("../skills/vibedebt-infra/SKILL.md"))],
    ),
    (
        "vibedebt-recall",
        &[("SKILL.md", include_str!("../skills/vibedebt-recall/SKILL.md"))],
    ),
];

const EMBEDDED_RULES: &str = include_str!("../rules/AGENTS.md");
const EMBEDDED_PLUGIN_JSON: &str = include_str!("../plugin.json");

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledItem {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skill: Option<String>,
    pub action: String,
    pub dest: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfiguredAgent {
    pub agent: String,
    pub label: String,
    pub mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_dir: Option<PathBuf>,
    pub installed: Vec<InstalledItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupResult {
    pub home_dir: PathBuf,
    pub dry_run: bool,
    pub skills_count: usize,
    pub detected_agents: Vec<String>,
    pub configured: Vec<ConfiguredAgent>,
}

fn write_file_idempotent(dest: &Path, content: &str, dry_run: bool) -> Result<&'static str, String> {
    if dest.exists() {
        if let Ok(existing) = fs::read_to_string(dest) {
            if existing == content {
                return Ok("up-to-date");
            }
        }
        if dry_run {
            return Ok("would-update");
        }
        fs::write(dest, content).map_err(|e| e.to_string())?;
        return Ok("updated");
    }
    if dry_run {
        return Ok("would-install");
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(dest, content).map_err(|e| e.to_string())?;
    Ok("installed")
}

fn install_skill_dir(base_dir: &Path, name: &str, files: &[(&str, &str)], dry_run: bool) -> Result<InstalledItem, String> {
    let dest = base_dir.join(name);
    let mut final_action = "up-to-date";
    for (rel, content) in files {
        let act = write_file_idempotent(&dest.join(rel), content, dry_run)?;
        if act != "up-to-date" {
            final_action = act;
        }
    }
    Ok(InstalledItem {
        skill: Some(name.to_string()),
        action: final_action.to_string(),
        dest,
    })
}

fn install_antigravity_plugin(plugin_dir: &Path, dry_run: bool) -> Result<InstalledItem, String> {
    let mut final_action = "up-to-date";
    let a1 = write_file_idempotent(&plugin_dir.join("plugin.json"), EMBEDDED_PLUGIN_JSON, dry_run)?;
    if a1 != "up-to-date" {
        final_action = a1;
    }
    let a2 = write_file_idempotent(&plugin_dir.join("rules/AGENTS.md"), EMBEDDED_RULES, dry_run)?;
    if a2 != "up-to-date" {
        final_action = a2;
    }
    for (skill_name, files) in EMBEDDED_SKILLS {
        for (rel, content) in *files {
            let act = write_file_idempotent(
                &plugin_dir.join("skills").join(skill_name).join(rel),
                content,
                dry_run,
            )?;
            if act != "up-to-date" {
                final_action = act;
            }
        }
    }
    Ok(InstalledItem {
        skill: None,
        action: final_action.to_string(),
        dest: plugin_dir.to_path_buf(),
    })
}

struct AgentSpec {
    id: &'static str,
    label: &'static str,
    detect_dir: PathBuf,
    mode: &'static str,
    target_path: PathBuf,
}

pub fn setup_agents(home_dir: &Path, agents: &[String], dry_run: bool) -> Result<SetupResult, String> {
    let specs = [
        AgentSpec {
            id: "antigravity",
            label: "Antigravity (agy)",
            detect_dir: home_dir.join(".gemini"),
            mode: "plugin",
            target_path: home_dir.join(".gemini/config/plugins/vibedebt"),
        },
        AgentSpec {
            id: "claude",
            label: "Claude Code",
            detect_dir: home_dir.join(".claude"),
            mode: "skills",
            target_path: home_dir.join(".claude/skills"),
        },
        AgentSpec {
            id: "codex",
            label: "Codex CLI",
            detect_dir: home_dir.join(".codex"),
            mode: "skills",
            target_path: home_dir.join(".codex/skills"),
        },
        AgentSpec {
            id: "cursor",
            label: "Cursor",
            detect_dir: home_dir.join(".cursor"),
            mode: "skills",
            target_path: home_dir.join(".cursor/skills"),
        },
    ];

    let detected_agents: Vec<String> = specs
        .iter()
        .filter(|s| s.detect_dir.exists())
        .map(|s| s.id.to_string())
        .collect();

    let requested: HashSet<String> = agents
        .iter()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();

    let selected: Vec<&AgentSpec> = if !requested.is_empty() {
        specs.iter().filter(|s| requested.contains(s.id)).collect()
    } else {
        specs.iter().filter(|s| s.detect_dir.exists()).collect()
    };

    let mut configured = Vec::new();
    for spec in selected {
        if spec.mode == "plugin" {
            let item = install_antigravity_plugin(&spec.target_path, dry_run)?;
            configured.push(ConfiguredAgent {
                agent: spec.id.to_string(),
                label: spec.label.to_string(),
                mode: spec.mode.to_string(),
                target_dir: None,
                installed: vec![item],
            });
        } else {
            let mut items = Vec::new();
            for (skill_name, files) in EMBEDDED_SKILLS {
                items.push(install_skill_dir(&spec.target_path, skill_name, files, dry_run)?);
            }
            configured.push(ConfiguredAgent {
                agent: spec.id.to_string(),
                label: spec.label.to_string(),
                mode: spec.mode.to_string(),
                target_dir: Some(spec.target_path.clone()),
                installed: items,
            });
        }
    }

    Ok(SetupResult {
        home_dir: home_dir.to_path_buf(),
        dry_run,
        skills_count: EMBEDDED_SKILLS.len(),
        detected_agents,
        configured,
    })
}

pub fn format_setup_summary(res: &SetupResult) -> String {
    let mut lines = vec![
        format!("vibe-debt setup ({})", if res.dry_run { "dry-run" } else { "complete" }),
        format!("Embedded skills: {} (self-contained binary install)", res.skills_count),
    ];
    if res.configured.is_empty() {
        lines.push("No agent config dirs (~/.gemini, ~/.claude, ~/.codex, ~/.cursor) detected yet.".to_string());
        lines.push("Tip: pass --agents claude,cursor to create and install them explicitly.".to_string());
    } else {
        for item in &res.configured {
            let desc: Vec<String> = item
                .installed
                .iter()
                .map(|x| format!("{}:{}", x.skill.as_deref().unwrap_or(&item.mode), x.action))
                .collect();
            lines.push(format!("- {}: {}", item.label, desc.join(", ")));
        }
    }
    lines.push("MCP server: run `vibe-debt mcp --print-config claude|codex|cursor|antigravity`.".to_string());
    lines.push("Next step: cd into any repo and run `vibe-debt bootstrap && vibe-debt`.".to_string());
    lines.join("\n")
}
