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
  position_ms: number;
  created_at: string;
}

interface WordBookExport { tsv: string; count: number }

function formatMs(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function parseTranslation(raw: string) {
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^([a-z]+\.)\s*(.+)$/);
      return m ? { pos: m[1], def: m[2] } : { pos: "", def: line };
    });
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
      <div className="max-w-3xl mx-auto px-6 py-8">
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
          <ul className="space-y-3">
            {words.map((e) => (
              <WordCard key={e.id} entry={e} onRemove={handleRemove} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function WordCard({ entry: e, onRemove }: { entry: WordEntry; onRemove: (word: string) => void }) {
  const lines = parseTranslation(e.translation);

  return (
    <li
      className="group rounded-xl"
      style={{ background: "var(--bg-panel)", padding: "14px 16px" }}
    >
      {/* Row 1: word + phonetic + remove button */}
      <div className="flex items-baseline gap-2 mb-2">
        <span style={{ fontWeight: 700, fontSize: 17, color: "var(--text-primary)", letterSpacing: 0.3 }}>
          {e.word}
        </span>
        {e.phonetic && (
          <span style={{ fontSize: 13, color: "var(--text-tertiary)", fontFamily: "monospace" }}>
            /{e.phonetic}/
          </span>
        )}
        <button
          onClick={() => onRemove(e.word)}
          className="opacity-0 group-hover:opacity-100 transition-opacity ml-auto flex-shrink-0"
          style={{
            background: "none", border: "none",
            color: "var(--text-tertiary)", cursor: "pointer",
            fontSize: 18, lineHeight: 1, padding: "0 2px",
          }}
          title="移除"
        >
          ×
        </button>
      </div>

      {/* Row 2: definitions */}
      {lines.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 3, marginBottom: 8 }}>
          {lines.map((l, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "baseline", fontSize: 14 }}>
              {l.pos && (
                <span style={{
                  flexShrink: 0, fontSize: 12, fontWeight: 600,
                  padding: "1px 5px", borderRadius: 4,
                  background: "rgba(94,106,210,0.2)", color: "#818cf8",
                }}>
                  {l.pos}
                </span>
              )}
              <span style={{ color: "var(--text-primary)", lineHeight: 1.5 }}>{l.def}</span>
            </div>
          ))}
        </div>
      )}

      {/* Row 3: context sentence */}
      {e.context && (
        <p style={{
          fontSize: 13, color: "var(--text-secondary)",
          fontStyle: "italic", lineHeight: 1.55,
          borderLeft: "2px solid rgba(129,140,248,0.35)",
          paddingLeft: 10, marginBottom: 8,
        }}>
          "{e.context}"
        </p>
      )}

      {/* Row 4: source */}
      {(e.video_name || e.position_ms > 0) && (
        <p style={{ fontSize: 12, color: "var(--text-tertiary)", display: "flex", alignItems: "center", gap: 5 }}>
          {e.video_name && <span>{e.video_name}</span>}
          {e.video_name && e.position_ms > 0 && (
            <span style={{ opacity: 0.5 }}>·</span>
          )}
          {e.position_ms > 0 && <span>{formatMs(e.position_ms)}</span>}
        </p>
      )}
    </li>
  );
}
