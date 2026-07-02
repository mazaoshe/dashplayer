use rusqlite::Connection;
use crate::error::AppResult;

pub fn run_migrations(conn: &Connection) -> AppResult<()> {
    let version: i32 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;

    if version < 1 {
        migration_v1(conn)?;
    }
    if version < 2 {
        migration_v2(conn)?;
    }
    if version < 3 {
        migration_v3(conn)?;
    }
    if version < 4 {
        migration_v4(conn)?;
    }
    if version < 5 {
        migration_v5(conn)?;
    }
    if version < 6 {
        migration_v6(conn)?;
    }

    Ok(())
}

fn migration_v1(conn: &Connection) -> AppResult<()> {
    conn.execute_batch("
        CREATE TABLE IF NOT EXISTS videos (
            id               TEXT    PRIMARY KEY NOT NULL,
            file_path        TEXT    NOT NULL UNIQUE,
            file_name        TEXT    NOT NULL,
            duration_ms      INTEGER NOT NULL DEFAULT 0,
            file_size        INTEGER NOT NULL DEFAULT 0,
            media_type       TEXT    NOT NULL DEFAULT 'video',
            last_position_ms INTEGER NOT NULL DEFAULT 0,
            progress         REAL    NOT NULL DEFAULT 0.0,
            created_at       TEXT    NOT NULL,
            updated_at       TEXT    NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subtitles (
            id          TEXT    PRIMARY KEY NOT NULL,
            video_id    TEXT    NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
            language    TEXT    NOT NULL DEFAULT 'en',
            is_embedded INTEGER NOT NULL DEFAULT 0,
            source      TEXT    NOT NULL DEFAULT 'file',
            file_path   TEXT,
            created_at  TEXT    NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subtitle_items (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            subtitle_id TEXT    NOT NULL REFERENCES subtitles(id) ON DELETE CASCADE,
            seq         INTEGER NOT NULL,
            start_ms    INTEGER NOT NULL,
            end_ms      INTEGER NOT NULL,
            text        TEXT    NOT NULL,
            translation TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_videos_file_path
            ON videos(file_path);
        CREATE INDEX IF NOT EXISTS idx_subtitle_items_subtitle_id
            ON subtitle_items(subtitle_id);
        CREATE INDEX IF NOT EXISTS idx_subtitle_items_time
            ON subtitle_items(subtitle_id, start_ms);

        PRAGMA user_version = 1;
    ")?;

    Ok(())
}

fn migration_v2(conn: &Connection) -> AppResult<()> {
    conn.execute_batch("
        ALTER TABLE videos ADD COLUMN transcoded_path TEXT;
        PRAGMA user_version = 2;
    ")?;
    Ok(())
}

fn migration_v4(conn: &Connection) -> AppResult<()> {
    conn.execute_batch("
        CREATE TABLE IF NOT EXISTS sentence_book (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            text        TEXT    NOT NULL,
            translation TEXT    NOT NULL DEFAULT '',
            position_ms INTEGER NOT NULL DEFAULT 0,
            video_id    TEXT    NOT NULL DEFAULT '',
            video_name  TEXT    NOT NULL DEFAULT '',
            thumbnail   TEXT    NOT NULL DEFAULT '',
            created_at  TEXT    NOT NULL
        );
        PRAGMA user_version = 4;
    ")?;
    Ok(())
}

fn migration_v5(conn: &Connection) -> AppResult<()> {
    conn.execute_batch("
        ALTER TABLE videos ADD COLUMN thumbnail_path TEXT;
        PRAGMA user_version = 5;
    ")?;
    Ok(())
}

fn migration_v6(conn: &Connection) -> AppResult<()> {
    conn.execute_batch("
        ALTER TABLE word_book ADD COLUMN position_ms INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 6;
    ")?;
    Ok(())
}

fn migration_v3(conn: &Connection) -> AppResult<()> {
    conn.execute_batch("
        CREATE TABLE IF NOT EXISTS word_book (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            word        TEXT    NOT NULL UNIQUE,
            phonetic    TEXT    NOT NULL DEFAULT '',
            translation TEXT    NOT NULL DEFAULT '',
            context     TEXT    NOT NULL DEFAULT '',
            video_name  TEXT    NOT NULL DEFAULT '',
            created_at  TEXT    NOT NULL
        );
        PRAGMA user_version = 3;
    ")?;
    Ok(())
}
