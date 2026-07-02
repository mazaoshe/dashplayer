import { useEffect, type RefObject } from "react";
import { useSubtitleStore } from "@/stores/subtitleStore";

export function useKeyboardShortcuts(videoRef: RefObject<HTMLVideoElement | null>) {
  const items = useSubtitleStore((s) => s.items);
  const activeIndex = useSubtitleStore((s) => s.activeIndex);
  const loopActive = useSubtitleStore((s) => s.loopActive);
  const toggleLoop = useSubtitleStore((s) => s.toggleLoop);
  const setDisplayMode = useSubtitleStore((s) => s.setDisplayMode);
  const practiceItem = useSubtitleStore((s) => s.practiceItem);
  const enterPractice = useSubtitleStore((s) => s.enterPractice);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const video = videoRef.current;
      if (!video) return;

      switch (e.key) {
        case " ":
          e.preventDefault();
          video.paused ? video.play() : video.pause();
          break;

        case "ArrowLeft": {
          e.preventDefault();
          if (items.length > 0 && activeIndex > 0) {
            // Jump to start of previous cue
            video.currentTime = items[activeIndex - 1].start_ms / 1000;
          } else if (items.length > 0 && activeIndex === 0) {
            // Replay first cue
            video.currentTime = items[0].start_ms / 1000;
          } else {
            video.currentTime = Math.max(0, video.currentTime - 5);
          }
          break;
        }

        case "ArrowRight": {
          e.preventDefault();
          if (items.length > 0 && activeIndex >= 0 && activeIndex < items.length - 1) {
            // Jump to start of next cue
            video.currentTime = items[activeIndex + 1].start_ms / 1000;
          } else {
            video.currentTime = Math.min(video.duration || 0, video.currentTime + 5);
          }
          break;
        }

        case "ArrowDown": {
          e.preventDefault();
          // Replay current cue from its start
          if (items.length > 0 && activeIndex >= 0) {
            video.currentTime = items[activeIndex].start_ms / 1000;
          }
          break;
        }

        case "r":
        case "R":
          e.preventDefault();
          toggleLoop(activeIndex);
          break;

        case "e":
        case "E":
          e.preventDefault();
          setDisplayMode("en");
          break;

        case "c":
        case "C":
          e.preventDefault();
          setDisplayMode("cn");
          break;

        case "b":
        case "B":
          e.preventDefault();
          setDisplayMode("bi");
          break;

        case "t":
        case "T": {
          e.preventDefault();
          const root = document.documentElement;
          root.dataset.theme = root.dataset.theme === "light" ? "" : "light";
          break;
        }

        case "p":
        case "P":
          // PracticePanel handles P in capture phase when active; this only fires when not in practice
          if (!practiceItem && items.length > 0 && activeIndex >= 0) {
            e.preventDefault();
            enterPractice(items[activeIndex]);
          }
          break;
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [videoRef, items, activeIndex, loopActive, toggleLoop, setDisplayMode, practiceItem, enterPractice]);
}
