use std::path::Path;
use tauri::{AppHandle, Manager, State};

use crate::db::{DbPool, models::{Video, SubtitleInsert}, queries};
use crate::error::{AppError, AppResult};
use crate::media::{scanner, srt, transcoder};

/// Probe duration and remux (if needed), extract embedded subtitles, update the DB record.
/// Returns the final Video row.
async fn finalize_video(
    app: &AppHandle,
    db: &State<'_, DbPool>,
    video: Video,
) -> AppResult<Video> {
    let file_path = Path::new(&video.file_path).to_path_buf();

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Config(e.to_string()))?;
    let cache_dir = app_data_dir.join("cache");
    std::fs::create_dir_all(&cache_dir)?;

    // Probe real duration (non-blocking async)
    let duration_ms = transcoder::probe_duration_ms(&file_path).await;

    // Remux if the format isn't natively playable by WKWebView
    let transcoded_path = if transcoder::needs_remux(&file_path) {
        let dst = cache_dir.join(format!("{}.mp4", video.id));
        if dst.exists() {
            Some(dst.to_string_lossy().into_owned())
        } else {
            match transcoder::remux_to_mp4(&file_path, &dst).await {
                Ok(_) => Some(dst.to_string_lossy().into_owned()),
                Err(e) => {
                    eprintln!("[transcoder] remux failed for {}: {e}", video.file_path);
                    None
                }
            }
        }
    } else {
        None
    };

    // Generate thumbnail (10% into the video, min 5s)
    let thumb_dst = cache_dir.join(format!("{}.jpg", video.id));
    let thumbnail_path = if thumb_dst.exists() {
        Some(thumb_dst.to_string_lossy().into_owned())
    } else {
        let seek_ms = if duration_ms > 0 { (duration_ms / 10).max(5000) } else { 10_000 };
        let src_for_thumb = if transcoded_path.is_some() {
            cache_dir.join(format!("{}.mp4", video.id))
        } else {
            file_path.clone()
        };
        match transcoder::generate_thumbnail(&src_for_thumb, &thumb_dst, seek_ms).await {
            Ok(_) => Some(thumb_dst.to_string_lossy().into_owned()),
            Err(e) => { eprintln!("[thumbnail] failed for {}: {e}", video.file_path); None }
        }
    };

    // Persist duration + transcoded path + thumbnail
    {
        let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
        queries::update_video_media_info(&conn, &video.id, duration_ms, transcoded_path.as_deref(), thumbnail_path.as_deref())?;
    }

    // Extract embedded subtitles. The existence check and insert happen inside the
    // same mutex acquisition per stream, so concurrent process_video calls can't
    // both see "no subtitles" and both insert duplicates.
    let streams = transcoder::list_subtitle_streams(&file_path).await;
    for stream in &streams {
        let sub_file = cache_dir.join(format!("{}_sub{}.srt", video.id, stream.sub_index));

        // Extract only if the SRT file isn't cached yet
        if !sub_file.exists() {
            if transcoder::extract_subtitle_to_srt(&file_path, stream.sub_index, &sub_file)
                .await
                .is_err()
            {
                continue;
            }
        }

        let content = match std::fs::read_to_string(&sub_file) {
            Ok(c) => c,
            Err(_) => continue,
        };

        // Atomically check + insert: both ops in one lock acquisition
        let maybe_subtitle = {
            let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
            let existing = queries::get_subtitles_for_video(&conn, &video.id)?;
            if existing.iter().any(|s| s.is_embedded && s.language == stream.language) {
                None // Already inserted (by this call or a concurrent one)
            } else {
                Some(queries::insert_subtitle(&conn, &SubtitleInsert {
                    video_id:    video.id.clone(),
                    language:    stream.language.clone(),
                    is_embedded: true,
                    source:      stream.codec.clone(),
                    file_path:   None,
                })?)
            }
        };

        let subtitle = match maybe_subtitle {
            Some(s) => s,
            None => continue,
        };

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
pub async fn delete_video(video_id: String, db: State<'_, DbPool>) -> AppResult<()> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::delete_video(&conn, &video_id)
}

#[tauri::command]
pub async fn clear_all_videos(db: State<'_, DbPool>) -> AppResult<()> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::clear_all_videos(&conn)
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
