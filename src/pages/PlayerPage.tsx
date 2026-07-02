import { useEffect, useRef, useCallback, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { usePlayerStore } from "@/stores/playerStore";
import { useSubtitleStore } from "@/stores/subtitleStore";
import { useSubtitleSync } from "@/hooks/useSubtitleSync";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { SubtitlePanel } from "@/components/SubtitlePanel";
import { PracticePanel } from "@/components/PracticePanel";
import { DictPopup } from "@/components/DictPopup";
import { invoke } from "@/lib/invoke";
import type { IDictEntry, ISubtitleItem, IVideo } from "@/types/media";

const NON_NATIVE_EXTS = [".mkv", ".avi", ".flv", ".webm", ".wmv", ".ts", ".m2ts"];

const SAVE_INTERVAL_MS = 5000;

function formatPosition(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export function PlayerPage() {
  const { videoId } = useParams<{ videoId: string }>();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const saveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [reprocessing, setReprocessing] = useState(false);
  const retryingRef = useRef(false);
  const [resumeBanner, setResumeBanner] = useState<{ positionMs: number } | null>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [bookmarkToast, setBookmarkToast] = useState(false);
  const bookmarkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dictPopup, setDictPopup] = useState<{
    entry: IDictEntry;
    anchor: { x: number; y: number };
    context: string;
  } | null>(null);

  const handleWordClick = useCallback(async (word: string, anchor: { x: number; y: number }, context: string) => {
    try {
      const entry = await invoke<IDictEntry | null>("lookup_word", { word });
      setDictPopup({
        entry: entry ?? { word, phonetic: "", translation: "", collins: 0, exchange: "" },
        anchor,
        context,
      });
    } catch (err) {
      console.error("[dict] invoke error:", err);
    }
  }, []);

  const {
    currentVideo,
    currentTimeMs,
    playbackSpeed,
    setIsPlaying,
    setCurrentTimeMs,
    setDurationMs,
    setCurrentVideo,
    savePosition,
  } = usePlayerStore();

  const { setSubtitles, clearSubtitles, enterPractice } = useSubtitleStore();
  const loopActive = useSubtitleStore((s) => s.loopActive);
  const loopCueIndex = useSubtitleStore((s) => s.loopCueIndex);
  const items = useSubtitleStore((s) => s.items);

  useSubtitleSync(currentTimeMs);
  useKeyboardShortcuts(videoRef);

  const handleBookmark = useCallback(async (item: ISubtitleItem) => {
    if (!currentVideo || !videoRef.current) return;
    let thumbnail = "";
    try {
      const video = videoRef.current;
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = Math.round(video.videoHeight * (320 / video.videoWidth)) || 180;
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      thumbnail = canvas.toDataURL("image/jpeg", 0.7);
    } catch {
      // thumbnail stays empty on failure
    }
    try {
      await invoke("save_sentence", {
        text: item.text,
        translation: item.translation ?? "",
        positionMs: item.start_ms,
        videoId: currentVideo.id,
        videoName: currentVideo.file_name,
        thumbnail,
      });
      if (bookmarkTimerRef.current) clearTimeout(bookmarkTimerRef.current);
      setBookmarkToast(true);
      bookmarkTimerRef.current = setTimeout(() => setBookmarkToast(false), 2000);
    } catch (err) {
      console.error("[bookmark] save_sentence failed:", err);
    }
  }, [currentVideo]);

  // ── Loop: seek back to start of looped cue when it ends ──
  useEffect(() => {
    if (!loopActive || loopCueIndex < 0 || !items[loopCueIndex]) return;
    const cue = items[loopCueIndex];
    if (currentTimeMs > cue.end_ms + 80 && videoRef.current) {
      videoRef.current.currentTime = cue.start_ms / 1000;
    }
  }, [currentTimeMs, loopActive, loopCueIndex, items]);

  // ── Auto re-process if video fails to load (e.g. cached MP4 was deleted) ──
  const handleVideoError = useCallback(async () => {
    if (retryingRef.current || !currentVideo) return;
    const lower = currentVideo.file_path.toLowerCase();
    if (!NON_NATIVE_EXTS.some((ext) => lower.endsWith(ext))) return;

    retryingRef.current = true;
    setReprocessing(true);
    try {
      const updated = await invoke<IVideo>("process_video", { videoId: currentVideo.id });
      setCurrentVideo(updated);
      // React will re-render the <video src> automatically when currentVideo changes
    } catch (err) {
      console.error("Failed to re-process video on error:", err);
    } finally {
      retryingRef.current = false;
      setReprocessing(false);
    }
  }, [currentVideo, setCurrentVideo]);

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
      const pos = currentVideo.last_position_ms;
      const prog = currentVideo.progress;
      // Don't restore if finished (≥95%) or not started
      if (pos > 0 && prog < 0.95) {
        video.currentTime = pos / 1000;
        setResumeBanner({ positionMs: pos });
        if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = setTimeout(() => setResumeBanner(null), 4000);
      }
    };
    video.addEventListener("loadedmetadata", onLoaded);
    return () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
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

  // Dict popup rendered at root level so it can float above everything

  // Use remuxed MP4 for formats WKWebView can't play natively (e.g. MKV)
  const playbackPath = currentVideo.transcoded_path ?? currentVideo.file_path;
  const videoSrc = convertFileSrc(playbackPath);

  return (
    <div
      className="flex flex-col h-screen"
      style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}
    >
      {dictPopup && (
        <DictPopup
          entry={dictPopup.entry}
          anchor={dictPopup.anchor}
          context={dictPopup.context}
          videoName={currentVideo?.file_name ?? ""}
          positionMs={currentTimeMs}
          onClose={() => setDictPopup(null)}
        />
      )}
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
        {/* Keyboard shortcut hints */}
        <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
          {[
            { keys: ["空格"], label: "暂停" },
            { keys: ["←", "→"], label: "上下句" },
            { keys: ["↓"], label: "重复" },
            { keys: ["R"], label: "循环" },
            { keys: ["P"], label: "跟读" },
            { keys: ["E","C","B"], label: "字幕" },
            { keys: ["T"], label: "主题" },
          ].map(({ keys, label }) => (
            <span key={label} className="flex items-center gap-1" style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
              {keys.map((k) => (
                <kbd key={k} style={{
                  display: "inline-block",
                  padding: "1px 5px",
                  borderRadius: 4,
                  fontSize: 11,
                  fontFamily: "inherit",
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border)",
                  color: "var(--text-secondary)",
                  lineHeight: "1.6",
                }}>
                  {k}
                </kbd>
              ))}
              <span style={{ color: "var(--text-tertiary)", opacity: 0.7 }}>{label}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Main: video + subtitle panel */}
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 flex flex-col min-w-0" style={{ background: "#000" }}>
          {/* Video area */}
          <div className="flex-1 flex items-center justify-center relative min-h-0">
            <video
              ref={videoRef}
              src={videoSrc}
              className="max-h-full max-w-full"
              onPlay={() => { setIsPlaying(true); startSaveTimer(); }}
              onPause={() => { setIsPlaying(false); stopSaveTimer(); }}
              onTimeUpdate={() => {
                if (videoRef.current) setCurrentTimeMs(videoRef.current.currentTime * 1000);
              }}
              onEnded={() => { setIsPlaying(false); stopSaveTimer(); }}
              onError={handleVideoError}
              onClick={() => {
                const v = videoRef.current;
                if (v) v.paused ? v.play() : v.pause();
              }}
              style={{ cursor: "pointer" }}
            />
            {reprocessing && (
              <div className="absolute inset-0 flex items-center justify-center text-sm"
                style={{ background: "rgba(0,0,0,0.7)", color: "var(--text-secondary)" }}>
                转码中，请稍候…
              </div>
            )}
            {bookmarkToast && (
              <div className="absolute top-3 right-3 rounded-lg px-3 py-1.5 text-sm"
                style={{ background: "rgba(0,0,0,0.7)", color: "#a5f3a0", pointerEvents: "none" }}>
                🔖 已收藏
              </div>
            )}
            {resumeBanner && (
              <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
                style={{ background: "rgba(0,0,0,0.75)", color: "#fff" }}>
                <span>从 {formatPosition(resumeBanner.positionMs)} 继续</span>
                <button onClick={() => { if (videoRef.current) videoRef.current.currentTime = 0; setResumeBanner(null); }}
                  style={{ background: "rgba(255,255,255,0.15)", border: "none", borderRadius: 4, padding: "1px 8px", color: "#fff", cursor: "pointer", fontSize: 12 }}>
                  从头
                </button>
                <button onClick={() => setResumeBanner(null)}
                  style={{ background: "none", border: "none", color: "#aaa", cursor: "pointer", fontSize: 14, lineHeight: 1 }}>
                  ×
                </button>
              </div>
            )}
          </div>
          {/* Custom controls */}
          <VideoControls videoRef={videoRef} />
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
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 min-h-0">
              <SubtitlePanel
                onCueClick={(item) => {
                  if (videoRef.current) {
                    videoRef.current.currentTime = item.start_ms / 1000;
                    videoRef.current.play();
                  }
                }}
                onWordClick={handleWordClick}
                onPractice={enterPractice}
                onBookmark={handleBookmark}
              />
            </div>
            <PracticePanel videoRef={videoRef} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Custom video controls ────────────────────────────────────────────────────

function VideoControls({ videoRef }: { videoRef: React.RefObject<HTMLVideoElement | null> }) {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTimeMs = usePlayerStore((s) => s.currentTimeMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const playbackSpeed = usePlayerStore((s) => s.playbackSpeed);
  const [volume, setVolume] = useState(1);
  const [lastVolume, setLastVolume] = useState(1);
  const [volHovering, setVolHovering] = useState(false);
  const [hovering, setHovering] = useState(false);
  // dragPct: local preview position while dragging; null = not dragging
  const [dragPct, setDragPct] = useState<number | null>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);

  const playPct = durationMs > 0 ? Math.min(currentTimeMs / durationMs, 1) : 0;
  const displayPct = dragPct ?? playPct;

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    v.paused ? v.play() : v.pause();
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    if (volume > 0) {
      setLastVolume(volume);
      setVolume(0);
      v.volume = 0;
    } else {
      const restore = lastVolume > 0 ? lastVolume : 1;
      setVolume(restore);
      v.volume = restore;
    }
  };

  const onVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (videoRef.current) videoRef.current.volume = val;
    if (val > 0) setLastVolume(val);
  };

  const ratioFromMouse = (clientX: number) => {
    const bar = seekBarRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const onSeekMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    setDragPct(ratioFromMouse(e.clientX));
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      setDragPct(ratioFromMouse(e.clientX));
    };
    const onUp = (e: MouseEvent) => {
      if (!isDragging.current) return;
      const ratio = ratioFromMouse(e.clientX);
      // Only seek on release — prevents subtitle sync from thrashing during drag
      const v = videoRef.current;
      if (v && durationMs > 0) v.currentTime = ratio * durationMs / 1000;
      isDragging.current = false;
      setDragPct(null);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
  }, [durationMs, videoRef]);

  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 10,
      padding: "0 16px", height: 44, flexShrink: 0,
      background: "#111", borderTop: "1px solid rgba(255,255,255,0.06)",
    }}>
      {/* Play/Pause */}
      <button onClick={togglePlay} style={ctrlBtn}>
        {isPlaying ? <PauseIcon /> : <PlayIcon />}
      </button>

      {/* Time */}
      <span style={{ fontSize: 13, color: "#999", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>
        {formatPosition(dragPct !== null ? dragPct * durationMs : currentTimeMs)} / {formatPosition(durationMs)}
      </span>

      {/* Seek bar */}
      <div
        ref={seekBarRef}
        onMouseDown={onSeekMouseDown}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => { if (!isDragging.current) setHovering(false); }}
        style={{ flex: 1, height: (hovering || dragPct !== null) ? 5 : 3, cursor: "pointer",
          borderRadius: 9999, background: "rgba(255,255,255,0.12)", position: "relative",
          transition: dragPct !== null ? "none" : "height 0.15s" }}
      >
        <div style={{ width: `${displayPct * 100}%`, height: "100%", borderRadius: 9999,
          background: dragPct !== null ? "#fff" : "rgba(255,255,255,0.75)" }} />
        {(hovering || dragPct !== null) && (
          <div style={{
            position: "absolute", top: "50%", left: `${displayPct * 100}%`,
            transform: "translate(-50%, -50%)",
            width: 11, height: 11, borderRadius: "50%", background: "#fff",
          }} />
        )}
      </div>

      {/* Speed */}
      {playbackSpeed !== 1 && (
        <span style={{ fontSize: 12, color: "#888", flexShrink: 0 }}>{playbackSpeed}x</span>
      )}

      {/* Volume */}
      <div
        style={{ display: "flex", alignItems: "center", gap: 4 }}
        onMouseEnter={() => setVolHovering(true)}
        onMouseLeave={() => setVolHovering(false)}
      >
        <button onClick={toggleMute} style={ctrlBtn}>
          {volume === 0 ? <MuteIcon /> : <VolumeIcon />}
        </button>
        <div style={{ width: volHovering ? 72 : 0, overflow: "hidden", transition: "width 0.18s ease" }}>
          <input
            type="range"
            min={0} max={1} step={0.02}
            value={volume}
            onChange={onVolumeChange}
            style={{ width: 72, accentColor: "#818cf8", cursor: "pointer", display: "block" }}
          />
        </div>
      </div>
    </div>
  );
}

const ctrlBtn: React.CSSProperties = {
  background: "none", border: "none", cursor: "pointer",
  color: "#aaa", padding: "4px", display: "flex", alignItems: "center",
};

function PlayIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3" /></svg>;
}
function PauseIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>;
}
function VolumeIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>;
}
function MuteIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>;
}
