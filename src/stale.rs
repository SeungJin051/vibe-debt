//! Git-backed staleness & line-anchor drift detector (`vibe-debt status` / `stale`).

use crate::config::{resolve_repo_context, ContextOverrides, RepoContext};
use crate::frontmatter::{
    extract_file_line_anchors, extract_title, parse_frontmatter, split_auto_block, FrontmatterData,
};
use crate::git::{
    get_diff_files_since_checked, get_head_short_sha, get_recently_committed_files,
    get_working_tree_changed_files,
};
use crate::shared::{count_file_lines, rel_posix, walk_markdown};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct PreloadedNote {
    pub note_path: PathBuf,
    pub data: FrontmatterData,
    pub body: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriftedAnchor {
    pub file: String,
    pub line: usize,
    pub max_line: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StaleNoteRecord {
    pub note_path: PathBuf,
    pub relative_path: String,
    #[serde(rename = "type")]
    pub note_type: String,
    pub title: String,
    pub source_commit: String,
    pub source_files: Vec<String>,
    pub changed_files: Vec<String>,
    pub missing_files: Vec<String>,
    pub drifted_anchors: Vec<DriftedAnchor>,
    pub reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StaleReport {
    pub configured: bool,
    pub repo_root: PathBuf,
    pub repo_slug: String,
    pub repo_atlas_dir: PathBuf,
    pub head_commit: String,
    pub total_notes: usize,
    pub stale_count: usize,
    pub stale_notes: Vec<StaleNoteRecord>,
    pub fresh_notes: Vec<StaleNoteRecord>,
    pub unmapped_changed_files: Vec<String>,
}

pub fn check_stale(
    repo_path: &Path,
    overrides: &ContextOverrides,
    provided_ctx: Option<&RepoContext>,
    preloaded_notes: Option<&[PreloadedNote]>,
    include_unmapped: bool,
    ignore_whitespace: bool,
    recent_commit_window: usize,
) -> StaleReport {
    let owned_ctx;
    let ctx = match provided_ctx {
        Some(c) => c,
        None => {
            owned_ctx = resolve_repo_context(repo_path, overrides);
            &owned_ctx
        }
    };

    let head_commit = get_head_short_sha(&ctx.repo_root);
    let working_tree: HashSet<String> = get_working_tree_changed_files(&ctx.repo_root, ignore_whitespace)
        .into_iter()
        .collect();

    let recent_files: HashSet<String> = if include_unmapped {
        let mut s = working_tree.clone();
        s.extend(get_recently_committed_files(&ctx.repo_root, recent_commit_window));
        s
    } else {
        HashSet::new()
    };

    let loaded_owned: Vec<PreloadedNote>;
    let entries: &[PreloadedNote] = match preloaded_notes {
        Some(p) => p,
        None => {
            loaded_owned = walk_markdown(&ctx.repo_atlas_dir)
                .into_iter()
                .filter_map(|p| {
                    let raw = fs::read_to_string(&p).ok()?;
                    let parsed = parse_frontmatter(&raw);
                    Some(PreloadedNote {
                        note_path: p,
                        data: parsed.data,
                        body: parsed.body,
                    })
                })
                .collect();
            &loaded_owned
        }
    };

    let mut diff_cache: HashMap<String, (bool, HashSet<String>)> = HashMap::new();
    let mut exists_cache: HashMap<String, bool> = HashMap::new();
    let mut line_cache: HashMap<String, i64> = HashMap::new();
    let mut mapped_files: HashSet<String> = HashSet::new();

    let mut file_exists = |rel: &str| -> bool {
        if let Some(&v) = exists_cache.get(rel) {
            return v;
        }
        let ex = ctx.repo_root.join(rel).exists();
        exists_cache.insert(rel.to_string(), ex);
        ex
    };

    let mut stale_notes = Vec::new();
    let mut fresh_notes = Vec::new();

    for entry in entries {
        let rel_note = rel_posix(&ctx.repo_atlas_dir, &entry.note_path);
        let fallback_title = entry
            .note_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("note");
        let title = extract_title(&entry.body, fallback_title);
        let source_files = entry
            .data
            .get("source_files")
            .map(|v| v.as_list())
            .unwrap_or_default();
        let source_commit = entry
            .data
            .get("source_commit")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        for f in &source_files {
            mapped_files.insert(f.clone());
        }

        let missing_files: Vec<String> = source_files
            .iter()
            .filter(|f| !file_exists(f))
            .cloned()
            .collect();

        let mut committed_changes = Vec::new();
        let mut commit_unknown = false;
        if !source_commit.is_empty() && !head_commit.is_empty() && source_commit != head_commit {
            let (valid, files) = diff_cache.entry(source_commit.clone()).or_insert_with(|| {
                let res = get_diff_files_since_checked(&ctx.repo_root, &source_commit, ignore_whitespace);
                (res.valid, res.files.into_iter().collect())
            });
            if !*valid {
                commit_unknown = true;
            } else {
                for f in &source_files {
                    if files.contains(f) {
                        committed_changes.push(f.clone());
                    }
                }
            }
        }

        let mut changed_set = HashSet::new();
        let mut changed_files = Vec::new();
        for f in committed_changes
            .into_iter()
            .chain(source_files.iter().filter(|f| working_tree.contains(*f)).cloned())
        {
            if changed_set.insert(f.clone()) {
                changed_files.push(f);
            }
        }

        let auto_block = split_auto_block(&entry.body)
            .map(|p| p.auto)
            .unwrap_or_else(|| entry.body.clone());
        let anchors = extract_file_line_anchors(&auto_block);
        let mut drifted_anchors = Vec::new();
        for a in anchors {
            let max_line = *line_cache.entry(a.file.clone()).or_insert_with(|| {
                let p = ctx.repo_root.join(&a.file);
                if p.exists() {
                    count_file_lines(&p)
                } else {
                    -1
                }
            });
            if max_line > 0 && (a.line as i64) > max_line {
                drifted_anchors.push(DriftedAnchor {
                    file: a.file,
                    line: a.line,
                    max_line,
                });
            }
        }

        let mut reasons = Vec::new();
        if !missing_files.is_empty() {
            reasons.push("deleted_source_files".to_string());
        }
        if !changed_files.is_empty() {
            reasons.push("modified_source_files".to_string());
        }
        if !drifted_anchors.is_empty() {
            reasons.push("drifted_line_anchors".to_string());
        }
        if commit_unknown && !source_files.is_empty() {
            reasons.push("unknown_source_commit".to_string());
        }

        let rec = StaleNoteRecord {
            note_path: entry.note_path.clone(),
            relative_path: rel_note,
            note_type: entry
                .data
                .get("vibedebt_type")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string(),
            title,
            source_commit,
            source_files,
            changed_files,
            missing_files,
            drifted_anchors,
            reasons: reasons.clone(),
        };

        if reasons.is_empty() {
            fresh_notes.push(rec);
        } else {
            stale_notes.push(rec);
        }
    }

    let mut unmapped: Vec<String> = if include_unmapped {
        recent_files
            .into_iter()
            .filter(|f| !mapped_files.contains(f) && file_exists(f))
            .collect()
    } else {
        vec![]
    };
    unmapped.sort();

    StaleReport {
        configured: ctx.configured,
        repo_root: ctx.repo_root.clone(),
        repo_slug: ctx.repo_slug.clone(),
        repo_atlas_dir: ctx.repo_atlas_dir.clone(),
        head_commit,
        total_notes: entries.len(),
        stale_count: stale_notes.len(),
        stale_notes,
        fresh_notes,
        unmapped_changed_files: unmapped,
    }
}
