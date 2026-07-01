use std::path::Path;
use tauri::State;

use crate::db::{DbPool, models::Video, queries};
use crate::error::AppResult;
use crate::media::scanner;

/// 扫描单个文件，写入数据库，返回 Video 记录。
/// 拖拽导入时调用。
#[tauri::command]
pub async fn import_file(path: String, db: State<'_, DbPool>) -> AppResult<Video> {
    let insert = scanner::scan_file(Path::new(&path))?;
    let conn = db.0.lock().map_err(|_| {
        crate::error::AppError::Config("db lock poisoned".into())
    })?;
    queries::upsert_video(&conn, &insert)
}

/// 扫描目录下所有媒体文件，批量写入数据库，返回完整列表。
#[tauri::command]
pub async fn import_directory(path: String, db: State<'_, DbPool>) -> AppResult<Vec<Video>> {
    let inserts = scanner::scan_directory(Path::new(&path))?;
    let conn = db.0.lock().map_err(|_| {
        crate::error::AppError::Config("db lock poisoned".into())
    })?;
    for insert in &inserts {
        queries::upsert_video(&conn, insert)?;
    }
    queries::get_all_videos(&conn)
}

/// 返回所有历史视频（首页列表）。
#[tauri::command]
pub async fn get_all_videos(db: State<'_, DbPool>) -> AppResult<Vec<Video>> {
    let conn = db.0.lock().map_err(|_| {
        crate::error::AppError::Config("db lock poisoned".into())
    })?;
    queries::get_all_videos(&conn)
}

/// 更新播放位置（每 5 秒调用一次）。
#[tauri::command]
pub async fn update_position(
    video_id: String,
    position_ms: i64,
    progress: f64,
    db: State<'_, DbPool>,
) -> AppResult<()> {
    let conn = db.0.lock().map_err(|_| {
        crate::error::AppError::Config("db lock poisoned".into())
    })?;
    queries::update_video_position(&conn, &video_id, position_ms, progress)
}
