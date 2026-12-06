// Voice for the Frame Glass app: Gemini speech-to-text and Gemini text-to-speech, plus the mic level for the lens.

import { api } from "./api";
import { play, record, stopPlayback, type Recording } from "./recorder";

/** Voice runs on Google: the browser only records; Gemini transcribes (free AI Studio key first) and Gemini TTS
 * speaks (Vertex AI on the Google Cloud credits). The browser's own speech is only a fallback if Gemini is down. */
export const sttSupported = () => typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof (window as any).MediaRecorder !== "undefined";
export const level = { current: 0 };

// The language the person actually spoke last (from Gemini), and what Toli last asked. Both help recognition:
// no guessing from the city or the profile, so an English speaker is never pushed into Tamil.
let lastLang = "";
let context = "";
/** Tell recognition what Toli just asked, so names, goods and numbers are spelled right. */
export const setVoiceContext = (t: string) => { context = t; };
export const spokenLang = () => lastLang;

/** Listen once: records until a short pause (or 30 s), Gemini transcribes, then onText(text, true) and onEnd.
 * While Gemini works, onText("", false) lets the screen say "Toli is listening…". onEnd always fires once. */
export function listen(lang: string, onText: (text: string, final: boolean) => void, onEnd: () => void): () => void {
  let rec: Recording | null = null, ended = false, cancelled = false;
  // Live captions: the browser's own recogniser shows words on screen as they are spoken (Chrome, Edge, Safari).
  // Gemini then replaces them with the accurate final transcript.
  let live = "";
  const cap = liveCaptions(lastLang || "en", (t) => { live = t; if (!ended && !cancelled) onText(t, false); });
  const end = () => { cap.stop(); if (!ended) { ended = true; onEnd(); } };
  const finish = async () => {
    if (!rec || ended) return;
    const r = rec; rec = null;
    try {
      const blob = await r.stop();
      if (cancelled || blob.size < 1200) return end();
      cap.stop();
      onText(live, false);
      void lang; // callers' guesses are ignored: Gemini detects the language from the audio
      const t = await api.transcribe(blob, lastLang || "auto", context);
      if (t.language && t.transcript.trim()) lastLang = t.language;
      if (!cancelled && t.transcript.trim()) onText(t.transcript.trim(), true);
    } catch { /* nothing heard */ }
    end();
  };
  record(level, () => { finish(); }).then((r) => { if (cancelled) { r.cancel(); end(); } else rec = r; }).catch(end);
  // A tap on the lens while recording means "I'm done": send what was said. Leaving the screen cancels.
  const stop = () => { if (rec) finish(); else { cancelled = true; end(); } };
  (stop as any).cancel = () => { cancelled = true; rec?.cancel(); rec = null; end(); };
  return stop;
}

const BCP: Record<string, string> = { en: "en-IN", ta: "ta-IN", hi: "hi-IN", te: "te-IN", kn: "kn-IN", ml: "ml-IN", mr: "mr-IN", bn: "bn-IN", gu: "gu-IN", pa: "pa-IN", ur: "ur-IN", or: "or-IN" };
/** Interim words while someone speaks. Best effort: a browser without it simply shows "listening…". */
function liveCaptions(lang: string, onWords: (t: string) => void): { stop: () => void } {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) return { stop: () => {} };
  let on = true;
  try {
    const r = new SR();
    r.lang = BCP[lang] ?? "en-IN"; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
    r.onresult = (e: any) => { let t = ""; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; if (on) onWords(t.trim()); };
    r.onerror = () => {};
    r.start();
    return { stop: () => { if (!on) return; on = false; try { r.stop(); } catch { /* already stopped */ } } };
  } catch { return { stop: () => {} }; }
}

/** Live mic level 0..1 written into `ref.current`. Returns a stop function. */
export async function micLevel(ref: { current: number }): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  let raf = 0;
  const loop = () => {
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    const rms = Math.sqrt(sum / buf.length);
    ref.current = ref.current * 0.6 + Math.min(1, rms * 4) * 0.4;
    raf = requestAnimationFrame(loop);
  };
  loop();
  return () => {
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    ctx.close();
    ref.current = 0;
  };
}

export const plain = (md: string) => md.replace(/\*\*(.+?)\*\*/g, "$1").replace(/[*_`#>]/g, "").replace(/₹/g, "rupees ");

/** Speak text with Gemini TTS; resolves when done. Falls back to the browser voice only if Gemini returns nothing. */
export async function speak(text: string, lang: string): Promise<void> {
  stopSpeaking();
  const code = lang.slice(0, 2).toLowerCase();
  try {
    const wav = await api.tts(plain(text).slice(0, 1100), code);
    if (wav) return play(wav, level);
  } catch { /* fall through */ }
  return browserSpeak(text, lang);
}
function browserSpeak(text: string, lang: string): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const u = new SpeechSynthesisUtterance(plain(text));
    u.lang = lang;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}
export const stopSpeaking = () => stopPlayback();
