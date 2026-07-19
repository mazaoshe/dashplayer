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

/// Where a user-imported dictionary lives (write target for `import_dict`).
fn dict_path(app: &AppHandle) -> AppResult<std::path::PathBuf> {
    app.path()
        .app_data_dir()
        .map(|d| d.join("ecdict.db"))
        .map_err(|e| AppError::Config(e.to_string()))
}

/// The app-bundled dictionary (Resources/dict/ecdict.db), present when built
/// with a copy placed in src-tauri/resources/dict/ — read-only fallback so a
/// fresh install works without the user manually importing one.
fn bundled_dict_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().resource_dir().ok().map(|d| d.join("dict").join("ecdict.db"))
}

/// The dictionary file to actually read: user-imported copy takes priority,
/// falling back to the bundled one.
fn resolve_dict_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    let user_path = dict_path(app).ok()?;
    if user_path.exists() {
        return Some(user_path);
    }
    bundled_dict_path(app).filter(|p| p.exists())
}

fn open_dict(app: &AppHandle) -> AppResult<Connection> {
    let path = resolve_dict_path(app).ok_or_else(|| AppError::NotFound("ecdict.db".into()))?;
    Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(AppError::Database)
}

#[tauri::command]
pub async fn has_dict(app: AppHandle) -> bool {
    resolve_dict_path(&app).is_some()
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
