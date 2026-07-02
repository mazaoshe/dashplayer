import { useEffect, useRef, useState } from "react";
import type { IDictEntry } from "@/types/media";
import { invoke } from "@/lib/invoke";

interface Props {
  entry: IDictEntry;
  anchor: { x: number; y: number };
  context?: string;
  videoName?: string;
  positionMs?: number;
  onClose: () => void;
}

function CollinsStars({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span style={{ color: "#f59e0b", fontSize: 14, letterSpacing: 1 }}>
      {"★".repeat(Math.min(n, 5))}
      <span style={{ opacity: 0.3 }}>{"★".repeat(Math.max(0, 5 - n))}</span>
    </span>
  );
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

const POPUP_W = 288;
const POPUP_H_EST = 160;
const GAP = 10;

export function DictPopup({ entry, anchor, context = "", videoName = "", positionMs = 0, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    invoke<boolean>("is_word_saved", { word: entry.word })
      .then(setSaved)
      .catch(() => {});
  }, [entry.word]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [onClose]);

  const speak = () => {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(entry.word);
    u.lang = "en-US";
    window.speechSynthesis.speak(u);
  };

  const toggleSave = async () => {
    try {
      if (saved) {
        await invoke("remove_word", { word: entry.word });
        setSaved(false);
      } else {
        await invoke("save_word", {
          word: entry.word,
          phonetic: entry.phonetic ?? "",
          translation: entry.translation ?? "",
          context,
          videoName,
          positionMs,
        });
        setSaved(true);
      }
    } catch (err) {
      console.error("word book error:", err);
    }
  };

  const vw = window.innerWidth;
  let left = anchor.x - POPUP_W / 2;
  left = Math.max(GAP, Math.min(left, vw - POPUP_W - GAP));
  const top = anchor.y >= POPUP_H_EST + GAP ? anchor.y - POPUP_H_EST - GAP : anchor.y + GAP;

  const lines = parseTranslation(entry.translation);

  return (
    <div
      ref={ref}
      style={{
        position: "fixed",
        left,
        top,
        width: POPUP_W,
        zIndex: 2000,
        background: "#1c1c2e",
        border: "1px solid rgba(255,255,255,0.12)",
        borderRadius: 10,
        boxShadow: "0 12px 40px rgba(0,0,0,0.7), 0 0 0 1px rgba(94,106,210,0.2)",
        padding: "12px 14px",
        color: "#e2e2f0",
      }}
    >
      {/* Row 1: word + speak + save button */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 3 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span style={{ fontWeight: 700, fontSize: 18, color: "#fff", wordBreak: "break-all" }}>
            {entry.word}
          </span>
          <button
            onClick={speak}
            title="朗读"
            style={{
              background: "none", border: "none", cursor: "pointer",
              color: "#666", padding: 0, flexShrink: 0, lineHeight: 1,
              display: "flex", alignItems: "center",
            }}
          >
            <SpeakIcon />
          </button>
        </div>
        <button
          onClick={toggleSave}
          title={saved ? "从生词本移除" : "加入生词本"}
          style={{
            background: "none", border: "none", cursor: "pointer",
            fontSize: 18, lineHeight: 1, flexShrink: 0, marginLeft: 8,
            color: saved ? "#818cf8" : "#555", padding: 0,
          }}
        >
          {saved ? "★" : "☆"}
        </button>
      </div>

      {/* Row 2: phonetic + collins stars */}
      {(entry.phonetic || entry.collins > 0) && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <span style={{ fontSize: 13, color: "#888", fontFamily: "monospace" }}>
            {entry.phonetic ? `/${entry.phonetic}/` : ""}
          </span>
          {entry.collins > 0 && <CollinsStars n={entry.collins} />}
        </div>
      )}

      <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", marginBottom: 8 }} />

      {/* Definitions */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {lines.length > 0 ? lines.map((l, i) => (
          <div key={i} style={{ display: "flex", gap: 6, alignItems: "flex-start", fontSize: 13 }}>
            {l.pos && (
              <span style={{
                flexShrink: 0, fontSize: 14, fontWeight: 600,
                padding: "1px 5px", borderRadius: 4,
                background: "rgba(94,106,210,0.25)", color: "#818cf8", lineHeight: "1.7",
              }}>
                {l.pos}
              </span>
            )}
            <span style={{ color: "#e2e2f0", lineHeight: 1.5 }}>{l.def}</span>
          </div>
        )) : (
          <span style={{ fontSize: 14, color: "#666" }}>词库中未收录此词</span>
        )}
      </div>
    </div>
  );
}

function SpeakIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}
