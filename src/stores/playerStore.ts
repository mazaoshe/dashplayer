import { create } from "zustand";
import { invoke } from "@/lib/invoke";
import type { IVideo } from "@/types/media";

interface PlayerState {
  currentVideo: IVideo | null;
  isPlaying: boolean;
  currentTimeMs: number;
  durationMs: number;
  playbackSpeed: number;

  setCurrentVideo: (video: IVideo) => void;
  setIsPlaying: (playing: boolean) => void;
  setCurrentTimeMs: (ms: number) => void;
  setDurationMs: (ms: number) => void;
  setPlaybackSpeed: (speed: number) => void;
  savePosition: (videoId: string, positionMs: number) => Promise<void>;
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentVideo: null,
  isPlaying: false,
  currentTimeMs: 0,
  durationMs: 0,
  playbackSpeed: 1.0,

  setCurrentVideo: (video) => set({ currentVideo: video, currentTimeMs: 0 }),
  setIsPlaying: (playing) => set({ isPlaying: playing }),
  setCurrentTimeMs: (ms) => set({ currentTimeMs: ms }),
  setDurationMs: (ms) => set({ durationMs: ms }),
  setPlaybackSpeed: (speed) => set({ playbackSpeed: speed }),

  savePosition: async (videoId, positionMs) => {
    const { durationMs } = get();
    const progress = durationMs > 0 ? positionMs / durationMs : 0;
    await invoke("update_position", { videoId, positionMs, progress });
  },
}));
