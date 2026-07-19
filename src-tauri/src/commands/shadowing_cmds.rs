use base64::Engine;
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

use crate::error::{AppError, AppResult};

// ── Paths ─────────────────────────────────────────────────────────────────────

fn ffmpeg_bin() -> PathBuf {
    crate::media::transcoder::find_bin("ffmpeg").unwrap_or_else(|| PathBuf::from("ffmpeg"))
}

/// User-downloaded model location (write target for `download_whisper_model`).
fn model_path(app: &AppHandle) -> Option<PathBuf> {
    let p = app.path().app_data_dir().ok()?.join("models").join("ggml-base.en.bin");
    p.exists().then_some(p)
}

/// The app-bundled model (Resources/models/ggml-base.en.bin), present when
/// built with a copy placed in src-tauri/resources/models/ — read-only
/// fallback so a fresh install works without downloading from Hugging Face.
fn bundled_model_path(app: &AppHandle) -> Option<PathBuf> {
    let p = app.path().resource_dir().ok()?.join("models").join("ggml-base.en.bin");
    p.exists().then_some(p)
}

/// The model to actually use: user-downloaded copy takes priority, falling
/// back to the bundled one.
fn resolve_model_path(app: &AppHandle) -> Option<PathBuf> {
    model_path(app).or_else(|| bundled_model_path(app))
}

// ── Commands ──────────────────────────────────────────────────────────────────

#[derive(Serialize, Clone)]
pub struct WhisperStatus {
    pub ready: bool,
    pub has_model: bool,
}

#[tauri::command]
pub async fn check_whisper(app: AppHandle) -> WhisperStatus {
    let has_model = resolve_model_path(&app).is_some();
    WhisperStatus { ready: has_model, has_model }
}

/// Download ggml-base.en model to app_data_dir/models/, emitting progress events.
/// Pass `force = true` to delete an existing (possibly corrupt) file and re-download.
#[tauri::command]
pub async fn download_whisper_model(app: AppHandle, force: bool) -> AppResult<()> {
    let model_dir = app
        .path()
        .app_data_dir()
        .map(|d| d.join("models"))
        .map_err(|e| AppError::Config(e.to_string()))?;
    std::fs::create_dir_all(&model_dir)?;

    let dest = model_dir.join("ggml-base.en.bin");
    if !force && (dest.exists() || bundled_model_path(&app).is_some()) { return Ok(()); }
    if dest.exists() { std::fs::remove_file(&dest)?; }

    let urls = [
        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin",
        "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin",
    ];

    let client = reqwest::Client::new();
    let mut last_error = String::new();

    for url in &urls {
        let mut resp = match client.get(*url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => { last_error = format!("HTTP {}", r.status()); continue; }
            Err(e) => { last_error = e.to_string(); continue; }
        };

        let total = resp.content_length().unwrap_or(0);
        let mut downloaded: u64 = 0;
        let mut file = tokio::fs::File::create(&dest).await.map_err(AppError::Io)?;

        while let Some(chunk) = resp.chunk().await.map_err(|e| AppError::Config(e.to_string()))? {
            file.write_all(&chunk).await.map_err(AppError::Io)?;
            downloaded += chunk.len() as u64;
            if total > 0 {
                let pct = (downloaded as f64 / total as f64 * 100.0).floor() as u32;
                let _ = app.emit("whisper-download-progress", pct);
            }
        }
        return Ok(());
    }

    let _ = std::fs::remove_file(&dest);
    Err(AppError::Config(format!("模型下载失败: {last_error}")))
}

/// Receive base64 audio/webm, convert to 16 kHz mono WAV via ffmpeg.
/// ffmpeg is already a dependency for video remuxing, so this adds no new requirement.
#[tauri::command]
pub async fn save_audio(data: String, app: AppHandle) -> AppResult<String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&data)
        .map_err(|e| AppError::Config(format!("base64: {e}")))?;

    let tmp_dir = app
        .path()
        .app_data_dir()
        .map(|d| d.join("tmp"))
        .map_err(|e| AppError::Config(e.to_string()))?;
    std::fs::create_dir_all(&tmp_dir)?;

    let webm_path = tmp_dir.join("rec.webm");
    let wav_path = tmp_dir.join("rec_16k.wav");
    std::fs::write(&webm_path, &bytes)?;

    let status = Command::new(ffmpeg_bin())
        .args(["-y", "-i"])
        .arg(&webm_path)
        .args(["-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
        .arg(&wav_path)
        .status()
        .await
        .map_err(|e| AppError::Config(format!("ffmpeg: {e}")))?;

    if !status.success() {
        return Err(AppError::Config("音频格式转换失败".into()));
    }
    Ok(wav_path.to_string_lossy().into_owned())
}

/// Transcribe a 16 kHz mono WAV using whisper-rs (whisper.cpp compiled into the app).
/// Runs on a blocking thread so the async runtime isn't stalled.
#[tauri::command]
pub async fn transcribe_audio(wav_path: String, app: AppHandle) -> AppResult<String> {
    let model = resolve_model_path(&app)
        .ok_or_else(|| AppError::Config("模型未下载，请先在练习界面下载模型".into()))?;

    tokio::task::spawn_blocking(move || {
        use hound::WavReader;
        use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

        // Read WAV → f32 samples
        let mut reader = WavReader::open(&wav_path)
            .map_err(|e| AppError::Config(format!("读取 WAV 失败: {e}")))?;
        let spec = reader.spec();
        let samples: Vec<f32> = match spec.sample_format {
            hound::SampleFormat::Int => reader
                .samples::<i16>()
                .filter_map(|s| s.ok())
                .map(|s| s as f32 / i16::MAX as f32)
                .collect(),
            hound::SampleFormat::Float => reader
                .samples::<f32>()
                .filter_map(|s| s.ok())
                .collect(),
        };

        // Load model + run inference
        let ctx = WhisperContext::new_with_params(
            &model.to_string_lossy(),
            WhisperContextParameters { use_gpu: false, ..WhisperContextParameters::default() },
        )
        .map_err(|e| AppError::Config(format!("加载模型失败: {e}")))?;

        let mut state = ctx
            .create_state()
            .map_err(|e| AppError::Config(format!("whisper state: {e}")))?;

        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        params.set_language(Some("en"));
        params.set_print_realtime(false);
        params.set_print_progress(false);
        params.set_print_timestamps(false);

        state
            .full(params, &samples)
            .map_err(|e| AppError::Config(format!("识别失败: {e}")))?;

        let n = state
            .full_n_segments()
            .map_err(|e| AppError::Config(format!("segments: {e}")))?;
        let mut text = String::new();
        for i in 0..n {
            if let Ok(seg) = state.full_get_segment_text(i) {
                text.push_str(&seg);
            }
        }
        Ok(text.trim().to_string())
    })
    .await
    .map_err(|e| AppError::Config(format!("spawn_blocking: {e}")))?
}
