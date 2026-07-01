import { useRef, useEffect } from "react";
import { useSubtitleStore } from "@/stores/subtitleStore";

export function SubtitlePanel() {
  const items = useSubtitleStore((s) => s.items);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const displayMode = useSubtitleStore((s) => s.displayMode);
  const loopActive = useSubtitleStore((s) => s.loopActive);
  const loopCueIndex = useSubtitleStore((s) => s.loopCueIndex);
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [activeIndex]);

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
        {items.map((item, i) => {
          const isActive = i === activeIndex;
          const isLooped = loopActive && i === loopCueIndex;
          const showEn = displayMode === "en" || displayMode === "bi";
          const showCn = (displayMode === "cn" || displayMode === "bi") && item.translation;

          return (
            <div
              key={item.id}
              ref={isActive ? activeRef : undefined}
              className="px-4 py-1 text-sm leading-relaxed transition-colors duration-100"
              style={{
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
                  {showEn && <span>{item.text}</span>}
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
            </div>
          );
        })}
      </div>
    </div>
  );
}
