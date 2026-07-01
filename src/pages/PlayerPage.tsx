import { useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { usePlayerStore } from "@/stores/playerStore";
import { useSubtitleStore } from "@/stores/subtitleStore";
import { useSubtitleSync } from "@/hooks/useSubtitleSync";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { SubtitlePanel } from "@/components/SubtitlePanel";
import { invoke } from "@/lib/invoke";
import type { ISubtitleItem } from "@/types/media";

const SAVE_INTERVAL_MS = 5000;

export function PlayerPage() {
  const { videoId } = useParams<{ videoId: string }>();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const saveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const {
    currentVideo,
    currentTimeMs,
    playbackSpeed,
    setIsPlaying,
    setCurrentTimeMs,
    setDurationMs,
    savePosition,
  } = usePlayerStore();

  const { setSubtitles, clearSubtitles } = useSubtitleStore();
  const loopActive = useSubtitleStore((s) => s.loopActive);
  const loopCueIndex = useSubtitleStore((s) => s.loopCueIndex);
  const items = useSubtitleStore((s) => s.items);

  useSubtitleSync(currentTimeMs);
  useKeyboardShortcuts(videoRef);

  // ── Loop: seek back to start of looped cue when it ends ──
  useEffect(() => {
    if (!loopActive || loopCueIndex < 0 || !items[loopCueIndex]) return;
    const cue = items[loopCueIndex];
    if (currentTimeMs > cue.end_ms + 80 && videoRef.current) {
      videoRef.current.currentTime = cue.start_ms / 1000;
    }
  }, [currentTimeMs, loopActive, loopCueIndex, items]);

  // ── Guard: redirect if no video selected ──
  useEffect(() => {
    if (!currentVideo || currentVideo.id !== decodeURIComponent(videoId ?? "")) {
      navigate("/");
    }
  }, [currentVideo, videoId, navigate]);

  // ── Restore subtitle from DB on mount ──
  useEffect(() => {
    if (!currentVideo) return;
    invoke<string | null>("get_subtitle_for_video", { videoId: currentVideo.id })
      .then(async (subtitleId) => {
        if (!subtitleId) return;
        const cues = await invoke<ISubtitleItem[]>("get_subtitle_items", { subtitleId });
        setSubtitles(subtitleId, cues);
      })
      .catch(console.error);

    return () => clearSubtitles();
  }, [currentVideo, setSubtitles, clearSubtitles]);

  // ── SRT drag-drop onto player ──
  useEffect(() => {
    if (!currentVideo) return;
    let unlisten: (() => void) | undefined;

    getCurrentWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type !== "drop") return;
        const srtPath = event.payload.paths.find((p) =>
          p.toLowerCase().endsWith(".srt")
        );
        if (!srtPath) return;
        try {
          const subtitleId = await invoke<string>("load_subtitles", {
            videoId: currentVideo.id,
            srtPath,
            language: "en",
          });
          const cues = await invoke<ISubtitleItem[]>("get_subtitle_items", { subtitleId });
          setSubtitles(subtitleId, cues);
        } catch (err) {
          console.error("Failed to load subtitles:", err);
        }
      })
      .then((fn) => { unlisten = fn; });

    return () => unlisten?.();
  }, [currentVideo, setSubtitles]);

  // ── Restore playback position ──
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !currentVideo) return;
    const onLoaded = () => {
      setDurationMs(video.duration * 1000);
      if (currentVideo.last_position_ms > 0) {
        video.currentTime = currentVideo.last_position_ms / 1000;
      }
    };
    video.addEventListener("loadedmetadata", onLoaded);
    return () => video.removeEventListener("loadedmetadata", onLoaded);
  }, [currentVideo, setDurationMs]);

  const startSaveTimer = useCallback(() => {
    if (saveTimerRef.current) clearInterval(saveTimerRef.current);
    saveTimerRef.current = setInterval(() => {
      const video = videoRef.current;
      if (video && currentVideo) {
        setCurrentTimeMs(video.currentTime * 1000);
        savePosition(currentVideo.id, Math.floor(video.currentTime * 1000));
      }
    }, SAVE_INTERVAL_MS);
  }, [currentVideo, savePosition, setCurrentTimeMs]);

  const stopSaveTimer = useCallback(() => {
    if (saveTimerRef.current) {
      clearInterval(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  // ── Save position on unmount ──
  useEffect(() => {
    return () => {
      stopSaveTimer();
      const video = videoRef.current;
      if (video && currentVideo) {
        savePosition(currentVideo.id, Math.floor(video.currentTime * 1000));
      }
    };
  }, [currentVideo, savePosition, stopSaveTimer]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackSpeed;
  }, [playbackSpeed]);

  if (!currentVideo) return null;

  // Use remuxed MP4 for formats WKWebView can't play natively (e.g. MKV)
  const playbackPath = currentVideo.transcoded_path ?? currentVideo.file_path;
  const videoSrc = convertFileSrc(playbackPath);

  return (
    <div
      className="flex flex-col h-screen"
      style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}
    >
      {/* Top bar */}
      <div
        className="flex items-center gap-3 px-4 py-2 flex-shrink-0"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        <button
          onClick={() => navigate("/")}
          className="text-sm px-3 py-1 rounded"
          style={{ color: "var(--text-secondary)" }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text-primary)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-secondary)")}
        >
          ← 返回
        </button>
        <span className="text-sm truncate flex-1" style={{ color: "var(--text-secondary)" }}>
          {currentVideo.file_name}
        </span>
        {/* Keyboard shortcut hint */}
        <span className="text-xs flex-shrink-0" style={{ color: "var(--text-tertiary)" }}>
          空格 暂停 · ←/→ 上下句 · ↓ 重复 · R 循环 · E/C/B 字幕 · T 主题
        </span>
      </div>

      {/* Main: video + subtitle panel */}
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 flex items-center justify-center" style={{ background: "#000" }}>
          <video
            ref={videoRef}
            src={videoSrc}
            controls
            className="max-h-full max-w-full"
            onPlay={() => { setIsPlaying(true); startSaveTimer(); }}
            onPause={() => { setIsPlaying(false); stopSaveTimer(); }}
            onTimeUpdate={() => {
              if (videoRef.current) setCurrentTimeMs(videoRef.current.currentTime * 1000);
            }}
            onEnded={() => { setIsPlaying(false); stopSaveTimer(); }}
          />
        </div>

        {/* Subtitle panel */}
        <div
          className="w-72 flex-shrink-0 flex flex-col"
          style={{
            borderLeft: "1px solid var(--border)",
            background: "var(--bg-panel)",
          }}
        >
          <div
            className="px-4 py-2 text-xs font-medium flex-shrink-0"
            style={{ borderBottom: "1px solid var(--border)", color: "var(--text-secondary)" }}
          >
            字幕
          </div>
          <div className="flex-1 min-h-0">
            <SubtitlePanel />
          </div>
        </div>
      </div>
    </div>
  );
}
