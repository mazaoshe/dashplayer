import { useEffect, useRef } from "react";
import type { IDictEntry } from "@/types/media";

interface Props {
  entry: IDictEntry;
  anchor: { x: number; y: number }; // right-click mouse position
  onClose: () => void;
}

function CollinsStars({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span style={{ color: "#f59e0b", fontSize: 11, letterSpacing: 1 }}>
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

export function DictPopup({ entry, anchor, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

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

  const vw = window.innerWidth;

  // Show popup centered on the click x, above the click y if room, else below
  let left = anchor.x - POPUP_W / 2;
  left = Math.max(GAP, Math.min(left, vw - POPUP_W - GAP));

  const top =
    anchor.y >= POPUP_H_EST + GAP
      ? anchor.y - POPUP_H_EST - GAP
      : anchor.y + GAP;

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
      {/* Word + phonetic + stars */}
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
        <span style={{ fontWeight: 700, fontSize: 16, color: "#fff" }}>
          {entry.word}
        </span>
        {entry.phonetic && (
          <span style={{ fontSize: 12, color: "#888", fontFamily: "monospace" }}>
            /{entry.phonetic}/
          </span>
        )}
        {entry.collins > 0 && (
          <span style={{ marginLeft: "auto" }}>
            <CollinsStars n={entry.collins} />
          </span>
        )}
      </div>

      <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", marginBottom: 8 }} />

      {/* Definitions */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {lines.length > 0 ? lines.map((l, i) => (
          <div key={i} style={{ display: "flex", gap: 6, alignItems: "flex-start", fontSize: 13 }}>
            {l.pos && (
              <span style={{
                flexShrink: 0,
                fontSize: 11,
                fontWeight: 600,
                padding: "1px 5px",
                borderRadius: 4,
                background: "rgba(94,106,210,0.25)",
                color: "#818cf8",
                lineHeight: "1.7",
              }}>
                {l.pos}
              </span>
            )}
            <span style={{ color: "#e2e2f0", lineHeight: 1.5 }}>{l.def}</span>
          </div>
        )) : (
          <span style={{ fontSize: 13, color: "#666" }}>词库中未收录此词</span>
        )}
      </div>
    </div>
  );
}
