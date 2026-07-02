import { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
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

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatPosition(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

const DONE_THRESHOLD = 0.95;

/** Merge updated video into list, or prepend if new. */
function mergeVideo(prev: IVideo[], video: IVideo): IVideo[] {
  const idx = prev.findIndex((v) => v.id === video.id);
  if (idx >= 0) {
    const next = [...prev];
    next[idx] = video;
    return next;
  }
  return [video, ...prev];
}

export function HomePage() {
  const navigate = useNavigate();
  const setCurrentVideo = usePlayerStore((s) => s.setCurrentVideo);
  const [videos, setVideos] = useState<IVideo[]>([]);
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [hasDict, setHasDict] = useState(true); // optimistic, checked on mount
  const [importingDict, setImportingDict] = useState(false);
  const processingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    invoke<boolean>("has_dict").then(setHasDict);
  }, []);

  // Load list on mount, then auto-process any MKV/AVI without transcoded_path
  useEffect(() => {
    invoke<IVideo[]>("get_all_videos").then((list) => {
      setVideos(list);
      // Background-process videos that need remux but haven't been processed yet
      for (const v of list) {
        if (needsProcessing(v) && !processingRef.current.has(v.id)) {
          processingRef.current.add(v.id);
          setProcessingIds((s) => new Set([...s, v.id]));
          invoke<IVideo>("process_video", { videoId: v.id })
            .then((updated) => {
              setVideos((prev) => mergeVideo(prev, updated));
            })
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

  const importFile = useCallback(async (path: string) => {
    try {
      const video = await invoke<IVideo>("import_file", { path });
      setVideos((prev) => mergeVideo(prev, video));
    } catch (err) {
      console.error("import failed:", err);
    }
  }, []);

  // Tauri native drag-drop (has real file paths)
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

  const openVideo = useCallback(
    (video: IVideo) => {
      setCurrentVideo(video);
      navigate(`/player/${encodeURIComponent(video.id)}`);
    },
    [navigate, setCurrentVideo]
  );

  return (
    <div
      className="min-h-screen"
      style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}
    >
      {isDragging && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: "rgba(94,106,210,0.15)", border: "2px dashed var(--accent)" }}
        >
          <p className="text-2xl font-semibold" style={{ color: "var(--accent)" }}>
            松开以导入
          </p>
        </div>
      )}

      <div className="max-w-4xl mx-auto px-6 py-8">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-semibold">DashPlayer</h1>
          <div className="flex gap-2">
            <button
              onClick={() => navigate("/sentences")}
              style={{
                background: "var(--bg-panel)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                padding: "6px 14px",
                color: "var(--text-secondary)",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              句子收藏
            </button>
            <button
              onClick={() => navigate("/wordbook")}
              style={{
                background: "var(--bg-panel)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                padding: "6px 14px",
                color: "var(--text-secondary)",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              生词本
            </button>
          </div>
        </div>

        {videos.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center h-64 rounded-xl"
            style={{ border: "1px dashed var(--border)", color: "var(--text-secondary)" }}
          >
            <p className="text-lg mb-2">拖入视频或音频文件开始</p>
            <p className="text-sm">支持 MP4 · MKV · AVI · MP3 · FLAC</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {videos.map((v) => {
              const isProcessing = processingIds.has(v.id);
              const isDone = v.progress >= DONE_THRESHOLD;
              const inProgress = v.progress > 0 && !isDone;
              return (
                <li key={v.id}>
                  <div className="group relative">
                    <button
                      onClick={() => !isProcessing && openVideo(v)}
                      disabled={isProcessing}
                      className="w-full text-left rounded-lg px-4 pt-3 pb-2 transition-colors duration-150"
                      style={{
                        background: "var(--bg-panel)",
                        opacity: isProcessing ? 0.6 : 1,
                        cursor: isProcessing ? "default" : "pointer",
                      }}
                      onMouseEnter={(e) => {
                        if (!isProcessing) e.currentTarget.style.background = "var(--bg-surface)";
                      }}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "var(--bg-panel)")}
                    >
                      <div className="flex items-center gap-3">
                        {/* Done checkmark */}
                        {isDone && (
                          <span style={{ color: "var(--accent)", fontSize: 16, flexShrink: 0 }}>✓</span>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate pr-8">{v.file_name}</p>
                          <p className="text-sm mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                            {isProcessing ? (
                              <span style={{ color: "var(--accent)" }}>转码中，请稍候…</span>
                            ) : (
                              <>
                                {formatDuration(v.duration_ms)} · {formatSize(v.file_size)}
                                {inProgress && (
                                  <span className="ml-2" style={{ color: "var(--accent)" }}>
                                    上次 {formatPosition(v.last_position_ms)}
                                  </span>
                                )}
                                {isDone && (
                                  <span className="ml-2" style={{ color: "var(--accent)" }}>已看完</span>
                                )}
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Horizontal progress bar */}
                      {v.progress > 0 && (
                        <div className="mt-2 h-0.5 rounded-full overflow-hidden" style={{ background: "var(--bg-surface)" }}>
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.min(v.progress * 100, 100)}%`, background: isDone ? "var(--accent)" : "var(--accent)", opacity: isDone ? 0.4 : 1 }}
                          />
                        </div>
                      )}
                    </button>

                    {/* Reset button — visible on group hover */}
                    {v.progress > 0 && !isProcessing && (
                      <button
                        onClick={(e) => resetProgress(e, v.id)}
                        className="absolute right-3 top-3 opacity-0 group-hover:opacity-100 transition-opacity"
                        style={{
                          background: "var(--bg-surface)",
                          border: "none",
                          borderRadius: 4,
                          padding: "2px 7px",
                          fontSize: 11,
                          color: "var(--text-tertiary)",
                          cursor: "pointer",
                        }}
                        title="从头开始"
                      >
                        从头
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Dict setup hint */}
        {!hasDict && (
          <div
            className="mt-6 rounded-lg px-4 py-3 text-sm flex items-center gap-3"
            style={{ background: "var(--bg-panel)", color: "var(--text-secondary)", border: "1px solid var(--border)" }}
          >
            <span style={{ color: "var(--accent)", fontSize: 18 }}>📖</span>
            <span>
              {importingDict ? (
                <span style={{ color: "var(--accent)" }}>词典导入中…</span>
              ) : (
                <>
                  拖入 <strong>ecdict.db</strong> 文件以启用双击查词功能。
                  词库下载：
                  <a
                    href="https://github.com/skywind3000/ECDICT/releases"
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "var(--accent)", marginLeft: 4 }}
                  >
                    ECDICT Releases
                  </a>
                  （选 ecdict-ultimate-*.zip，解压后拖入 .db 文件）
                </>
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
