use std::path::{Path, PathBuf};
use tokio::process::Command;
use crate::error::{AppError, AppResult};

/// Text-based subtitle codecs ffmpeg can convert to SRT.
const TEXT_SUB_CODECS: &[&str] = &["subrip", "ass", "ssa", "webvtt", "microdvd", "sami", "mov_text"];

pub struct SubtitleStream {
    pub sub_index: u32,   // index within subtitle streams (for -map 0:s:{sub_index})
    pub codec: String,
    pub language: String, // "eng", "chi", "und", …
    pub _title: String,
}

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

/// Locate an ffmpeg/ffprobe binary. Checks, in order:
/// 1. The app bundle's `Resources/ffmpeg-bin/` (packaged .app — no system ffmpeg required)
/// 2. Homebrew's default install locations (dev machine running via `tauri dev`)
/// 3. Bare PATH lookup
pub fn find_bin(name: &str) -> Option<PathBuf> {
    if let Some(bundled) = bundled_resource_bin(name) {
        if bundled.exists() {
            return Some(bundled);
        }
    }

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

/// `Foo.app/Contents/MacOS/dashplayer` → `Foo.app/Contents/Resources/ffmpeg-bin/<name>`
fn bundled_resource_bin(name: &str) -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let macos_dir = exe.parent()?;
    let contents_dir = macos_dir.parent()?;
    Some(contents_dir.join("Resources").join("ffmpeg-bin").join(name))
}

/// Return all text-based subtitle streams in a media file.
pub async fn list_subtitle_streams(file: &Path) -> Vec<SubtitleStream> {
    let Some(ffprobe) = find_bin("ffprobe") else { return vec![] };

    let out = Command::new(&ffprobe)
        .args(["-v", "quiet", "-print_format", "json",
               "-show_streams", "-select_streams", "s"])
        .arg(file)
        .output()
        .await;

    let Ok(out) = out else { return vec![] };
    if !out.status.success() { return vec![] }

    let json: serde_json::Value = match serde_json::from_slice(&out.stdout) {
        Ok(v) => v,
        Err(_) => return vec![],
    };

    let streams = json["streams"].as_array().cloned().unwrap_or_default();
    let mut result = Vec::new();

    for (sub_idx, s) in streams.iter().enumerate() {
        let codec = s["codec_name"].as_str().unwrap_or("").to_string();
        if !TEXT_SUB_CODECS.contains(&codec.as_str()) {
            continue; // skip image-based (dvd_subtitle, hdmv_pgs_subtitle, etc.)
        }
        let language = s["tags"]["language"].as_str().unwrap_or("und").to_string();
        let title = s["tags"]["title"].as_str().unwrap_or("").to_string();
        result.push(SubtitleStream {
            sub_index: sub_idx as u32,
            codec,
            language,
            _title: title,
        });
    }

    result
}

/// Extract subtitle stream `sub_index` from `src` to `dst` as SRT.
/// Returns Err if extraction fails (e.g. image-based codec, corrupt stream).
pub async fn extract_subtitle_to_srt(src: &Path, sub_index: u32, dst: &Path) -> AppResult<()> {
    let ffmpeg = find_bin("ffmpeg")
        .ok_or_else(|| AppError::Config("ffmpeg not found".into()))?;

    let map_arg = format!("0:s:{sub_index}");
    let out = Command::new(&ffmpeg)
        .arg("-i").arg(src)
        .args(["-map", &map_arg, "-c:s", "srt", "-y"])
        .arg(dst)
        .output()
        .await
        .map_err(AppError::Io)?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Config(format!("subtitle extraction failed: {stderr}")));
    }
    Ok(())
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

/// Extract a single JPEG frame at `seek_ms` into `dst`.
/// Falls back gracefully — caller ignores errors.
pub async fn generate_thumbnail(src: &Path, dst: &Path, seek_ms: i64) -> AppResult<()> {
    let ffmpeg = find_bin("ffmpeg")
        .ok_or_else(|| AppError::Config("ffmpeg not found".into()))?;

    let seek_secs = (seek_ms as f64 / 1000.0).to_string();
    let out = Command::new(&ffmpeg)
        .args(["-ss", &seek_secs])
        .arg("-i").arg(src)
        .args(["-vframes", "1", "-vf", "scale=320:-2", "-q:v", "4", "-y"])
        .arg(dst)
        .output()
        .await
        .map_err(AppError::Io)?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Config(format!("thumbnail failed: {stderr}")));
    }
    Ok(())
}

/// Remux `src` into `dst` (MP4 container, stream copy — no re-encode).
/// Fast even for large files; preserves all audio/video quality.
pub async fn remux_to_mp4(src: &Path, dst: &Path) -> AppResult<()> {
    let ffmpeg = find_bin("ffmpeg")
        .ok_or_else(|| AppError::Config("ffmpeg not found".into()))?;

    // -map 0:V? copies all video streams (if present)
    // -map 0:a? copies all audio streams (if present)
    // Subtitle/attachment streams are intentionally skipped (MP4 doesn't support subrip)
    let out = Command::new(&ffmpeg)
        .arg("-i").arg(src)
        .args(["-map", "0:V?", "-map", "0:a?",
               "-c", "copy", "-movflags", "+faststart", "-y"])
        .arg(dst)
        .output()
        .await
        .map_err(AppError::Io)?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Config(format!("ffmpeg remux failed: {stderr}")));
    }

    Ok(())
}
