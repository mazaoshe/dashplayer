import { useRef, useEffect } from "react";
import { useSubtitleStore } from "@/stores/subtitleStore";

export function SubtitlePanel() {
  const items = useSubtitleStore((s) => s.items);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  // Keep active cue scrolled into view
  useEffect(() => {
    if (activeRef.current && listRef.current) {
      activeRef.current.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [activeIndex]);

  if (items.length === 0) {
    return (
      <div
        className="flex items-center justify-center h-full text-sm"
        style={{ color: "var(--text-tertiary)" }}
      >
        拖入同名 .srt 文件以加载字幕
      </div>
    );
  }

  return (
    <div
      ref={listRef}
      className="h-full overflow-y-auto py-2"
      style={{ scrollbarWidth: "thin" }}
    >
      {items.map((item, i) => {
        const isActive = i === activeIndex;
        return (
          <div
            key={item.id}
            ref={isActive ? activeRef : undefined}
            className="px-4 py-1 text-sm leading-relaxed transition-colors duration-100"
            style={{
              color: isActive ? "var(--text-primary)" : "var(--text-tertiary)",
              background: isActive ? "var(--bg-surface)" : "transparent",
              borderLeft: isActive ? "3px solid var(--accent)" : "3px solid transparent",
            }}
          >
            <span>{item.text}</span>
            {item.translation && (
              <span
                className="block text-xs mt-0.5"
                style={{ color: "var(--text-tertiary)" }}
              >
                {item.translation}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
