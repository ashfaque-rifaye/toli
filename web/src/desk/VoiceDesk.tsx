import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Mic, MicOff, PhoneCall, PhoneOff, Send } from "lucide-react";
import VoiceOrb, { type OrbState } from "../components/VoiceOrb";
import { LiveCall, type LiveEvent } from "../live";
import { desk, TOOL_LABEL } from "./api";
import type { Persona } from "./useDesk";
import type { Usage } from "./parts";

type Msg = { who: "you" | "toli"; text: string };
type Step = { tool: string; summary: string; done?: boolean; ok?: boolean; ms?: number };

/**
 * The front door: talk to Toli on a Gemini Live call (with the camera for Vision Proof),
 * or type when a mic isn't possible. Both use the same desk tools on the server.
 */
export default function VoiceDesk({ p, person, onChange, onUsage }: {
  p: Persona; person: string; onChange: () => void; onUsage: (u: Usage) => void;
}) {
  const [state, setState] = useState<"idle" | "connecting" | "live">("idle");
  const [orb, setOrb] = useState<OrbState>("idle");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cam, setCam] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const level = useRef(0);
  const call = useRef<LiveCall | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const camStream = useRef<MediaStream | null>(null);
  const feed = useRef<HTMLDivElement>(null);
  const usage = useRef<Usage>({ inAudio: 0, inText: 0, inImage: 0, out: 0, secs: 0 });

  useEffect(() => () => hangUp(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setMsgs([]); setSteps([]); hangUp(); }, [p.buyer]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [msgs, steps]);

  // call clock + orb state
  useEffect(() => {
    if (state !== "live") return;
    const t = setInterval(() => {
      usage.current.secs += 1;
      onUsage({ ...usage.current });
      const c = call.current;
      if (c) setOrb((o) => (c.speaking ? "speaking" : o === "thinking" ? "thinking" : "listening"));
    }, 1000);
    return () => clearInterval(t);
  }, [state, onUsage]);

  // camera frames → Gemini Live (1 per second, small JPEG)
  useEffect(() => {
    if (!cam || state !== "live") return;
    const canvas = document.createElement("canvas");
    const t = setInterval(() => {
      const v = video.current;
      if (!v || !v.videoWidth) return;
      const w = 640, h = Math.round((v.videoHeight / v.videoWidth) * w);
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d")!.drawImage(v, 0, 0, w, h);
      call.current?.sendImage(canvas.toDataURL("image/jpeg", 0.7).split(",")[1]);
    }, 1000);
    return () => clearInterval(t);
  }, [cam, state]);

  const append = (who: Msg["who"], t: string) =>
    setMsgs((cur) => {
      const last = cur[cur.length - 1];
      if (last && last.who === who && !last.text.endsWith("\n")) return [...cur.slice(0, -1), { who, text: last.text + t }];
      return [...cur, { who, text: t }];
    });

  function onEvent(e: LiveEvent) {
    switch (e.type) {
      case "ready": setState("live"); setOrb("speaking"); break;
      case "user": append("you", e.text); break;
      case "agent": append("toli", e.text); break;
      case "turn_complete": setMsgs((cur) => cur.map((m, i) => (i === cur.length - 1 ? { ...m, text: m.text + "\n" } : m))); break;
      case "step":
        setOrb(e.done ? "speaking" : "thinking");
        setSteps((cur) => (e.done ? cur.map((s) => (s.tool === e.tool && !s.done ? { tool: e.tool, summary: e.summary, done: true, ok: e.ok, ms: e.ms } : s)) : [...cur, { tool: e.tool, summary: e.summary }]));
        if (e.done) onChange();
        break;
      case "usage": {
        const u = usage.current;
        u.inAudio += e.in?.audio ?? 0; u.inImage += (e.in?.image ?? 0) + (e.in?.video ?? 0); u.inText += e.in?.text ?? Math.max(0, (e.prompt ?? 0) - (e.in?.audio ?? 0));
        u.out += e.response ?? 0;
        onUsage({ ...u });
        break;
      }
      case "proposal": onChange(); break;
      case "unavailable": setNote(`${e.reason} You can type below instead.`); hangUp(); break;
      case "ended": setNote("Call time limit reached."); hangUp(); break;
      case "closed": setState("idle"); setOrb("idle"); break;
    }
  }

  async function dial() {
    setNote(null);
    if (!navigator.mediaDevices?.getUserMedia || !(window as any).AudioWorkletNode) { setNote("This browser can't do live calls. Type below instead."); return; }
    usage.current = { inAudio: 0, inText: 0, inImage: 0, out: 0, secs: 0 };
    onUsage({ ...usage.current });
    setState("connecting"); setOrb("thinking");
    const c = new LiveCall(onEvent, level);
    call.current = c;
    try { await c.start(p.lang, { mode: "desk", buyer: p.buyer }); } catch { setNote("Microphone permission was blocked. Allow the mic and try again, or type below."); hangUp(); }
  }

  function hangUp() {
    call.current?.stop();
    call.current = null;
    stopCam();
    setState("idle"); setOrb("idle"); setMuted(false);
  }

  async function toggleCam() {
    if (cam) { stopCam(); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } });
      camStream.current = s;
      setCam(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; video.current.play().catch(() => {}); } });
      call.current?.say("(The caller turned on the camera to show the delivery. Look at it and describe what you see.)");
    } catch { setNote("Camera permission was blocked."); }
  }
  function stopCam() {
    camStream.current?.getTracks().forEach((t) => t.stop());
    camStream.current = null;
    setCam(false);
  }

  async function send(t: string) {
    const q = t.trim();
    if (!q || busy) return;
    setText("");
    if (state === "live") { call.current?.say(q); append("you", q + "\n"); return; }
    const history = [...msgs.map((m) => ({ role: m.who === "you" ? "user" : "agent", text: m.text.trim() })), { role: "user", text: q }];
    setMsgs((c) => [...c, { who: "you", text: q + "\n" }]);
    setBusy(true); setOrb("thinking");
    try {
      const r = await desk.chat(p.buyer, history);
      setSteps((c) => [...c, ...r.steps.map((s) => ({ tool: s.tool, summary: s.summary, done: true, ok: s.ok }))]);
      setMsgs((c) => [...c, { who: "toli", text: r.text + "\n" }]);
      onChange();
    } catch (e) { setNote((e as Error).message); } finally { setBusy(false); setOrb("idle"); }
  }

  const live = state === "live";
  return (
    <section className={`d-voice glass ${live ? "on" : ""}`}>
      <div className="d-voice-stage">
        <div className="d-orb">
          <VoiceOrb state={orb} level={level} detail={32} />
          {cam && <video ref={video} className="d-cam" muted playsInline />}
        </div>
        <div className="d-voice-copy">
          <div className="eyebrow">{live ? "Live · Gemini Live" : state === "connecting" ? "Connecting…" : "Talk to Toli"}</div>
          <h2 className="h3 d-voice-title">{live ? `Listening to ${person}` : `Hi ${person}, what do you need this week?`}</h2>
          <div className="row d-voice-ctl">
            {!live && state !== "connecting" && <button className="btn amber" onClick={dial}><PhoneCall /> Call Toli</button>}
            {state === "connecting" && <button className="btn" onClick={hangUp}>Cancel</button>}
            {live && (
              <>
                <button className={`round ${muted ? "" : "send"}`} onClick={() => { const c = call.current; if (c) { c.muted = !c.muted; setMuted(c.muted); } }} aria-label={muted ? "Unmute" : "Mute"}>{muted ? <MicOff /> : <Mic />}</button>
                <button className="round" onClick={toggleCam} aria-label={cam ? "Camera off" : "Show on camera"}>{cam ? <CameraOff /> : <Camera />}</button>
                <button className="round hang" onClick={hangUp} aria-label="Hang up"><PhoneOff /></button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="d-feed" ref={feed}>
        {msgs.length === 0 && steps.length === 0 && (
          <div className="d-hints">
            {p.prompts.map((h) => <button key={h} className="chip" onClick={() => send(h)}>“{h}”</button>)}
          </div>
        )}
        {msgs.map((m, i) => <div key={i} className={`lc-line ${m.who}`}><span className="who">{m.who === "you" ? person : "Toli"}</span>{m.text.trim()}</div>)}
        {steps.slice(-6).map((s, i) => (
          <div key={i} className={`step ${s.ok === false ? "fail" : ""}`}><span className={`dot ${s.done ? "" : "pulse"}`} />{TOOL_LABEL[s.tool] ?? s.tool} · <span className="muted">{s.summary}</span></div>
        ))}
      </div>

      <form className="d-compose" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={live ? "Type to the live call…" : `Or type: ${p.prompts[0]}`} aria-label="Message Toli" />
        <button className="round send" disabled={busy || !text.trim()} aria-label="Send"><Send /></button>
      </form>
      {note && <p className="small coral" style={{ margin: "8px 4px 0" }}>{note}</p>}
    </section>
  );
}
