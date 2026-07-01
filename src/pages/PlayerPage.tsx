import { useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { usePlayerStore } from "@/stores/playerStore";
import { useSubtitleStore } from "@/stores/subtitleStore";
import { useSubtitleSync } from "@/hooks/useSubtitleSync";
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

  // Keep subtitle display in sync with playback position
  useSubtitleSync(currentTimeMs);

  // Redirect if no video selected
  useEffect(() => {
    if (!currentVideo || currentVideo.id !== decodeURIComponent(videoId ?? "")) {
      navigate("/");
    }
  }, [currentVideo, videoId, navigate]);

  // Restore subtitle state from DB on mount
  useEffect(() => {
    if (!currentVideo) return;
    invoke<string | null>("get_subtitle_for_video", { videoId: currentVideo.id })
      .then(async (subtitleId) => {
        if (!subtitleId) return;
        const items = await invoke<ISubtitleItem[]>("get_subtitle_items", { subtitleId });
        setSubtitles(subtitleId, items);
      })
      .catch(console.error);

    return () => clearSubtitles();
  }, [currentVideo, setSubtitles, clearSubtitles]);

  // Load SRT via Tauri drag-drop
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
          const items = await invoke<ISubtitleItem[]>("get_subtitle_items", { subtitleId });
          setSubtitles(subtitleId, items);
        } catch (err) {
          console.error("Failed to load subtitles:", err);
        }
      })
      .then((fn) => { unlisten = fn; });

    return () => unlisten?.();
  }, [currentVideo, setSubtitles]);

  // Restore playback position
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

  const videoSrc = convertFileSrc(currentVideo.file_path);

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
        <span className="text-sm truncate" style={{ color: "var(--text-secondary)" }}>
          {currentVideo.file_name}
        </span>
      </div>

      {/* Main: video + subtitle panel side by side */}
      <div className="flex flex-1 min-h-0">
        {/* Video */}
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
