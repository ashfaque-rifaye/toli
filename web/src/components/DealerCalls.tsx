import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, PhoneCall, PhoneOutgoing, ShieldCheck, Volume2, XCircle } from "lucide-react";
import { api, inr, lakh, LANG } from "../api";
import { browserSpeak, play, stopPlayback } from "../recorder";
import type { DealerCall, Negotiation } from "../types";

const ASK_LABEL: Record<string, string> = {
  drop_addons: "Drop bundled add-ons",
  beat_leader: "Beat the best price",
  sweeten: "Hold the lead",
  old_stock: "Old-stock discount",
  deadline: "Meet our deadline",
};

function Wave({ live }: { live: boolean }) {
  return (
    <span className={`call-wave ${live ? "live" : ""}`} aria-hidden>
      {Array.from({ length: 14 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 7) * 0.09}s` }} />)}
    </span>
  );
}

function CallRow({ c, index, reveal }: { c: DealerCall; index: number; reveal: number }) {
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const level = useRef(0);
  const shown = reveal > index;
  const lines = shown ? c.transcript : [];

  async function listen() {
    if (playing) { playingRef.current = false; stopPlayback(); setPlaying(false); return; }
    playingRef.current = true;
    setPlaying(true);
    setOpen(true);
    for (const t of c.transcript) {
      if (!playingRef.current) break;
      const audio = await api.tts(t.text, "en").catch(() => null);
      if (!playingRef.current) break;
      if (audio) await play(audio, level);
      else await browserSpeak(t.text, "en");
    }
    setPlaying(false);
  }
  const playingRef = useRef(false);
  playingRef.current = playing;
  useEffect(() => () => stopPlayback(), []);

  return (
    <div className={`call-row ${shown ? "shown" : "dialing"}`}>
      <div className="row between" style={{ flexWrap: "nowrap", gap: 12 }}>
        <div className="row" style={{ gap: 10, minWidth: 0, flexWrap: "nowrap" }}>
          <span className={`call-ic ${shown ? c.outcome : ""}`}>{shown ? <PhoneCall size={16} /> : <PhoneOutgoing size={16} />}</span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.dealer}</div>
            <div className="tiny muted mono">{shown ? `${Math.floor(c.seconds / 60)}:${String(c.seconds % 60).padStart(2, "0")} · call ended` : "dialing…"}</div>
          </div>
        </div>
        {shown ? (
          <div className="price-box" style={{ textAlign: "right" }}>
            <div className="tiny muted strike num">{inr(c.before)}</div>
            <div className="num" style={{ fontWeight: 650, fontSize: 18 }}>{inr(c.after)}</div>
            {c.saving > 0 && <div className="tiny good-t">−{inr(c.saving)} / car</div>}
          </div>
        ) : <Wave live />}
      </div>
      {shown && (
        <>
          <div className="row" style={{ gap: 6, marginTop: 10 }}>
            {c.asks.map((a, i) => (
              <span key={i} className={`chip ${a.granted ? "good" : a.granted_amount ? "warn" : "bad"}`}>
                {a.granted ? <CheckCircle2 /> : <XCircle />} {ASK_LABEL[a.kind]}
                {a.kind !== "deadline" && a.granted_amount ? ` · ${inr(a.granted_amount)}` : ""}
              </span>
            ))}
          </div>
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button className="btn ghost sm" onClick={() => setOpen((v) => !v)}><ChevronDown size={14} style={{ transform: open ? "rotate(180deg)" : "none" }} /> Transcript</button>
            <button className="btn ghost sm" onClick={listen}><Volume2 size={14} /> {playing ? "Stop" : "Listen"}</button>
          </div>
          {open && (
            <div className="transcript">
              {lines.map((t, i) => (
                <div key={i} className={`tline ${t.speaker}`} style={{ animationDelay: `${i * 0.08}s` }}>
                  <span className="who">{t.speaker === "toli" ? "Toli" : "Dealer"}</span>
                  <span>{t.text}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Agentic dealer calls: Toli phones every bidding dealer for the group and brings back better written offers. */
export default function DealerCalls({ poolId, dealers, ready, onDone, compact = false, initial }: {
  poolId: string; dealers: string[]; ready: boolean; onDone?: () => void; compact?: boolean; initial?: Negotiation | null;
}) {
  const [neg, setNeg] = useState<Negotiation | null>(initial ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lang, setLang] = useState("en");
  const [reveal, setReveal] = useState(initial ? 99 : 0);

  useEffect(() => {
    if (initial !== undefined) return;
    api.negotiation(poolId).then((n) => { if (n) { setNeg(n); setReveal(99); } }).catch(() => {});
  }, [poolId, initial]);

  async function run() {
    setBusy(true);
    setErr(null);
    setReveal(0);
    try {
      const n = await api.negotiate(poolId, lang);
      setNeg(n);
      for (let i = 1; i <= n.calls.length; i++) {
        await new Promise((r) => setTimeout(r, 900));
        setReveal(i);
      }
      onDone?.();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const calls: DealerCall[] = neg?.calls ?? dealers.map((d) => ({ dealer: d, offerId: d, before: 0, after: 0, saving: 0, asks: [], deliveryBefore: "", deliveryAfter: "", outcome: "no_change", transcript: [], seconds: 0 }));
  const finished = neg && reveal >= neg.calls.length;

  return (
    <section className={`glass pad dealer-calls ${compact ? "compact" : ""}`} data-reveal={compact ? undefined : true}>
      <div className="row between" style={{ gap: 12 }}>
        <div>
          <div className="eyebrow">agentic · dealer calls</div>
          <div className="h3" style={{ marginTop: 4 }}>{neg ? (finished ? "Toli called every dealer" : "Toli is on the phone…") : "Let Toli call the dealers for the group"}</div>
        </div>
        {!neg && !busy && (
          <div className="row" style={{ gap: 8 }}>
            {!compact && (
              <select className="lang-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Call transcript language">
                {Object.entries(LANG).map(([c, l]) => <option key={c} value={c}>{l}</option>)}
              </select>
            )}
            <button className="btn amber" onClick={run} disabled={!ready || dealers.length === 0}><PhoneOutgoing /> Call {dealers.length} dealers</button>
          </div>
        )}
      </div>

      {!neg && !busy && (
        <p className="small muted" style={{ margin: "10px 0 0" }}>
          {ready
            ? "Toli asks each dealer, with your group's committed numbers, to drop bundled add-ons, beat the best price, discount old stock and meet your deadline. Code decides every ask; nothing is accepted until you approve."
            : "Dealer calls unlock once enough buyers commit."}
        </p>
      )}

      {(busy || neg) && (
        <div className="stack" style={{ gap: 10, marginTop: 14 }}>
          {calls.map((c, i) => <CallRow key={c.offerId + i} c={c} index={i} reveal={neg ? reveal : 0} />)}
        </div>
      )}

      {finished && neg && (
        <div className="neg-sum">
          <div>
            <div className="tiny muted">best true on-road / car</div>
            <div className="row" style={{ gap: 10, alignItems: "baseline" }}>
              <span className="strike muted num">{lakh(neg.bestBefore)}</span>
              <span className="num cyan" style={{ font: "650 30px/1 var(--sans)" }}>{lakh(neg.bestAfter)}</span>
            </div>
            <div className="tiny muted">{neg.leaderAfter} leads</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="tiny muted">saved for {neg.committed} committed buyers</div>
            <div className="num amber" style={{ font: "650 30px/1 var(--sans)" }}>{inr(neg.groupSaving)}</div>
          </div>
          <div className="tiny muted row" style={{ gap: 6, gridColumn: "1 / -1" }}>
            <ShieldCheck size={14} className="cyan" /> Revised offers are in writing, valid until {new Date(neg.validUntil).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}. Buyers approve; Toli never accepts. Demo dealers are fictional and their side is simulated.
          </div>
        </div>
      )}
      {err && <div className="error small" style={{ marginTop: 10 }}>{err}</div>}
    </section>
  );
}
