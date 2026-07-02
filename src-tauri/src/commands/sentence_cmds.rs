use tauri::State;

use crate::db::{DbPool, models::SentenceEntry, queries};
use crate::error::{AppError, AppResult};

#[tauri::command]
pub async fn save_sentence(
    db: State<'_, DbPool>,
    text: String,
    translation: String,
    position_ms: i64,
    video_id: String,
    video_name: String,
    thumbnail: String,
) -> AppResult<i64> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::insert_sentence(&conn, &text, &translation, position_ms, &video_id, &video_name, &thumbnail)
}

#[tauri::command]
pub async fn delete_sentence(db: State<'_, DbPool>, id: i64) -> AppResult<()> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::delete_sentence(&conn, id)
}

#[tauri::command]
pub async fn get_sentence_book(db: State<'_, DbPool>) -> AppResult<Vec<SentenceEntry>> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::get_all_sentences(&conn)
}
