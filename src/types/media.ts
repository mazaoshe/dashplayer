export interface IDictEntry {
  word: string;
  phonetic: string;
  translation: string; // newline-separated, each line: "pos. 释义"
  collins: number;     // 0-5
  exchange: string;    // "d:past,i:ing,3:third,..."
}

export interface ISubtitleItem {
  id: number;
  subtitle_id: string;
  seq: number;
  start_ms: number;
  end_ms: number;
  text: string;
  translation: string | null;
}

export interface IVideo {
  id: string;
  file_path: string;
  file_name: string;
  duration_ms: number;
  file_size: number;
  media_type: "video" | "audio";
  last_position_ms: number;
  progress: number;
  transcoded_path: string | null;
  thumbnail_path: string | null;
  created_at: string;
  updated_at: string;
}
