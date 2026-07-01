import { useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { convertFileSrc } from "@tauri-apps/api/core";
import { usePlayerStore } from "@/stores/playerStore";

const SAVE_INTERVAL_MS = 5000;

export function PlayerPage() {
  const { videoId } = useParams<{ videoId: string }>();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const saveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const {
    currentVideo,
    playbackSpeed,
    setIsPlaying,
    setCurrentTimeMs,
    setDurationMs,
    savePosition,
  } = usePlayerStore();

  useEffect(() => {
    if (!currentVideo || currentVideo.id !== decodeURIComponent(videoId ?? "")) {
      navigate("/");
    }
  }, [currentVideo, videoId, navigate]);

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

  // convertFileSrc 将系统路径转为 Tauri asset:// 协议 URL
  const videoSrc = convertFileSrc(currentVideo.file_path);

  return (
    <div className="flex flex-col h-screen"
      style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
      <div className="flex items-center gap-3 px-4 py-2 flex-shrink-0"
        style={{ borderBottom: "1px solid var(--border)" }}>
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
    </div>
  );
}
