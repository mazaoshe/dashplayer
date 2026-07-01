use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

#[derive(Serialize)]
pub struct DictEntry {
    pub word: String,
    pub phonetic: String,
    pub translation: String, // Chinese translation, newline-separated by pos
    pub collins: i32,        // Collins star rating 0-5
    pub exchange: String,    // word forms: d:past, i:ing, 3:third-person, etc.
}

fn dict_path(app: &AppHandle) -> AppResult<std::path::PathBuf> {
    app.path()
        .app_data_dir()
        .map(|d| d.join("ecdict.db"))
        .map_err(|e| AppError::Config(e.to_string()))
}

fn open_dict(app: &AppHandle) -> AppResult<Connection> {
    let path = dict_path(app)?;
    if !path.exists() {
        return Err(AppError::NotFound("ecdict.db".into()));
    }
    Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(AppError::Database)
}

#[tauri::command]
pub async fn has_dict(app: AppHandle) -> bool {
    dict_path(&app).map(|p| p.exists()).unwrap_or(false)
}

#[tauri::command]
pub async fn import_dict(src_path: String, app: AppHandle) -> AppResult<()> {
    let dst = dict_path(&app)?;
    std::fs::copy(&src_path, &dst).map_err(AppError::Io)?;
    Ok(())
}

#[tauri::command]
pub async fn lookup_word(word: String, app: AppHandle) -> AppResult<Option<DictEntry>> {
    let conn = match open_dict(&app) {
        Ok(c) => c,
        Err(AppError::NotFound(_)) => return Ok(None),
        Err(e) => return Err(e),
    };

    let word_lower = word.to_lowercase();

    // Try exact match first, then strip trailing punctuation
    let result = conn.query_row(
        "SELECT word, phonetic, translation, collins, exchange
         FROM stardict WHERE word = ?1 LIMIT 1",
        [&word_lower],
        |row| {
            Ok(DictEntry {
                word:        row.get(0)?,
                phonetic:    row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                translation: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                collins:     row.get::<_, Option<i32>>(3)?.unwrap_or(0),
                exchange:    row.get::<_, Option<String>>(4)?.unwrap_or_default(),
            })
        },
    );

    match result {
        Ok(entry) => Ok(Some(entry)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(AppError::Database(e)),
    }
}
