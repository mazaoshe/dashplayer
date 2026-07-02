use tauri::Manager;

mod commands;
mod db;
mod error;
mod media;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("failed to get app data dir: {e}"))?;

            let pool = db::init_db(&app_data_dir)
                .map_err(|e| format!("failed to initialize database: {e}"))?;

            app.manage(pool);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::import_file,
            commands::import_directory,
            commands::get_all_videos,
            commands::delete_video,
            commands::clear_all_videos,
            commands::update_position,
            commands::process_video,
            commands::load_subtitles,
            commands::get_subtitle_items,
            commands::get_subtitle_for_video,
            commands::has_dict,
            commands::import_dict,
            commands::lookup_word,
            commands::check_whisper,
            commands::download_whisper_model,
            commands::save_audio,
            commands::transcribe_audio,
            commands::save_word,
            commands::remove_word,
            commands::is_word_saved,
            commands::get_word_book,
            commands::export_word_book,
            commands::save_sentence,
            commands::delete_sentence,
            commands::get_sentence_book,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
