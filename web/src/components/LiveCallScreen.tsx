import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff, Radio } from "lucide-react";
import VoiceOrb, { type OrbState } from "./VoiceOrb";
import DealerCalls from "./DealerCalls";
import JoinSheet from "./JoinSheet";
import { LiveCall, type LiveEvent } from "../live";
import { inr, lakh, LANG } from "../api";
import { useAgent } from "../agent";
import { stopScroll } from "../motion";
import type { WantDraft } from "../types";

type Line = { who: "you" | "toli"; text: string };
type Step = { tool: string; summary: string; done?: boolean };

const TOOL_LABEL: Record<string, string> = {
  find_tolis: "Finding Tolis",
  get_offers: "Reading dealer offers",
  fair_price: "Pricing the car",
  xray_sample_quote: "X-raying a quote",
  negotiate_with_dealers: "Calling the dealers",
  draft_want: "Drafting your request",
};

/** Full-screen live voice call with Toli (Gemini Live). Falls back to the turn-based voice agent. */
export default function LiveCallScreen() {
  const a = useAgent();
  const [lang, setLang] = useState("auto");
  const [state, setState] = useState<"idle" | "connecting" | "live" | "ended">("idle");
  const [orb, setOrb] = useState<OrbState>("idle");
  const [lines, setLines] = useState<Line[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [cards, setCards] = useState<{ kind: string; data: any }[]>([]);
  const [proposal, setProposal] = useState<WantDraft | null>(null);
  const [sheet, setSheet] = useState(false);
  const [muted, setMuted] = useState(false);
  const [secs, setSecs] = useState(0);
  const [max, setMax] = useState(300);
  const [msg, setMsg] = useState<string | null>(null);
  const level = useRef(0);
  const call = useRef<LiveCall | null>(null);
  const feed = useRef<HTMLDivElement>(null);

  useEffect(() => {
    stopScroll(true);
    return () => { stopScroll(false); call.current?.stop(); };
  }, []);
  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [lines, steps, cards]);
  useEffect(() => {
    if (state !== "live") return;
    const t = setInterval(() => {
      setSecs((s) => s + 1);
      const c = call.current;
      if (c) setOrb((o) => (c.speaking ? "speaking" : o === "thinking" ? "thinking" : "listening"));
    }, 1000);
    const fast = setInterval(() => { const c = call.current; if (c?.speaking) setOrb("speaking"); }, 200);
    return () => { clearInterval(t); clearInterval(fast); };
  }, [state]);

  const append = (who: Line["who"], text: string) =>
    setLines((cur) => {
      const last = cur[cur.length - 1];
      if (last && last.who === who && !last.text.endsWith("\n")) return [...cur.slice(0, -1), { who, text: last.text + text }];
      return [...cur, { who, text }];
    });

  function onEvent(e: LiveEvent) {
    switch (e.type) {
      case "ready": setState("live"); setMax(e.maxSeconds); setOrb("speaking"); break;
      case "user": append("you", e.text); break;
      case "agent": append("toli", e.text); break;
      case "turn_complete": setLines((cur) => cur.map((l, i) => (i === cur.length - 1 ? { ...l, text: l.text + "\n" } : l))); break;
      case "step":
        setOrb(e.done ? "speaking" : "thinking");
        setSteps((cur) => (e.done ? cur.map((s) => (s.tool === e.tool && !s.done ? { tool: e.tool, summary: e.summary, done: true } : s)) : [...cur, { tool: e.tool, summary: e.summary }]));
        break;
      case "card": setCards((cur) => [...cur, e.card]); break;
      case "proposal": if (e.proposal.action === "join_toli") setProposal(e.proposal.draft); break;
      case "unavailable": setMsg(e.reason); hangUp(true); break;
      case "ended": setMsg("Call time limit reached. Start a new call any time."); hangUp(); break;
      case "closed": setState((s) => (s === "live" || s === "connecting" ? "ended" : s)); setOrb("idle"); break;
    }
  }

  async function dial() {
    setMsg(null); setLines([]); setSteps([]); setCards([]); setSecs(0);
    if (!navigator.mediaDevices?.getUserMedia || !(window as any).AudioWorkletNode) { setMsg("This browser can't do live calls. Use the voice agent instead."); return; }
    setState("connecting");
    setOrb("thinking");
    const c = new LiveCall(onEvent, level);
    call.current = c;
    try {
      await c.start(lang);
    } catch {
      setMsg("Microphone permission was blocked. Allow the mic for this site and try again.");
      hangUp();
    }
  }

  function hangUp(fallback = false) {
    call.current?.stop();
    call.current = null;
    setState("ended");
    setOrb("idle");
    if (fallback) { a.closeCall(); a.openAgent({ voice: true }); }
  }

  const toggleMute = () => { const c = call.current; if (c) { c.muted = !c.muted; setMuted(c.muted); } };
  const neg = cards.filter((c) => c.kind === "negotiation").pop();
  const mm = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="live-call" role="dialog" aria-label="Live call with Toli">
      <div className="lc-top">
        <span className="chip hud"><Radio /> {state === "live" ? `LIVE · ${mm(secs)} / ${mm(max)}` : state === "connecting" ? "CONNECTING…" : "GEMINI LIVE"}</span>
        <select className="lang-select" value={lang} onChange={(e) => setLang(e.target.value)} disabled={state === "live" || state === "connecting"} aria-label="Language">
          <option value="auto">Any language</option>
          {Object.entries(LANG).map(([c, l]) => <option key={c} value={c}>{l}</option>)}
        </select>
      </div>

      <div className="lc-stage">
        <VoiceOrb state={orb} level={level} />
        <div className="lc-state">
          {state === "idle" && "Call Toli. Talk naturally, interrupt any time."}
          {state === "connecting" && "Connecting to Gemini Live…"}
          {state === "live" && (orb === "thinking" ? "▸ working on it" : orb === "speaking" ? "◉ Toli is speaking" : "● listening")}
          {state === "ended" && "Call ended"}
        </div>
        {msg && <div className="small warn-t" style={{ textAlign: "center", maxWidth: 420 }}>{msg}</div>}
      </div>

      <div className="lc-feed" ref={feed}>
        {lines.length === 0 && state !== "live" && (
          <div className="lc-hints">
            <span>“Which Tolis are live in Bengaluru?”</span>
            <span>“क्रेटा के लिए डीलरों से बेहतर दाम लाओ”</span>
            <span>“Is ₹21 lakh fair for a Seltos in Hyderabad?”</span>
          </div>
        )}
        {lines.map((l, i) => (
          <div key={i} className={`lc-line ${l.who}`}><span className="who">{l.who === "you" ? "You" : "Toli"}</span>{l.text.trim()}</div>
        ))}
        {steps.length > 0 && (
          <div className="steps">
            {steps.map((s, i) => (
              <div key={i} className="step"><span className={`dot ${s.done ? "" : "pulse"}`} /> {TOOL_LABEL[s.tool] ?? s.tool} <span className="s">· {s.summary}</span></div>
            ))}
          </div>
        )}
        {cards.filter((c) => c.kind === "offers").slice(-1).map((c, i) => (
          <div key={i} className="acard stack" style={{ gap: 6 }}>
            <div className="eyebrow">Dealer race · {c.data.pool.model}</div>
            {(c.data.offers as any[]).slice(0, 3).map((o) => (
              <div key={o.rank} className="row between small"><span><span className="mono cyan">0{o.rank}</span> {o.dealer}</span><b className="num">{lakh(o.trueOnRoad)}</b></div>
            ))}
          </div>
        ))}
        {cards.filter((c) => c.kind === "xray").slice(-1).map((c, i) => (
          <div key={i} className="acard"><div className="eyebrow warm">{c.data.fair ? `Fair price · ${c.data.city}` : "Quote X-Ray"}</div>
            <div className="num" style={{ font: "600 26px/1.1 var(--sans)", margin: "6px 0" }}>{c.data.fair ? inr(c.data.fair) : inr(c.data.optional + c.data.question)}</div>
            <div className="tiny muted">{c.data.fair ? `${c.data.car} · indicative` : "optional or questionable"}</div></div>
        ))}
        {neg && <DealerCalls compact poolId={neg.data.poolId} dealers={[]} ready initial={neg.data} />}
        {proposal && (
          <div className="acard stack" style={{ gap: 10 }}>
            <div className="small">Join the <b>{proposal.city} {proposal.model}</b> Toli with a refundable <b>₹10,000</b> commitment via Google Pay?</div>
            <div className="row"><button className="btn amber" onClick={() => setSheet(true)}>Join with Google Pay</button><button className="btn" onClick={() => setProposal(null)}>Not now</button></div>
          </div>
        )}
      </div>

      <div className="lc-controls">
        {state === "live" || state === "connecting" ? (
          <>
            <button className={`round ${muted ? "live" : ""}`} onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>{muted ? <MicOff /> : <Mic />}</button>
            <button className="round hang" onClick={() => hangUp()} aria-label="End call"><PhoneOff /></button>
          </>
        ) : (
          <>
            <button className="btn amber btn-lg" onClick={dial}><Mic /> {state === "ended" ? "Call again" : "Start call"}</button>
            <button className="btn" onClick={a.closeCall}>Close</button>
          </>
        )}
      </div>
      <div className="tiny faint" style={{ textAlign: "center" }}>Gemini Live · speech in, speech out · Toli never pays or joins for you</div>

      {sheet && proposal && (
        <JoinSheet draft={proposal} onClose={() => setSheet(false)} onDone={() => { setProposal(null); setSheet(false); }} />
      )}
    </div>
  );
}
