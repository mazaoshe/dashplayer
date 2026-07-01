import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@/lib/invoke";
import { usePlayerStore } from "@/stores/playerStore";
import type { IVideo } from "@/types/media";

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

export function HomePage() {
  const navigate = useNavigate();
  const setCurrentVideo = usePlayerStore((s) => s.setCurrentVideo);
  const [videos, setVideos] = useState<IVideo[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    invoke<IVideo[]>("get_all_videos").then(setVideos).catch(console.error);
  }, []);

  const importFile = useCallback(async (path: string) => {
    try {
      const video = await invoke<IVideo>("import_file", { path });
      setVideos((prev) => prev.find((v) => v.id === video.id) ? prev : [video, ...prev]);
    } catch (err) {
      console.error("import failed:", err);
    }
  }, []);

  // Tauri 原生拖拽事件（能拿到真实文件路径）
  useEffect(() => {
    let unlisten: (() => void) | undefined;

    getCurrentWindow()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "over") {
          setIsDragging(true);
        } else if (event.payload.type === "drop") {
          setIsDragging(false);
          for (const path of event.payload.paths) {
            await importFile(path);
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
        <h1 className="text-2xl font-semibold mb-6">DashPlayer</h1>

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
            {videos.map((v) => (
              <li key={v.id}>
                <button
                  onClick={() => openVideo(v)}
                  className="w-full text-left rounded-lg px-4 py-3 transition-colors duration-150 flex items-center gap-4"
                  style={{ background: "var(--bg-panel)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-surface)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "var(--bg-panel)")}
                >
                  <div className="w-1 h-10 rounded-full flex-shrink-0 overflow-hidden"
                    style={{ background: "var(--bg-surface)" }}>
                    <div
                      className="w-full rounded-full"
                      style={{
                        height: `${Math.round(v.progress * 100)}%`,
                        background: "var(--accent)",
                        minHeight: v.progress > 0 ? "4px" : "0",
                      }}
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{v.file_name}</p>
                    <p className="text-sm" style={{ color: "var(--text-tertiary)" }}>
                      {formatDuration(v.duration_ms)} · {formatSize(v.file_size)}
                      {v.progress > 0 && (
                        <span className="ml-2" style={{ color: "var(--accent)" }}>
                          {Math.round(v.progress * 100)}%
                        </span>
                      )}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
