import { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@/lib/invoke";
import { usePlayerStore } from "@/stores/playerStore";
import type { IVideo } from "@/types/media";

const NON_NATIVE_EXTS = [".mkv", ".avi", ".flv", ".webm", ".wmv", ".ts", ".m2ts"];

function needsProcessing(v: IVideo): boolean {
  const lower = v.file_path.toLowerCase();
  return v.transcoded_path === null &&
    NON_NATIVE_EXTS.some((ext) => lower.endsWith(ext));
}

function formatDuration(ms: number): string {
  if (ms === 0) return "--:--";
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function formatPosition(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

const DONE_THRESHOLD = 0.95;

function mergeVideo(prev: IVideo[], video: IVideo): IVideo[] {
  const idx = prev.findIndex((v) => v.id === video.id);
  if (idx >= 0) {
    const next = [...prev];
    next[idx] = video;
    return next;
  }
  return [video, ...prev];
}

function VideoThumbnail({ fileName, thumbnailPath, duration }: { fileName: string; thumbnailPath: string | null; duration: string }) {
  const ext = fileName.split(".").pop()?.toUpperCase() ?? "MP4";
  const imgSrc = thumbnailPath ? convertFileSrc(thumbnailPath) : null;
  return (
    <div style={{ position: "relative", width: "100%", aspectRatio: "16/9", borderRadius: "10px 10px 0 0", overflow: "hidden", background: "var(--bg-surface)" }}>
      {imgSrc ? (
        <img src={imgSrc} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" style={{ color: "var(--text-tertiary)", opacity: 0.35 }}>
            <polygon points="5 3 19 12 5 21 5 3" />
          </svg>
          <span style={{ fontSize: 14, color: "var(--text-tertiary)", opacity: 0.35, letterSpacing: 1 }}>{ext}</span>
        </div>
      )}
      {duration !== "--:--" && (
        <span style={{
          position: "absolute", bottom: 6, right: 8,
          fontSize: 14, fontWeight: 500, color: "#fff",
          background: "rgba(0,0,0,0.6)", borderRadius: 4,
          padding: "1px 5px", backdropFilter: "blur(4px)",
        }}>
          {duration}
        </span>
      )}
    </div>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const setCurrentVideo = usePlayerStore((s) => s.setCurrentVideo);
  const [videos, setVideos] = useState<IVideo[]>([]);
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [hasDict, setHasDict] = useState(true);
  const [importingDict, setImportingDict] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const processingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    invoke<boolean>("has_dict").then(setHasDict);
  }, []);

  useEffect(() => {
    invoke<IVideo[]>("get_all_videos").then((list) => {
      setVideos(list);
      for (const v of list) {
        if (needsProcessing(v) && !processingRef.current.has(v.id)) {
          processingRef.current.add(v.id);
          setProcessingIds((s) => new Set([...s, v.id]));
          invoke<IVideo>("process_video", { videoId: v.id })
            .then((updated) => setVideos((prev) => mergeVideo(prev, updated)))
            .catch((err) => console.error("process_video failed:", err))
            .finally(() => {
              processingRef.current.delete(v.id);
              setProcessingIds((s) => { const n = new Set(s); n.delete(v.id); return n; });
            });
        }
      }
    }).catch(console.error);
  }, []);

  const resetProgress = useCallback(async (e: React.MouseEvent, videoId: string) => {
    e.stopPropagation();
    await invoke("update_position", { videoId, positionMs: 0, progress: 0.0 });
    setVideos((prev) => prev.map((v) => v.id === videoId ? { ...v, last_position_ms: 0, progress: 0 } : v));
  }, []);

  const handleRemove = useCallback(async (e: React.MouseEvent, videoId: string) => {
    e.stopPropagation();
    await invoke("delete_video", { videoId });
    setVideos((prev) => prev.filter((v) => v.id !== videoId));
  }, []);

  const handleClearAll = useCallback(async () => {
    await invoke("clear_all_videos");
    setVideos([]);
    setConfirmClear(false);
  }, []);

  const importFile = useCallback(async (path: string) => {
    try {
      const video = await invoke<IVideo>("import_file", { path });
      setVideos((prev) => mergeVideo(prev, video));
    } catch (err) {
      console.error("import failed:", err);
    }
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    getCurrentWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "over") {
          setIsDragging(true);
        } else if (event.payload.type === "drop") {
          setIsDragging(false);
          for (const path of event.payload.paths) {
            if (path.toLowerCase().endsWith(".db")) {
              setImportingDict(true);
              try {
                await invoke("import_dict", { srcPath: path });
                setHasDict(true);
              } catch (err) {
                console.error("import_dict failed:", err);
              } finally {
                setImportingDict(false);
              }
            } else {
              await importFile(path);
            }
          }
        } else {
          setIsDragging(false);
        }
      })
      .then((fn) => { unlisten = fn; });
    return () => unlisten?.();
  }, [importFile]);

  const openVideo = useCallback((video: IVideo) => {
    setCurrentVideo(video);
    navigate(`/player/${encodeURIComponent(video.id)}`);
  }, [navigate, setCurrentVideo]);

  const inProgressCount = videos.filter((v) => v.progress > 0 && v.progress < DONE_THRESHOLD).length;
  const hint = inProgressCount > 0 ? `${videos.length} 个视频 · 继续学习` : `${videos.length} 个视频`;

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
      {isDragging && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: "rgba(94,106,210,0.12)", border: "2px dashed var(--accent)" }}
        >
          <p className="text-2xl font-semibold" style={{ color: "var(--accent)" }}>松开以导入</p>
        </div>
      )}

      {/* Nav */}
      <div
        className="flex items-center justify-between px-6 py-4"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        <span className="font-semibold text-base tracking-tight">DashPlayer</span>
        <div className="flex items-center gap-2">
          <NavButton icon={<BookmarkIcon />} label="句子收藏" onClick={() => navigate("/sentences")} />
          <NavButton icon={<BookIcon />} label="生词本" onClick={() => navigate("/wordbook")} />
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 py-6">
        {/* Section header */}
        {videos.length > 0 && (
          <div className="flex items-end justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold">最近播放</h2>
              <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>{hint}</p>
            </div>
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>确认清空？</span>
                <button onClick={handleClearAll} style={dangerBtn}>确认</button>
                <button onClick={() => setConfirmClear(false)} style={ghostBtn}>取消</button>
              </div>
            ) : (
              <button onClick={() => setConfirmClear(true)} style={ghostBtn}>清空</button>
            )}
          </div>
        )}

        {/* Video list */}
        {videos.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center rounded-xl mt-16"
            style={{ height: 200, border: "1px dashed var(--border)", color: "var(--text-tertiary)" }}
          >
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" style={{ opacity: 0.3, marginBottom: 12 }}>
              <rect x="2" y="2" width="20" height="20" rx="3" />
              <polygon points="10 8 16 12 10 16 10 8" />
            </svg>
            <p className="text-sm mb-1">拖入视频或音频文件开始</p>
            <p className="text-xs" style={{ opacity: 0.6 }}>支持 MP4 · MKV · AVI · MP3 · FLAC</p>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 16 }}>
            {videos.map((v) => {
              const isProcessing = processingIds.has(v.id);
              const isDone = v.progress >= DONE_THRESHOLD;
              const pct = Math.min(Math.round(v.progress * 100), 100);
              return (
                <div key={v.id} className="group" style={{ position: "relative" }}>
                  <button
                    onClick={() => !isProcessing && openVideo(v)}
                    disabled={isProcessing}
                    className="w-full text-left rounded-xl overflow-hidden transition-all duration-150"
                    style={{
                      background: "var(--bg-panel)",
                      border: "1px solid var(--border)",
                      opacity: isProcessing ? 0.6 : 1,
                      cursor: isProcessing ? "default" : "pointer",
                      display: "block",
                    }}
                    onMouseEnter={(e) => { if (!isProcessing) e.currentTarget.style.borderColor = "var(--accent)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border)"; }}
                  >
                    {/* Thumbnail */}
                    <VideoThumbnail fileName={v.file_name} thumbnailPath={v.thumbnail_path} duration={formatDuration(v.duration_ms)} />

                    {/* Progress bar — flush below thumbnail */}
                    <div style={{ height: 3, background: "var(--bg-surface)" }}>
                      {v.progress > 0 && (
                        <div style={{
                          height: "100%",
                          width: `${pct}%`,
                          background: "var(--accent)",
                          opacity: isDone ? 0.45 : 1,
                        }} />
                      )}
                    </div>

                    {/* Info */}
                    <div style={{ padding: "10px 12px 12px" }}>
                      <p className="text-sm font-medium truncate" style={{ color: "var(--text-primary)", marginBottom: 4 }}>
                        {v.file_name}
                      </p>
                      <div className="flex items-center justify-between">
                        <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                          {isProcessing ? (
                            <span style={{ color: "var(--accent)" }}>转码中…</span>
                          ) : v.progress > 0 && !isDone ? (
                            `上次 ${formatPosition(v.last_position_ms)}`
                          ) : isDone ? (
                            <span style={{ color: "var(--accent)", opacity: 0.8 }}>已完成</span>
                          ) : "未播放"}
                        </span>
                        {v.progress > 0 && (
                          <span className="text-xs font-medium" style={{ color: isDone ? "var(--accent)" : "var(--text-secondary)", opacity: isDone ? 0.7 : 1 }}>
                            {pct}%
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {/* Hover actions overlay */}
                  <div
                    className="opacity-0 group-hover:opacity-100 transition-opacity"
                    style={{ position: "absolute", top: 6, right: 6, display: "flex", gap: 4 }}
                  >
                    {v.progress > 0 && !isProcessing && (
                      <button onClick={(e) => resetProgress(e, v.id)} style={{ ...overlayBtn }} title="从头">
                        从头
                      </button>
                    )}
                    <button onClick={(e) => handleRemove(e, v.id)} style={{ ...overlayBtn, padding: "2px 6px" }} title="移除">
                      ×
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Dict setup hint */}
        {!hasDict && (
          <div
            className="mt-6 rounded-xl px-4 py-4 text-sm"
            style={{ background: "var(--bg-panel)", border: "1px solid var(--border)" }}
          >
            {importingDict ? (
              <p style={{ color: "var(--accent)" }}>词典导入中，请稍候…</p>
            ) : (
              <>
                <p style={{ fontWeight: 600, color: "var(--text-primary)", marginBottom: 10 }}>
                  📖 启用右键查词需要导入词典
                </p>
                <ol style={{ color: "var(--text-secondary)", lineHeight: 2, paddingLeft: 18, margin: 0 }}>
                  <li>
                    前往{" "}
                    <a
                      href="https://github.com/skywind3000/ECDICT/releases"
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--accent)" }}
                    >
                      ECDICT Releases
                    </a>
                    ，下载最新的{" "}
                    <code style={{ background: "rgba(255,255,255,0.08)", padding: "1px 5px", borderRadius: 4, fontSize: 12 }}>
                      ecdict-sqlite-*.zip
                    </code>
                  </li>
                  <li>解压 zip，得到 <code style={{ background: "rgba(255,255,255,0.08)", padding: "1px 5px", borderRadius: 4, fontSize: 12 }}>ecdict.db</code></li>
                  <li>将 <code style={{ background: "rgba(255,255,255,0.08)", padding: "1px 5px", borderRadius: 4, fontSize: 12 }}>ecdict.db</code> 拖入此窗口即可</li>
                </ol>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function NavButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5"
      style={{
        background: "var(--bg-panel)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: "5px 12px",
        color: "var(--text-secondary)",
        cursor: "pointer",
        fontSize: 14,
      }}
      onMouseEnter={(e) => { e.currentTarget.style.color = "var(--text-primary)"; e.currentTarget.style.background = "var(--bg-surface)"; }}
      onMouseLeave={(e) => { e.currentTarget.style.color = "var(--text-secondary)"; e.currentTarget.style.background = "var(--bg-panel)"; }}
    >
      {icon}
      {label}
    </button>
  );
}

function BookmarkIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function BookIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  );
}

const overlayBtn: React.CSSProperties = {
  background: "rgba(0,0,0,0.65)",
  border: "none",
  borderRadius: 5,
  padding: "2px 8px",
  color: "#fff",
  cursor: "pointer",
  fontSize: 14,
  backdropFilter: "blur(4px)",
};

const ghostBtn: React.CSSProperties = {
  background: "none",
  border: "1px solid var(--border)",
  borderRadius: 6,
  padding: "3px 10px",
  color: "var(--text-tertiary)",
  cursor: "pointer",
  fontSize: 12,
};

const dangerBtn: React.CSSProperties = {
  background: "rgba(239,68,68,0.1)",
  border: "1px solid rgba(239,68,68,0.3)",
  borderRadius: 6,
  padding: "3px 10px",
  color: "#ef4444",
  cursor: "pointer",
  fontSize: 12,
};
