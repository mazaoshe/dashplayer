export interface IVideo {
  id: string;
  file_path: string;
  file_name: string;
  duration_ms: number;
  file_size: number;
  media_type: "video" | "audio";
  last_position_ms: number;
  progress: number;
  created_at: string;
  updated_at: string;
}
