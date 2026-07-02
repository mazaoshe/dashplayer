import { useRef, useEffect, useCallback } from "react";
import { useSubtitleStore } from "@/stores/subtitleStore";
import type { ISubtitleItem } from "@/types/media";

// Only render items within this many slots of the active cue.
// Keeps DOM small regardless of total subtitle count.
const HALF_WIN = 40;
const ITEM_H_EST = 40; // px, estimated height per item for spacers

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

  const makeContextMenu = useCallback((itemText: string) => (e: React.MouseEvent) => {
    if (!onWordClick) return;
    e.preventDefault();
    const range = document.caretRangeFromPoint(e.clientX, e.clientY);
    if (!range || range.startContainer.nodeType !== Node.TEXT_NODE) return;
    const text = range.startContainer.textContent ?? "";
    const offset = range.startOffset;
    let start = offset;
    let end = offset;
    while (start > 0 && /[a-zA-Z'-]/.test(text[start - 1])) start--;
    while (end < text.length && /[a-zA-Z'-]/.test(text[end])) end++;
    const word = text.slice(start, end).toLowerCase().replace(/[^a-zA-Z'-]/g, "");
    if (!word) return;
    onWordClick(word, { x: e.clientX, y: e.clientY }, itemText);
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
              className="px-4 py-1 text-sm leading-relaxed transition-colors duration-100 group relative"
              onClick={() => onCueClick?.(item)}
              onContextMenu={makeContextMenu(item.text)}
              style={{
                cursor: onCueClick ? "pointer" : "default",
                color: isActive ? "var(--text-primary)" : "var(--text-tertiary)",
                background: isLooped
                  ? "rgba(94,106,210,0.12)"
                  : isActive
                  ? "var(--bg-surface)"
                  : "transparent",
                borderLeft: isLooped
                  ? "3px solid var(--accent)"
                  : isActive
                  ? "3px solid var(--text-secondary)"
                  : "3px solid transparent",
              }}
            >
              {displayMode === "cn" && !item.translation ? (
                <span style={{ opacity: 0.35 }}>{item.text}</span>
              ) : (
                <>
                  {showEn && <span className="pr-6">{item.text}</span>}
                  {showCn && (
                    <span
                      className="block text-xs mt-0.5"
                      style={{ color: isActive ? "var(--text-secondary)" : "var(--text-tertiary)" }}
                    >
                      {item.translation}
                    </span>
                  )}
                </>
              )}
              {/* Action buttons: visible on row hover */}
              {(onPractice || onBookmark) && (
                <div className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
                  {onBookmark && (
                    <button
                      style={hoverBtn}
                      onClick={(e) => { e.stopPropagation(); onBookmark(item); }}
                      title="收藏句子"
                    >
                      🔖
                    </button>
                  )}
                  {onPractice && (
                    <button
                      style={hoverBtn}
                      onClick={(e) => { e.stopPropagation(); onPractice(item); }}
                      title="跟读练习 (P)"
                    >
                      🎤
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
  background: "var(--accent)",
  border: "none",
  borderRadius: 4,
  padding: "2px 5px",
  cursor: "pointer",
  fontSize: 12,
  color: "#fff",
  lineHeight: 1.5,
};
