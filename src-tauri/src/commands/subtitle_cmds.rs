use std::path::Path;
use tauri::State;

use crate::db::{DbPool, models::{SubtitleInsert, SubtitleItem}, queries};
use crate::error::{AppError, AppResult};
use crate::media::srt;

/// Load (or reload) an SRT file for a video.
/// Upserts the subtitle row and replaces all subtitle_items.
/// Returns the subtitle_id so the frontend can fetch items.
#[tauri::command]
pub async fn load_subtitles(
    video_id: String,
    srt_path: String,
    language: String,
    db: State<'_, DbPool>,
) -> AppResult<String> {
    let content = std::fs::read_to_string(&srt_path)
        .map_err(|e| AppError::Io(e))?;

    let conn = db.0.lock().map_err(|_| {
        AppError::Config("db lock poisoned".into())
    })?;

    // Upsert subtitle row (one SRT file = one subtitle track)
    let existing = queries::get_subtitle_for_video_path(&conn, &video_id, &srt_path)?;
    let subtitle_id = if let Some(s) = existing {
        // Replace items on reload
        queries::delete_subtitle_items(&conn, &s.id)?;
        s.id
    } else {
        let file_name = Path::new(&srt_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("unknown");
        let sub = queries::insert_subtitle(&conn, &SubtitleInsert {
            video_id: video_id.clone(),
            language: language.clone(),
            is_embedded: false,
            source: file_name.to_string(),
            file_path: Some(srt_path.clone()),
        })?;
        sub.id
    };

    let items = srt::parse_srt(&subtitle_id, &content)?;
    queries::insert_subtitle_items_batch(&conn, &items)?;

    Ok(subtitle_id)
}

/// Fetch all subtitle cues for a subtitle track (ordered by seq).
#[tauri::command]
pub async fn get_subtitle_items(
    subtitle_id: String,
    db: State<'_, DbPool>,
) -> AppResult<Vec<SubtitleItem>> {
    let conn = db.0.lock().map_err(|_| {
        AppError::Config("db lock poisoned".into())
    })?;
    queries::get_subtitle_items(&conn, &subtitle_id)
}

/// Return subtitle_id for an already-loaded SRT (if any), so the player
/// can restore subtitle state on re-open without re-parsing.
#[tauri::command]
pub async fn get_subtitle_for_video(
    video_id: String,
    db: State<'_, DbPool>,
) -> AppResult<Option<String>> {
    let conn = db.0.lock().map_err(|_| {
        AppError::Config("db lock poisoned".into())
    })?;
    let subs = queries::get_subtitles_for_video(&conn, &video_id)?;
    Ok(subs.into_iter().next().map(|s| s.id))
}
