//! Safe Markdown note writer and batch synchronizer.
//! Enforces zero-footprint, source_files prove-it checks, secret leak blocking,
//! and strict preservation of human sections outside auto markers.

use crate::config::{is_sub_path, resolve_repo_context, ContextOverrides, RepoContext};
use crate::frontmatter::{
    extract_wikilinks, parse_frontmatter, replace_auto_block, serialize_frontmatter, split_auto_block,
    FmValue, FrontmatterData, AUTO_END_MARKER, AUTO_START_MARKER,
};
use crate::git::{get_head_short_sha, sanitize_slug};
use crate::secrets::detect_secrets;
use crate::shared::{
    is_valid_note_type, is_valid_status, normalize_key, rel_posix, type_subdir, walk_markdown,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteInput {
    #[serde(rename = "type")]
    pub note_type: String,
    #[serde(default)]
    pub slug: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub layer: Vec<String>,
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub engine: String,
    #[serde(default)]
    pub region: String,
    #[serde(default)]
    pub env: String,
    #[serde(default)]
    pub trigger: String,
    #[serde(default)]
    pub source_files: Vec<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub generated_by: String,
    #[serde(default)]
    pub auto_content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncNoteResult {
    pub action: String,
    pub note_path: PathBuf,
    pub repo_slug: String,
    pub language: String,
    pub status: String,
    pub generated_by: String,
    pub source_commit: String,
    pub source_files_count: usize,
    pub links: Vec<String>,
    pub unresolved_links: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchCounts {
    pub created: usize,
    pub updated: usize,
    pub skipped: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnresolvedLinkItem {
    pub note: String,
    pub link: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncBatchResult {
    pub repo_slug: String,
    pub language: String,
    pub total: usize,
    pub counts: BatchCounts,
    pub results: Vec<SyncNoteResult>,
    pub unresolved_links: Vec<UnresolvedLinkItem>,
}

#[derive(Debug, Clone, Default)]
pub struct SyncOptions {
    pub allow_missing_files: bool,
    pub allow_inside_repo: bool,
    pub allow_secrets: bool,
    pub only_missing: bool,
    pub default_generated_by: String,
}

pub fn collect_known_note_keys(repo_atlas_dir: &Path, concepts_dir: &Path) -> HashSet<String> {
    let mut keys = HashSet::new();
    for dir in [repo_atlas_dir, concepts_dir] {
        for full in walk_markdown(dir) {
            if let Some(stem) = full.file_stem().and_then(|s| s.to_str()) {
                keys.insert(normalize_key(stem));
            }
            if let Ok(rel) = full.strip_prefix(repo_atlas_dir) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                keys.insert(normalize_key(&rel_str));
            }
        }
    }
    keys
}

pub fn resolve_note_file_path(
    note_type: &str,
    slug: &str,
    title: &str,
    repo_atlas_dir: &Path,
    concepts_dir: &Path,
) -> Result<PathBuf, String> {
    if !is_valid_note_type(note_type) {
        return Err(format!(
            "Invalid note type \"{note_type}\". Must be one of: architecture, flow, module, infra, schema, pipeline, concept."
        ));
    }
    if note_type == "architecture" {
        return Ok(repo_atlas_dir.join("00-Architecture.md"));
    }
    if note_type == "concept" {
        let raw = if !title.trim().is_empty() {
            title.trim()
        } else {
            slug.trim()
        };
        if raw.is_empty() {
            return Err("Concept notes require --title or --slug.".to_string());
        }
        let safe: String = raw
            .chars()
            .map(|c| {
                if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                    '-'
                } else {
                    c
                }
            })
            .collect();
        return Ok(concepts_dir.join(format!("{}.md", safe.trim())));
    }
    let raw_slug = if !slug.trim().is_empty() { slug } else { title };
    if raw_slug.trim().is_empty() {
        return Err(format!("{note_type} notes require --slug or --title."));
    }
    let safe_slug = sanitize_slug(raw_slug);
    let sub = type_subdir(note_type).unwrap_or("modules");
    Ok(repo_atlas_dir.join(sub).join(format!("{safe_slug}.md")))
}

fn build_initial_body(note_type: &str, title: &str, auto_content: &str, language: &str) -> String {
    let heading = if !title.trim().is_empty() {
        title.trim()
    } else if note_type == "architecture" {
        "Architecture Overview"
    } else {
        "Untitled Note"
    };
    let human_template = if language == "ko" {
        if note_type == "concept" {
            "## 내 메모 & 트레이드오프\n<!-- 개인 이해 요약, 트레이드오프, 면접 설명 포인트를 적어두세요. 자동 영역 바깥은 절대 덮어쓰지 않습니다. -->"
        } else {
            "## 내 메모 & 트레이드오프\n<!-- 설계 이유나 포기한 대안을 적어두세요. 자동 영역 바깥은 절대 덮어쓰지 않습니다. -->\n\n## 레거시 주의점 (Guardrails)\n<!-- 여기에 적은 불릿 규칙은 다음 세션 시작 시 에이전트에게 자동 주입됩니다. -->"
        }
    } else if note_type == "concept" {
        "## My Notes & Trade-offs\n<!-- Write your own mental model, trade-offs, or interview talking points here. vibedebt never overwrites below the auto block. -->"
    } else {
        "## My Notes & Trade-offs\n<!-- Write why this exists, rejected alternatives, or personal notes. vibedebt never overwrites this section. -->\n\n## Guardrails\n<!-- Add bullet rules here (e.g., \"- Do not call legacyFetch() here\"). These are injected into future agent sessions. -->"
    };

    format!(
        "# {heading}\n\n{AUTO_START_MARKER}\n{}\n{AUTO_END_MARKER}\n\n{human_template}\n",
        auto_content.trim()
    )
}

fn assert_no_secrets(text: &str, label: &str, allow_secrets: bool) -> Result<(), String> {
    if allow_secrets {
        return Ok(());
    }
    let findings = detect_secrets(text);
    if !findings.is_empty() {
        let summary: Vec<String> = findings
            .iter()
            .take(5)
            .map(|f| format!("{}@line:{} ({})", f.id, f.line, f.preview))
            .collect();
        return Err(format!(
            "Secret leak guard blocked writing {label}: detected {} potential secret(s): {}. List secret env var names only, or pass --allow-secrets to override.",
            findings.len(),
            summary.join(", ")
        ));
    }
    Ok(())
}

fn dedup_preserve(items: &[String], lowercase: bool) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        let mut s = item.trim().replace('\\', "/");
        if lowercase {
            s = s.to_lowercase();
        }
        if !s.is_empty() && seen.insert(s.clone()) {
            out.push(s);
        }
    }
    out
}

fn write_note_with_context(
    ctx: &RepoContext,
    head_commit: &str,
    today: &str,
    input: &NoteInput,
    opts: &SyncOptions,
) -> Result<SyncNoteResult, String> {
    if !input.status.is_empty() && !is_valid_status(&input.status) {
        return Err(format!(
            "Invalid status \"{}\". Must be \"draft\" or \"verified\".",
            input.status
        ));
    }

    let label = if !input.slug.is_empty() {
        input.slug.as_str()
    } else if !input.title.is_empty() {
        input.title.as_str()
    } else {
        input.note_type.as_str()
    };

    assert_no_secrets(
        &format!("{}\n{}", input.title, input.auto_content),
        label,
        opts.allow_secrets,
    )?;

    let norm_sources = dedup_preserve(&input.source_files, false);
    if input.note_type != "concept" && !opts.allow_missing_files && !norm_sources.is_empty() {
        let missing: Vec<&String> = norm_sources
            .iter()
            .filter(|rel| !ctx.repo_root.join(rel).exists())
            .collect();
        if !missing.is_empty() {
            let joined: Vec<&str> = missing.iter().map(|s| s.as_str()).collect();
            return Err(format!(
                "Source file verification failed — files do not exist in {}: {}",
                ctx.repo_root.display(),
                joined.join(", ")
            ));
        }
    }

    let note_path = resolve_note_file_path(
        &input.note_type,
        &input.slug,
        &input.title,
        &ctx.repo_atlas_dir,
        &ctx.concepts_dir,
    )?;

    if opts.only_missing && note_path.exists() {
        let raw = fs::read_to_string(&note_path).map_err(|e| e.to_string())?;
        let parsed = parse_frontmatter(&raw);
        let links = extract_wikilinks(&raw);
        let src_count = parsed
            .data
            .get("source_files")
            .map(|v| v.as_list().len())
            .unwrap_or(0);
        return Ok(SyncNoteResult {
            action: "skipped".to_string(),
            note_path,
            repo_slug: ctx.repo_slug.clone(),
            language: ctx.language.clone(),
            status: parsed
                .data
                .get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("draft")
                .to_string(),
            generated_by: parsed
                .data
                .get("generated_by")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            source_commit: parsed
                .data
                .get("source_commit")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            source_files_count: src_count,
            links,
            unresolved_links: vec![],
        });
    }

    if let Some(parent) = note_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let commit_sha = if input.note_type == "concept" {
        String::new()
    } else {
        head_commit.to_string()
    };

    let mut norm_layers = dedup_preserve(&input.layer, true);
    if norm_layers.is_empty() && matches!(input.note_type.as_str(), "infra" | "schema" | "pipeline") {
        norm_layers.push("infra".to_string());
    }
    let norm_tags = dedup_preserve(&input.tags, true);

    let mut final_gen_by = if !input.generated_by.trim().is_empty() {
        input.generated_by.trim().to_string()
    } else {
        opts.default_generated_by.trim().to_string()
    };

    let action;
    let final_status;

    let final_md = if note_path.exists() {
        action = "updated".to_string();
        let existing = fs::read_to_string(&note_path).map_err(|e| e.to_string())?;
        let parsed = parse_frontmatter(&existing);
        let prev_parts = split_auto_block(&parsed.body);
        let auto_changed = prev_parts
            .as_ref()
            .map(|p| p.auto != input.auto_content.trim())
            .unwrap_or(true);
        let merged_body = replace_auto_block(&parsed.body, &input.auto_content)?;

        final_status = if !input.status.is_empty() {
            input.status.clone()
        } else if auto_changed {
            "draft".to_string()
        } else {
            parsed
                .data
                .get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("draft")
                .to_string()
        };

        if final_gen_by.is_empty() {
            let prev_gb = parsed
                .data
                .get("generated_by")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if prev_gb == "bootstrap" && auto_changed {
                final_gen_by = "ai".to_string();
            } else if !prev_gb.is_empty() {
                final_gen_by = prev_gb.to_string();
            }
        }

        let mut merged: FrontmatterData = parsed.data.clone();
        merged.insert("vibedebt_type".to_string(), FmValue::Scalar(input.note_type.clone()));
        merged.insert("status".to_string(), FmValue::Scalar(final_status.clone()));
        if !final_gen_by.is_empty() {
            merged.insert("generated_by".to_string(), FmValue::Scalar(final_gen_by.clone()));
        }
        if input.note_type != "concept" {
            merged.insert("repo".to_string(), FmValue::Scalar(ctx.repo_slug.clone()));
            merged.insert("source_files".to_string(), FmValue::List(norm_sources.clone()));
        }
        if !norm_layers.is_empty() {
            merged.insert("layer".to_string(), FmValue::List(norm_layers));
        }
        if !input.provider.trim().is_empty() {
            merged.insert("provider".to_string(), FmValue::Scalar(input.provider.trim().to_string()));
        }
        if !input.engine.trim().is_empty() {
            merged.insert("engine".to_string(), FmValue::Scalar(input.engine.trim().to_string()));
        }
        if !input.region.trim().is_empty() {
            merged.insert("region".to_string(), FmValue::Scalar(input.region.trim().to_string()));
        }
        if !input.env.trim().is_empty() {
            merged.insert("env".to_string(), FmValue::Scalar(input.env.trim().to_string()));
        }
        if !input.trigger.trim().is_empty() {
            merged.insert("trigger".to_string(), FmValue::Scalar(input.trigger.trim().to_string()));
        }
        if !commit_sha.is_empty() {
            merged.insert("source_commit".to_string(), FmValue::Scalar(commit_sha.clone()));
        }
        merged.insert("updated_at".to_string(), FmValue::Scalar(today.to_string()));
        if !norm_tags.is_empty() {
            merged.insert("tags".to_string(), FmValue::List(norm_tags));
        }
        if final_status == "verified" {
            let prev_v = parsed
                .data
                .get("verified_at")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(today);
            merged.insert("verified_at".to_string(), FmValue::Scalar(prev_v.to_string()));
        } else {
            merged.remove("verified_at");
        }
        serialize_frontmatter(&merged, &merged_body)
    } else {
        action = "created".to_string();
        final_status = if !input.status.is_empty() {
            input.status.clone()
        } else {
            "draft".to_string()
        };
        let mut init_data: FrontmatterData = BTreeMap::new();
        init_data.insert("vibedebt_type".to_string(), FmValue::Scalar(input.note_type.clone()));
        init_data.insert("status".to_string(), FmValue::Scalar(final_status.clone()));
        if !final_gen_by.is_empty() {
            init_data.insert("generated_by".to_string(), FmValue::Scalar(final_gen_by.clone()));
        }
        if input.note_type != "concept" {
            init_data.insert("repo".to_string(), FmValue::Scalar(ctx.repo_slug.clone()));
            init_data.insert("source_files".to_string(), FmValue::List(norm_sources.clone()));
        }
        if !norm_layers.is_empty() {
            init_data.insert("layer".to_string(), FmValue::List(norm_layers));
        }
        if !input.provider.trim().is_empty() {
            init_data.insert("provider".to_string(), FmValue::Scalar(input.provider.trim().to_string()));
        }
        if !input.engine.trim().is_empty() {
            init_data.insert("engine".to_string(), FmValue::Scalar(input.engine.trim().to_string()));
        }
        if !input.region.trim().is_empty() {
            init_data.insert("region".to_string(), FmValue::Scalar(input.region.trim().to_string()));
        }
        if !input.env.trim().is_empty() {
            init_data.insert("env".to_string(), FmValue::Scalar(input.env.trim().to_string()));
        }
        if !input.trigger.trim().is_empty() {
            init_data.insert("trigger".to_string(), FmValue::Scalar(input.trigger.trim().to_string()));
        }
        if !commit_sha.is_empty() {
            init_data.insert("source_commit".to_string(), FmValue::Scalar(commit_sha.clone()));
        }
        init_data.insert("updated_at".to_string(), FmValue::Scalar(today.to_string()));
        if final_status == "verified" {
            init_data.insert("verified_at".to_string(), FmValue::Scalar(today.to_string()));
        }
        if !norm_tags.is_empty() {
            init_data.insert("tags".to_string(), FmValue::List(norm_tags));
        }
        let body = build_initial_body(&input.note_type, &input.title, &input.auto_content, &ctx.language);
        serialize_frontmatter(&init_data, &body)
    };

    fs::write(&note_path, &final_md).map_err(|e| e.to_string())?;
    let links = extract_wikilinks(&final_md);

    Ok(SyncNoteResult {
        action,
        note_path,
        repo_slug: ctx.repo_slug.clone(),
        language: ctx.language.clone(),
        status: final_status,
        generated_by: final_gen_by,
        source_commit: commit_sha,
        source_files_count: norm_sources.len(),
        links,
        unresolved_links: vec![],
    })
}

pub fn sync_note(
    repo_path: &Path,
    overrides: &ContextOverrides,
    input: &NoteInput,
    opts: &SyncOptions,
) -> Result<SyncNoteResult, String> {
    let ctx = resolve_repo_context(repo_path, overrides);
    if !opts.allow_inside_repo && is_sub_path(&ctx.repo_root, &ctx.atlas_dir) {
        return Err(format!(
            "Zero-footprint guard: refusing to write Atlas ({}) inside repository ({}).",
            ctx.atlas_dir.display(),
            ctx.repo_root.display()
        ));
    }
    let today = Utc::now().format("%Y-%m-%d").to_string();
    let head = if input.note_type == "concept" {
        String::new()
    } else {
        get_head_short_sha(&ctx.repo_root)
    };
    let mut res = write_note_with_context(&ctx, &head, &today, input, opts)?;
    let known = collect_known_note_keys(&ctx.repo_atlas_dir, &ctx.concepts_dir);
    res.unresolved_links = res
        .links
        .iter()
        .filter(|l| !known.contains(&normalize_key(l)))
        .cloned()
        .collect();
    Ok(res)
}

pub fn sync_note_batch(
    repo_path: &Path,
    overrides: &ContextOverrides,
    notes: &[NoteInput],
    opts: &SyncOptions,
) -> Result<SyncBatchResult, String> {
    if notes.is_empty() {
        return Err("syncNoteBatch requires a non-empty notes array.".to_string());
    }
    let ctx = resolve_repo_context(repo_path, overrides);
    if !opts.allow_inside_repo && is_sub_path(&ctx.repo_root, &ctx.atlas_dir) {
        return Err(format!(
            "Zero-footprint guard: refusing to write Atlas ({}) inside repository ({}).",
            ctx.atlas_dir.display(),
            ctx.repo_root.display()
        ));
    }

    let today = Utc::now().format("%Y-%m-%d").to_string();
    let head = get_head_short_sha(&ctx.repo_root);

    let mut results = Vec::with_capacity(notes.len());
    let mut created = 0;
    let mut updated = 0;
    let mut skipped = 0;

    for note in notes {
        let res = write_note_with_context(&ctx, &head, &today, note, opts)?;
        match res.action.as_str() {
            "created" => created += 1,
            "updated" => updated += 1,
            _ => skipped += 1,
        }
        results.push(res);
    }

    let known = collect_known_note_keys(&ctx.repo_atlas_dir, &ctx.concepts_dir);
    let mut unresolved = Vec::new();
    for res in &mut results {
        let bad: Vec<String> = res
            .links
            .iter()
            .filter(|l| !known.contains(&normalize_key(l)))
            .cloned()
            .collect();
        let rel = rel_posix(&ctx.repo_atlas_dir, &res.note_path);
        for l in &bad {
            unresolved.push(UnresolvedLinkItem {
                note: rel.clone(),
                link: l.clone(),
            });
        }
        res.unresolved_links = bad;
    }

    Ok(SyncBatchResult {
        repo_slug: ctx.repo_slug,
        language: ctx.language,
        total: results.len(),
        counts: BatchCounts {
            created,
            updated,
            skipped,
        },
        results,
        unresolved_links: unresolved,
    })
}
