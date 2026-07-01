use std::path::{Path, PathBuf};
use tokio::process::Command;
use crate::error::{AppError, AppResult};

/// File extensions that WKWebView (macOS) can play natively without ffmpeg.
const NATIVE_EXTS: &[&str] = &["mp4", "mov", "m4v", "mp3", "m4a", "aac", "wav"];

pub fn needs_remux(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase());
    match ext.as_deref() {
        Some(e) => !NATIVE_EXTS.contains(&e),
        None => false,
    }
}

fn find_bin(name: &str) -> Option<PathBuf> {
    let candidates = [
        format!("/opt/homebrew/bin/{name}"),
        format!("/usr/local/bin/{name}"),
    ];
    for c in &candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            return Some(p);
        }
    }
    // Fall back to PATH
    Some(PathBuf::from(name))
}

/// Probe media duration using ffprobe. Returns 0 on failure (non-fatal).
pub async fn probe_duration_ms(file: &Path) -> i64 {
    let Some(ffprobe) = find_bin("ffprobe") else { return 0 };

    let out = Command::new(&ffprobe)
        .args(["-v", "quiet", "-print_format", "json", "-show_format"])
        .arg(file)
        .output()
        .await;

    let Ok(out) = out else { return 0 };
    if !out.status.success() { return 0 }

    let json: serde_json::Value = match serde_json::from_slice(&out.stdout) {
        Ok(v) => v,
        Err(_) => return 0,
    };

    json["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .map(|secs| (secs * 1000.0) as i64)
        .unwrap_or(0)
}

/// Remux `src` into `dst` (MP4 container, stream copy — no re-encode).
/// Fast even for large files; preserves all audio/video quality.
pub async fn remux_to_mp4(src: &Path, dst: &Path) -> AppResult<()> {
    let ffmpeg = find_bin("ffmpeg")
        .ok_or_else(|| AppError::Config("ffmpeg not found".into()))?;

    let out = Command::new(&ffmpeg)
        .arg("-i").arg(src)
        .args(["-c", "copy", "-movflags", "+faststart", "-y"])
        .arg(dst)
        .output()
        .await
        .map_err(AppError::Io)?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        // Check if it failed because of incompatible codec (needs re-encode)
        if stderr.contains("codec not supported") || stderr.contains("invalid codec tag") {
            return Err(AppError::Config(format!(
                "Stream copy failed (codec may need transcoding): {stderr}"
            )));
        }
        return Err(AppError::Config(format!("ffmpeg remux failed: {stderr}")));
    }

    Ok(())
}
