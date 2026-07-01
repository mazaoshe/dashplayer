use std::path::Path;
use tauri::{AppHandle, Manager, State};

use crate::db::{DbPool, models::{Video, SubtitleInsert}, queries};
use crate::error::{AppError, AppResult};
use crate::media::{scanner, srt, transcoder};

/// Probe duration and remux (if needed), then update the DB record.
/// Returns the final Video row.
async fn finalize_video(
    app: &AppHandle,
    db: &State<'_, DbPool>,
    video: Video,
) -> AppResult<Video> {
    let file_path = Path::new(&video.file_path).to_path_buf();

    // Probe real duration (non-blocking async)
    let duration_ms = transcoder::probe_duration_ms(&file_path).await;

    // Remux if the format isn't natively playable by WKWebView
    let transcoded_path = if transcoder::needs_remux(&file_path) {
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| AppError::Config(e.to_string()))?;
        let cache_dir = app_data_dir.join("cache");
        std::fs::create_dir_all(&cache_dir)?;

        let dst = cache_dir.join(format!("{}.mp4", video.id));

        if dst.exists() {
            // Already remuxed on a previous import
            Some(dst.to_string_lossy().into_owned())
        } else {
            match transcoder::remux_to_mp4(&file_path, &dst).await {
                Ok(_) => Some(dst.to_string_lossy().into_owned()),
                Err(e) => {
                    eprintln!("[transcoder] remux failed for {}: {e}", video.file_path);
                    None // Fall through — playback may fail, but import succeeds
                }
            }
        }
    } else {
        None
    };

    // Persist duration + transcoded path
    {
        let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
        queries::update_video_media_info(&conn, &video.id, duration_ms, transcoded_path.as_deref())?;
    }

    // Extract embedded subtitles (only if none stored yet)
    let has_subs = {
        let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
        !queries::get_subtitles_for_video(&conn, &video.id)?.is_empty()
    };

    if !has_subs {
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| AppError::Config(e.to_string()))?;
        let cache_dir = app_data_dir.join("cache");
        std::fs::create_dir_all(&cache_dir)?;

        let streams = transcoder::list_subtitle_streams(&file_path).await;
        for stream in &streams {
            let sub_file = cache_dir.join(format!("{}_sub{}.srt", video.id, stream.sub_index));

            // Extract to SRT (skip if it fails, e.g. image-based codec)
            if transcoder::extract_subtitle_to_srt(&file_path, stream.sub_index, &sub_file)
                .await
                .is_err()
            {
                continue;
            }

            let content = match std::fs::read_to_string(&sub_file) {
                Ok(c) => c,
                Err(_) => continue,
            };

            // Insert subtitle row to get the real subtitle_id
            let subtitle = {
                let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
                queries::insert_subtitle(&conn, &SubtitleInsert {
                    video_id: video.id.clone(),
                    language: stream.language.clone(),
                    is_embedded: true,
                    source: stream.codec.clone(),
                    file_path: None,
                })?
            };

            // Parse SRT with the real subtitle_id
            let items = match srt::parse_srt(&subtitle.id, &content) {
                Ok(v) => v,
                Err(e) => {
                    eprintln!("[srt] parse failed for {}: {e}", sub_file.display());
                    continue;
                }
            };

            let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
            queries::insert_subtitle_items_batch(&conn, &items)?;
        }
    }

    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::get_video_by_id(&conn, &video.id)
}

// ─────────────────────────────────────────────────────────

#[tauri::command]
pub async fn import_file(
    app: AppHandle,
    path: String,
    db: State<'_, DbPool>,
) -> AppResult<Video> {
    let insert = scanner::scan_file(Path::new(&path))?;
    let video = {
        let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
        queries::upsert_video(&conn, &insert)?
    };
    finalize_video(&app, &db, video).await
}

#[tauri::command]
pub async fn import_directory(
    app: AppHandle,
    path: String,
    db: State<'_, DbPool>,
) -> AppResult<Vec<Video>> {
    let inserts = scanner::scan_directory(Path::new(&path))?;
    let videos: Vec<Video> = {
        let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
        inserts
            .iter()
            .map(|ins| queries::upsert_video(&conn, ins))
            .collect::<AppResult<Vec<_>>>()?
    };

    // Finalize (probe + remux) sequentially to avoid saturating CPU
    let mut results = Vec::with_capacity(videos.len());
    for video in videos {
        results.push(finalize_video(&app, &db, video).await?);
    }
    Ok(results)
}

/// Re-process an existing video: re-probe duration and remux if needed.
/// Useful for videos imported before M2 that have no transcoded_path.
#[tauri::command]
pub async fn process_video(
    app: AppHandle,
    video_id: String,
    db: State<'_, DbPool>,
) -> AppResult<Video> {
    let video = {
        let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
        queries::get_video_by_id(&conn, &video_id)?
    };
    finalize_video(&app, &db, video).await
}

#[tauri::command]
pub async fn get_all_videos(db: State<'_, DbPool>) -> AppResult<Vec<Video>> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::get_all_videos(&conn)
}

#[tauri::command]
pub async fn update_position(
    video_id: String,
    position_ms: i64,
    progress: f64,
    db: State<'_, DbPool>,
) -> AppResult<()> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::update_video_position(&conn, &video_id, position_ms, progress)
}
