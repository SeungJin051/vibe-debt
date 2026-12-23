//! Global config manager (~/.vibedebt/config.json).
//! Enforces zero-footprint guard so Atlas directories never live inside a team repo.

use crate::git::{derive_repo_slug, get_remote_origin_url, get_repo_root};
use crate::shared::ATLAS_SUBDIRS;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoEntry {
    pub slug: String,
    pub atlas_dir: String,
    #[serde(default = "default_lang")]
    pub language: String,
    #[serde(default = "default_editor")]
    pub editor_scheme: String,
    #[serde(default)]
    pub remote_url: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalConfig {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default = "default_atlas_dir_string")]
    pub default_atlas_dir: String,
    #[serde(default = "default_lang")]
    pub default_language: String,
    #[serde(default = "default_editor")]
    pub editor_scheme: String,
    #[serde(default)]
    pub repos: BTreeMap<String, RepoEntry>,
}

fn default_version() -> u32 {
    1
}
fn default_lang() -> String {
    "en".to_string()
}
fn default_editor() -> String {
    "vscode".to_string()
}
fn default_atlas_dir_string() -> String {
    get_default_atlas_dir().to_string_lossy().to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoContext {
    pub configured: bool,
    pub repo_root: PathBuf,
    pub repo_slug: String,
    pub language: String,
    pub editor_scheme: String,
    pub atlas_dir: PathBuf,
    pub repo_atlas_dir: PathBuf,
    pub concepts_dir: PathBuf,
}

#[derive(Debug, Clone, Default)]
pub struct ContextOverrides {
    pub atlas_dir: Option<String>,
    pub repo_slug: Option<String>,
    pub language: Option<String>,
    pub editor_scheme: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InitResult {
    pub config_path: PathBuf,
    pub repo_root: PathBuf,
    pub repo_slug: String,
    pub language: String,
    pub editor_scheme: String,
    pub atlas_dir: PathBuf,
    pub repo_atlas_dir: PathBuf,
}

pub fn home_dir() -> PathBuf {
    dirs::home_dir().unwrap_or_else(|| PathBuf::from("."))
}

pub fn get_vibedebt_home() -> PathBuf {
    if let Ok(custom) = env::var("VIBEDEBT_HOME") {
        if !custom.trim().is_empty() {
            return resolve_path(&expand_home(&custom));
        }
    }
    home_dir().join(".vibedebt")
}

pub fn get_config_path() -> PathBuf {
    get_vibedebt_home().join("config.json")
}

pub fn get_default_atlas_dir() -> PathBuf {
    get_vibedebt_home().join("atlas")
}

pub fn expand_home(input: &str) -> PathBuf {
    if input == "~" {
        return home_dir();
    }
    if let Some(rest) = input.strip_prefix("~/") {
        return home_dir().join(rest);
    }
    PathBuf::from(input)
}

pub fn normalize_path(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push(comp);
                }
            }
            other => out.push(other),
        }
    }
    out
}

pub fn resolve_path(path: &Path) -> PathBuf {
    if path.is_absolute() {
        normalize_path(path)
    } else {
        let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        normalize_path(&cwd.join(path))
    }
}

pub fn is_sub_path(parent: &Path, child: &Path) -> bool {
    let p = resolve_path(parent);
    let c = resolve_path(child);
    let p_real = fs::canonicalize(&p).unwrap_or(p);
    let c_real = fs::canonicalize(&c).unwrap_or(c);
    c_real == p_real || c_real.starts_with(&p_real)
}

pub fn normalize_language(lang: Option<&str>, fallback: &str) -> String {
    match lang.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(s) if s.to_lowercase().starts_with("ko") => "ko".to_string(),
        Some(_) => "en".to_string(),
        None => {
            if fallback.to_lowercase().starts_with("ko") {
                "ko".to_string()
            } else {
                "en".to_string()
            }
        }
    }
}

pub fn normalize_editor_scheme(scheme: Option<&str>, fallback: &str) -> String {
    match scheme.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(s) => {
            let cleaned: String = s
                .to_lowercase()
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'))
                .collect();
            if cleaned.is_empty() {
                fallback.to_string()
            } else {
                cleaned
            }
        }
        None => fallback.to_string(),
    }
}

pub fn load_config() -> GlobalConfig {
    let path = get_config_path();
    let Ok(raw) = fs::read_to_string(&path) else {
        return GlobalConfig {
            version: 1,
            default_atlas_dir: default_atlas_dir_string(),
            default_language: "en".to_string(),
            editor_scheme: "vscode".to_string(),
            repos: BTreeMap::new(),
        };
    };
    match serde_json::from_str::<GlobalConfig>(&raw) {
        Ok(mut cfg) => {
            cfg.default_language = normalize_language(Some(&cfg.default_language), "en");
            cfg.editor_scheme = normalize_editor_scheme(Some(&cfg.editor_scheme), "vscode");
            if cfg.default_atlas_dir.is_empty() {
                cfg.default_atlas_dir = default_atlas_dir_string();
            }
            cfg
        }
        Err(_) => GlobalConfig {
            version: 1,
            default_atlas_dir: default_atlas_dir_string(),
            default_language: "en".to_string(),
            editor_scheme: "vscode".to_string(),
            repos: BTreeMap::new(),
        },
    }
}

pub fn save_config(cfg: &GlobalConfig) -> Result<PathBuf, String> {
    let config_path = get_config_path();
    if let Some(parent) = config_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp_path = config_path.with_extension(format!(
        "json.{}.{}.tmp",
        std::process::id(),
        Utc::now().timestamp_millis()
    ));
    let body = format!(
        "{}\n",
        serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?
    );
    fs::write(&tmp_path, body).map_err(|e| e.to_string())?;
    fs::rename(&tmp_path, &config_path).map_err(|e| e.to_string())?;
    Ok(config_path)
}

pub fn init_repo_config(
    repo_path: &Path,
    atlas_dir: Option<&str>,
    slug: Option<&str>,
    language: Option<&str>,
    editor_scheme: Option<&str>,
    allow_inside_repo: bool,
) -> Result<InitResult, String> {
    let resolved_input = resolve_path(&expand_home(&repo_path.to_string_lossy()));
    let repo_root = get_repo_root(&resolved_input).unwrap_or(resolved_input);
    let slug_str = slug.map(|s| s.trim()).filter(|s| !s.is_empty());
    let remote_url = if slug_str.is_some() {
        String::new()
    } else {
        get_remote_origin_url(&repo_root)
    };

    let mut cfg = load_config();
    let atlas_raw = atlas_dir
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| cfg.default_atlas_dir.clone());
    let resolved_atlas = resolve_path(&expand_home(&atlas_raw));

    if !allow_inside_repo && is_sub_path(&repo_root, &resolved_atlas) {
        return Err(format!(
            "Zero-footprint guard: Atlas directory ({}) must live outside the repository ({}). Pass --allow-inside-repo to override.",
            resolved_atlas.display(),
            repo_root.display()
        ));
    }

    let repo_slug = slug_str
        .map(|s| s.to_string())
        .unwrap_or_else(|| derive_repo_slug(&repo_root, &remote_url));
    let resolved_lang = normalize_language(language, &cfg.default_language);
    let resolved_editor = normalize_editor_scheme(editor_scheme, &cfg.editor_scheme);

    let key = repo_root.to_string_lossy().to_string();
    cfg.repos.insert(
        key,
        RepoEntry {
            slug: repo_slug.clone(),
            atlas_dir: resolved_atlas.to_string_lossy().to_string(),
            language: resolved_lang.clone(),
            editor_scheme: resolved_editor.clone(),
            remote_url,
            updated_at: Utc::now().to_rfc3339(),
        },
    );

    let config_path = save_config(&cfg)?;
    let repo_atlas_dir = resolved_atlas.join("repos").join(&repo_slug);
    for sub in ATLAS_SUBDIRS {
        fs::create_dir_all(repo_atlas_dir.join(sub)).map_err(|e| e.to_string())?;
    }
    fs::create_dir_all(resolved_atlas.join("concepts")).map_err(|e| e.to_string())?;

    Ok(InitResult {
        config_path,
        repo_root,
        repo_slug,
        language: resolved_lang,
        editor_scheme: resolved_editor,
        atlas_dir: resolved_atlas,
        repo_atlas_dir,
    })
}

pub fn resolve_repo_context(cwd: &Path, overrides: &ContextOverrides) -> RepoContext {
    let resolved_cwd = resolve_path(&expand_home(&cwd.to_string_lossy()));
    let repo_root = get_repo_root(&resolved_cwd).unwrap_or(resolved_cwd);
    let cfg = load_config();
    let entry = cfg.repos.get(&repo_root.to_string_lossy().to_string());

    let atlas_dir = overrides
        .atlas_dir
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| resolve_path(&expand_home(s)))
        .or_else(|| entry.map(|e| resolve_path(&expand_home(&e.atlas_dir))))
        .unwrap_or_else(|| resolve_path(&expand_home(&cfg.default_atlas_dir)));

    let repo_slug = overrides
        .repo_slug
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .or_else(|| entry.map(|e| e.slug.clone()))
        .unwrap_or_else(|| {
            let remote = entry
                .map(|e| e.remote_url.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| get_remote_origin_url(&repo_root));
            derive_repo_slug(&repo_root, &remote)
        });

    let fallback_lang = entry
        .map(|e| e.language.as_str())
        .unwrap_or(&cfg.default_language);
    let language = normalize_language(overrides.language.as_deref(), fallback_lang);

    let fallback_editor = entry
        .map(|e| e.editor_scheme.as_str())
        .unwrap_or(&cfg.editor_scheme);
    let editor_scheme = normalize_editor_scheme(overrides.editor_scheme.as_deref(), fallback_editor);

    let repo_atlas_dir = atlas_dir.join("repos").join(&repo_slug);
    let configured = entry.is_some() || repo_atlas_dir.exists();
    let concepts_dir = atlas_dir.join("concepts");

    RepoContext {
        configured,
        repo_root,
        repo_slug,
        language,
        editor_scheme,
        atlas_dir,
        repo_atlas_dir,
        concepts_dir,
    }
}
