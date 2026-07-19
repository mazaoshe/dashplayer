import { useRef, useEffect, useCallback } from "react";
import { useSubtitleStore } from "@/stores/subtitleStore";
import type { ISubtitleItem } from "@/types/media";

const HALF_WIN = 40;
const ITEM_H_EST = 40;

function formatMs(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

interface Props {
  onCueClick?: (item: ISubtitleItem) => void;
  onWordClick?: (word: string, anchor: { x: number; y: number }, context: string) => void;
  onPractice?: (item: ISubtitleItem) => void;
  onBookmark?: (item: ISubtitleItem) => void;
}

export function SubtitlePanel({ onCueClick, onWordClick, onPractice, onBookmark }: Props) {
  const items = useSubtitleStore((s) => s.items);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const displayMode = useSubtitleStore((s) => s.displayMode);
  const loopActive = useSubtitleStore((s) => s.loopActive);
  const loopCueIndex = useSubtitleStore((s) => s.loopCueIndex);
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeIndex]);

  // Suppresses the native context menu on right-clicks that don't land on a
  // word span (padding, timestamp column, etc.) — actual word lookups are
  // wired directly on each word span in renderEnglishText below, since
  // point-based hit-testing (document.caretRangeFromPoint) is unreliable
  // across WebKit versions/displays.
  const suppressContextMenu = useCallback((e: React.MouseEvent) => {
    if (onWordClick) e.preventDefault();
  }, [onWordClick]);

  const renderEnglishText = useCallback((text: string, itemText: string) => {
    if (!onWordClick) return text;
    return text.split(/([a-zA-Z'-]+)/).map((part, idx) => {
      if (!/^[a-zA-Z'-]+$/.test(part)) return part;
      return (
        <span
          key={idx}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const word = part.toLowerCase();
            if (word) onWordClick(word, { x: e.clientX, y: e.clientY }, itemText);
          }}
        >
          {part}
        </span>
      );
    });
  }, [onWordClick]);

  if (items.length === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full gap-1 text-sm px-4 text-center"
        style={{ color: "var(--text-tertiary)" }}
      >
        <span>拖入 .srt 文件以加载字幕</span>
      </div>
    );
  }

  // Windowing: render only items near the active cue
  const center = activeIndex >= 0 ? activeIndex : 0;
  const winStart = Math.max(0, center - HALF_WIN);
  const winEnd = Math.min(items.length, center + HALF_WIN + 1);
  const topSpacerH = winStart * ITEM_H_EST;
  const botSpacerH = (items.length - winEnd) * ITEM_H_EST;

  return (
    <div className="flex flex-col h-full">
      {/* Mode + loop status bar */}
      <div
        className="flex items-center justify-between px-3 py-1 text-xs flex-shrink-0"
        style={{ borderBottom: "1px solid var(--border)", color: "var(--text-tertiary)" }}
      >
        <span>
          {displayMode === "en" && "英文"}
          {displayMode === "cn" && "译文"}
          {displayMode === "bi" && "双语"}
        </span>
        {loopActive && loopCueIndex >= 0 && (
          <span style={{ color: "var(--accent)" }}>
            ⟳ #{items[loopCueIndex]?.seq ?? "—"}
          </span>
        )}
      </div>

      <div
        ref={listRef}
        className="flex-1 overflow-y-auto py-2"
        style={{ scrollbarWidth: "thin" }}
      >
        {topSpacerH > 0 && <div style={{ height: topSpacerH }} />}

        {items.slice(winStart, winEnd).map((item, relIdx) => {
          const i = winStart + relIdx;
          const isActive = i === activeIndex;
          const isLooped = loopActive && i === loopCueIndex;
          const showEn = displayMode === "en" || displayMode === "bi";
          const showCn = (displayMode === "cn" || displayMode === "bi") && item.translation;

          return (
            <div
              key={item.id}
              ref={isActive ? activeRef : undefined}
              className="transition-colors duration-100 group relative"
              onClick={() => onCueClick?.(item)}
              onContextMenu={suppressContextMenu}
              style={{
                cursor: onCueClick ? "pointer" : "default",
                background: isLooped
                  ? "rgba(94,106,210,0.14)"
                  : isActive
                  ? "rgba(94,106,210,0.08)"
                  : "transparent",
                borderLeft: (isLooped || isActive)
                  ? "3px solid var(--accent)"
                  : "3px solid transparent",
                padding: "5px 8px 5px 8px",
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                {/* Fixed-width timestamp column */}
                <span style={{
                  width: 36, flexShrink: 0, fontSize: 12, paddingTop: 2,
                  color: isActive ? "var(--accent)" : "var(--text-tertiary)",
                  opacity: isActive ? 1 : 0.45,
                  fontVariantNumeric: "tabular-nums",
                  textAlign: "right",
                }}>
                  {formatMs(item.start_ms)}
                </span>

                {/* Text content */}
                <div style={{ flex: 1, minWidth: 0, paddingRight: (onPractice || onBookmark) ? 44 : 0 }}>
                  {displayMode === "cn" && !item.translation ? (
                    <span style={{ fontSize: 15, opacity: 0.35, color: "var(--text-tertiary)" }}>{item.text}</span>
                  ) : (
                    <>
                      {showEn && (
                        <span style={{ fontSize: 15, color: isActive ? "var(--text-primary)" : "var(--text-tertiary)" }}>
                          {renderEnglishText(item.text, item.text)}
                        </span>
                      )}
                      {showCn && (
                        <span
                          className="block text-xs mt-0.5"
                          style={{ color: isActive ? "var(--text-secondary)" : "var(--text-tertiary)", opacity: 0.8 }}
                        >
                          {item.translation}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Action buttons */}
              {(onPractice || onBookmark) && (
                <div className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
                  {onBookmark && (
                    <button style={hoverBtn} onClick={(e) => { e.stopPropagation(); onBookmark(item); }} title="收藏句子">
                      <BookmarkIcon />
                    </button>
                  )}
                  {onPractice && (
                    <button style={hoverBtn} onClick={(e) => { e.stopPropagation(); onPractice(item); }} title="跟读 (P)">
                      <MicIcon />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {botSpacerH > 0 && <div style={{ height: botSpacerH }} />}
      </div>
    </div>
  );
}

const hoverBtn: React.CSSProperties = {
  background: "rgba(255,255,255,0.08)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 4,
  padding: "3px 5px",
  cursor: "pointer",
  color: "var(--text-secondary)",
  lineHeight: 1,
  display: "flex",
  alignItems: "center",
};

function BookmarkIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
      <rect x="9" y="2" width="6" height="11" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  );
}
