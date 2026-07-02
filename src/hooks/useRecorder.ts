import { useState, useRef, useCallback } from "react";

export type RecorderState = "idle" | "recording" | "processing" | "done" | "error";

interface UseRecorderResult {
  state: RecorderState;
  errorMsg: string;
  start: (onDone: (base64: string) => void) => void;
  stop: () => void;
  reset: () => void;
}

const MAX_RECORD_SEC = 12;

export function useRecorder(): UseRecorderResult {
  const [state, setState] = useState<RecorderState>("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDoneRef = useRef<((base64: string) => void) | null>(null);

  const clearTimer = () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  };

  const reset = useCallback(() => {
    clearTimer();
    recorderRef.current?.stream?.getTracks().forEach((t) => t.stop());
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    recorderRef.current = null;
    chunksRef.current = [];
    onDoneRef.current = null;
    setState("idle");
    setErrorMsg("");
  }, []);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  const start = useCallback((onDone: (base64: string) => void) => {
    reset();
    onDoneRef.current = onDone;

    navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
      // WKWebView (macOS) supports audio/mp4; Chrome supports audio/webm
      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find(
        (t) => MediaRecorder.isTypeSupported(t)
      ) ?? "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = (reader.result as string).split(",")[1];
          setState("processing");
          onDoneRef.current?.(base64);
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setState("recording");
      timerRef.current = setTimeout(() => recorder.stop(), MAX_RECORD_SEC * 1000);
    }).catch(() => {
      setErrorMsg("无法访问麦克风，请检查系统权限");
      setState("error");
    });
  }, [reset]);

  return { state, errorMsg, start, stop, reset };
}
