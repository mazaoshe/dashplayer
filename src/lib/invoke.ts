import { invoke as tauriInvoke } from "@tauri-apps/api/core";

export async function invoke<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<T> {
  try {
    return await tauriInvoke<T>(command, args);
  } catch (error) {
    console.error(`[invoke] ${command} failed:`, error);
    throw error;
  }
}
