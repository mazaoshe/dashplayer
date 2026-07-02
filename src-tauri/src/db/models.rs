use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Video {
    pub id: String,
    pub file_path: String,
    pub file_name: String,
    pub duration_ms: i64,
    pub file_size: i64,
    pub media_type: String,
    pub last_position_ms: i64,
    pub progress: f64,
    pub transcoded_path: Option<String>,
    pub thumbnail_path: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Subtitle {
    pub id: String,
    pub video_id: String,
    pub language: String,
    pub is_embedded: bool,
    pub source: String,
    pub file_path: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleItem {
    pub id: i64,
    pub subtitle_id: String,
    pub seq: i32,
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
    pub translation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WordEntry {
    pub id: i64,
    pub word: String,
    pub phonetic: String,
    pub translation: String,
    pub context: String,
    pub video_name: String,
    pub position_ms: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SentenceEntry {
    pub id: i64,
    pub text: String,
    pub translation: String,
    pub position_ms: i64,
    pub video_id: String,
    pub video_name: String,
    pub thumbnail: String,
    pub created_at: String,
}

// ── Insert structs (no auto-generated fields) ──────────

#[derive(Debug, Clone)]
pub struct VideoInsert {
    pub file_path: String,
    pub file_name: String,
    pub duration_ms: i64,
    pub file_size: i64,
    pub media_type: String,
}

#[derive(Debug, Clone)]
pub struct SubtitleInsert {
    pub video_id: String,
    pub language: String,
    pub is_embedded: bool,
    pub source: String,
    pub file_path: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SubtitleItemInsert {
    pub subtitle_id: String,
    pub seq: i32,
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
    pub translation: Option<String>,
}
