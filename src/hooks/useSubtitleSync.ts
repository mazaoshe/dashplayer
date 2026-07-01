import { useEffect, useRef } from "react";
import { useSubtitleStore } from "@/stores/subtitleStore";

/**
 * Binary-search for the active subtitle cue at `currentMs`.
 * Returns the index, or -1 if none match.
 */
function findActiveIndex(
  items: { start_ms: number; end_ms: number }[],
  currentMs: number
): number {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = items[mid];
    if (currentMs < item.start_ms) {
      hi = mid - 1;
    } else if (currentMs > item.end_ms) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return -1;
}

export function useSubtitleSync(currentMs: number) {
  const items = useSubtitleStore((s) => s.items);
  const setActiveIndex = useSubtitleStore((s) => s.setActiveIndex);
  const lastIndexRef = useRef(-1);

  useEffect(() => {
    if (items.length === 0) return;
    const next = findActiveIndex(items, currentMs);
    if (next !== lastIndexRef.current) {
      lastIndexRef.current = next;
      setActiveIndex(next);
    }
  }, [currentMs, items, setActiveIndex]);
}
