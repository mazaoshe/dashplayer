import { create } from "zustand";
import type { ISubtitleItem } from "@/types/media";

interface SubtitleState {
  subtitleId: string | null;
  items: ISubtitleItem[];
  activeIndex: number; // -1 = none
  setSubtitles: (id: string, items: ISubtitleItem[]) => void;
  clearSubtitles: () => void;
  setActiveIndex: (index: number) => void;
}

export const useSubtitleStore = create<SubtitleState>((set) => ({
  subtitleId: null,
  items: [],
  activeIndex: -1,
  setSubtitles: (id, items) => set({ subtitleId: id, items, activeIndex: -1 }),
  clearSubtitles: () => set({ subtitleId: null, items: [], activeIndex: -1 }),
  setActiveIndex: (index) => set({ activeIndex: index }),
}));
