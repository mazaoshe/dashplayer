use serde::Serialize;
use tauri::State;

use crate::db::{DbPool, models::WordEntry, queries};
use crate::error::{AppError, AppResult};

#[derive(Serialize)]
pub struct WordBookExport {
    pub tsv: String,
    pub count: usize,
}

#[tauri::command]
pub async fn save_word(
    db: State<'_, DbPool>,
    word: String,
    phonetic: String,
    translation: String,
    context: String,
    video_name: String,
    position_ms: i64,
) -> AppResult<()> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::upsert_word_entry(&conn, &word, &phonetic, &translation, &context, &video_name, position_ms)
}

#[tauri::command]
pub async fn remove_word(db: State<'_, DbPool>, word: String) -> AppResult<()> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::delete_word_entry(&conn, &word)
}

#[tauri::command]
pub async fn is_word_saved(db: State<'_, DbPool>, word: String) -> AppResult<bool> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::is_word_saved(&conn, &word)
}

#[tauri::command]
pub async fn get_word_book(db: State<'_, DbPool>) -> AppResult<Vec<WordEntry>> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    queries::get_all_word_entries(&conn)
}

#[tauri::command]
pub async fn export_word_book(db: State<'_, DbPool>) -> AppResult<WordBookExport> {
    let conn = db.0.lock().map_err(|_| AppError::Config("db lock poisoned".into()))?;
    let entries = queries::get_all_word_entries(&conn)?;
    let count = entries.len();
    let tsv = entries
        .iter()
        .map(|e| format!("{}\t{}\t{}\t{}", e.word, e.phonetic, e.translation.replace('\n', " | "), e.context))
        .collect::<Vec<_>>()
        .join("\n");
    Ok(WordBookExport { tsv, count })
}
