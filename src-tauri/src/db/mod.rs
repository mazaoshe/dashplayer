pub mod migrations;
pub mod models;
pub mod queries;

use rusqlite::Connection;
use std::sync::Mutex;
use crate::error::AppResult;

pub struct DbPool(pub Mutex<Connection>);

pub fn init_db(app_data_dir: &std::path::Path) -> AppResult<DbPool> {
    std::fs::create_dir_all(app_data_dir)?;
    let db_path = app_data_dir.join("dashplayer.db");

    let conn = Connection::open(&db_path)?;
    conn.execute_batch("
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
    ")?;

    migrations::run_migrations(&conn)?;

    Ok(DbPool(Mutex::new(conn)))
}
