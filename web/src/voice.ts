// Browser voice: mic level (for the orb), speech-to-text and text-to-speech.
// Uses the Web Speech API, so it costs nothing. Works best in Chrome / Edge / Android.

type SR = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: any) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

export const sttSupported = () => typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

export function listen(lang: string, onText: (text: string, final: boolean) => void, onEnd: () => void): () => void {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Ctor) {
    onEnd();
    return () => {};
  }
  const rec: SR = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = (e: any) => {
    let text = "";
    let final = false;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      if (e.results[i].isFinal) final = true;
    }
    onText(text.trim(), final);
  };
  rec.onend = onEnd;
  rec.onerror = () => onEnd();
  rec.start();
  return () => rec.abort();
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

/** Speak text; resolves when done. Picks a voice matching the language if one exists. */
export function speak(text: string, lang: string): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(plain(text));
    u.lang = lang;
    const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    if (v) u.voice = v;
    u.rate = 1.02;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}
export const stopSpeaking = () => "speechSynthesis" in window && speechSynthesis.cancel();
