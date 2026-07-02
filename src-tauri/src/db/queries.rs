use rusqlite::{Connection, params};
use uuid::Uuid;
use chrono::Utc;

use crate::error::{AppError, AppResult};
use super::models::*;

fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

// ── Video row mapper ──────────────────────────────────────

fn row_to_video(row: &rusqlite::Row<'_>) -> rusqlite::Result<Video> {
    Ok(Video {
        id:               row.get(0)?,
        file_path:        row.get(1)?,
        file_name:        row.get(2)?,
        duration_ms:      row.get(3)?,
        file_size:        row.get(4)?,
        media_type:       row.get(5)?,
        last_position_ms: row.get(6)?,
        progress:         row.get(7)?,
        transcoded_path:  row.get(8)?,
        thumbnail_path:   row.get(9)?,
        created_at:       row.get(10)?,
        updated_at:       row.get(11)?,
    })
}

const VIDEO_COLS: &str = "id, file_path, file_name, duration_ms, file_size, media_type,
                           last_position_ms, progress, transcoded_path, thumbnail_path,
                           created_at, updated_at";

// ── Videos ───────────────────────────────────────────────

pub fn upsert_video(conn: &Connection, insert: &VideoInsert) -> AppResult<Video> {
    let id = Uuid::new_v4().to_string();
    let now = now_iso();

    conn.execute(
        "INSERT INTO videos (id, file_path, file_name, duration_ms, file_size, media_type,
                             last_position_ms, progress, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0.0, ?7, ?7)
         ON CONFLICT(file_path) DO UPDATE SET
             file_name   = excluded.file_name,
             file_size   = excluded.file_size,
             updated_at  = excluded.updated_at",
        params![id, insert.file_path, insert.file_name,
                insert.duration_ms, insert.file_size, insert.media_type, now],
    )?;

    get_video_by_path(conn, &insert.file_path)
}

pub fn update_video_media_info(
    conn: &Connection,
    video_id: &str,
    duration_ms: i64,
    transcoded_path: Option<&str>,
    thumbnail_path: Option<&str>,
) -> AppResult<()> {
    conn.execute(
        "UPDATE videos SET duration_ms = ?1, transcoded_path = ?2, thumbnail_path = ?3, updated_at = ?4 WHERE id = ?5",
        params![duration_ms, transcoded_path, thumbnail_path, now_iso(), video_id],
    )?;
    Ok(())
}

pub fn get_video_by_id(conn: &Connection, id: &str) -> AppResult<Video> {
    conn.query_row(
        &format!("SELECT {VIDEO_COLS} FROM videos WHERE id = ?1"),
        params![id],
        row_to_video,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => AppError::NotFound(id.to_string()),
        other => AppError::Database(other),
    })
}

pub fn get_video_by_path(conn: &Connection, file_path: &str) -> AppResult<Video> {
    conn.query_row(
        &format!("SELECT {VIDEO_COLS} FROM videos WHERE file_path = ?1"),
        params![file_path],
        row_to_video,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => AppError::NotFound(file_path.to_string()),
        other => AppError::Database(other),
    })
}

pub fn get_all_videos(conn: &Connection) -> AppResult<Vec<Video>> {
    let mut stmt = conn.prepare(
        &format!("SELECT {VIDEO_COLS} FROM videos ORDER BY updated_at DESC"),
    )?;

    let videos = stmt
        .query_map([], row_to_video)?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(videos)
}

pub fn delete_video(conn: &Connection, video_id: &str) -> AppResult<()> {
    conn.execute("DELETE FROM videos WHERE id = ?1", params![video_id])?;
    Ok(())
}

pub fn clear_all_videos(conn: &Connection) -> AppResult<()> {
    conn.execute("DELETE FROM videos", [])?;
    Ok(())
}

pub fn update_video_position(
    conn: &Connection,
    video_id: &str,
    position_ms: i64,
    progress: f64,
) -> AppResult<()> {
    conn.execute(
        "UPDATE videos SET last_position_ms = ?1, progress = ?2, updated_at = ?3 WHERE id = ?4",
        params![position_ms, progress, now_iso(), video_id],
    )?;
    Ok(())
}

// ── Subtitles ─────────────────────────────────────────────

pub fn insert_subtitle(conn: &Connection, insert: &SubtitleInsert) -> AppResult<Subtitle> {
    let id = Uuid::new_v4().to_string();
    let now = now_iso();

    conn.execute(
        "INSERT INTO subtitles (id, video_id, language, is_embedded, source, file_path, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, insert.video_id, insert.language,
                insert.is_embedded as i32, insert.source, insert.file_path, now],
    )?;

    Ok(Subtitle {
        id,
        video_id:    insert.video_id.clone(),
        language:    insert.language.clone(),
        is_embedded: insert.is_embedded,
        source:      insert.source.clone(),
        file_path:   insert.file_path.clone(),
        created_at:  now,
    })
}

pub fn get_subtitle_for_video_path(
    conn: &Connection,
    video_id: &str,
    file_path: &str,
) -> AppResult<Option<Subtitle>> {
    let mut stmt = conn.prepare(
        "SELECT id, video_id, language, is_embedded, source, file_path, created_at
         FROM subtitles WHERE video_id = ?1 AND file_path = ?2 LIMIT 1",
    )?;

    let mut rows = stmt.query_map(params![video_id, file_path], |row| Ok(Subtitle {
        id:          row.get(0)?,
        video_id:    row.get(1)?,
        language:    row.get(2)?,
        is_embedded: row.get::<_, i32>(3)? != 0,
        source:      row.get(4)?,
        file_path:   row.get(5)?,
        created_at:  row.get(6)?,
    }))?;

    Ok(rows.next().transpose()?)
}

pub fn get_subtitles_for_video(conn: &Connection, video_id: &str) -> AppResult<Vec<Subtitle>> {
    let mut stmt = conn.prepare(
        "SELECT id, video_id, language, is_embedded, source, file_path, created_at
         FROM subtitles WHERE video_id = ?1",
    )?;

    let items = stmt
        .query_map(params![video_id], |row| Ok(Subtitle {
            id:          row.get(0)?,
            video_id:    row.get(1)?,
            language:    row.get(2)?,
            is_embedded: row.get::<_, i32>(3)? != 0,
            source:      row.get(4)?,
            file_path:   row.get(5)?,
            created_at:  row.get(6)?,
        }))?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(items)
}

// ── Subtitle Items ────────────────────────────────────────

pub fn insert_subtitle_items_batch(
    conn: &Connection,
    items: &[SubtitleItemInsert],
) -> AppResult<()> {
    let tx = conn.unchecked_transaction()?;

    for item in items {
        tx.execute(
            "INSERT INTO subtitle_items (subtitle_id, seq, start_ms, end_ms, text, translation)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![item.subtitle_id, item.seq, item.start_ms,
                    item.end_ms, item.text, item.translation],
        )?;
    }

    tx.commit()?;
    Ok(())
}

pub fn get_subtitle_items(conn: &Connection, subtitle_id: &str) -> AppResult<Vec<SubtitleItem>> {
    let mut stmt = conn.prepare(
        "SELECT id, subtitle_id, seq, start_ms, end_ms, text, translation
         FROM subtitle_items WHERE subtitle_id = ?1 ORDER BY seq ASC",
    )?;

    let items = stmt
        .query_map(params![subtitle_id], |row| Ok(SubtitleItem {
            id:          row.get(0)?,
            subtitle_id: row.get(1)?,
            seq:         row.get(2)?,
            start_ms:    row.get(3)?,
            end_ms:      row.get(4)?,
            text:        row.get(5)?,
            translation: row.get(6)?,
        }))?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(items)
}

pub fn delete_subtitle_items(conn: &Connection, subtitle_id: &str) -> AppResult<()> {
    conn.execute(
        "DELETE FROM subtitle_items WHERE subtitle_id = ?1",
        params![subtitle_id],
    )?;
    Ok(())
}

// ── Word Book ─────────────────────────────────────────────

fn row_to_word_entry(row: &rusqlite::Row<'_>) -> rusqlite::Result<super::models::WordEntry> {
    Ok(super::models::WordEntry {
        id:          row.get(0)?,
        word:        row.get(1)?,
        phonetic:    row.get(2)?,
        translation: row.get(3)?,
        context:     row.get(4)?,
        video_name:  row.get(5)?,
        position_ms: row.get(6)?,
        created_at:  row.get(7)?,
    })
}

pub fn upsert_word_entry(
    conn: &Connection,
    word: &str,
    phonetic: &str,
    translation: &str,
    context: &str,
    video_name: &str,
    position_ms: i64,
) -> AppResult<()> {
    conn.execute(
        "INSERT INTO word_book (word, phonetic, translation, context, video_name, position_ms, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(word) DO UPDATE SET
             phonetic    = excluded.phonetic,
             translation = excluded.translation,
             context     = excluded.context,
             video_name  = excluded.video_name,
             position_ms = excluded.position_ms,
             created_at  = excluded.created_at",
        params![word, phonetic, translation, context, video_name, position_ms, now_iso()],
    )?;
    Ok(())
}

pub fn delete_word_entry(conn: &Connection, word: &str) -> AppResult<()> {
    conn.execute("DELETE FROM word_book WHERE word = ?1", params![word])?;
    Ok(())
}

pub fn is_word_saved(conn: &Connection, word: &str) -> AppResult<bool> {
    let n: i64 = conn.query_row(
        "SELECT COUNT(*) FROM word_book WHERE word = ?1",
        params![word],
        |r| r.get(0),
    )?;
    Ok(n > 0)
}

pub fn get_all_word_entries(conn: &Connection) -> AppResult<Vec<super::models::WordEntry>> {
    let mut stmt = conn.prepare(
        "SELECT id, word, phonetic, translation, context, video_name, position_ms, created_at
         FROM word_book ORDER BY created_at DESC",
    )?;
    let entries = stmt
        .query_map([], row_to_word_entry)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(entries)
}

// ── Sentence Book ─────────────────────────────────────────

fn row_to_sentence(row: &rusqlite::Row<'_>) -> rusqlite::Result<super::models::SentenceEntry> {
    Ok(super::models::SentenceEntry {
        id:          row.get(0)?,
        text:        row.get(1)?,
        translation: row.get(2)?,
        position_ms: row.get(3)?,
        video_id:    row.get(4)?,
        video_name:  row.get(5)?,
        thumbnail:   row.get(6)?,
        created_at:  row.get(7)?,
    })
}

pub fn insert_sentence(
    conn: &Connection,
    text: &str,
    translation: &str,
    position_ms: i64,
    video_id: &str,
    video_name: &str,
    thumbnail: &str,
) -> AppResult<i64> {
    conn.execute(
        "INSERT INTO sentence_book (text, translation, position_ms, video_id, video_name, thumbnail, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![text, translation, position_ms, video_id, video_name, thumbnail, now_iso()],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn delete_sentence(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM sentence_book WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn get_all_sentences(conn: &Connection) -> AppResult<Vec<super::models::SentenceEntry>> {
    let mut stmt = conn.prepare(
        "SELECT id, text, translation, position_ms, video_id, video_name, thumbnail, created_at
         FROM sentence_book ORDER BY created_at DESC",
    )?;
    let entries = stmt
        .query_map([], row_to_sentence)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(entries)
}
