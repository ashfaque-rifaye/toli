// Voice capture + playback for the agent. The browser only records; Gemini does recognition and speech.

export type Recording = { stop: () => Promise<Blob>; cancel: () => void };

const PREFERRED = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

/** Start recording. `level.current` gets a live 0..1 mic level (drives the orb). Auto-stops on silence. */
export async function record(level: { current: number }, onSilence?: () => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const mime = PREFERRED.find((m) => (window as any).MediaRecorder?.isTypeSupported?.(m)) ?? "";
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined);
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(250);

  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Uint8Array(an.fftSize);
  const started = performance.now();
  let lastLoud = started, spoke = 0, floor = 0.03;
  let raf = 0;
  const loop = () => {
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    const lv = Math.min(1, Math.sqrt(sum / buf.length) * 5);
    level.current = level.current * 0.6 + lv * 0.4;
    const now = performance.now();
    // learn the room's noise floor (fans, traffic) so speech is judged against it, not a fixed level
    if (lv < floor * 1.5 || now - started < 300) floor = floor * 0.95 + lv * 0.05;
    if (lv > Math.max(0.07, floor * 2.2)) { lastLoud = now; spoke += 16; }
    // stop after ~2 s of quiet once they have really spoken (not a cough), give up after 8 s of silence, or after 30 s
    if (onSilence && ((now - lastLoud > 2000 && spoke > 250) || (now - lastLoud > 3500 && spoke > 0) || (!spoke && now - started > 8000) || now - started > 30000)) {
      onSilence = undefined;
      cb?.();
    }
    raf = requestAnimationFrame(loop);
  };
  let cb = onSilence;
  loop();

  const cleanup = () => {
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
    level.current = 0;
  };
  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        rec.onstop = () => {
          cleanup();
          resolve(new Blob(chunks, { type: (rec.mimeType || "audio/webm").split(";")[0] }));
        };
        rec.state !== "inactive" ? rec.stop() : rec.onstop?.(new Event("stop"));
      }),
    cancel: () => {
      try { rec.stop(); } catch { /* already stopped */ }
      cleanup();
    },
  };
}

let current: HTMLAudioElement | null = null;

/** Play a WAV blob; `level.current` follows the voice so the orb "speaks". */
export function play(blob: Blob, level: { current: number }): Promise<void> {
  stopPlayback();
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    current = audio;
    let raf = 0;
    try {
      const ctx = new AudioContext();
      const src = ctx.createMediaElementSource(audio);
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      src.connect(an);
      an.connect(ctx.destination);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        level.current = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        raf = requestAnimationFrame(loop);
      };
      loop();
      audio.onended = audio.onerror = () => {
        cancelAnimationFrame(raf);
        level.current = 0;
        ctx.close().catch(() => {});
        URL.revokeObjectURL(url);
        resolve();
      };
    } catch {
      audio.onended = audio.onerror = () => resolve();
    }
    audio.play().catch(() => resolve());
  });
}

export function stopPlayback() {
  if (current) {
    current.pause();
    current.dispatchEvent(new Event("ended"));
    current = null;
  }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

const BCP47: Record<string, string> = { en: "en-IN", hi: "hi-IN", bn: "bn-IN", te: "te-IN", mr: "mr-IN", ta: "ta-IN", ur: "ur-IN", gu: "gu-IN", kn: "kn-IN", ml: "ml-IN", or: "or-IN", pa: "pa-IN", as: "as-IN" };

/** Last-resort voice when Gemini speech isn't available. */
export function browserSpeak(text: string, lang: string): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ""));
    u.lang = BCP47[lang] ?? "en-IN";
    const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(lang));
    if (v) u.voice = v;
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}
