//! Lightweight git CLI helpers (no libgit2/OpenSSL static linking for clean cross-compilation).

use regex::Regex;
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize)]
pub struct FileHotspot {
    pub file: String,
    pub touches: usize,
    pub commits: usize,
}

#[derive(Debug, Clone)]
pub struct DiffCheckResult {
    pub valid: bool,
    pub files: Vec<String>,
}

fn run_git(args: &[&str], cwd: &Path) -> Result<String, String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn run_git_raw(args: &[&str], cwd: &Path) -> Result<String, String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

fn split_lines(out: &str) -> Vec<String> {
    out.lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .map(|l| l.to_string())
        .collect()
}

pub fn get_repo_root(cwd: &Path) -> Option<PathBuf> {
    if !cwd.exists() {
        return None;
    }
    run_git(&["rev-parse", "--show-toplevel"], cwd)
        .ok()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

pub fn get_head_short_sha(cwd: &Path) -> String {
    run_git(&["rev-parse", "--short", "HEAD"], cwd).unwrap_or_default()
}

pub fn get_remote_origin_url(cwd: &Path) -> String {
    run_git(&["remote", "get-url", "origin"], cwd).unwrap_or_default()
}

pub fn sanitize_slug(input: &str) -> String {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"[^a-z0-9._-]+").unwrap());
    let lowered = input.to_lowercase();
    let replaced = re.replace_all(&lowered, "-");
    let trimmed = replaced.trim_matches('-');
    if trimmed.is_empty() {
        "repo".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn derive_repo_slug(repo_root: &Path, remote_url: &str) -> String {
    if !remote_url.is_empty() {
        static STRIP_PROTO: OnceLock<Regex> = OnceLock::new();
        let re = STRIP_PROTO.get_or_init(|| {
            Regex::new(r"(?i)^(?:git@[^:]+:|https?://[^/]+/|ssh://[^/]+/)").unwrap()
        });
        let no_git = remote_url
            .strip_suffix(".git")
            .or_else(|| remote_url.strip_suffix(".GIT"))
            .unwrap_or(remote_url);
        let cleaned = re.replace(no_git, "");
        let parts: Vec<&str> = cleaned.split('/').filter(|s| !s.is_empty()).collect();
        if !parts.is_empty() {
            let tail = if parts.len() >= 2 {
                format!("{}--{}", parts[parts.len() - 2], parts[parts.len() - 1])
            } else {
                parts[0].to_string()
            };
            return sanitize_slug(&tail);
        }
    }
    let base = repo_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("repo");
    sanitize_slug(base)
}

pub fn get_diff_files_since_checked(
    cwd: &Path,
    from_commit: &str,
    ignore_whitespace: bool,
) -> DiffCheckResult {
    if from_commit.is_empty() {
        return DiffCheckResult {
            valid: false,
            files: vec![],
        };
    }
    let range = format!("{from_commit}..HEAD");
    let res = if ignore_whitespace {
        run_git(&["diff", "-w", "--name-only", &range], cwd)
    } else {
        run_git(&["diff", "--name-only", &range], cwd)
    };
    match res {
        Ok(out) => DiffCheckResult {
            valid: true,
            files: split_lines(&out),
        },
        Err(_) => DiffCheckResult {
            valid: false,
            files: vec![],
        },
    }
}

pub fn get_working_tree_changed_files(cwd: &Path, ignore_whitespace: bool) -> Vec<String> {
    let Ok(out) = run_git_raw(&["status", "--porcelain", "--untracked-files=normal"], cwd) else {
        return vec![];
    };
    if out.trim().is_empty() {
        return vec![];
    }

    let non_ws_tracked: Option<HashSet<String>> = if ignore_whitespace {
        run_git(&["diff", "-w", "--name-only", "HEAD"], cwd)
            .ok()
            .map(|s| split_lines(&s).into_iter().collect())
    } else {
        None
    };

    let mut files = HashSet::new();
    for line in out.lines() {
        if line.len() < 4 || !line.is_char_boundary(2) || !line.is_char_boundary(3) {
            continue;
        }
        let status = &line[..2];
        let file_part = line[3..].trim();
        let target_raw = if let Some(idx) = file_part.find(" -> ") {
            &file_part[idx + 4..]
        } else {
            file_part
        };
        let target = target_raw.trim_matches('"');
        if target.is_empty() {
            continue;
        }
        let is_pure_modify = status == " M" || status == "M " || status == "MM";
        if ignore_whitespace && is_pure_modify {
            if let Some(ref set) = non_ws_tracked {
                if !set.contains(target) {
                    continue;
                }
            }
        }
        files.insert(target.to_string());
    }
    let mut out_vec: Vec<String> = files.into_iter().collect();
    out_vec.sort();
    out_vec
}

fn get_log_file_lines(cwd: &Path, commit_count: usize) -> Vec<String> {
    let n = commit_count.to_string();
    run_git(&["log", "-n", &n, "--name-only", "--pretty=format:"], cwd)
        .map(|s| split_lines(&s))
        .unwrap_or_default()
}

pub fn get_recently_committed_files(cwd: &Path, commit_count: usize) -> Vec<String> {
    let set: HashSet<String> = get_log_file_lines(cwd, commit_count).into_iter().collect();
    let mut v: Vec<String> = set.into_iter().collect();
    v.sort();
    v
}

pub fn get_file_hotspots(cwd: &Path, commit_count: usize, limit: usize) -> Vec<FileHotspot> {
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for f in get_log_file_lines(cwd, commit_count) {
        *counts.entry(f).or_insert(0) += 1;
    }
    let mut entries: Vec<(String, usize)> = counts.into_iter().collect();
    entries.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    entries
        .into_iter()
        .take(limit)
        .map(|(file, touches)| FileHotspot {
            file,
            touches,
            commits: touches,
        })
        .collect()
}

pub fn list_repo_files_fast(cwd: &Path) -> Option<Vec<String>> {
    let out = run_git(&["ls-files", "--cached", "--others", "--exclude-standard"], cwd).ok()?;
    let files = split_lines(&out);
    if files.is_empty() {
        None
    } else {
        Some(files)
    }
}
