import { create } from "zustand";
import type { ISubtitleItem } from "@/types/media";

export type DisplayMode = "en" | "cn" | "bi";

interface SubtitleState {
  subtitleId: string | null;
  items: ISubtitleItem[];
  activeIndex: number;        // -1 = none
  displayMode: DisplayMode;
  loopActive: boolean;
  loopCueIndex: number;       // index of cue being looped

  setSubtitles: (id: string, items: ISubtitleItem[]) => void;
  clearSubtitles: () => void;
  setActiveIndex: (index: number) => void;
  setDisplayMode: (mode: DisplayMode) => void;
  toggleLoop: (cueIndex: number) => void;
}

export const useSubtitleStore = create<SubtitleState>((set, get) => ({
  subtitleId: null,
  items: [],
  activeIndex: -1,
  displayMode: "bi",
  loopActive: false,
  loopCueIndex: -1,

  setSubtitles: (id, items) => set({ subtitleId: id, items, activeIndex: -1 }),
  clearSubtitles: () => set({ subtitleId: null, items: [], activeIndex: -1, loopActive: false, loopCueIndex: -1 }),
  setActiveIndex: (index) => set({ activeIndex: index }),
  setDisplayMode: (mode) => set({ displayMode: mode }),
  toggleLoop: (cueIndex) => {
    const { loopActive } = get();
    if (!loopActive) {
      set({ loopActive: true, loopCueIndex: cueIndex });
    } else {
      set({ loopActive: false, loopCueIndex: -1 });
    }
  },
}));
