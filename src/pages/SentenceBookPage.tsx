import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@/lib/invoke";

interface SentenceEntry {
  id: number;
  text: string;
  translation: string;
  position_ms: number;
  video_id: string;
  video_name: string;
  thumbnail: string;
  created_at: string;
}

function formatPosition(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export function SentenceBookPage() {
  const navigate = useNavigate();
  const [sentences, setSentences] = useState<SentenceEntry[]>([]);

  useEffect(() => {
    invoke<SentenceEntry[]>("get_sentence_book").then(setSentences).catch(console.error);
  }, []);

  const handleRemove = useCallback(async (id: number) => {
    await invoke("delete_sentence", { id });
    setSentences((prev) => prev.filter((e) => e.id !== id));
  }, []);

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
      <div className="max-w-4xl mx-auto px-6 py-8">
        {/* Header */}
        <div className="flex items-center gap-4 mb-6">
          <button
            onClick={() => navigate("/")}
            style={{ background: "none", border: "none", color: "var(--text-tertiary)", cursor: "pointer", fontSize: 20, lineHeight: 1 }}
          >
            ←
          </button>
          <h1 className="text-2xl font-semibold">句子收藏</h1>
          <span style={{ fontSize: 14, color: "var(--text-tertiary)" }}>{sentences.length} 句</span>
        </div>

        {sentences.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center h-48 rounded-xl"
            style={{ border: "1px dashed var(--border)", color: "var(--text-secondary)" }}
          >
            <p className="text-lg mb-1">还没有收藏的句子</p>
            <p className="text-sm">在播放器字幕面板中点击 🔖 即可收藏</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {sentences.map((e) => (
              <li
                key={e.id}
                className="group rounded-xl overflow-hidden flex gap-4"
                style={{ background: "var(--bg-panel)" }}
              >
                {/* Thumbnail */}
                {e.thumbnail ? (
                  <img
                    src={e.thumbnail}
                    alt=""
                    style={{ width: 120, height: 68, objectFit: "cover", flexShrink: 0 }}
                  />
                ) : (
                  <div
                    style={{
                      width: 120, height: 68, flexShrink: 0,
                      background: "var(--bg-surface)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      color: "var(--text-tertiary)", fontSize: 20,
                    }}
                  >
                    🎬
                  </div>
                )}

                {/* Content */}
                <div className="flex-1 min-w-0 py-3 pr-2">
                  <p className="text-sm font-medium leading-snug" style={{ color: "var(--text-primary)" }}>
                    {e.text}
                  </p>
                  {e.translation && (
                    <p className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
                      {e.translation}
                    </p>
                  )}
                  <p className="text-xs mt-1.5" style={{ color: "var(--text-tertiary)", opacity: 0.7 }}>
                    {e.video_name}{e.position_ms > 0 && ` · ${formatPosition(e.position_ms)}`}
                  </p>
                </div>

                {/* Remove */}
                <button
                  onClick={() => handleRemove(e.id)}
                  className="opacity-0 group-hover:opacity-100 transition-opacity self-start mt-3 mr-3 flex-shrink-0"
                  style={{
                    background: "none", border: "none",
                    color: "var(--text-tertiary)", cursor: "pointer", fontSize: 18, lineHeight: 1,
                  }}
                  title="移除"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
