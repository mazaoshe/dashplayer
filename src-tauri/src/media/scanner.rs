use std::path::Path;
use crate::error::{AppError, AppResult};
use crate::db::models::VideoInsert;

const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mkv", "avi", "mov", "webm", "m4v", "flv"];
const AUDIO_EXTENSIONS: &[&str] = &["mp3", "flac", "wav", "ogg", "m4a", "aac"];

pub fn media_type_for(path: &Path) -> Option<&'static str> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase());

    match ext.as_deref() {
        Some(e) if VIDEO_EXTENSIONS.contains(&e) => Some("video"),
        Some(e) if AUDIO_EXTENSIONS.contains(&e) => Some("audio"),
        _ => None,
    }
}

pub fn scan_file(path: &Path) -> AppResult<VideoInsert> {
    let media_type = media_type_for(path).ok_or_else(|| {
        AppError::Config(format!("unsupported file type: {}", path.display()))
    })?;

    let meta = std::fs::metadata(path)?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();

    let file_path = path
        .to_str()
        .ok_or_else(|| AppError::Config("invalid path encoding".into()))?
        .to_string();

    Ok(VideoInsert {
        file_path,
        file_name,
        duration_ms: 0, // ffmpeg probe added in M2
        file_size: meta.len() as i64,
        media_type: media_type.to_string(),
    })
}

pub fn scan_directory(dir: &Path) -> AppResult<Vec<VideoInsert>> {
    let entries = std::fs::read_dir(dir)?;
    let mut results = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() && media_type_for(&path).is_some() {
            if let Ok(insert) = scan_file(&path) {
                results.push(insert);
            }
        }
    }

    results.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    Ok(results)
}
