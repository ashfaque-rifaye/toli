// Live voice call with Toli over /api/live (Gemini Live on the server; the key never reaches the browser).
// Mic → 16 kHz PCM16 frames → server. Server → 24 kHz PCM16 audio, played gaplessly, plus JSON events.

export type LiveEvent =
  | { type: "ready"; model: string; maxSeconds: number }
  | { type: "unavailable"; reason: string }
  | { type: "user"; text: string }
  | { type: "agent"; text: string }
  | { type: "turn_complete" }
  | { type: "interrupted" }
  | { type: "step"; tool: string; args: Record<string, unknown>; summary: string; done?: boolean; ok?: boolean; ms?: number }
  | { type: "usage"; prompt: number; response: number; total: number; in: Record<string, number>; out: Record<string, number> }
  | { type: "card"; card: { kind: string; data: any } }
  | { type: "proposal"; proposal: { action: string; draft?: any; approval?: any } }
  | { type: "ended"; reason: string }
  | { type: "closed" };

const WORKLET = `
class Pcm16k extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / 16000; this.acc = []; this.pos = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let sum = 0;
    for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
    // linear-interpolated downsample to 16 kHz
    while (this.pos < ch.length) {
      const i = Math.floor(this.pos), f = this.pos - i;
      const a = ch[i], b = i + 1 < ch.length ? ch[i + 1] : a;
      this.acc.push(a + (b - a) * f);
      this.pos += this.ratio;
    }
    this.pos -= ch.length;
    if (this.acc.length >= 1600) { // 100 ms
      const out = new Int16Array(this.acc.length);
      for (let i = 0; i < this.acc.length; i++) out[i] = Math.max(-1, Math.min(1, this.acc[i])) * 0x7fff;
      this.port.postMessage({ pcm: out.buffer, level: Math.sqrt(sum / ch.length) }, [out.buffer]);
      this.acc = [];
    } else {
      this.port.postMessage({ level: Math.sqrt(sum / ch.length) });
    }
    return true;
  }
}
registerProcessor("pcm16k", Pcm16k);
`;

export class LiveCall {
  private ws: WebSocket | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private playAt = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private outLevel = 0;
  muted = false;

  constructor(private onEvent: (e: LiveEvent) => void, private level: { current: number }) {}

  async start(lang: string, opts: { mode?: string; buyer?: string } = {}): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    this.ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);

    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/api/live?lang=${encodeURIComponent(lang)}&mode=${encodeURIComponent(opts.mode ?? "cars")}&buyer=${encodeURIComponent(opts.buyer ?? "")}`);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onmessage = (m) => {
      if (typeof m.data === "string") {
        const e = JSON.parse(m.data) as LiveEvent;
        if (e.type === "interrupted") this.flush();
        if (e.type === "ready") this.startMic();
        this.onEvent(e);
      } else this.enqueue(m.data as ArrayBuffer);
    };
    ws.onclose = () => this.onEvent({ type: "closed" });
    ws.onerror = () => this.onEvent({ type: "unavailable", reason: "Couldn't reach the live voice service." });

    const tick = () => {
      if (!this.ctx) return;
      const speaking = this.ctx.currentTime < this.playAt;
      this.outLevel = speaking ? Math.min(1, this.outLevel * 0.85 + 0.25 * (0.4 + Math.random() * 0.6)) : this.outLevel * 0.8;
      requestAnimationFrame(tick);
    };
    tick();
  }

  get speaking(): boolean {
    return !!this.ctx && this.ctx.currentTime < this.playAt;
  }

  private startMic() {
    if (!this.ctx || !this.stream || this.node) return;
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "pcm16k");
    this.node.port.onmessage = (m) => {
      const lv = Math.min(1, (m.data.level ?? 0) * 6);
      this.level.current = Math.max(this.level.current * 0.6 + lv * 0.4, this.outLevel);
      if (m.data.pcm && !this.muted && this.ws?.readyState === WebSocket.OPEN) this.ws.send(m.data.pcm);
    };
    src.connect(this.node);
  }

  private enqueue(buf: ArrayBuffer) {
    if (!this.ctx) return;
    const pcm = new Int16Array(buf);
    const audio = this.ctx.createBuffer(1, pcm.length, 24000);
    const ch = audio.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const s = this.ctx.createBufferSource();
    s.buffer = audio;
    s.connect(this.ctx.destination);
    this.playAt = Math.max(this.playAt, this.ctx.currentTime + 0.05);
    s.start(this.playAt);
    this.playAt += audio.duration;
    this.sources.add(s);
    s.onended = () => this.sources.delete(s);
  }

  /** Caller talked over Toli: stop what's queued so the conversation feels natural. */
  private flush() {
    this.sources.forEach((s) => { try { s.stop(); } catch { /* done */ } });
    this.sources.clear();
    this.playAt = 0;
  }

  /** One camera frame (JPEG, base64 without the data: prefix) for Vision Proof. */
  sendImage(b64: string) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "image", data: b64 }));
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  say(text: string) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "text", text }));
  }

  stop() {
    try { this.ws?.send(JSON.stringify({ type: "end" })); } catch { /* closed */ }
    this.ws?.close();
    this.ws = null;
    this.flush();
    this.node?.disconnect();
    this.node = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.level.current = 0;
  }
}
