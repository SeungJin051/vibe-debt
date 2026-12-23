//! Deterministic Atlas health & integrity validator (`vibe-debt check`).

use crate::config::{resolve_repo_context, ContextOverrides, RepoContext};
use crate::frontmatter::{
    extract_file_line_anchors, extract_guardrails, extract_title, extract_wikilinks,
    parse_frontmatter, split_auto_block, AUTO_END_MARKER, AUTO_START_MARKER,
};
use crate::secrets::detect_secrets;
use crate::shared::{
    count_file_lines, is_valid_note_type, is_valid_status, normalize_key, rel_posix, walk_markdown,
};
use crate::sync::collect_known_note_keys;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckIssue {
    pub code: String,
    pub note: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnrichmentStats {
    pub ai_count: usize,
    pub bootstrap_count: usize,
    pub total_notes: usize,
    pub percent: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckReport {
    pub ok: bool,
    pub strict: bool,
    pub repo_root: PathBuf,
    pub repo_slug: String,
    pub repo_atlas_dir: PathBuf,
    pub total_notes: usize,
    pub enrichment: EnrichmentStats,
    pub error_count: usize,
    pub warning_count: usize,
    pub errors: Vec<CheckIssue>,
    pub warnings: Vec<CheckIssue>,
}

struct ParsedMeta {
    rel_note: String,
    slug_key: String,
    rel_key: String,
    title: String,
    note_type: String,
    generated_by: String,
    links: Vec<String>,
}

pub fn check_atlas(
    repo_path: &Path,
    overrides: &ContextOverrides,
    provided_ctx: Option<&RepoContext>,
    strict: bool,
    max_notes: usize,
) -> CheckReport {
    let owned_ctx;
    let ctx = match provided_ctx {
        Some(c) => c,
        None => {
            owned_ctx = resolve_repo_context(repo_path, overrides);
            &owned_ctx
        }
    };

    let note_files = walk_markdown(&ctx.repo_atlas_dir);
    let known_keys = collect_known_note_keys(&ctx.repo_atlas_dir, &ctx.concepts_dir);

    let mut errors = Vec::new();
    let mut warnings = Vec::new();
    let mut exists_cache: HashMap<String, bool> = HashMap::new();
    let mut line_cache: HashMap<String, i64> = HashMap::new();
    let mut guardrail_owners: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
    let mut parsed_notes = Vec::new();

    for note_path in &note_files {
        let rel_note = rel_posix(&ctx.repo_atlas_dir, note_path);
        let slug = note_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("note");
        let Ok(raw) = fs::read_to_string(note_path) else {
            continue;
        };
        let parsed = parse_frontmatter(&raw);
        let title = extract_title(&parsed.body, slug);

        if !parsed.has_frontmatter {
            errors.push(CheckIssue {
                code: "missing_frontmatter".to_string(),
                note: rel_note.clone(),
                target: None,
                line: None,
                message: "Missing YAML frontmatter block.".to_string(),
            });
        }

        let note_type = parsed
            .data
            .get("vibedebt_type")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if !is_valid_note_type(&note_type) {
            let shown = if note_type.is_empty() { "(empty)" } else { &note_type };
            errors.push(CheckIssue {
                code: "invalid_type".to_string(),
                note: rel_note.clone(),
                target: None,
                line: None,
                message: format!("Invalid or missing vibedebt_type \"{shown}\"."),
            });
        }

        let status = parsed
            .data
            .get("status")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if !status.is_empty() && !is_valid_status(status) {
            errors.push(CheckIssue {
                code: "invalid_status".to_string(),
                note: rel_note.clone(),
                target: None,
                line: None,
                message: format!("Invalid status \"{status}\" (expected \"draft\" or \"verified\")."),
            });
        }

        let auto_parts = split_auto_block(&parsed.body);
        if auto_parts.is_none() {
            errors.push(CheckIssue {
                code: "broken_markers".to_string(),
                note: rel_note.clone(),
                target: None,
                line: None,
                message: format!("Missing or malformed {AUTO_START_MARKER} / {AUTO_END_MARKER} markers."),
            });
        }

        let source_files = parsed
            .data
            .get("source_files")
            .map(|v| v.as_list())
            .unwrap_or_default();
        for rel_file in &source_files {
            let ex = *exists_cache
                .entry(rel_file.clone())
                .or_insert_with(|| ctx.repo_root.join(rel_file).exists());
            if !ex {
                errors.push(CheckIssue {
                    code: "missing_source_file".to_string(),
                    note: rel_note.clone(),
                    target: Some(rel_file.clone()),
                    line: None,
                    message: format!("source_files entry does not exist in repo: {rel_file}"),
                });
            }
        }

        let auto_text = auto_parts
            .as_ref()
            .map(|p| p.auto.as_str())
            .unwrap_or(&parsed.body);
        for anchor in extract_file_line_anchors(auto_text) {
            let max_line = *line_cache.entry(anchor.file.clone()).or_insert_with(|| {
                let p = ctx.repo_root.join(&anchor.file);
                if p.exists() {
                    count_file_lines(&p)
                } else {
                    -1
                }
            });
            if max_line > 0 && (anchor.line as i64) > max_line {
                errors.push(CheckIssue {
                    code: "drifted_line_anchor".to_string(),
                    note: rel_note.clone(),
                    target: Some(format!("{}:{}", anchor.file, anchor.line)),
                    line: None,
                    message: format!(
                        "Line anchor {}:{} exceeds file length ({} lines).",
                        anchor.file, anchor.line, max_line
                    ),
                });
            }
        }

        let links = extract_wikilinks(&raw);
        for link in &links {
            if !known_keys.contains(&normalize_key(link)) {
                errors.push(CheckIssue {
                    code: "unresolved_wikilink".to_string(),
                    note: rel_note.clone(),
                    target: Some(link.clone()),
                    line: None,
                    message: format!("Unresolved wikilink [[{link}]]."),
                });
            }
        }

        for f in detect_secrets(&raw) {
            errors.push(CheckIssue {
                code: "secret_detected".to_string(),
                note: rel_note.clone(),
                target: None,
                line: Some(f.line),
                message: format!("Potential secret ({}) at line {}: {}", f.id, f.line, f.preview),
            });
        }

        for g in extract_guardrails(&parsed.body) {
            let norm = g.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
            if !norm.is_empty() {
                guardrail_owners
                    .entry(norm)
                    .or_default()
                    .push((rel_note.clone(), g));
            }
        }

        let generated_by = parsed
            .data
            .get("generated_by")
            .and_then(|v| v.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("ai")
            .to_string();

        parsed_notes.push(ParsedMeta {
            rel_note: rel_note.clone(),
            slug_key: normalize_key(slug),
            rel_key: normalize_key(&rel_note),
            title,
            note_type,
            generated_by,
            links: links.iter().map(|l| normalize_key(l)).collect(),
        });
    }

    let mut incoming: HashMap<String, usize> = HashMap::new();
    for n in &parsed_notes {
        for tgt in &n.links {
            *incoming.entry(tgt.clone()).or_insert(0) += 1;
        }
    }

    let module_notes: Vec<&ParsedMeta> = parsed_notes.iter().filter(|n| n.note_type == "module").collect();
    for m in &module_notes {
        let inc = incoming.get(&m.slug_key).copied().unwrap_or(0)
            + incoming.get(&m.rel_key).copied().unwrap_or(0);
        if inc == 0 && m.links.is_empty() {
            warnings.push(CheckIssue {
                code: "orphan_module".to_string(),
                note: m.rel_note.clone(),
                target: None,
                line: None,
                message: format!("Orphan module \"{}\" has no incoming or outgoing [[Wikilinks]].", m.title),
            });
        }
    }

    if module_notes.len() > 30 {
        warnings.push(CheckIssue {
            code: "module_density_high".to_string(),
            note: "modules/".to_string(),
            target: None,
            line: None,
            message: format!("Anti-spaghetti warning: {} module notes exceed recommended cap (<= 30). Group related files into logical modules.", module_notes.len()),
        });
    }

    let cap = if max_notes > 0 { max_notes } else { 24 };
    if parsed_notes.len() > cap {
        warnings.push(CheckIssue {
            code: "too_many_notes".to_string(),
            note: ctx.repo_slug.clone(),
            target: None,
            line: None,
            message: format!("Atlas has {} notes (recommended cap <= {cap}). Enrich existing notes in place instead of spawning more sub-flows.", parsed_notes.len()),
        });
    }

    for owners in guardrail_owners.values() {
        if owners.len() > 1 {
            let notes_joined = owners.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>().join(", ");
            warnings.push(CheckIssue {
                code: "duplicate_guardrail".to_string(),
                note: notes_joined,
                target: None,
                line: None,
                message: format!("Duplicate guardrail appears in {} notes: \"{}\"", owners.len(), owners[0].1),
            });
        }
    }

    let ai_count = parsed_notes.iter().filter(|n| n.generated_by != "bootstrap").count();
    let total = parsed_notes.len();
    let bootstrap_count = total - ai_count;
    let percent = if total > 0 {
        ((ai_count as f64 / total as f64) * 100.0).round() as usize
    } else {
        0
    };

    let ok = errors.is_empty() && (!strict || warnings.is_empty());

    CheckReport {
        ok,
        strict,
        repo_root: ctx.repo_root.clone(),
        repo_slug: ctx.repo_slug.clone(),
        repo_atlas_dir: ctx.repo_atlas_dir.clone(),
        total_notes: note_files.len(),
        enrichment: EnrichmentStats {
            ai_count,
            bootstrap_count,
            total_notes: total,
            percent,
        },
        error_count: errors.len(),
        warning_count: warnings.len(),
        errors,
        warnings,
    }
}

pub fn format_check_report(report: &CheckReport) -> String {
    let mut lines = vec![
        format!("vibe-debt check — {} ({} notes)", report.repo_slug, report.total_notes),
        format!(
            "Status: {} ({} error(s), {} warning(s){})",
            if report.ok { "PASS" } else { "FAIL" },
            report.error_count,
            report.warning_count,
            if report.strict { ", strict" } else { "" }
        ),
        format!(
            "Enrichment: {}/{} AI-enriched ({}%){}",
            report.enrichment.ai_count,
            report.enrichment.total_notes,
            report.enrichment.percent,
            if report.enrichment.bootstrap_count > 0 {
                format!(", {} skeleton", report.enrichment.bootstrap_count)
            } else {
                String::new()
            }
        ),
    ];
    if !report.errors.is_empty() {
        lines.push(String::new());
        lines.push("Errors:".to_string());
        for e in &report.errors {
            lines.push(format!("  [ERR:{}] {} — {}", e.code, e.note, e.message));
        }
    }
    if !report.warnings.is_empty() {
        lines.push(String::new());
        lines.push("Warnings:".to_string());
        for w in &report.warnings {
            lines.push(format!("  [WARN:{}] {} — {}", w.code, w.note, w.message));
        }
    }
    lines.join("\n")
}
