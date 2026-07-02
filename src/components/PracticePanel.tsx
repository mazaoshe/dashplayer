import { useEffect, useRef, useCallback, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useSubtitleStore } from "@/stores/subtitleStore";
import { useRecorder } from "@/hooks/useRecorder";
import { invoke } from "@/lib/invoke";

interface WordScore { word: string; correct: boolean }
interface ScoreResult { words: WordScore[]; accuracy: number; transcript: string }
interface WhisperStatus { ready: boolean; has_model: boolean }

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z\s'-]/g, " ").trim();
}

function stripWhisperTokens(text: string): string {
  return text.replace(/\[.*?\]|\(.*?\)/g, " ").trim();
}

function toWords(text: string): string[] {
  return normalize(text).split(/\s+/).filter((w) => w.length > 0 && !/^-+$/.test(w));
}

function scoreAgainstExpected(expected: string, actual: string): ScoreResult {
  const expWords = toWords(expected);
  const actWords = toWords(stripWhisperTokens(actual));
  const m = expWords.length, n = actWords.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = expWords[i - 1] === actWords[j - 1]
        ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  const matched = new Set<number>();
  let i = m, j = n;
  while (i > 0 && j > 0) {
    if (expWords[i - 1] === actWords[j - 1]) { matched.add(i - 1); i--; j--; }
    else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--;
  }
  const words = expWords.map((w, idx) => ({ word: w, correct: matched.has(idx) }));
  return { words, accuracy: m > 0 ? Math.round((matched.size / m) * 100) : 0, transcript: actual };
}

// ── Practice bar — rendered as a thin strip at the bottom of the subtitle panel
export function PracticePanel({ videoRef }: { videoRef: React.RefObject<HTMLVideoElement | null> }) {
  const practiceItem = useSubtitleStore((s) => s.practiceItem);
  const exitPractice = useSubtitleStore((s) => s.exitPractice);
  const { state, errorMsg, start, stop, reset } = useRecorder();
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [whisperStatus, setWhisperStatus] = useState<WhisperStatus | null>(null);
  const [modelBroken, setModelBroken] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [dlProgress, setDlProgress] = useState(0);
  const [dlError, setDlError] = useState("");
  const startedRef = useRef(false);

  // Stop recorder and release mic on unmount
  useEffect(() => () => { reset(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcuts (capture phase — runs before useKeyboardShortcuts)
  // P: recording → stop | result → exit | processing → ignore
  // Esc: always exit
  useEffect(() => {
    if (!practiceItem) return;
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        reset();
        exitPractice();
        return;
      }
      if (e.key !== "p" && e.key !== "P") return;
      e.preventDefault();
      e.stopPropagation(); // prevent useKeyboardShortcuts from also handling this
      if (state === "recording") {
        stop();
      } else if (result || state === "idle" || state === "error") {
        reset();
        exitPractice();
      }
      // processing → do nothing, wait
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [practiceItem, state, result, stop, reset, exitPractice]);

  const refreshStatus = useCallback(() => {
    setModelBroken(false);
    invoke<WhisperStatus>("check_whisper")
      .then(setWhisperStatus)
      .catch(() => setWhisperStatus({ ready: false, has_model: false }));
  }, []);

  // Reset session state whenever the target sentence changes
  useEffect(() => {
    startedRef.current = false;
    setResult(null);
    reset();
    refreshStatus();
  }, [practiceItem, refreshStatus, reset]);

  // Download progress events
  useEffect(() => {
    if (!downloading) return;
    const p = listen<number>("whisper-download-progress", (e) => setDlProgress(e.payload));
    return () => { p.then((fn) => fn()); };
  }, [downloading]);

  // Loop the sentence while idle; pause while recording/processing
  useEffect(() => {
    if (!practiceItem || !videoRef.current) return;
    const video = videoRef.current;
    if (state === "recording" || state === "processing") {
      video.pause();
      return;
    }
    const loop = () => {
      if (video.currentTime * 1000 > practiceItem.end_ms + 80)
        video.currentTime = practiceItem.start_ms / 1000;
    };
    video.currentTime = practiceItem.start_ms / 1000;
    video.play();
    video.addEventListener("timeupdate", loop);
    return () => video.removeEventListener("timeupdate", loop);
  }, [practiceItem, videoRef, state]);

  const doRecord = useCallback(() => {
    if (!practiceItem) return;
    setResult(null);
    start(async (base64) => {
      try {
        const wavPath = await invoke<string>("save_audio", { data: base64 });
        const transcript = await invoke<string>("transcribe_audio", { wavPath });
        setResult(scoreAgainstExpected(practiceItem.text, transcript));
      } catch (err) {
        const msg = String(err);
        if (msg.includes("加载模型失败")) {
          setModelBroken(true);
          setWhisperStatus({ ready: false, has_model: false });
        } else {
          setResult({ words: [], accuracy: 0, transcript: msg });
        }
      }
    });
  }, [practiceItem, start]);

  // Auto-start recording once the model is confirmed ready
  useEffect(() => {
    if (startedRef.current || !whisperStatus?.ready || modelBroken) return;
    startedRef.current = true;
    doRecord();
  }, [whisperStatus, modelBroken, doRecord]);

  const handleDownload = async (force = false) => {
    setDownloading(true);
    setDlError("");
    setDlProgress(0);
    try {
      await invoke("download_whisper_model", { force });
      refreshStatus();
    } catch (err) {
      setDlError(String(err));
    } finally {
      setDownloading(false);
    }
  };

  const handleExit = useCallback(() => { reset(); exitPractice(); }, [reset, exitPractice]);
  const handleRetry = useCallback(() => { setResult(null); reset(); doRecord(); }, [reset, doRecord]);

  if (!practiceItem) return null;

  const strip: React.CSSProperties = {
    borderTop: "1px solid rgba(255,255,255,0.08)",
    padding: "14px 16px",
    background: "#0a0a16",
    flexShrink: 0,
    minHeight: 96,
  };

  // ── Model not ready ──────────────────────────────────────────────────────
  if (whisperStatus && (!whisperStatus.ready || modelBroken)) {
    return (
      <div style={strip}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, color: modelBroken ? "#ef4444" : "#818cf8", fontWeight: 600 }}>
              {modelBroken ? "模型损坏，需重新下载" : "跟读需要语音模型（约 142MB）"}
            </div>
            {dlError && <div style={{ fontSize: 13, color: "#ef4444", marginTop: 3 }}>{dlError}</div>}
            {downloading && (
              <div style={{ marginTop: 5 }}>
                <div style={{ height: 3, background: "rgba(255,255,255,0.1)", borderRadius: 2, overflow: "hidden" }}>
                  <div style={{ width: `${dlProgress}%`, height: "100%", background: "#818cf8", transition: "width 0.3s" }} />
                </div>
                <div style={{ fontSize: 13, color: "#555", marginTop: 2 }}>{dlProgress}%</div>
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            {!downloading && (
              <button onClick={() => handleDownload(modelBroken)} style={btn(modelBroken ? "#ef4444" : "#818cf8")}>
                {modelBroken ? "重新下载" : "下载"}
              </button>
            )}
            <button onClick={handleExit} style={btn("transparent", "#555", "1px solid rgba(255,255,255,0.1)")}>×</button>
          </div>
        </div>
      </div>
    );
  }

  // ── Recording / result strip ─────────────────────────────────────────────
  const accuracyColor = result
    ? result.accuracy >= 80 ? "#22c55e" : result.accuracy >= 50 ? "#f59e0b" : "#ef4444"
    : undefined;

  return (
    <div style={strip}>
      {/* Row 1: text + action buttons */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 15, lineHeight: 1.6, color: "#ccc" }}>
          {state === "processing" && <span style={{ color: "#818cf8" }}>识别中…</span>}
          {state === "error" && <span style={{ color: "#ef4444" }}>{errorMsg}</span>}
          {(state === "recording" || (state === "idle" && !result)) && (
            <span>{practiceItem.text}</span>
          )}
          {result && (
            <span style={{ display: "flex", flexWrap: "wrap", gap: "0 4px" }}>
              {result.words.length > 0
                ? result.words.map((w, i) => (
                    <span key={i} style={{ color: w.correct ? "#22c55e" : "#ef4444" }}>{w.word}</span>
                  ))
                : <span style={{ color: "#ef4444", fontSize: 12 }}>{result.transcript || "未识别到语音，请重试"}</span>
              }
            </span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
          {result && result.words.length > 0 && (
            <span style={{ fontSize: 14, fontWeight: 700, color: accuracyColor }}>{result.accuracy}%</span>
          )}
          {result && (
            <button onClick={handleRetry} style={btn("rgba(129,140,248,0.12)", "#818cf8")} title="再试">↺</button>
          )}
          <button onClick={handleExit} style={btn("transparent", "#555")} title="退出 (P)">×</button>
        </div>
      </div>

      {/* Row 2: mic icon + waveform */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#818cf8" strokeWidth="2">
          <rect x="9" y="2" width="6" height="11" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0" />
          <line x1="12" y1="19" x2="12" y2="23" />
          <line x1="8" y1="23" x2="16" y2="23" />
        </svg>
        {state === "recording" && (
          <div style={{ display: "flex", alignItems: "center", gap: 3, height: 22 }}>
            {[0.1, 0.3, 0, 0.2, 0.4, 0.15, 0.35].map((delay, i) => (
              <div key={i} style={{
                width: 3, borderRadius: 2, background: "#818cf8",
                animation: `wavePulse 0.6s ease-in-out ${delay}s infinite alternate`,
              }} />
            ))}
          </div>
        )}
        {state === "processing" && (
          <div style={{ display: "flex", alignItems: "center", gap: 3, height: 22 }}>
            {[0, 0.2, 0.1].map((delay, i) => (
              <div key={i} style={{
                width: 3, borderRadius: 2, background: "#818cf8", opacity: 0.4,
                animation: `wavePulse 0.9s ease-in-out ${delay}s infinite alternate`,
              }} />
            ))}
          </div>
        )}
        {state === "idle" && !result && (
          <span style={{ fontSize: 13, color: "#444" }}>P 键停止录音 · Esc 退出</span>
        )}
        {state === "recording" && (
          <span style={{ fontSize: 13, color: "#818cf8", opacity: 0.7, marginLeft: 4 }}>录音中…</span>
        )}
      </div>
    </div>
  );
}

function btn(bg: string, color = "#fff", border = "none"): React.CSSProperties {
  return { background: bg, border, borderRadius: 4, padding: "3px 8px", cursor: "pointer", color, fontSize: 14, lineHeight: "1.5" };
}
