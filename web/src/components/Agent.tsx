import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUp, AudioLines, CheckCircle2, Mic, PhoneCall, Square, Volume2, VolumeX, X } from "lucide-react";
import DealerCalls from "./DealerCalls";
import VoiceOrb, { type OrbState } from "./VoiceOrb";
import { useAgent } from "../agent";
import { api, fmtDate, inr, lakh, LANG } from "../api";
import { browserSpeak, play, record, stopPlayback, type Recording } from "../recorder";
import JoinSheet from "./JoinSheet";
import { stopScroll } from "../motion";
import type { AgentCard, AgentReply, WantDraft } from "../types";

const SUGGEST = [
  "Which Tolis are live in Pune?",
  "Best dealer offer for the Creta Toli?",
  "Call the Creta dealers and get us a better price",
  "X-ray a sample quote for me",
  "Mujhe Nexon EV chahiye, 18 lakh tak",
];

/** **bold** → <b>; everything else plain text. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>))}
    </>
  );
}

function CardView({ card, onClose }: { card: AgentCard; onClose?: () => void }) {
  if (card.kind === "pools")
    return (
      <div className="acard stack" style={{ gap: 8 }}>
        <div className="eyebrow">Live Tolis</div>
        {(card.data as any[]).map((p) => (
          <Link key={p.id} to={`/tolis/${encodeURIComponent(p.id)}`} onClick={onClose} className="row between" style={{ fontSize: 13.5 }}>
            <span>
              <b>{p.brand} {p.model}</b> · {p.city}
            </span>
            <span className={`chip ${p.ready ? "hud" : ""}`}>{p.committed}/{p.minMembers} {p.ready ? "· bidding" : ""}</span>
          </Link>
        ))}
      </div>
    );
  if (card.kind === "offers")
    return (
      <div className="acard stack" style={{ gap: 8 }}>
        <div className="eyebrow">Dealer race · {card.data.pool.model}</div>
        {(card.data.offers as any[]).slice(0, 3).map((o) => (
          <div key={o.rank} className="row between" style={{ fontSize: 13.5 }}>
            <span>
              <span className="mono cyan">0{o.rank}</span> {o.dealer}
              {o.monthsOld >= 6 && <span className="chip warn" style={{ marginLeft: 6 }}>{o.monthsOld} mo old</span>}
            </span>
            <b className="num">{lakh(o.trueOnRoad)}</b>
          </div>
        ))}
      </div>
    );
  if (card.kind === "negotiation") return <DealerCalls compact poolId={card.data.poolId} dealers={[]} ready initial={card.data} />;
  if (card.kind === "xray")
    return (
      <div className="acard">
        <div className="eyebrow warm">Quote X-Ray</div>
        <div className="num" style={{ font: "600 30px/1.1 var(--sans)", margin: "6px 0" }}>{inr(card.data.optional + card.data.question)}</div>
        <div className="small muted">optional or questionable · {inr(card.data.refundable)} refundable TCS</div>
      </div>
    );
  const d = card.data as WantDraft;
  return (
    <div className="acard">
      <div className="eyebrow">Your want</div>
      <div className="h3" style={{ margin: "6px 0" }}>{d.brand} {d.model}</div>
      <div className="row" style={{ gap: 6 }}>
        <span className="chip">{d.city}</span>
        <span className="chip">{d.fuel}</span>
        <span className="chip">{d.transmission}</span>
        <span className="chip">by {fmtDate(d.deliveryBy)}</span>
        {d.ceilingOnRoad ? <span className="chip warn">limit {lakh(d.ceilingOnRoad)} · private</span> : null}
      </div>
    </div>
  );
}

export default function Agent({ mode = "drawer" }: { mode?: "drawer" | "page" }) {
  const a = useAgent();
  const [text, setText] = useState("");
  const [orb, setOrb] = useState<OrbState>("idle");
  const [caption, setCaption] = useState("Tap the orb and speak in any Indian language");
  const [lang, setLang] = useState("auto");
  const [talkBack, setTalkBack] = useState(false);
  const [joinDraft, setJoinDraft] = useState<WantDraft | null>(null);
  const [sheet, setSheet] = useState(false);
  const level = useRef(0);
  const rec = useRef<Recording | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const visible = mode === "page" || a.open;

  useEffect(() => {
    body.current?.scrollTo({ top: body.current.scrollHeight });
  }, [a.turns, a.busy]);

  useEffect(() => {
    if (mode === "drawer") stopScroll(a.open);
    if (!a.open && mode === "drawer") cleanupVoice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.open, mode]);

  useEffect(() => {
    if (orb !== "listening" && orb !== "speaking") setOrb(a.busy ? "thinking" : "idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.busy]);

  function cleanupVoice() {
    rec.current?.cancel();
    rec.current = null;
    stopPlayback();
    level.current = 0;
  }

  async function submit(t: string, spokenLang?: string) {
    setText("");
    const reply = await a.send(t);
    if (reply) await afterReply(reply, spokenLang);
  }

  async function afterReply(reply: AgentReply, spokenLang?: string) {
    if (reply.proposal?.action === "join_toli") setJoinDraft(reply.proposal.draft);
    if (!a.voice && !talkBack && !spokenLang) return;
    const language = spokenLang ?? (lang === "auto" ? "en" : lang);
    setOrb("thinking");
    setCaption(reply.text.replace(/\*\*/g, ""));
    const audio = await api.tts(reply.text, language).catch(() => null);
    setOrb("speaking");
    if (audio) await play(audio, level);
    else await browserSpeak(reply.text, language);
    setOrb("idle");
  }

  async function startListening() {
    cleanupVoice();
    if (!navigator.mediaDevices?.getUserMedia || !(window as any).MediaRecorder) {
      a.note("This browser can't record audio. Please type instead.");
      return;
    }
    try {
      rec.current = await record(level, () => void finishListening());
    } catch {
      a.note("Microphone permission was blocked. Allow the mic for this site and try again.");
      return;
    }
    setOrb("listening");
    setCaption("Listening… speak naturally, I'll stop when you pause");
  }

  async function finishListening() {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    const blob = await r.stop();
    setOrb("thinking");
    setCaption("Understanding…");
    try {
      const t = await api.transcribe(blob, lang);
      if (!t.transcript.trim()) {
        setOrb("idle");
        setCaption("I didn't catch that. Tap the orb and try again.");
        return;
      }
      setCaption(`“${t.transcript}”`);
      await submit(t.transcript, t.language);
    } catch (e) {
      setOrb("idle");
      setCaption((e as Error).message);
    }
  }

  const toggleMic = () => (orb === "listening" ? void finishListening() : void startListening());

  if (!visible) return null;

  const panel = (
    <section className={`agent glass ${mode === "page" ? "page-mode" : ""}`} role="dialog" aria-label="Toli agent">
      <header className="agent-head">
        <VoiceOrb state={orb} level={level} detail={24} />
        <div style={{ flex: 1 }}>
          <div className="h3">Toli Agent</div>
          <div className="tiny mono cyan">{a.busy ? "▸ WORKING ON IT" : "● ONLINE · GEMINI"}</div>
        </div>
        <button className="icon-btn" onClick={() => setTalkBack((v) => !v)} aria-label={talkBack ? "Mute voice replies" : "Speak replies"} title={talkBack ? "Voice replies on" : "Voice replies off"}>
          {talkBack ? <Volume2 /> : <VolumeX />}
        </button>
        <button className="icon-btn" onClick={a.openCall} aria-label="Live call" title="Live call (Gemini Live)">
          <PhoneCall />
        </button>
        <button className="icon-btn" onClick={() => a.setVoice(true)} aria-label="Voice mode" title="Voice mode">
          <AudioLines />
        </button>
        {mode === "drawer" && (
          <button className="icon-btn" onClick={a.closeAgent} aria-label="Close">
            <X />
          </button>
        )}
      </header>

      <div className="agent-body" ref={body}>
        {a.turns.length === 0 && (
          <div className="msg bot">
            Namaste! I'm your Toli buying agent. I can find buyer groups for your car, compare dealer offers on the true on-road price, and X-ray any
            quote for hidden charges. I can also call the dealers for your group. Ask in English or any of 12 Indian languages, or tap the phone for a live call.
          </div>
        )}
        {a.turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="msg user">{t.text}</div>
          ) : t.role === "note" ? (
            <div key={i} className="chip good" style={{ justifySelf: "center", whiteSpace: "normal" }}>
              <CheckCircle2 /> {t.text}
            </div>
          ) : (
            <div key={i} className="stack" style={{ gap: 8 }}>
              {t.reply.steps.length > 0 && (
                <div className="steps">
                  {t.reply.steps.map((s, j) => (
                    <div key={j} className="step" style={{ animationDelay: `${j * 0.12}s` }}>
                      <span className="dot" /> {s.tool}() <span className="s">· {s.summary}</span>
                    </div>
                  ))}
                </div>
              )}
              {t.reply.cards.map((c, j) => (
                <CardView key={j} card={c} onClose={mode === "drawer" ? a.closeAgent : undefined} />
              ))}
              <div className="msg bot"><Rich text={t.reply.text} /></div>
            </div>
          ),
        )}
        {a.busy && (
          <div className="msg bot thinking" aria-label="Thinking">
            <i /><i /><i />
          </div>
        )}
        {joinDraft && (
          <div className="acard stack" style={{ gap: 10 }}>
            <div className="small">
              Join the <b>{joinDraft.city} {joinDraft.model}</b> Toli with a refundable <b>₹10,000</b> commitment via Google Pay?
            </div>
            <div className="row">
              <button className="btn amber" onClick={() => setSheet(true)}>Join with Google Pay</button>
              <button className="btn" onClick={() => setJoinDraft(null)}>Not now</button>
            </div>
          </div>
        )}
      </div>

      <footer className="agent-foot">
        <div className="suggest">
          {SUGGEST.map((s) => (
            <button key={s} onClick={() => submit(s)} disabled={a.busy}>{s}</button>
          ))}
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(text); }}>
          <textarea
            className="input"
            rows={1}
            placeholder="Ask Toli anything…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(text); } }}
          />
          <button type="button" className={`round ${orb === "listening" ? "live" : ""}`} onClick={toggleMic} aria-label="Speak">
            {orb === "listening" ? <Square /> : <Mic />}
          </button>
          <button type="submit" className="round send" disabled={a.busy || !text.trim()} aria-label="Send"><ArrowUp /></button>
        </form>
      </footer>

      {a.voice && (
        <div className="voice">
          <div className="row" style={{ width: "100%", justifyContent: "space-between" }}>
            <select className="lang-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">
              <option value="auto">Auto-detect language</option>
              {Object.entries(LANG).map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
            <button className="icon-btn" onClick={() => { cleanupVoice(); a.setVoice(false); setOrb("idle"); }} aria-label="Close voice mode"><X /></button>
          </div>
          <button onClick={toggleMic} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", alignSelf: "center" }} aria-label="Talk">
            <VoiceOrb state={orb} level={level} />
          </button>
          <div className="stack" style={{ justifyItems: "center", gap: 10 }}>
            <div className="state">{orb === "listening" ? "● listening · tap to send" : orb === "thinking" ? "▸ agent working" : orb === "speaking" ? "◉ speaking" : "tap the orb · 13 languages"}</div>
            <div className="caption">{caption}</div>
          </div>
        </div>
      )}
    </section>
  );

  const join = sheet && joinDraft ? (
    <JoinSheet draft={joinDraft} onClose={() => setSheet(false)} onDone={() => { a.note(`You joined the ${joinDraft.city} ${joinDraft.model} Toli via Google Pay (test).`); setJoinDraft(null); }} />
  ) : null;

  return mode === "page" ? <>{panel}{join}</> : (
    <>
      <div className="agent-scrim" onClick={a.closeAgent} />
      {panel}
      {join}
    </>
  );
}
