//! Self-updater (`vibe-debt update`): checks GitHub Releases, replaces the current binary
//! atomically, and refreshes embedded AI agent skills via `vibe-debt setup`.

use crate::shared::VERSION;
use serde::Serialize;
use serde_json::Value;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

const REPO: &str = "SeungJin051/vibe-debt";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateResult {
    pub current_version: String,
    pub latest_version: String,
    pub target: String,
    pub updated: bool,
    pub check_only: bool,
    pub executable: PathBuf,
    pub setup_refreshed: bool,
}

pub fn current_target_spec() -> Result<(&'static str, &'static str, &'static str), String> {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    return Ok(("aarch64-apple-darwin", "", "tar.gz"));

    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    return Ok(("x86_64-apple-darwin", "", "tar.gz"));

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    return Ok(("x86_64-unknown-linux-gnu", "", "tar.gz"));

    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    return Ok(("aarch64-unknown-linux-gnu", "", "tar.gz"));

    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    return Ok(("x86_64-pc-windows-msvc", ".exe", "zip"));

    #[allow(unreachable_code)]
    Err(format!(
        "Prebuilt binaries are not published for {}-{}",
        env::consts::OS,
        env::consts::ARCH
    ))
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches('v').split('-').next().unwrap_or("");
    let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    parse_semver(candidate) > parse_semver(current)
}

fn fetch_text(url: &str) -> Result<String, String> {
    #[cfg(not(target_os = "windows"))]
    let output = Command::new("curl")
        .args([
            "-fsSL",
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            &format!("User-Agent: vibe-debt/{VERSION}"),
            url,
        ])
        .output()
        .map_err(|e| format!("Failed to run curl: {e}"))?;

    #[cfg(target_os = "windows")]
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            &format!(
                "(Invoke-WebRequest -UseBasicParsing -Headers @{{'User-Agent'='vibe-debt/{VERSION}'}} -Uri '{url}').Content"
            ),
        ])
        .output()
        .map_err(|e| format!("Failed to run powershell: {e}"))?;

    if !output.status.success() {
        return Err(format!(
            "HTTP request failed for {url}: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

fn download_to_file(url: &str, dest: &Path) -> Result<(), String> {
    #[cfg(not(target_os = "windows"))]
    let status = Command::new("curl")
        .args(["-fsSL", "-H", &format!("User-Agent: vibe-debt/{VERSION}"), url, "-o"])
        .arg(dest)
        .status()
        .map_err(|e| format!("Failed to run curl: {e}"))?;

    #[cfg(target_os = "windows")]
    let status = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            &format!(
                "Invoke-WebRequest -UseBasicParsing -Uri '{url}' -OutFile '{}'",
                dest.display()
            ),
        ])
        .status()
        .map_err(|e| format!("Failed to run powershell: {e}"))?;

    if !status.success() {
        return Err(format!("Failed to download {url}"));
    }
    Ok(())
}

fn resolve_latest_tag(requested_version: Option<&str>) -> Result<String, String> {
    if let Some(v) = requested_version.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        return Ok(if v.starts_with('v') {
            v.to_string()
        } else {
            format!("v{v}")
        });
    }
    let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let raw = fetch_text(&url)?;
    let parsed: Value = serde_json::from_str(&raw).map_err(|e| format!("Invalid GitHub API response: {e}"))?;
    parsed
        .get("tag_name")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Could not determine latest release tag_name from GitHub.".to_string())
}

fn extract_binary(archive_path: &Path, extract_dir: &Path, archive_ext: &str, bin_ext: &str) -> Result<PathBuf, String> {
    if archive_ext == "tar.gz" {
        let status = Command::new("tar")
            .args(["-xzf"])
            .arg(archive_path)
            .arg("-C")
            .arg(extract_dir)
            .status()
            .map_err(|e| format!("Failed to run tar: {e}"))?;
        if !status.success() {
            return Err("Failed to extract tar.gz release archive.".to_string());
        }
    } else {
        let status = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                &format!(
                    "Expand-Archive -Force '{}' '{}'",
                    archive_path.display(),
                    extract_dir.display()
                ),
            ])
            .status()
            .map_err(|e| format!("Failed to run Expand-Archive: {e}"))?;
        if !status.success() {
            return Err("Failed to extract zip release archive.".to_string());
        }
    }

    let extracted = extract_dir.join(format!("vibe-debt{bin_ext}"));
    if !extracted.exists() {
        return Err(format!("Expected binary missing after extraction: {}", extracted.display()));
    }
    Ok(extracted)
}

fn replace_executable(current_exe: &Path, new_binary: &Path) -> Result<(), String> {
    let parent = current_exe
        .parent()
        .ok_or_else(|| "Cannot determine executable parent directory.".to_string())?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let staged = parent.join(format!(".vibe-debt-update-{stamp}.tmp"));
    fs::copy(new_binary, &staged).map_err(|e| format!("Failed to stage binary in {}: {e}", parent.display()))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&staged, fs::Permissions::from_mode(0o755));
        fs::rename(&staged, current_exe).map_err(|e| {
            let _ = fs::remove_file(&staged);
            format!("Failed to replace {}: {e}", current_exe.display())
        })?;
    }

    #[cfg(windows)]
    {
        let backup = current_exe.with_extension("exe.old");
        let _ = fs::remove_file(&backup);
        fs::rename(current_exe, &backup).map_err(|e| format!("Failed to move running exe: {e}"))?;
        if let Err(e) = fs::rename(&staged, current_exe) {
            let _ = fs::rename(&backup, current_exe);
            return Err(format!("Failed to install updated exe: {e}"));
        }
        let _ = fs::remove_file(&backup);
    }

    Ok(())
}

pub fn run_self_update(
    check_only: bool,
    force: bool,
    requested_version: Option<&str>,
    skip_setup: bool,
) -> Result<UpdateResult, String> {
    let (target, bin_ext, archive_ext) = current_target_spec()?;
    let raw_exe = env::current_exe().map_err(|e| e.to_string())?;
    let current_exe = fs::canonicalize(&raw_exe).unwrap_or(raw_exe);

    let latest_tag = resolve_latest_tag(requested_version)?;
    let latest_clean = latest_tag.trim_start_matches('v').to_string();
    let needs_update = force || requested_version.is_some() || is_newer_version(VERSION, &latest_clean);

    if check_only || !needs_update {
        return Ok(UpdateResult {
            current_version: VERSION.to_string(),
            latest_version: latest_clean,
            target: target.to_string(),
            updated: false,
            check_only,
            executable: current_exe,
            setup_refreshed: false,
        });
    }

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp_dir = env::temp_dir().join(format!("vibe-debt-update-{}-{stamp}", std::process::id()));
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;

    let archive_name = format!("vibe-debt-{target}.{archive_ext}");
    let archive_path = tmp_dir.join(&archive_name);
    let download_url = format!("https://github.com/{REPO}/releases/download/{latest_tag}/{archive_name}");

    let install_res = (|| -> Result<(), String> {
        download_to_file(&download_url, &archive_path)?;
        let extracted = extract_binary(&archive_path, &tmp_dir, archive_ext, bin_ext)?;
        replace_executable(&current_exe, &extracted)?;
        Ok(())
    })();

    let _ = fs::remove_dir_all(&tmp_dir);
    install_res?;

    let setup_refreshed = if !skip_setup {
        Command::new(&current_exe)
            .arg("setup")
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    } else {
        false
    };

    Ok(UpdateResult {
        current_version: VERSION.to_string(),
        latest_version: latest_clean,
        target: target.to_string(),
        updated: true,
        check_only: false,
        executable: current_exe,
        setup_refreshed,
    })
}

pub fn format_update_summary(res: &UpdateResult) -> String {
    if res.check_only {
        if is_newer_version(&res.current_version, &res.latest_version) {
            format!(
                "Update available: v{} → v{} ({})\nRun `vibe-debt update` to upgrade.",
                res.current_version, res.latest_version, res.target
            )
        } else {
            format!("vibe-debt is up to date (v{}, {}).", res.current_version, res.target)
        }
    } else if !res.updated {
        format!(
            "Already up to date: v{} ({}). Pass --force to reinstall.",
            res.current_version, res.target
        )
    } else {
        format!(
            "Updated vibe-debt: v{} → v{} ({})\nBinary: {}\nEmbedded skills refreshed: {}",
            res.current_version,
            res.latest_version,
            res.target,
            res.executable.display(),
            if res.setup_refreshed { "yes (`vibe-debt setup`)" } else { "skipped" }
        )
    }
}
