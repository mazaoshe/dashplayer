import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@/lib/invoke";

interface WordEntry {
  id: number;
  word: string;
  phonetic: string;
  translation: string;
  context: string;
  video_name: string;
  created_at: string;
}

interface WordBookExport { tsv: string; count: number }

function firstLine(translation: string): string {
  return translation.split("\n").find((l) => l.trim()) ?? translation;
}

export function WordBookPage() {
  const navigate = useNavigate();
  const [words, setWords] = useState<WordEntry[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    invoke<WordEntry[]>("get_word_book").then(setWords).catch(console.error);
  }, []);

  const handleRemove = useCallback(async (word: string) => {
    await invoke("remove_word", { word });
    setWords((prev) => prev.filter((e) => e.word !== word));
  }, []);

  const handleExport = useCallback(async () => {
    const { tsv } = await invoke<WordBookExport>("export_word_book");
    await navigator.clipboard.writeText(tsv);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, []);

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
      <div className="max-w-4xl mx-auto px-6 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate("/")}
              style={{ background: "none", border: "none", color: "var(--text-tertiary)", cursor: "pointer", fontSize: 20, lineHeight: 1 }}
            >
              ←
            </button>
            <h1 className="text-2xl font-semibold">生词本</h1>
            <span style={{ fontSize: 14, color: "var(--text-tertiary)" }}>{words.length} 词</span>
          </div>
          {words.length > 0 && (
            <button
              onClick={handleExport}
              style={{
                background: copied ? "rgba(34,197,94,0.15)" : "var(--bg-panel)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                padding: "6px 14px",
                color: copied ? "#22c55e" : "var(--text-secondary)",
                cursor: "pointer",
                fontSize: 14,
              }}
            >
              {copied ? "已复制" : "导出 TSV"}
            </button>
          )}
        </div>

        {/* Word list */}
        {words.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center h-48 rounded-xl"
            style={{ border: "1px dashed var(--border)", color: "var(--text-secondary)" }}
          >
            <p className="text-lg mb-1">还没有收藏的单词</p>
            <p className="text-sm">在播放器中右键单词，点击 ☆ 即可收藏</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {words.map((e) => (
              <li
                key={e.id}
                className="group rounded-lg px-4 py-3 flex gap-4 items-start"
                style={{ background: "var(--bg-panel)" }}
              >
                {/* Word + phonetic */}
                <div style={{ minWidth: 120 }}>
                  <span style={{ fontWeight: 700, fontSize: 15 }}>{e.word}</span>
                  {e.phonetic && (
                    <span style={{ fontSize: 14, color: "var(--text-tertiary)", marginLeft: 6, fontFamily: "monospace" }}>
                      /{e.phonetic}/
                    </span>
                  )}
                </div>

                {/* Translation + context */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    {firstLine(e.translation) || "—"}
                  </p>
                  {e.context && (
                    <p className="text-xs mt-1 truncate" style={{ color: "var(--text-tertiary)" }}>
                      {e.context}
                    </p>
                  )}
                  {e.video_name && (
                    <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)", opacity: 0.6 }}>
                      {e.video_name}
                    </p>
                  )}
                </div>

                {/* Remove button */}
                <button
                  onClick={() => handleRemove(e.word)}
                  className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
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
