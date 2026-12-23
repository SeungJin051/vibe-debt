//! Shared constants and filesystem helpers for vibe-debt.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub const VALID_NOTE_TYPES: &[&str] = &[
    "architecture",
    "flow",
    "module",
    "infra",
    "schema",
    "pipeline",
    "concept",
];

pub const VALID_STATUSES: &[&str] = &["draft", "verified"];

pub const ATLAS_SUBDIRS: &[&str] = &["flows", "modules", "infra", "schemas", "pipelines"];

pub fn is_valid_note_type(ty: &str) -> bool {
    VALID_NOTE_TYPES.contains(&ty)
}

pub fn is_valid_status(status: &str) -> bool {
    VALID_STATUSES.contains(&status)
}

pub fn type_subdir(note_type: &str) -> Option<&'static str> {
    match note_type {
        "flow" => Some("flows"),
        "module" => Some("modules"),
        "infra" => Some("infra"),
        "schema" => Some("schemas"),
        "pipeline" => Some("pipelines"),
        _ => None,
    }
}

pub fn normalize_key(value: &str) -> String {
    let lower = value.trim().to_lowercase();
    lower
        .strip_suffix(".md")
        .unwrap_or(&lower)
        .trim()
        .to_string()
}

/// Safely slice a UTF-8 string to at most `max_bytes` without ever splitting a multibyte character.
pub fn floor_utf8_slice(s: &str, max_bytes: usize) -> &str {
    let mut end = s.len().min(max_bytes);
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    &s[..end]
}

pub fn split_csv(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

pub fn to_posix_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

pub fn rel_posix(base: &Path, target: &Path) -> String {
    match target.strip_prefix(base) {
        Ok(rel) => to_posix_path(rel),
        Err(_) => to_posix_path(target),
    }
}

/// Recursively collect sorted `.md` files under `dir`.
pub fn walk_markdown(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if !dir.exists() {
        return out;
    }
    let mut stack = vec![dir.to_path_buf()];
    while let Some(curr) = stack.pop() {
        let Ok(entries) = fs::read_dir(&curr) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_dir() {
                stack.push(path);
            } else if ft.is_file() && path.extension().and_then(|e| e.to_str()) == Some("md") {
                out.push(path);
            }
        }
    }
    out.sort();
    out
}

/// Fast newline byte count matching JS `text.split('\n').length` semantics (-1 if unreadable).
pub fn count_file_lines(path: &Path) -> i64 {
    let Ok(bytes) = fs::read(path) else {
        return -1;
    };
    let mut lines: i64 = 1;
    for &b in &bytes {
        if b == b'\n' {
            lines += 1;
        }
    }
    lines
}

/// Fast mtime+size fingerprint of all markdown files across given directories.
pub fn compute_markdown_fingerprint(dirs: &[&Path]) -> String {
    let mut parts = Vec::new();
    for dir in dirs {
        if !dir.exists() {
            continue;
        }
        for file in walk_markdown(dir) {
            if let Ok(meta) = fs::metadata(&file) {
                let mtime_ms = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis())
                    .unwrap_or(0);
                parts.push(format!("{}:{}:{}", file.display(), mtime_ms, meta.len()));
            }
        }
    }
    parts.join("|")
}
