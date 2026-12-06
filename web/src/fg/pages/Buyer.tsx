// Buyer journey (canvas B1–B14), wired to the Toli Desk engine. Every person, seller and price is fictional and indicative.
import { useFlowNav } from "../flow";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { desk, rs, unitRs, units, type PhoneCall, type PhoneStatus, type Pool, type PoolOrder, type Quote } from "../../desk/api";
import { listen, speak, stopSpeaking, sttSupported } from "../../voice";
import { placeLabel, usePlace } from "../locate";
import {
  approvalOf, currentPool, firstQuote, goodOf, latestQuotes, ME, myPools, orderOf, PERSON, sellerOf, sleep, stage, useFg,
} from "../store";
import GooglePayButton from "../../components/GooglePay";
import { Orb, photoFor, readProfile, Sparkle, greeting, firstName, useProfile } from "../kit";
import { Avs, Bar, Bubble, Chip, Field, Grid, Head, Ic, ph, Screen, Stat, Steps, Wave } from "../ui";

const GOOD_PHOTO: Record<string, string> = { onion: "onion", tomato: "tomato6", oil: "spice", rice: "veg", purifier: "apartment", suv: "dealer" };
const SELLER_PHOTO = (id: string) => ({ murugan: "murugan", selvi: "selvi", royal: "royal" } as Record<string, string>)[id] ?? "vendor";
const CAP: Record<string, number> = { onion: 31, tomato: 26, oil: 2250, rice: 1400 }; // Senthil's rules (goods.py Policy)
const TERMS: Record<string, [string, string]> = { upi_reserve: ["Pay on proof", "okb"], cash_advance_50: ["50% cash first", "bdb"] };
const me = () => firstName(readProfile()) || PERSON;
const myBiz = () => readProfile().business || "Your business";
const today = () => new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const when = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "");
const kg = (n: number, unit = "kg") => `${Math.round(n).toLocaleString("en-IN")} ${units(unit, n)}`;

function Loading({ text = "Loading the desk…" }: { text?: string }) {
  const { error } = useFg();
  return <div className="card" role="status">{error ? <span className="fgErr">The Toli server isn’t answering: {error}</span> : <span className="mt">{text}</span>}</div>;
}

function NoPool() {
  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <Head t="No pool yet" />
      <p className="mt" style={{ margin: "0 0 16px" }}>Tell Toli what you need and it will find kitchens nearby buying the same thing.</p>
      <Link className="btn" to="/app/need"><Sparkle s={16} />Talk to Toli</Link>
    </div>
  );
}

// ================================================================ B1 Home
/** Location found: a green dot. Not found: a red dot. No words. */
const LocDot = ({ on, busy = false }: { on: boolean; busy?: boolean }) => (
  <i className={`fgLocDot${on ? " on" : busy ? " busy" : ""}`} role="img" aria-label={on ? "Location found" : busy ? "Finding location" : "Location not found"} title={on ? "Location found" : "Location not found"} />
);
function PoolRow({ x, mine = false, done = false }: { x: Pool; mine?: boolean; done?: boolean }) {
  const { state } = useFg();
  const s = stage(state, x);
  const chip = done ? ["Finished", "okb"] : !mine ? ["Join", ""] : s.step >= 2 ? [s.label, "wnb"] : ["You’re in", "okb"];
  return (
    <Link to={mine ? s.next : "/app/need"} className="row" style={{ gap: 14, padding: 12, borderRadius: 24, background: "var(--in)", outline: mine && !done ? "2px solid var(--ac)" : undefined }}>
      <img src={ph(GOOD_PHOTO[x.good] ?? "veg")} alt="" style={{ width: 74, height: 74, borderRadius: 18, objectFit: "cover" }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="row sb" style={{ gap: 8 }}><b style={{ fontSize: 15 }}>{x.goodName}</b><Chip cls={chip[1]}>{chip[0]}</Chip></span>
        <span className="mt" style={{ fontSize: 12, display: "block", margin: "3px 0 8px" }}>{x.area} · {x.members} buyers · {kg(x.qty, x.unit)}</span>
        <Bar pct={Math.min(100, (x.tierDiscount / 0.137) * 100)} />
      </span>
    </Link>
  );
}

/** Toli speaks up on the dashboard: one short line about what matters now, with the one action that moves things on. */
function ToliNudge({ name, p, st, a, item, open }: { name: string; p?: Pool; st: { step: number; next: string; label: string }; a?: { status: string; sellerName: string; price: number }; item?: string; open: number }) {
  const nav = useFlowNav();
  const [hide, setHide] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setShow(true), 1800); return () => clearTimeout(t); }, []);
  const hi = name ? `${name}, ` : "";
  const m: [string, string, string] =
    a?.status === "pending" ? [`${hi}${a.sellerName} offered ${unitRs(a.price)}, which is outside your rules. I am waiting for your yes or no.`, "Review the deal", "/app/approve"]
    : p ? [`${hi}your ${p.goodName.toLowerCase()} pool has ${p.members} buyers. Next: ${st.label.toLowerCase()}.`, "Continue", st.next]
    : item ? [`${hi}you told me you want ${item.toLowerCase()}. ${open ? `There are ${open} open pools nearby.` : ""} Shall I find the best pool for it?`, "Find my pool", "/app/need"]
    : [`${hi}tell me what you need, in any language. I will find people nearby buying the same and bargain for all of you.`, "Talk to Toli", "/app/need"];
  if (!show || hide === m[0]) return null;
  return (
    <div className="fgNudge" role="status" aria-live="polite">
      <Orb size={44} />
      <div>
        <b>Toli</b>
        <p>{m[0]}</p>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={() => nav(m[2], item && m[2] === "/app/need" && !p ? { state: { say: `I need ${item}.` } } : undefined)}>{m[1]}</button>
          <button type="button" className="fgGuideGhost" onClick={() => setHide(m[0])}>Later</button>
        </div>
      </div>
    </div>
  );
}

export function Home() {
  const { state } = useFg();
  const nav = useFlowNav();
  // "where it stands" follows the buyer's pool that is still under way, never an old finished one
  const p = (state?.pools ?? []).find((x) => x.buyers[ME] !== undefined && stage(state, x).step < 7);
  const st = stage(state, p);
  const a = approvalOf(state, p);
  // every good (onion to a Creta): your own pools first as "in progress", then open pools near you to join
  const allPools = state?.pools ?? [];
  const mineNow = allPools.filter((x) => x.buyers[ME] !== undefined && stage(state, x).step < 7);
  const openNear = allPools.filter((x) => x.buyers[ME] === undefined);
  const finished = allPools.filter((x) => x.buyers[ME] !== undefined && stage(state, x).step >= 7);
  const settled = (state?.orders ?? []).filter((o) => o.buyers[ME] !== undefined && (o.status === "settled" || o.payment?.status === "released"));
  const saved = settled.reduce((s, o) => s + ((goodOf(state, o.good)?.listPrice ?? o.price) - o.price) * (o.buyers[ME] ?? 0), 0);
  const [prof, setProf] = useProfile();
  const name = firstName(prof);
  const biz = prof.business || "Your business";
  const [day, setDay] = useState(today());
  const days = Array.from({ length: 5 }, (_, i) => new Date(Date.now() + i * 864e5).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }));
  const photo = prof.role === "Housing society" ? "apartment" : prof.role === "Kirana shop" ? "kirana" : "mkt3";
  const [place, locating, relocate] = usePlace();
  return (
    <Screen ghost={name ? `${greeting()}, ${name}` : greeting()} photo={photo} gs={78} active="home"
      tab={<><Field icon="pin" label={<>You are in <LocDot on={!!place} busy={locating} /></>} value={locating ? "Finding you…" : placeLabel(place) || "Set location"} onClick={relocate} />
        <Field icon="store" label={prof.role === "Housing society" ? "Society" : "Business"} value={biz} options={[biz, "Add another business"]} onPick={(v) => v === "Add another business" ? nav("/start/business") : setProf({ business: v })} />
        <Field icon="cal" label="Delivery day" value={day} options={days} onPick={setDay} />
        <Field icon="search" label="Search" value="" input={{ placeholder: "Pools, sellers, items", onSubmit: (q) => nav(`/app/pools?q=${encodeURIComponent(q)}`) }} /></>}>
      <ToliNudge name={name} p={p} st={st} a={a} item={prof.buys[0]} open={openNear.length} />
      <Grid cols="1.25fr 1fr 1fr">
        <div className="card" id="mypools">
          <Head t="Your pools in progress" right={<Link className="ac" to="/app/pools" style={{ fontWeight: 700, fontSize: 14 }}>See all</Link>} />
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {!state && <span className="mt">Loading…</span>}
            {state && !mineNow.length && <Link to="/app/need" className="mt" style={{ padding: 12, borderRadius: 20, background: "var(--in)", fontSize: 14 }}>Nothing in progress yet. Tell Toli what you need, or join an open pool below.</Link>}
            {mineNow.map((x) => <PoolRow key={x.id} x={x} mine />)}
          </div>
          {finished.length > 0 && <>
            <Head t="Finished" />
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>{finished.map((x) => <PoolRow key={x.id} x={x} mine done />)}</div>
          </>}
          <Head t="Open pools near you" />
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {state && !openNear.length && <span className="mt" style={{ fontSize: 14 }}>No open pools nearby right now.</span>}
            {openNear.map((x) => <PoolRow key={x.id} x={x} />)}
          </div>
        </div>
        <div>
          <div className="gl" style={{ borderRadius: 30, padding: 26, textAlign: "center" }}>
            <p className="lbl row" style={{ margin: 0, justifyContent: "center", gap: 6 }}><Sparkle s={13} />TALK TO TOLI</p>
            <Link to="/app/need" aria-label="Talk to Toli" style={{ display: "block", width: 112, margin: "18px auto" }}><Orb size={112} /></Link>
            <p style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>{prof.buys[0] ? `“I need ${prof.buys[0].toLowerCase()} by Friday”` : "“What do you need this week?”"}</p>
            <p className="mt" style={{ fontSize: 13, margin: "6px 0 0" }}>{prof.langs.slice(0, 2).join(", ") || "Any Indian language"}, or a mix. Toli talks back and does the calling.</p>
          </div>
          <div className="card" style={{ marginTop: 16, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
            <Stat v={saved > 0 ? rs(Math.round(saved)) : "—"} l={saved > 0 ? "Saved with Toli" : "Savings show after a delivery"} cls={saved > 0 ? "ok" : ""} />
            <Stat v={p && p.tierDiscount > 0.0005 ? `−${(p.tierDiscount * 100).toFixed(1)}%` : "—"} l="Pool price vs. alone" />
            <button type="button" title="See the pools you joined" style={{ all: "unset", cursor: "pointer" }} onClick={() => document.getElementById("mypools")?.scrollIntoView({ behavior: "smooth", block: "start" })}><Stat v={myPools(state).length} l="Pools joined · see them" /></button>
            <Stat v="₹0" l="Advances paid" />
          </div>
        </div>
        <div>
          {a?.status === "pending" ? (
            <div className="card" style={{ background: "var(--ac)", color: "var(--aci)" }}>
              <span className="row" style={{ gap: 8, fontSize: 12, fontWeight: 800, letterSpacing: ".08em" }}><Ic n="alert" s={16} />NEEDS YOUR YES</span>
              <p style={{ fontSize: 20, fontWeight: 700, margin: "12px 0 6px", lineHeight: 1.25 }}>{a.sellerName} at {unitRs(a.price)}: outside your rules.</p>
              <p style={{ margin: "0 0 16px", fontSize: 13, opacity: 0.8 }}>{a.issues[0] ?? a.reason}</p>
              <button className="btn" onClick={() => nav("/app/approve")} style={{ background: "var(--aci)", color: "var(--ac)", width: "100%" }}>Review</button>
            </div>
          ) : (
            <div className="card" style={{ background: "var(--ac)", color: "var(--aci)" }}>
              <span className="row" style={{ gap: 8, fontSize: 12, fontWeight: 800, letterSpacing: ".08em" }}><Ic n="spark" s={16} />NEXT STEP</span>
              <p style={{ fontSize: 20, fontWeight: 700, margin: "12px 0 6px", lineHeight: 1.25 }}>{st.label}</p>
              <p style={{ margin: "0 0 16px", fontSize: 13, opacity: 0.8 }}>{p ? `${p.goodName} · ${p.members} buyers · ${kg(p.qty, p.unit)}` : "Say what you need, in your own words."}</p>
              <button className="btn" onClick={() => nav(st.next)} style={{ background: "var(--aci)", color: "var(--ac)", width: "100%" }}>Go</button>
            </div>
          )}
          <div className="card" style={{ marginTop: 16 }}>
            <Head t="Where it stands" />
            <Steps active={Math.min(st.step, 6)} />
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B2 New need by voice: a real back-and-forth with Toli
const SAMPLES: Record<string, string> = {
  ta: "Anna, Friday-kulla 200 kilo vengayam venum, nalla periya size, kilo 30 rupees-ku mela venam.",
  hi: "Bhaiya, Friday tak 200 kilo pyaaz chahiye, bada size, 31 rupaye kilo se upar nahi.",
  en: "I need 200 kg of big onions by Friday, not more than ₹31 a kilo.",
};
const LANG_CODE: Record<string, string> = { Hindi: "hi-IN", Tamil: "ta-IN", English: "en-IN", Telugu: "te-IN", Malayalam: "ml-IN", Kannada: "kn-IN", Marathi: "mr-IN", Bengali: "bn-IN" };
const TA_HINT = /\b(venum|irukku|pannu|unga|enna|naan|seri|romba|kitta)\b/i, HI_HINT = /\b(chahiye|nahi|kya|aap|mein)\b/i;
/** Which voice to speak Toli's reply in: the language of the reply itself, never the profile's. */
const replyLang = (t: string) => (/[஀-௿]/.test(t) ? "ta-IN" : /[ऀ-ॿ]/.test(t) ? "hi-IN" : TA_HINT.test(t) ? "ta-IN" : HI_HINT.test(t) ? "hi-IN" : "en-IN");
export const myLang = () => LANG_CODE[readProfile().langs[0]] ?? "en-IN";
const WINDOWS = ["before 6 am", "6 to 9 am", "9 am to 12 noon", "2 to 5 pm", "after 6 pm"];
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const dayLabel = (iso?: string) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) : "");

/** Delivery day, time window and drop point for my share of the pool. Sellers are asked for exactly this. */
function DeliveryPicker({ pool }: { pool: Pool }) {
  const { tool, say } = useFg();
  const [place] = usePlace();
  const mineD = pool.delivery?.[ME];
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState(mineD?.to || readProfile().deliverTo || placeLabel(place));
  const days = Array.from({ length: 7 }, (_, i) => isoDay(new Date(Date.now() + (i + 1) * 864e5)));
  async function set(args: Record<string, string>) {
    setBusy(true);
    try { const r = await tool("set_delivery", { pool_id: pool.id, buyer_id: ME, ...args }); if (!r.ok) say(r.summary); } finally { setBusy(false); }
  }
  const win = mineD?.window || "";
  return (
    <div className="fgDeliv" data-mark="delivery">
      <p className="lbl row" style={{ gap: 6, margin: "16px 0 8px" }}><Ic n="cal" s={13} />DELIVERY DAY</p>
      <div className="row fgChips" role="radiogroup" aria-label="Delivery day">
        {days.map((d) => <button key={d} role="radio" aria-checked={pool.neededBy === d} disabled={busy} className={`chip${pool.neededBy === d ? " on" : ""}`} data-mark={`day-${d}`} onClick={() => set({ needed_by: d })}>{dayLabel(d)}</button>)}
      </div>
      <p className="lbl row" style={{ gap: 6, margin: "14px 0 8px" }}><Ic n="clock" s={13} />TIME WINDOW</p>
      <div className="row fgChips" role="radiogroup" aria-label="Time window">
        {WINDOWS.map((w) => <button key={w} role="radio" aria-checked={win === w} disabled={busy} className={`chip${win === w ? " on" : ""}`} data-mark={`win-${w}`} onClick={() => set({ window: w })}>{w}</button>)}
      </div>
      <p className="lbl row" style={{ gap: 6, margin: "14px 0 8px" }}><Ic n="pin" s={13} />DROP POINT <LocDot on={!!place} /></p>
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); set({ to }); }}>
        <input value={to} onChange={(e) => setTo(e.target.value)} aria-label="Drop point" style={{ flex: 1 }} />
        <button className="btn2" disabled={busy || !to.trim()}>Save</button>
      </form>
      <p className="fgNote" style={{ margin: "10px 0 0" }}>Toli tells every seller: <b>{dayLabel(pool.neededBy)}{win ? `, ${win}` : ""}</b>, to {mineD?.to || to}. The truck route is planned around these windows.</p>
    </div>
  );
}

type Turn = { role: "user" | "model"; text: string; steps?: { tool: string; summary: string; ok: boolean }[] };
export function Need() {
  const { state, refresh } = useFg();
  const nav = useFlowNav();
  const [prof] = useProfile();
  const [place] = usePlace();
  const lang = myLang();
  const short = lang.slice(0, 2);
  const [text, setText] = useState("");
  const [heard, setHeard] = useState("");
  const [rec, setRec] = useState(false);
  const [busy, setBusy] = useState(false);
  const [talking, setTalking] = useState(false);
  const [voiceOn, setVoiceOn] = useState(() => localStorage.getItem("toli-speak") !== "0");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [poolId, setPoolId] = useState<string | undefined>();
  const [err, setErr] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => () => { stop.current?.(); stopSpeaking(); }, []);
  // Straight from onboarding: what the buyer told Toli is sent as their first need, so Toli finds a pool right away.
  const handoff = (useLocation().state as { say?: string } | null)?.say;
  const sentHandoff = useRef(false);
  useEffect(() => { if (handoff && !sentHandoff.current) { sentHandoff.current = true; send(handoff); } }, [handoff]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: "smooth" }); }, [turns, busy]);

  const p = currentPool(state, poolId) ?? (turns.length ? currentPool(state) : undefined);
  const joined = !!poolId || turns.some((t) => t.steps?.some((s) => s.tool === "find_or_create_pool" && s.ok));
  const mine = p?.buyers[ME];

  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  function listenNow() {
    stopSpeaking(); setTalking(false);
    setErr(null); setRec(true); setHeard("");
    stop.current = listen(lang, (t, final) => { setHeard(t); if (final && t) send(t); }, () => { setRec(false); stop.current = null; });
  }
  // the moment someone starts typing, the mic and Toli's voice step aside (nothing typed is ever wiped)
  function stopForTyping() {
    const st = stop.current as (null | (() => void) & { cancel?: () => void });
    st?.cancel?.(); stop.current = null; setRec(false); setHeard(""); stopSpeaking(); setTalking(false);
  }
  function mic() {
    if (rec) { stop.current?.(); stop.current = null; setRec(false); return; }
    if (!sttSupported()) { setErr("This browser can’t listen. Type it, or try the example."); return; }
    listenNow(); // tapping while Toli talks interrupts it and listens
  }

  async function send(said: string) {
    if (!said.trim()) return;
    const next: Turn[] = [...turns, { role: "user", text: said.trim() }];
    setTurns(next); setBusy(true); setErr(null); setText(""); setHeard("");
    try {
      const r = await desk.chat(ME, next.map((t) => ({ role: t.role, text: t.text })), { ...readProfile(), area: readProfile().area || placeLabel(place) });
      const joinedPool = [...r.cards].reverse().find((c) => c.kind === "desk_find_or_create_pool")?.data?.pool?.id as string | undefined;
      if (joinedPool) setPoolId(joinedPool);
      setTurns([...next, { role: "model", text: r.text, steps: r.steps.map((s) => ({ tool: s.tool, summary: s.summary, ok: s.ok })) }]);
      await refresh();
      // speak in the language Toli replied in, then listen again (hands-free) so the buyer can just answer
      if (voiceOn) { setTalking(true); speak(r.text, replyLang(r.text)).finally(() => { setTalking(false); if (alive.current && sttSupported()) window.setTimeout(() => { if (alive.current && !stop.current) listenNow(); }, 450); }); }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const g = p ? goodOf(state, p.good) : undefined;
  const myCap = p ? Object.entries(prof.caps).find(([item]) => p.goodName.toLowerCase().includes(item.split(" ").pop() ?? item))?.[1] : undefined;
  const rows: [Parameters<typeof Ic>[0]["n"], string, string][] = p && joined ? [
    ["basket", "Item", `${p.goodName}`], ["scale", "Your quantity", kg(mine ?? 0, p.unit)],
    ["rupee", "Highest price", myCap ? `${unitRs(myCap.price)} / ${myCap.unit} (your rule)` : CAP[p.good] ? `${unitRs(CAP[p.good])} / ${p.unit} (your rule)` : "Your rule"],
  ] : [];
  const lastUser = [...turns].reverse().find((t) => t.role === "user")?.text ?? "";
  return (
    <Screen ghost="What Do You Need?" photo={photoFor(`${lastUser} ${heard}`) ?? (p ? photoFor(p.goodName) : null) ?? "onion"} pos="center 55%" tab={<Steps active={0} />}>
      <Grid cols="1fr 1fr">
        <div className="gl" style={{ borderRadius: 30, padding: 28 }}>
          <div className="row sb">
            <span className="chip"><Sparkle s={12} /> {rec ? "Listening…" : talking ? "Toli is speaking" : busy ? "Toli is thinking…" : "Speak in any language"}</span>
            <button type="button" className="chip" aria-pressed={voiceOn} onClick={() => { const v = !voiceOn; setVoiceOn(v); localStorage.setItem("toli-speak", v ? "1" : "0"); if (!v) stopSpeaking(); }}><Ic n={voiceOn ? "wave" : "x"} s={12} />{voiceOn ? "Toli talks back" : "Text only"}</button>
          </div>
          <div ref={thread} className="fgScroll fgThreadNeed" aria-live="polite">
            {!turns.length && !heard && <p className="mt" style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.35, margin: 0 }}>Tap the orb and say what you need, the way you’d say it at the market.</p>}
            {turns.map((t, i) => <Bubble key={i} who={t.role === "user" ? (firstName(prof) || "You") : "Toli"} text={t.text} me={t.role === "user"} />)}
            {heard && <Bubble who={firstName(prof) || "You"} text={heard} me />}
            {busy && <span className="typing bub" aria-label="Toli is thinking"><i /><i /><i /></span>}
          </div>
          <div className="row" style={{ gap: 14, flexWrap: "wrap", marginTop: 16 }}>
            <button type="button" onClick={mic} aria-pressed={rec} aria-label={rec ? "Stop listening" : "Start listening"} className="fgOrbBtn" data-mark="orb">
              <Orb size={76} live={rec || talking} />
            </button>
            <Wave n={18} live={rec || busy || talking} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(text); }} style={{ marginTop: 16 }}>
            <span className="lbl">OR TYPE IT</span>
            <textarea rows={2} value={text} onFocus={stopForTyping} onChange={(e) => { if (rec) stopForTyping(); setText(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }} placeholder={SAMPLES[short] ?? SAMPLES.en} style={{ marginTop: 8 }} />
            <div className="row" style={{ gap: 10, marginTop: 12, flexWrap: "wrap" }}>
              <button className="btn" disabled={busy || !text.trim()} data-mark="send">{busy ? "Toli is thinking…" : "Send to Toli"} <Ic n="arrow" s={17} /></button>
              {!turns.length && <button type="button" className="btn2" disabled={busy} onClick={() => send(SAMPLES[short] ?? SAMPLES.en)}>Try an example</button>}
            </div>
          </form>
          {err && <p className="fgErr" style={{ marginTop: 14 }}>{err}</p>}
          <p className="row mt" style={{ gap: 8, fontSize: 13, margin: "16px 0 0" }}><Sparkle s={14} />{g && joined ? `For ${p!.goodName}: one buyer alone pays about ${unitRs(g.listPrice)}/${g.unit}. Pools of ${kg(g.tiers?.[3]?.[0] ?? 5000, g.unit)} close near ${unitRs(g.tiers?.[3]?.[1] ?? g.listPrice)} (indicative).` : "Gemini listens in Hindi, Tamil, Telugu, Malayalam, English or a mix."}</p>
        </div>
        <div className="card" data-mark="understood">
          <Head t={<span className="row" style={{ gap: 8 }}><Sparkle s={18} />Toli understood</span>} right={joined ? <Chip cls="okb">Order matched to a pool</Chip> : <Chip>Waiting</Chip>} />
          {turns.filter((t) => t.steps?.length).slice(-1).map((t, i) => (
            <div key={i} style={{ margin: "0 0 12px", display: "flex", flexDirection: "column", gap: 6 }}>
              {t.steps!.map((s, j) => <span key={j} className="row" style={{ gap: 8, fontSize: 13 }}><Ic n={s.ok ? "check" : "x"} s={14} c={s.ok ? "var(--ok)" : "var(--bd)"} w={2.4} /><span className="mt">{s.summary}</span></span>)}
            </div>
          ))}
          {rows.map(([n, l, v]) => (
            <div key={l} className="row" style={{ padding: "10px 0", borderTop: "1px solid var(--line)" }}>
              <span className="rb" style={{ width: 38, height: 38, background: "var(--acs)" }}><Ic n={n} s={16} /></span>
              <span style={{ flex: 1 }}><span className="lbl">{l}</span><br /><b style={{ fontSize: 16 }}>{v}</b></span>
            </div>
          ))}
          {p && joined && <DeliveryPicker pool={p} />}
          {!joined && <p className="mt" style={{ margin: 0, fontSize: 14 }}>Toli turns what you say into a clean order: item, quantity, grade, day, time window, drop point and your price limit. Then it looks for other buyers who need the same thing.</p>}
          <div className="row" style={{ gap: 10, marginTop: 18 }}>
            <button className="btn" style={{ flex: 1 }} disabled={!joined} onClick={() => nav("/app/match")} data-mark="find">See the pool Toli found <Ic n="arrow" s={17} /></button>
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B3 Pool match: how Toli found the pool
const KIND_PHOTO: Record<string, string> = { "Biryani centre": "biryani1", "Tiffin house": "dosa", "Residents' society": "society", "Kirana shop": "kirana", Mess: "mess", "Hotel kitchen": "kitchen", "College canteen": "mess", "Wedding caterer": "biryani2", Caterer: "biryani2" };
function OrderRow({ o, unit, mine = false }: { o: PoolOrder; unit: string; mine?: boolean }) {
  const k = KIND_PHOTO[o.who];
  return (
    <div className="row fgOrder" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 13, gap: 10, ...(mine ? { background: "var(--acs)", borderRadius: 14, padding: "9px 8px" } : {}) }}>
      {k ? <img src={ph(k)} alt="" style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover" }} /> : <span className="rb" style={{ width: 32, height: 32, background: "var(--acs)" }}><Ic n="users" s={14} /></span>}
      <b style={{ flex: 1.5 }}>{o.who}</b><span className="mt" style={{ flex: 1.2 }}>{o.area}</span>
      <b className="mono" style={{ flex: 0.8 }}>{kg(o.qty, unit)}</b><span className="mt" style={{ flex: 1.1 }}>{o.window || dayLabel(o.neededBy)}</span><span className="mt mono" style={{ flex: 0.5, textAlign: "right" }}>{mine ? "you" : `${o.km} km`}</span>
    </div>
  );
}

/** Snap-style pool map: each area with open pools glows as a heat bubble (bigger and hotter = more buyers). Tap one to see what is pooling there. */
function PoolMap({ pools, mine, here, city }: { pools: Pool[]; mine?: Pool; here: string; city: string }) {
  const nav = useFlowNav();
  const areas = useMemo(() => {
    const by = new Map<string, Pool[]>();
    for (const x of pools) { const k = x.area || here; by.set(k, [...(by.get(k) ?? []), x]); }
    if (!by.has(mine?.area ?? here)) by.set(mine?.area ?? here, []);
    const centreArea = mine?.area ?? here;
    const rest = [...by.keys()].filter((k) => k !== centreArea).sort();
    return [...by.entries()].map(([area, list], i) => {
      const centre = area === centreArea;
      const k = rest.indexOf(area), ang = ((k / Math.max(1, rest.length)) * 2 + 0.15) * Math.PI; // spread the other areas evenly around you
      const x = centre ? 50 : 50 + Math.cos(ang) * 32;
      const y = centre ? 50 : 50 + Math.sin(ang) * 30;
      const buyers = list.reduce((n, q) => n + q.members, 0);
      return { area, list, x, y, buyers, centre, i };
    });
  }, [pools, mine, here]);
  const [open, setOpen] = useState<string | null>(null);
  const sel = areas.find((a) => a.area === open);
  return (
    <div className="card fgSnapMap" style={{ padding: 0, overflow: "hidden", position: "relative", height: 360 }}>
      <iframe title={`Map of ${here}`} className="fgMapFrame" loading="lazy" referrerPolicy="no-referrer-when-downgrade" tabIndex={-1}
        src={`https://maps.google.com/maps?q=${encodeURIComponent(here + ", " + city)}&z=13&output=embed`}
        style={{ pointerEvents: "none", top: -140, left: -320, width: "calc(100% + 640px)", height: "calc(100% + 280px)", right: "auto", bottom: "auto" }} />
      <div className="fgSnapVeil" aria-hidden="true" />
      {areas.map((a) => {
        const size = Math.round(54 + Math.min(a.buyers, 40) * 1.6);
        const heat = Math.min(1, 0.35 + a.buyers / 40);
        return (
          <button key={a.area} type="button" className={`fgHeat${open === a.area ? " on" : ""}${a.centre ? " me" : ""}`} onClick={() => setOpen(open === a.area ? null : a.area)}
            aria-label={`${a.area}: ${a.list.length ? a.list.map((q) => `${q.goodName}, ${q.members} buyers`).join("; ") : "no open pools yet"}`}
            style={{ left: `${a.x}%`, top: `${a.y}%`, width: size, height: size, ["--heat" as any]: heat, animationDelay: `${a.i * 0.4}s` }}>
            <span className="fgHeatCore">{a.buyers || "·"}</span>
            <span className="fgHeatName">{a.centre ? "You" : a.area}</span>
          </button>
        );
      })}
      <span className="chip" style={{ position: "absolute", left: 14, top: 14, background: "var(--s)", zIndex: 3 }}><Ic n="pin" s={13} /> You: {here}</span>
      <span className="chip" style={{ position: "absolute", right: 14, top: 14, background: "var(--s)", zIndex: 3 }}>Tap a bubble</span>
      {sel && (
        <div className="gl fgHeatSheet" role="dialog" aria-label={`Pooling in ${sel.area}`} style={{ position: "absolute", left: 12, right: 12, bottom: 12, top: "auto" }}>
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
            <b>Pooling in {sel.area}{sel.centre ? " (your area)" : ""}</b>
            <button type="button" className="rb" style={{ width: 32, height: 32 }} aria-label="Close" onClick={() => setOpen(null)}><Ic n="x" s={14} /></button>
          </div>
          {sel.list.length === 0 && <p className="mt" style={{ margin: 0, fontSize: 13 }}>Nothing pooling here yet. Say what you need and Toli starts one.</p>}
          {sel.list.slice(0, 3).map((q) => (
            <div key={q.id} className="row" style={{ gap: 10, padding: "6px 0", borderTop: "1px solid var(--line)" }}>
              <img src={ph(GOOD_PHOTO[q.good] ?? "veg")} alt="" style={{ width: 38, height: 38, borderRadius: 12, objectFit: "cover" }} />
              <span style={{ flex: 1, fontSize: 13, lineHeight: 1.3 }}><b>{q.goodName}</b><br /><span className="mt">{q.members} buyers · {kg(q.qty, q.unit)} · {unitRs(q.benchmarkPrice)} vs {unitRs(q.listPrice)} alone</span></span>
              <button type="button" className="btn" style={{ minHeight: 34, padding: "0 14px", fontSize: 12 }} onClick={() => nav(q.id === mine?.id ? "/app/pool" : "/app/need")}>{q.id === mine?.id ? "Open" : "Join"}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Match() {
  const { state } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const [place] = usePlace();
  const others = (state?.pools ?? []).filter((x) => x.id !== p?.id && x.good !== "suv" && x.good !== p?.good);
  const mineD = p?.delivery?.[ME];
  const myRow: PoolOrder | null = p ? { who: `${myBiz()} (you)`, area: readProfile().area || place?.area || p.area, qty: p.buyers[ME] ?? 0, neededBy: p.neededBy, window: mineD?.window || "", km: 0 } : null;
  return (
    <Screen ghost="We Found Your Pool" photo="onionsacks" pos="center 50%" active="grid" tab={<Steps active={1} />}>
      <Grid cols="1fr 1.1fr">
        <div>
          <PoolMap pools={state?.pools ?? []} mine={p} here={place?.area || readProfile().area || p?.area || "Anna Nagar"} city={place?.city || "Chennai"} />
          <div className="card" style={{ marginTop: 16 }} data-mark="rules">
            <Head t={<span className="row" style={{ gap: 8 }}><Sparkle s={16} />How Toli found this pool</span>} />
            {(p?.match ?? []).map((m, i) => (
              <p key={m} className="row fgRule" style={{ gap: 10, margin: "8px 0", fontSize: 14, animationDelay: `${0.3 + i * 0.35}s` }}><span className="rb" style={{ width: 26, height: 26, background: "var(--okb)", color: "var(--ok)" }}><Ic n="check" s={13} w={2.6} /></span>{m}</p>
            ))}
            <p className="fgNote" style={{ margin: "10px 0 0" }}>Rules in code, not guesses. Names and numbers of other buyers are never shown.</p>
          </div>
        </div>
        <div className="card" data-mark="pool">
          {!p && <NoPool />}
          {p && <>
            <div className="row" style={{ gap: 14, padding: 14, borderRadius: 24, background: "var(--acs)", outline: "2px solid var(--ac)" }}>
              <img src={ph(GOOD_PHOTO[p.good])} alt="" style={{ width: 60, height: 60, borderRadius: 18, objectFit: "cover" }} />
              <span style={{ flex: 1 }}><span className="lbl">YOUR ORDER FITS HERE</span><br /><b>{p.goodName} · {p.area}</b><br /><span className="mt" style={{ fontSize: 12 }}>{p.members} buyers · {kg(p.qty, p.unit)} · {p.plan?.dateLabel}{p.plan?.window ? `, ${p.plan.window}` : ""}</span></span>
              <span style={{ textAlign: "right" }}><b className="ac" style={{ fontSize: 20 }}>{unitRs(p.benchmarkPrice)}</b><br /><span className="lbl">vs {unitRs(p.listPrice)} alone</span></span>
            </div>
            <p className="lbl" style={{ margin: "18px 0 4px" }}>ORDERS ALREADY IN THIS POOL</p>
            {myRow && <OrderRow o={myRow} unit={p.unit} mine />}
            <div data-mark="orders">{(p.orders ?? []).slice(0, 5).map((o, i) => <div key={i} className="fgIn" style={{ animationDelay: `${0.2 + i * 0.18}s` }}><OrderRow o={o} unit={p.unit} /></div>)}</div>
            <div className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 13 }}>
              <span className="rb" style={{ width: 32, height: 32, background: "var(--acs)" }}><Ic n="users" s={14} /></span>
              <b style={{ flex: 1, marginLeft: 10 }}>+ {Math.max(0, p.members - 1 - Math.min(5, p.orders?.length ?? 0))} more orders</b>
              <b className="mono">{kg(p.qty, p.unit)} in all</b>
            </div>
            {others.length > 0 && <p className="mt" style={{ fontSize: 12, margin: "12px 0 0" }}>Also open near you: {others.slice(0, 2).map((x) => `${x.goodName.split(" (")[0]} (${x.members} buyers)`).join(", ")}</p>}
            <button className="btn" style={{ width: "100%", marginTop: 16 }} onClick={() => nav("/app/pool")} data-mark="open">Open the {p.goodName.split(" ")[0].toLowerCase()} pool <Ic n="arrow" s={17} /></button>
          </>}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B4 Pool detail
export function PoolDetail() {
  const { state } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  if (!state) return <Screen ghost="Your Pool" photo="onion"><Loading /></Screen>;
  if (!p) return <Screen ghost="Your Pool" photo="onion"><NoPool /></Screen>;
  const g = goodOf(state, p.good);
  const mine = p.buyers[ME] ?? 0;
  const tiers = g?.tiers ?? [];
  const cur = tiers.reduce((k, t, i) => (p.qty >= t[0] ? i : k), 0);
  const next = tiers[cur + 1];
  const st = stage(state, p);
  const sellers = state.sellers.filter((x) => x.goods.includes(p.good));
  const car = p.good === "suv";
  const mineD = p.delivery?.[ME];
  return (
    <Screen ghost={`${car ? "Hyundai Creta" : p.goodName.split(" (")[0]} Pool · ${p.area}`} photo={car ? "cars/creta-hero.jpg" : photoFor(p.goodName) ?? "onion"} pos="center 55%" gs={74} active="grid" tab={<Steps active={Math.max(1, Math.min(st.step, 6))} />}>
      <Grid cols="1.2fr 1fr">
        <div>
          <div className="card">
            <Head t={`${p.members} buyers in this pool`} right={<span className="mt" style={{ fontSize: 13 }}>you and {p.members - 1} more</span>} />
            <OrderRow o={{ who: `${myBiz()} (you)`, area: readProfile().area || p.area, qty: mine, neededBy: p.neededBy, window: mineD?.window || "", km: 0 }} unit={p.unit} mine />
            {(p.orders ?? []).slice(0, 4).map((o, i) => <OrderRow key={i} o={o} unit={p.unit} />)}
            <div className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 13 }}>
              <span className="rb" style={{ width: 32, height: 32, background: "var(--acs)" }}><Ic n="users" s={14} /></span>
              <b style={{ flex: 1, marginLeft: 10 }}>+ {Math.max(0, p.members - 1 - Math.min(4, p.orders?.length ?? 0))} other buyers</b><b className="mono">{kg(p.qty - mine, p.unit)}</b>
            </div>
          </div>
          {car && p.availability && (
            <div className="card" style={{ marginTop: 16 }} data-mark="stock">
              <Head t="Showroom stock, updated by the sellers" right={<Chip cls="okb">Live</Chip>} />
              {p.availability.map((a, i) => (
                <div key={i} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 13, gap: 10 }}>
                  <span style={{ flex: 1.6 }}><b>{a.sellerName}</b><br /><span className="mt" style={{ fontSize: 11 }}>{a.kind}</span></span>
                  <span style={{ flex: 1 }}>{a.colour}</span><b className="mono" style={{ flex: 0.5 }}>{a.units}</b><span className="mono" style={{ flex: 0.9, textAlign: "right" }}>from {dayLabel(a.readyBy)}</span>
                </div>
              ))}
              <p className="fgNote" style={{ margin: "10px 0 0" }}>Cars aren’t handed over the same day. Toli books each buyer the earliest date the stock allows, and moves it if a dealer updates stock.</p>
            </div>
          )}
        </div>
        <div>
          <div className="card">
            <p className="lbl" style={{ margin: 0 }}>POOL SIZE</p>
            <div className="row" style={{ alignItems: "baseline", gap: 8, margin: "6px 0 10px" }}><b style={{ fontSize: 44, letterSpacing: "-.03em" }}>{Math.round(p.qty).toLocaleString("en-IN")}</b><span className="mt">{units(p.unit, p.qty)}{next ? ` · ${kg(next[0] - p.qty, p.unit)} to the next price` : " · top price tier"}</span></div>
            <Bar pct={next ? (p.qty / next[0]) * 100 : 100} color={next ? undefined : "var(--ok)"} />
            <p className="lbl" style={{ margin: "18px 0 10px" }}>PRICE BY POOL SIZE</p>
            <div className="row" style={{ gap: 8 }}>
              {tiers.map(([q, pr], i) => (
                <div key={q} style={{ flex: 1, textAlign: "center", padding: "12px 6px", borderRadius: 20, background: i === cur ? "var(--ac)" : "var(--in)", color: i === cur ? "var(--aci)" : undefined }}>
                  <span className="lbl" style={i === cur ? { color: "inherit", opacity: 0.8 } : undefined}>{q ? `${q.toLocaleString("en-IN")}+` : "alone"}</span><br /><b style={{ fontSize: car ? 14 : 18 }}>{unitRs(pr)}</b>
                </div>
              ))}
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }} data-mark="plan">
            <p className="lbl row" style={{ gap: 6, margin: 0 }}><Ic n="truck" s={13} />{car ? "HANDOVER" : "DELIVERY PLAN"}</p>
            <b style={{ display: "block", fontSize: 22, margin: "6px 0 4px" }}>{p.plan?.dateLabel}{p.plan?.window ? `, ${p.plan.window}` : ""}</b>
            <span className="mt" style={{ fontSize: 13 }}>{car ? `At the showroom, as stock arrives · ${p.members} buyers` : `${p.plan?.drops ?? p.members} drops on one truck route · yours: ${mineD?.to || readProfile().deliverTo || myBiz()}`}</span>
          </div>
          <div className="gl" style={{ borderRadius: 30, padding: 20, marginTop: 16 }} data-mark="sellers">
            <div className="row sb fgStack" style={{ gap: 12 }}>
              <span className="row"><Avs keys={sellers.slice(0, 3).map((x) => ({ murugan: "murugan", selvi: "selvi", royal: "royal", speedauto: "dealer" } as Record<string, string>)[x.id] ?? "vendor")} size={42} />
                <span><b style={{ fontSize: 11 }} className="lbl">{sellers.length} SELLERS · {[...new Set(sellers.map((x) => (x.kind ?? "").split(",")[0].toLowerCase()))].slice(0, 2).join(", ")}</b><br /><b>{p.quotes.length ? `${latestQuotes(p).length} offers in` : "Ready to call"}</b></span></span>
              <button className="btn" style={{ minHeight: 44 }} data-mark="bargain" onClick={() => nav(p.quotes.length ? "/app/offers" : "/app/call")}>{p.quotes.length ? "See offers" : "Start bargaining"} <Ic n="phone" s={16} /></button>
            </div>
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B5 Live bargaining call
type Shown = { seller: string; lines: { who: string; text: string; en: string }[] };

// ---------------------------------------------------------------- the real phone line (Plivo / Exotel into Gemini Live)
const CALL_STATE: Record<string, [string, string]> = {
  dialing: ["Dialling", "wnb"], ringing: ["Ringing", "wnb"], "in-call": ["On the call", "okb"], ended: ["Call ended", ""],
  "no-answer-next": ["No answer · next seller", "wnb"], "no-answer": ["No answer", "bdb"], busy: ["Busy", "bdb"], failed: ["Failed", "bdb"],
};
function PhonePanel({ pool }: { pool: Pool }) {
  const { refresh, say, state } = useFg();
  const ids = (state?.sellers ?? []).filter((x) => x.goods.includes(pool.good)).map((x) => x.id).slice(0, 3);
  const [st, setSt] = useState<PhoneStatus | null>(null);
  const [call, setCall] = useState<PhoneCall | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [seller, setSeller] = useState(ids[0] ?? "murugan");
  useEffect(() => { desk.phoneStatus().then(setSt).catch(() => setSt(null)); }, []);
  useEffect(() => {
    if (!call || ["ended", "failed", "no-answer", "busy"].includes(call.status)) return;
    const t = setInterval(async () => {
      try {
        const c = await desk.phoneGet(call.id);
        if (c.next && c.status === "no-answer-next") { say("No answer: Toli is ringing the next seller"); setCall(await desk.phoneGet(c.next)); }
        else setCall(c);
        if (c.offers?.length) refresh();
      } catch { /* keep polling */ }
    }, 1200);
    return () => clearInterval(t);
  }, [call?.id, call?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  async function ring() {
    setBusy(true); setErr(null);
    try { setCall(await desk.phoneCall(pool.id, seller)); say("Ringing the seller’s phone"); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const on = st && st.providers.length > 0;
  const cs = call ? CALL_STATE[call.status] ?? [call.status, ""] : null;
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <Head t="Real phone call" right={cs ? <Chip cls={cs[1]}>{cs[0]}</Chip> : <Chip cls={on ? "okb" : ""}>{on ? `${st!.providers[0]} ready` : "Line off"}</Chip>} />
      {!call && <>
        <p className="mt" style={{ margin: "0 0 12px", fontSize: 13, lineHeight: 1.5 }}>Toli rings a real phone through {on ? st!.providers.join(", then ") : "Plivo or Exotel"} and bargains on Gemini Live. Only allowlisted phones can be rung.</p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }} role="radiogroup" aria-label="Seller to ring">
          {ids.map((id) => <button key={id} role="radio" aria-checked={seller === id} className="chip" onClick={() => setSeller(id)} style={seller === id ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{state?.sellers.find((x) => x.id === id)?.person ?? id}</button>)}
        </div>
        <button className="btn" style={{ width: "100%", marginTop: 14 }} disabled={busy || !on} onClick={ring}><Ic n="phone" s={16} />Ring the seller’s phone</button>
      </>}
      {call && <>
        <p style={{ margin: "0 0 10px", fontSize: 14 }}><b>{call.sellerName}</b> <span className="mt">· {call.to} · {call.provider ?? "…"}{call.model ? ` · ${call.model}` : ""}</span></p>
        <div className="fgScroll" style={{ maxHeight: 220, display: "flex", flexDirection: "column", gap: 8 }} aria-live="polite">
          {call.transcript.map((l, i) => <Bubble key={i} who={l.who} text={l.text} me={l.who !== "Toli"} />)}
          {!call.transcript.length && <span className="mt" style={{ fontSize: 13 }}>{call.status === "in-call" ? "Listening…" : "Waiting for the seller to pick up…"}</span>}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginTop: 14 }}>
          <Stat v={call.latency?.p50 != null ? `${Math.round(call.latency.p50)} ms` : "—"} l="Turn latency p50" />
          <Stat v={call.latency?.p95 != null ? `${Math.round(call.latency.p95)} ms` : "—"} l="p95" />
          <Stat v={call.offers?.length ? unitRs(call.offers[call.offers.length - 1].price) : "—"} l={`Heard (ask ${unitRs(call.ask)})`} />
        </div>
        {call.fallbacks.map((f, i) => <p key={i} className="row" style={{ gap: 8, margin: "10px 0 0", fontSize: 13 }}><Ic n="route" s={15} c="var(--wn)" /><span><b>Fallback:</b> {f.detail}</span></p>)}
        {call.line && <p className="fgNote" style={{ margin: "10px 0 0" }}>Line noise floor {Math.round(call.line.noiseFloor)}, speech in {call.line.speechFrames} of {call.line.frames} frames · {call.line.filter}</p>}
        {["ended", "failed", "no-answer", "busy"].includes(call.status) && <button className="btn2" style={{ width: "100%", marginTop: 12 }} onClick={() => setCall(null)}>Ring again</button>}
      </>}
      {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
      <p className="fgNote" style={{ margin: "10px 0 0" }}>Measured on the call and saved in Firestore (desk_calls). Latency: the seller stops talking → Toli’s first audio.</p>
    </div>
  );
}

export function LiveCall() {
  const { state, tool, say } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [done, setDone] = useState(false);
  const [shown, setShown] = useState<Shown[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [secs, setSecs] = useState(0);
  const [ms, setMs] = useState<{ tool: string; ms: number }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const pausedRef = useRef(false);
  const feed = useRef<HTMLDivElement>(null);
  pausedRef.current = paused;

  useEffect(() => { if (!running) return; const t = setInterval(() => !pausedRef.current && setSecs((s) => s + 1), 1000); return () => clearInterval(t); }, [running]);
  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [shown]);
  useEffect(() => { if (p && p.quotes.length && !running && !shown.length) { setShown(latestQuotes(p).map((q) => ({ seller: q.seller, lines: q.transcript }))); setDone(true); } }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function wait(n: number) { for (let i = 0; i < n / 100; i++) { await sleep(100); while (pausedRef.current) await sleep(200); } }
  async function reveal(seller: string, lines: Shown["lines"]) {
    for (const l of lines) {
      setShown((cur) => {
        const i = cur.findIndex((s) => s.seller === seller);
        if (i < 0) return [...cur, { seller, lines: [l] }];
        const c = [...cur]; c[i] = { seller, lines: [...c[i].lines, l] }; return c;
      });
      await wait(l.who.toLowerCase() === "toli" ? 1500 : 1100);
    }
  }

  async function run() {
    if (!p) return;
    setRunning(true); setErr(null); setShown([]); setSecs(0);
    try {
      const found = await tool("search_sellers", { good: p.good, qty: p.qty });
      const sellers: string[] = (found.result?.sellers ?? []).filter((s: any) => s.canSupply).map((s: any) => s.id).slice(0, 3);
      for (const id of sellers) {
        setCur(id);
        const t0 = performance.now();
        const r = await tool("call_seller", { pool_id: p.id, seller_id: id });
        setMs((m) => [...m, { tool: "call_seller", ms: Math.round(performance.now() - t0) }]);
        if (!r.ok) { setErr(r.summary); continue; }
        await reveal(id, r.result.transcript);
        const t1 = performance.now();
        const c = await tool("counter_offer", { pool_id: p.id, seller_id: id });
        setMs((m) => [...m, { tool: "counter_offer", ms: Math.round(performance.now() - t1) }]);
        if (c.ok) await reveal(id, c.result.transcript);
      }
      setDone(true); setCur(null);
      say("All three sellers answered");
    } catch (e) { setErr((e as Error).message); } finally { setRunning(false); }
  }

  if (!state) return <Screen ghost="Toli Is Bargaining" photo="trader"><Loading /></Screen>;
  if (!p) return <Screen ghost="Toli Is Bargaining" photo="trader"><NoPool /></Screen>;
  const active = cur ?? shown[shown.length - 1]?.seller ?? state.sellers.find((x) => x.goods.includes(p.good))?.id ?? "murugan";
  const s = sellerOf(state, active);
  const qs = latestQuotes(p);
  const advance = qs.find((q) => q.terms !== "upi_reserve");
  const serverMs = state.log.filter((l) => l.tool === "call_seller" || l.tool === "counter_offer").slice(-6);
  const avg = serverMs.length ? Math.round(serverMs.reduce((a, b) => a + b.ms, 0) / serverMs.length) : 0;
  const rtt = ms.length ? Math.round(ms.reduce((a, b) => a + b.ms, 0) / ms.length) : 0;
  return (
    <Screen ghost="Toli Is Bargaining" photo={SELLER_PHOTO(active)} pos="center 30%" gs={82} active="phone" tab={<Steps active={2} />}>
      <Grid cols="1.15fr 1fr">
        <div className="card">
          <div className="row sb">
            <span className="row">
              <img src={ph(SELLER_PHOTO(active))} alt="" style={{ width: 52, height: 52, borderRadius: "50%", objectFit: "cover" }} />
              <span>
                <b className={running ? "live" : ""} style={{ fontSize: 12 }}>{running ? <><i /> {paused ? "PAUSED" : "LIVE"} · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</> : done ? "CALLS DONE" : "READY"}</b><br />
                <b style={{ fontSize: 17 }}>{s?.name ?? "Sellers"}</b>
                {s?.kind && <><br /><span className="mt" style={{ fontSize: 12 }}>{s.kind} · speaks {s.languages.map((l) => ({ ta: "Tamil", hi: "Hindi", en: "English" } as Record<string, string>)[l] ?? l).join(", ")}</span></>}
              </span>
            </span>
            <Wave n={16} live={running && !paused} />
          </div>
          <div className="row fgAsk" data-mark="ask" style={{ gap: 8, flexWrap: "wrap", marginTop: 14 }}>
            <Chip><Ic n="scale" s={12} /> {kg(p.qty, p.unit)}</Chip><Chip><Ic n="cal" s={12} /> {p.plan?.dateLabel}{p.plan?.window ? `, ${p.plan.window}` : ""}</Chip>
            <Chip><Ic n="pin" s={12} /> {p.good === "suv" ? "at the showroom" : `${p.plan?.drops ?? p.members} drops, ${p.area}`}</Chip><Chip cls="okb"><Ic n="rupee" s={12} /> asking {unitRs(p.benchmarkPrice)}</Chip>
          </div>
          <div ref={feed} className="fgScroll" style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14, maxHeight: 420 }} aria-live="polite">
            {!shown.length && !running && <p className="mt" style={{ margin: 0 }}>Toli phones the {p.good === "suv" ? "dealers’ sales agents and brokers" : "commission agents and traders"} who can supply {kg(p.qty, p.unit)}, says it is an AI, and bargains in each seller’s own language: what, how much, which day, what time and where. These calls are simulated so the flow is quick; ring a real phone from the panel on the right.</p>}
            {shown.map((sh) => (
              <div key={sh.seller} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <span className="lbl" style={{ marginTop: 6 }}>{sellerOf(state, sh.seller)?.name.toUpperCase()}</span>
                {sh.lines.map((l, i) => <Bubble key={i} who={l.who.toLowerCase() === "toli" ? "Toli" : sellerOf(state, sh.seller)?.person ?? "Seller"} text={l.text} sub={l.en !== l.text ? l.en : undefined} me={l.who.toLowerCase() !== "toli"} />)}
              </div>
            ))}
            {running && !paused && <span className="typing bub" aria-label="Toli is on the call"><i /><i /><i /></span>}
          </div>
          {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
          <div className="row" style={{ gap: 10, marginTop: 18 }}>
            {!running && !done && <button className="btn" style={{ flex: 1 }} onClick={run}><Ic n="phone" s={16} />Call the sellers</button>}
            {running && <>
              <button className="btn2" style={{ flex: 1 }} onClick={() => say("A person from the Toli desk will join the call")}><Ic n="phone" s={16} />Take over call</button>
              <button className="btn2" style={{ flex: 1 }} onClick={() => setPaused((x) => !x)} aria-pressed={paused}><Ic n={paused ? "play" : "pause"} s={16} />{paused ? "Resume Toli" : "Pause Toli"}</button>
            </>}
          </div>
          {done && <button className="btn" style={{ width: "100%", marginTop: 10 }} onClick={() => nav("/app/offers")}>See all offers <Ic n="arrow" s={17} /></button>}
        </div>
        <div>
          <PhonePanel pool={p} />
          <div className="card">
            <Head t="Call health" right={<Chip cls="okb">Clear</Chip>} />
            <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
              <Stat v={rtt ? `${rtt} ms` : "—"} l="Round trip, this screen" />
              <Stat v={avg ? `${avg} ms` : "—"} l="Server tool time" />
              <Stat v={`${qs.length}/3`} l="Sellers answered" />
            </div>
            {[["Phone line", "Plivo, then Exotel", "live"], ["Noise filter", "high-pass + noise gate", "on the line"], ["Gemini Live", "bargaining voice", "on the line"], ["Rules check", "your limits, in code", avg ? `${avg} ms` : "—"]].map(([a, b, c]) => (
              <div key={a} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 13 }}>
                <span style={{ flex: 1 }}><b>{a}</b> <span className="mt">· {b}</span></span><b className="mono" style={{ textAlign: "right" }}>{c}</b>
              </div>
            ))}
            <p className="fgNote" style={{ margin: "10px 0 0" }}>Only measured numbers are shown. Phone-call timings are in the panel above.</p>
          </div>
          {advance && (
            <div className="card wnb" style={{ marginTop: 16, padding: "18px 20px", fontSize: 14, lineHeight: 1.5, display: "flex", gap: 12 }}>
              <Ic n="alert" s={20} /><span><b>Rule hit:</b> {advance.sellerName} wants 50% cash first. Your rule is pay on proof only, so Toli won’t take that deal.</span>
            </div>
          )}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B6 Compare offers
export function Offers() {
  const { state, tool } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const [best, setBest] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (p?.quotes.length) tool("best_quote", { pool_id: p.id }).then((r) => r.ok && setBest(r.result)); }, [p?.id, p?.quotes.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function choose(seller: string) {
    if (!p) return;
    setBusy(true); setErr(null);
    try {
      const r = await tool("place_order", { pool_id: p.id, seller_id: seller });
      if (r.ok) { nav("/app/pay"); return; }
      if (/approval/i.test(r.summary)) { await tool("request_approval", { pool_id: p.id, seller_id: seller }); nav("/app/approve"); return; }
      setErr(r.summary);
    } finally { setBusy(false); }
  }

  if (!state) return <Screen ghost="Offers" photo="mkt6"><Loading /></Screen>;
  if (!p) return <Screen ghost="Offers" photo="mkt6"><NoPool /></Screen>;
  const qs = latestQuotes(p);
  const top = best?.best as Quote | undefined;
  const runner = qs.find((q) => q.seller !== top?.seller && q.terms === "upi_reserve");
  return (
    <Screen ghost={qs.length ? `${["No", "One", "Two", "Three", "Four"][qs.length] ?? qs.length} Offers In` : "Offers"} photo="mkt6" active="phone" tab={<Steps active={2} />}>
      <Grid cols="1.7fr 1fr">
        <div className="card">
          <Head t="Offers after bargaining" right={<span className="mt" style={{ fontSize: 13 }}>{qs.length} calls · {kg(p.qty, p.unit)}</span>} />
          {!qs.length && <><p className="mt">No calls yet.</p><Link className="btn" to="/app/call">Call the sellers</Link></>}
          {qs.length > 0 && <div className="row lbl fgTableHead" style={{ padding: "0 0 10px", gap: 12 }}><span style={{ flex: 2 }}>SELLER</span><span style={{ flex: 0.8 }}>ASKED</span><span style={{ flex: 0.8 }}>AGREED</span><span style={{ flex: 0.8 }}>POOL TOTAL</span><span style={{ flex: 1 }}>TERMS</span></div>}
          {qs.map((q) => {
            const isTop = q.seller === top?.seller;
            const t = TERMS[q.terms] ?? [q.terms, "wnb"];
            return (
              <div key={q.seller} className="row fgStack" style={{ gap: 12, padding: "14px 12px", margin: "0 -12px", borderRadius: 20, ...(isTop ? { background: "var(--acs)" } : { borderTop: "1px solid var(--line)" }) }}>
                <span className="row" style={{ flex: 2 }}><img src={ph(SELLER_PHOTO(q.seller))} alt="" style={{ width: 44, height: 44, borderRadius: 14, objectFit: "cover" }} /><b style={{ fontSize: 14 }}>{q.sellerName}</b></span>
                <s className="mt mono" style={{ flex: 0.8 }}>{unitRs(firstQuote(p, q.seller)?.transcript ? (p.quotes.find((x) => x.seller === q.seller && x.round === 1)?.price ?? q.price) : q.price)}</s>
                <b className="mono" style={{ flex: 0.8, fontSize: 17 }}>{unitRs(q.price)}</b>
                <span className="mono" style={{ flex: 0.8, fontSize: 14 }}>{rs(Math.round(q.total))}</span>
                <span style={{ flex: 1 }}><Chip cls={t[1]}>{t[0]}</Chip></span>
              </div>
            );
          })}
          <p className="fgNote" style={{ margin: "12px 0 0" }}>“Asked” is each seller’s opening price; “agreed” is after Toli’s counter. Indicative prices.</p>
        </div>
        {top && (
          <div className="gl" style={{ borderRadius: 30, padding: 24 }}>
            <Chip><Ic n="spark" s={12} /> Toli suggests</Chip>
            <p style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.3, margin: "14px 0 8px" }}>{top.sellerName} at {unitRs(top.price)} a {p.unit}.</p>
            <p className="mt" style={{ fontSize: 14, lineHeight: 1.55, margin: 0 }}>
              Lowest price with pay-on-proof terms. Your share: {rs(Math.round(top.price * (p.buyers[ME] ?? 0)))} for {kg(p.buyers[ME] ?? 0, p.unit)}
              {runner ? `. ${runner.sellerName} at ${unitRs(runner.price)} would cost the pool ${rs(Math.round(runner.total - top.total))} more.` : "."}
            </p>
            {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
            <div className="row" style={{ gap: 10, marginTop: 18 }}>
              <button className="btn" style={{ flex: 1 }} disabled={busy || !!p.orderId} onClick={() => choose(top.seller)}>Go with {top.person}</button>
              {runner && <button className="btn2" disabled={busy || !!p.orderId} onClick={() => choose(runner.seller)}>{runner.person}</button>}
            </div>
            {p.orderId && <Link className="ac" to="/app/pay" style={{ display: "inline-block", marginTop: 12, fontWeight: 700 }}>Order placed: go to payment →</Link>}
          </div>
        )}
      </Grid>
    </Screen>
  );
}

// ================================================================ B7 Your approval
export function Approve() {
  const { state, tool, refresh, say } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const a = approvalOf(state, p);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!a) return;
    const end = new Date(a.at).getTime() + 15 * 60 * 1000;
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [a?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function decide(yes: boolean) {
    if (!a || !p) return;
    setBusy(true);
    try {
      await desk.decide(a.id, yes, me());
      if (yes) {
        const r = await tool("place_order", { pool_id: p.id, seller_id: a.seller });
        if (r.ok) { say("Order placed"); nav("/app/pay"); } else say(r.summary);
      } else { await refresh(); say("Declined. Nothing was ordered."); nav("/app/offers"); }
    } catch (e) { say((e as Error).message); } finally { setBusy(false); }
  }

  if (!state) return <Screen ghost="Your Call" photo="onionsacks"><Loading /></Screen>;
  if (!p || !a) return <Screen ghost={`Your Call, ${me()}`} photo="onionsacks" tab={<Steps active={3} />}><div className="card" style={{ maxWidth: 560 }}><Head t="Nothing waiting for you" /><p className="mt">When a deal is outside your rules, Toli stops and asks you here.</p><Link className="btn" to="/app">Home</Link></div></Screen>;
  const q = p.quotes.find((x) => x.seller === a.seller);
  const lastLine = q?.transcript.filter((l) => l.who.toLowerCase() !== "toli").slice(-1)[0];
  const share = Math.round(a.price * (p.buyers[ME] ?? 0));
  return (
    <Screen ghost={`Your Call, ${me()}`} photo="onionsacks" pos="center 50%" tab={<Steps active={3} />}>
      <Grid cols="1.5fr 1fr">
        <div>
          <div className="card" style={{ padding: 30 }}>
            <div className="row sb">
              <Chip cls={a.status === "pending" ? "wnb" : a.status === "approved" ? "okb" : "bdb"}><Ic n="alert" s={13} /> {a.status === "pending" ? "Needs your yes" : a.status === "approved" ? "You approved" : "You declined"}</Chip>
              {a.status === "pending" && <span className="row mono" style={{ gap: 6, fontWeight: 700 }}><Ic n="clock" s={16} />{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} left</span>}
            </div>
            <h2 className="h" style={{ fontSize: 34, lineHeight: 1.15, margin: "18px 0 10px" }}>{a.sellerName}: {unitRs(a.price)} a {p.unit}, {rs(Math.round(a.total))} for the pool.</h2>
            <p className="mt" style={{ fontSize: 15, lineHeight: 1.55, margin: 0 }}>Your share would be {rs(share)}. Toli stopped because: {a.issues.join("; ") || a.reason}.</p>
            {a.status === "pending" ? (
              <div className="row" style={{ gap: 12, marginTop: 24, flexWrap: "wrap" }}>
                <button className="btn" style={{ flex: 1.4 }} disabled={busy} onClick={() => decide(true)}>Approve this deal</button>
                <button className="btn2" style={{ flex: 0.7, borderColor: "var(--bd)", color: "var(--bd)" }} disabled={busy} onClick={() => decide(false)}>Decline</button>
              </div>
            ) : (
              <div className="row" style={{ gap: 12, marginTop: 24 }}>
                <Link className="btn" to={p.orderId ? "/app/pay" : "/app/offers"}>{p.orderId ? "Go to payment" : "Back to offers"} <Ic n="arrow" s={17} /></Link>
              </div>
            )}
            <p className="mt" style={{ fontSize: 12, margin: "14px 0 0" }}>Only a person can approve. Toli’s agent has no way to say yes for you.</p>
          </div>
          {lastLine && (
            <div className="gl" style={{ borderRadius: 30, padding: 22, marginTop: 16 }}>
              <div className="row">
                <button className="cb" aria-label="Play the clip" onClick={() => speak(lastLine.text, "ta-IN")}><Ic n="play" s={16} w={1.5} fill="currentColor" /></button>
                <span style={{ flex: 1 }}><b>Hear the moment</b><br /><span className="mt" style={{ fontSize: 13 }}>“{lastLine.text}”</span></span><Wave n={12} />
              </div>
            </div>
          )}
        </div>
        <div>
          <div className="card">
            <Chip><Ic n="spark" s={12} /> What Toli thinks</Chip>
            <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 16, fontSize: 14, lineHeight: 1.5 }}>
              {[["check", "ok", `${a.sellerName} agreed to pay-on-proof terms: money stays blocked in each buyer’s own bank until the photo check passes.`],
                ["alert", "wn", a.issues[0] ?? a.reason],
                ["shield", "ok", "If you decline, nothing is ordered and no money moves."]].map(([n, c, t], i) => (
                <div key={i} className="row" style={{ alignItems: "flex-start" }}><span className="rb" style={{ width: 34, height: 34, background: `var(--${c}b)`, color: `var(--${c})` }}><Ic n={n as any} s={15} /></span><span>{t}</span></div>
              ))}
            </div>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <b>How you were reached</b>
            <div style={{ marginTop: 12, fontSize: 13, display: "flex", flexDirection: "column", gap: 8 }}>
              {[["bell", "App alert", when(a.at)], ["chat", "WhatsApp message", "next step"], ["phone", "Toli calls you", "next step"]].map(([n, t, w]) => (
                <span key={t} className="row sb"><span className="row" style={{ gap: 8 }}><Ic n={n as any} s={15} />{t}</span><span className="mt mono">{w}</span></span>
              ))}
            </div>
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B8 Pay into safe hold
export function Pay() {
  const { state, tool, say, refresh } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const o = orderOf(state, p);
  const [busy, setBusy] = useState(false);
  const [rail, setRail] = useState("Google Pay");
  if (!state) return <Screen ghost="Pay Into Safe Hold" photo="veg"><Loading /></Screen>;
  if (!p || !o) return <Screen ghost="Pay Into Safe Hold" photo="veg" tab={<Steps active={4} />}><div className="card" style={{ maxWidth: 560 }}><Head t="No order yet" /><p className="mt">Pick an offer first.</p><Link className="btn" to="/app/offers">See offers</Link></div></Screen>;
  const mine = o.buyers[ME] ?? 0;
  const share = o.price * mine;
  const held = o.payment?.status === "blocked" || o.payment?.status === "released";
  async function block() {
    setBusy(true);
    try { const r = await tool("secure_payment", { order_id: o!.id }); say(r.ok ? "Blocked in every buyer’s own bank" : r.summary); } finally { setBusy(false); }
  }
  return (
    <Screen ghost="Pay Into Safe Hold" photo="veg" pos="center 45%" tab={<Steps active={4} />}>
      <Grid cols="1.2fr 1fr">
        <div className="card" style={{ padding: 30 }}>
          <p className="lbl" style={{ margin: 0 }}>YOUR SHARE</p>
          <b style={{ fontSize: 56, letterSpacing: "-.03em" }}>{rs(share, true)}</b>
          <p className="mt" style={{ margin: "4px 0 20px" }}>{kg(mine, o.unit)} × {unitRs(o.price)} · from {o.sellerName} · Toli fee ₹0 until you save</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }} role="radiogroup" aria-label="How to pay">
            {[["Google Pay", "Card or UPI"], ["UPI", "UPI Reserve Pay"], ["Credit", "₹50,000 limit"]].map(([t, d]) => (
              <button key={t} role="radio" aria-checked={rail === t} onClick={() => setRail(t)} className="card" style={{ background: "var(--in)", borderRadius: 20, padding: 16, textAlign: "center", border: 0, color: "inherit", outline: rail === t ? "2px solid var(--ac)" : undefined }}>
                <b>{t}</b><br /><span className="mt" style={{ fontSize: 12 }}>{d}</span>
              </button>
            ))}
          </div>
          {held ? (
            <button className="btn" style={{ width: "100%", marginTop: 20 }} onClick={() => nav("/app/track")}>Held. Track the delivery <Ic n="truck" s={16} /></button>
          ) : rail === "Google Pay" ? (
            <div style={{ marginTop: 20 }}>
              <GooglePayButton amount={Math.round(share)} label={`Your share · ${o.goodName}`}
                onPaid={async (data) => { setBusy(true); try { await desk.gpay(o.id, data); await refresh(); say("Held with Google Pay. Released only on proof."); } catch (e) { say((e as Error).message); } finally { setBusy(false); } }}
                onError={(m) => say(m)} />
            </div>
          ) : (
            <button className="btn" style={{ width: "100%", marginTop: 20 }} disabled={busy} onClick={block}>Block {rs(share, true)} with UPI Reserve Pay <Ic n="lock" s={16} /></button>
          )}
          <p className="row mt" style={{ gap: 8, fontSize: 12, margin: "14px 0 0" }}><Ic n="shield" s={15} />The money stays blocked in your own bank. It goes to {o.sellerName} only after the photo proof passes. Toli never holds it.</p>
        </div>
        <div className="card">
          <Head t="Pool money" right={<b className="mono">{rs(Math.round(o.total))}</b>} />
          <div style={{ marginBottom: 8 }}><Bar pct={held ? 100 : 0} /></div>
          <p className="mt" style={{ fontSize: 13, margin: "0 0 10px" }}>{held ? `All ${o.members} buyers blocked their share` : `${o.members} buyers will block their share`}</p>
          {(o.payment?.shares ?? [{ buyer: ME, amount: share, mandate: "" }]).map((s) => (
            <div key={s.buyer} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
              <span style={{ flex: 1 }}>{s.buyer === ME ? `${myBiz()} (you)` : s.buyer}</span><b className="mono">{rs(s.amount, true)}</b>
              <Chip cls={held ? "okb" : "wnb"} style={{ marginLeft: 12 }}>{held ? "Held" : "Paying"}</Chip>
            </div>
          ))}
          <div className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
            <span style={{ flex: 1 }}>+ {o.members - 1} more buyers</span><b className="mono">{rs(Math.round(o.payment?.othersBlocked ?? o.total - share))}</b>
            <Chip cls={held ? "okb" : "wnb"} style={{ marginLeft: 12 }}>{held ? "Held" : "Due"}</Chip>
          </div>
          {o.payment && <p className="fgNote mono" style={{ margin: "12px 0 0" }}>{o.payment.rail} · mandate {o.payment.shares[0]?.mandate}</p>}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B9 Track: the day, the window and every step, with times
const WIN_START: Record<string, number> = { "before 6 am": 5.5, "6 to 9 am": 7.5, "9 am to 12 noon": 10.5, "2 to 5 pm": 15.5, "after 6 pm": 19 };
const hm = (h: number) => { const H = Math.floor(h), M = Math.round((h - H) * 60); return `${((H + 11) % 12) + 1}:${String(M).padStart(2, "0")} ${H < 12 ? "am" : "pm"}`; };
export function Track() {
  const { state } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const o = orderOf(state, p);
  if (!state) return <Screen ghost="On The Way" photo="ftruck"><Loading /></Screen>;
  const car = o?.good === "suv";
  const d = o?.delivery;
  const win = d?.windows?.[ME] || d?.window || "";
  const eta = WIN_START[win] ?? 6;
  const q = o ? kg(o.qty, o.unit) : "the pool";
  const tl: [any, string, string, string, boolean][] = car ? [
    ["check", "Car allotted", `VIN tagged at ${o?.sellerName}`, dayLabel(d?.date), true], ["check", "Pre-delivery check", "Done at the showroom", dayLabel(d?.date), true],
    ["pin", "Handover", `${o?.sellerName}, ${win || "10 am to 1 pm"}`, dayLabel(d?.date), false], ["camera", "VIN and odometer check", "Gemini reads the photo", "at handover", false],
  ] : [
    ["check", "Loaded at Koyambedu", `${q} weighed and photographed`, hm(eta - 2.2), true], ["check", "Left the market", "TN 09 BX 4471 · driver Kumar", hm(eta - 1.8), true],
    ["truck", `Drop 6 of ${d?.drops ?? o?.members ?? 11}`, "Ponni Biryani Centre, Triplicane", hm(eta - 0.9), true],
    ["pin", "Your drop", d?.to?.[ME] || myBiz(), `ETA ${hm(eta - 0.4)}`, false], ["camera", "Photo check", "Gemini checks it on arrival", "on arrival", false],
  ];
  return (
    <Screen ghost={car ? "Your Car Is Booked" : "On The Way"} photo={car ? "cars/creta-hero.jpg" : "ftruck"} pos="center 60%" tab={<Steps active={5} />}>
      <Grid cols="1.4fr 1fr">
        <div className="card" style={{ padding: 0, overflow: "hidden", position: "relative" }}>
          <img src={ph(car ? "cars/creta-hero.jpg" : "truck2")} alt={car ? "The car" : "The delivery tempo"} style={{ width: "100%", height: 230, objectFit: "cover", display: "block" }} />
          <svg aria-hidden="true" viewBox="0 0 600 330" width="100%" height="330">
            <g stroke="var(--line)" strokeWidth={12} fill="none"><path d="M-10 80H620M-10 250H620M150 -10V340M430 -10V340" /></g>
            <path d="M60 290 C 160 280 140 160 260 160 S 420 120 520 60" fill="none" stroke="var(--ac)" strokeWidth={5} strokeDasharray="2 10" strokeLinecap="round" />
            <path className="draw" pathLength={1} d="M60 290 C 160 280 140 160 260 160" fill="none" stroke="var(--ac)" strokeWidth={5} strokeLinecap="round" />
            <circle cx={60} cy={290} r={8} fill="var(--ac)" /><circle cx={260} cy={160} r={12} fill="var(--ac2)" stroke="var(--card)" strokeWidth={4} className="fgPulse" /><circle cx={520} cy={60} r={9} fill="var(--card)" stroke="var(--ac)" strokeWidth={4} />
          </svg>
          <span className="chip" style={{ position: "absolute", right: 16, top: 246, background: "var(--s)" }} data-mark="eta"><Ic n="clock" s={13} /> {car ? `Handover ${dayLabel(d?.date)}` : `ETA ${hm(eta - 0.4)} · ${dayLabel(d?.date)}`}</span>
        </div>
        <div>
          <div className="card" data-mark="timeline">
            <Head t={o ? `${o.goodName.split(" (")[0]} · ${dayLabel(d?.date)}${win ? `, ${win}` : ""}` : "Your delivery"} />
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {tl.map(([n, t, s, tm, dn], i) => (
                <div key={t} className="row" style={{ alignItems: "flex-start", gap: 14 }}>
                  <span style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <span className={`rb${dn ? " on" : ""}`} style={{ width: 36, height: 36, background: dn ? undefined : "var(--acs)" }}><Ic n={n} s={15} /></span>
                    {i < tl.length - 1 && <span style={{ width: 2, height: 26, background: "var(--line)" }} />}
                  </span>
                  <span style={{ paddingTop: 6, flex: 1 }}><b style={{ fontSize: 14 }}>{t}</b><br /><span className="mt" style={{ fontSize: 12 }}>{s}</span></span>
                  <span className="mono mt" style={{ paddingTop: 8, fontSize: 12 }}>{tm}</span>
                </div>
              ))}
            </div>
          </div>
          {!car && <div className="gl" style={{ borderRadius: 30, padding: 18, marginTop: 16 }}>
            <div className="row"><img src={ph("verify")} alt="" style={{ width: 46, height: 46, borderRadius: "50%", objectFit: "cover", objectPosition: "30% 30%" }} /><span style={{ flex: 1 }}><b>Driver Kumar</b><br /><span className="mt" style={{ fontSize: 12 }}>Speaks Tamil · gets your gate and timing by WhatsApp</span></span></div>
          </div>}
          <button className="btn" style={{ width: "100%", marginTop: 12 }} disabled={!o} onClick={() => nav("/app/proof")} data-mark="delivered">{car ? "At handover: check the car" : "Delivered: check it on camera"} <Ic n="arrow" s={17} /></button>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B10 Photo proof
export function Proof() {
  const { state, tool, refresh, say } = useFg();
  const nav = useFlowNav();
  const p = currentPool(state);
  const o = orderOf(state, p);
  const [img, setImg] = useState<string>(ph("onion"));
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<MediaStream | null>(null);
  useEffect(() => () => cam?.getTracks().forEach((t) => t.stop()), [cam]);
  useEffect(() => { if (cam && video.current) { video.current.srcObject = cam; video.current.play().catch(() => {}); } }, [cam]);

  /** Live camera: the buyer points the phone at the delivery, Gemini checks the frame they capture. */
  async function openCam() {
    setErr(null);
    try { setCam(await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false })); }
    catch { file.current?.click(); }
  }
  async function snap() {
    const v = video.current; if (!v || !cam) return;
    const c = document.createElement("canvas"); c.width = v.videoWidth || 1280; c.height = v.videoHeight || 720;
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.9));
    setImg(c.toDataURL("image/jpeg", 0.85));
    cam.getTracks().forEach((t) => t.stop()); setCam(null);
    check(blob);
  }

  async function check(blob: Blob) {
    if (!o) return;
    setBusy(true); setErr(null); setRes(null);
    try { const r = await desk.proof(o.id, blob, { observed_qty: o.qty }); setRes(r); await refresh(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function sample() { const b = await (await fetch(ph("onion"))).blob(); setImg(ph("onion")); check(b); }
  function pick(f?: File) { if (!f) return; setImg(URL.createObjectURL(f)); check(f); }
  async function release() {
    if (!o) return;
    setBusy(true);
    try { const r = await tool("release_payment", { order_id: o.id }); if (r.ok) { say("Paid to the seller"); nav("/app/paid"); } else setErr(r.summary); } finally { setBusy(false); }
  }

  if (!state) return <Screen ghost="Checked On Arrival" photo="onionsacks"><Loading /></Screen>;
  if (!o) return <Screen ghost="Checked On Arrival" photo="onionsacks" active="camera"><div className="card" style={{ maxWidth: 560 }}><Head t="No delivery to check yet" /><Link className="btn" to="/app">Home</Link></div></Screen>;
  const proof = o.proof;
  const reading = res?.reading;
  return (
    <Screen ghost="Checked On Arrival" photo="onionsacks" pos="center 50%" active="camera" tab={<Steps active={5} />}>
      <Grid cols="1.4fr 1fr">
        <div className={`card${busy ? " scan" : ""}`} style={{ padding: 0, overflow: "hidden", position: "relative", height: 560 }}>
          {cam ? <video ref={video} muted playsInline style={{ width: "100%", height: "100%", objectFit: "cover" }} aria-label="Live camera" />
            : <img src={img} alt="Delivered goods being checked" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
          {cam && <>
            <span className="fgFinder" aria-hidden="true"><i /><i /><i /><i /></span>
            <span className="chip live" style={{ position: "absolute", left: 16, top: 16, background: "var(--s)" }}><i /> LIVE · point at the sacks</span>
            <button type="button" className="fgShutter" aria-label="Capture for Gemini" data-mark="shutter" onClick={snap}><i /></button>
          </>}
          {!cam && <span className="chip" style={{ position: "absolute", left: 16, bottom: 16, background: "var(--s)" }}><Ic n="camera" s={13} /> {busy ? "Gemini is checking the photo…" : proof ? `Checked at ${when(proof.at)}` : "Open the camera, or use the driver’s photo"}</span>}
        </div>
        <div className="card" data-mark="checks">
          <Head t="Gemini checks the photo" right={proof ? <Chip cls={proof.ok ? "okb" : "bdb"}>{proof.ok ? "Passed" : "Did not pass"}</Chip> : undefined} />
          {!proof && !busy && <p className="mt" style={{ margin: "0 0 14px", fontSize: 14 }}>Gemini reads the photo: what it is, the grade and any defects. Code then compares that with the order. Money moves only if every check passes.</p>}
          {reading && <p style={{ margin: "0 0 10px", fontSize: 14 }}><b>Gemini saw:</b> {reading.what} · grade {reading.grade}{reading.defects?.length ? ` · ${reading.defects.join(", ")}` : ""}</p>}
          {proof?.checks.map((c) => (
            <div key={c.check} className="row" style={{ padding: "11px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
              <span className="rb" style={{ width: 32, height: 32, background: c.ok ? "var(--okb)" : "var(--bdb)", color: c.ok ? "var(--ok)" : "var(--bd)" }}><Ic n={c.ok ? "check" : "alert"} s={14} w={2.6} /></span>
              <b style={{ flex: 1.2 }}>{c.check}</b><span className="mt" style={{ flex: 0.8 }}>{String(c.seen)}</span>
            </div>
          ))}
          {err && <p className="fgErr" style={{ marginTop: 12 }}>{err}</p>}
          <input ref={file} type="file" accept="image/*" capture="environment" className="fgSr" onChange={(e) => pick(e.target.files?.[0])} aria-label="Take or choose a photo" />
          {o.status === "settled" ? (
            <Link className="btn" to="/app/paid" style={{ width: "100%", marginTop: 18 }}>See the receipt <Ic n="arrow" s={17} /></Link>
          ) : proof?.ok ? (
            <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={busy || o.payment?.status !== "blocked"} onClick={release}>Release payment to {o.sellerName.split(" ")[0]}</button>
          ) : (
            <div className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap" }}>
              <button className="btn" style={{ flex: 1 }} disabled={busy || !o.payment || !!cam} onClick={openCam} data-mark="camera"><Ic n="camera" s={16} />Open camera</button>
              <button className="btn2" disabled={busy || !o.payment} onClick={sample}>Driver’s photo</button>
            </div>
          )}
          {!o.payment && <p className="fgNote" style={{ margin: "10px 0 0" }}>Block the payment first, so the seller knows the money is there.</p>}
          {proof && !proof.ok && <Link className="ac" to="/app/problem" style={{ display: "inline-block", marginTop: 12, fontWeight: 700 }}>Report a problem →</Link>}
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B11 Paid and receipt
export function Paid() {
  const { state, say } = useFg();
  const p = currentPool(state);
  const o = orderOf(state, p) ?? state?.orders.filter((x) => x.buyers[ME] !== undefined).slice(-1)[0];
  const [stars, setStars] = useState(5);
  if (!state) return <Screen ghost="Paid" photo="biryani2"><Loading /></Screen>;
  if (!o) return <Screen ghost="Paid" photo="biryani2"><div className="card" style={{ maxWidth: 560 }}><Head t="No paid orders yet" /><Link className="btn" to="/app">Home</Link></div></Screen>;
  const g = goodOf(state, o.good)!;
  const mine = o.buyers[ME] ?? 0;
  const paid = o.price * mine, alone = g.listPrice * mine, saved = alone - paid, fee = saved * 0.01, gst = fee * 0.18;
  const lines: [string, number, boolean?][] = [[`${kg(mine, o.unit)} ${o.goodName.toLowerCase()}, Grade A`, paid], [`Price if bought alone (${unitRs(g.listPrice)})`, alone], ["You saved", saved, true], ["Toli fee (1% of savings)", fee], ["GST on fee", gst]];
  const settled = o.status === "settled";
  return (
    <Screen ghost={settled ? `Paid. You Saved ${rs(Math.round(saved))}` : "Almost Done"} photo="biryani2" gs={80} tab={<Steps active={6} />}>
      <Grid cols="1.5fr 1fr">
        <div className="card" style={{ padding: 30 }}>
          <div className="row sb">
            <Chip cls={settled ? "okb" : "wnb"}><Ic n={settled ? "check" : "clock"} s={13} w={3} /> {settled ? `Paid to ${o.sellerName.split(" ")[0]} · ${when(o.payment?.["releasedAt" as keyof typeof o.payment] as any)}` : "Waiting for the photo check"}</Chip>
            <span className="mt mono" style={{ fontSize: 13 }}>{o.id.toUpperCase()}</span>
          </div>
          <div className="row" style={{ gap: 40, margin: "22px 0", flexWrap: "wrap" }}>
            <Stat v={rs(paid + fee + gst, true)} l="You pay in total" />
            <Stat v={rs(saved, true)} l="Saved on this order" cls="ok" />
            <Stat v={`${(((g.listPrice - o.price) / g.listPrice) * 100).toFixed(1)}%`} l="Below the single-buyer price" />
          </div>
          {lines.map(([a, b, hi]) => (
            <div key={a} className="row sb" style={{ padding: "12px 0", borderTop: "1px solid var(--line)", fontSize: 15, ...(hi ? { color: "var(--ok)", fontWeight: 700 } : {}) }}><span>{a}</span><b className="mono">{rs(b, true)}</b></div>
          ))}
          <p className="mt" style={{ fontSize: 13, margin: "12px 0 0" }}>The whole pool saved {rs(Math.round(o.saving))} on {kg(o.qty, o.unit)}.</p>
          <div className="row" style={{ gap: 10, marginTop: 20, flexWrap: "wrap" }}>
            <button className="btn2" onClick={() => say("The GST invoice will be emailed")}><Ic n="file" s={16} />GST invoice</button>
            <Link className="btn2" to="/app/need"><Ic n="plus" s={16} />Order again</Link>
          </div>
        </div>
        <div className="card" style={{ textAlign: "center" }}>
          <img src={ph(SELLER_PHOTO(o.seller))} alt="" style={{ width: 84, height: 84, borderRadius: "50%", objectFit: "cover" }} />
          <p style={{ fontWeight: 700, fontSize: 17, margin: "10px 0 2px" }}>Rate {o.sellerName.split(" ")[0]}</p>
          <p className="mt" style={{ margin: "0 0 14px", fontSize: 13 }}>Helps the next pool pick sellers</p>
          <div className="row" style={{ justifyContent: "center", gap: 8 }} role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} role="radio" aria-checked={stars === i} aria-label={`${i} stars`} onClick={() => setStars(i)} style={{ background: "none", border: 0, padding: 0 }}>
                <Ic n="star" s={30} c="var(--ac2)" fill={i <= stars ? "var(--ac2)" : "none"} />
              </button>
            ))}
          </div>
          <textarea aria-label="Comment" rows={3} defaultValue="On time. Good size, very few damaged." style={{ marginTop: 16 }} />
          <button className="btn" style={{ width: "100%", marginTop: 12 }} onClick={() => say("Thanks, rating saved")}>Send rating</button>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B12 Insights
export function Insights() {
  const [period, setPeriod] = useState("2026"), [items, setItems] = useState("All"), [cmp, setCmp] = useState("Similar buyers");
  const { state } = useFg();
  const vals = [18, 22, 15, 26, 30, 24, 33, 29, 35, 31, 38, 41];
  const orders = (state?.orders ?? []).filter((o) => o.buyers[ME] !== undefined);
  const saved = orders.reduce((s, o) => s + (goodOf(state, o.good)!.listPrice - o.price) * (o.buyers[ME] ?? 0), 0);
  const calls = (state?.pools ?? []).reduce((s, p) => s + p.quotes.length, 0);
  const tips: [string, string, string, string][] = [["tomato2", "Tomato may rise next week", "Rains near Krishnagiri. A Saturday pool would lock today’s price.", "/app/need"], ["onion", "Onion steady", "Good week to lock a two-week order.", "/app/need"], ["spice", "Buy chilli monthly", "Fewer, bigger orders get better rates.", "/app/need"]];
  return (
    <Screen ghost="Your Savings" photo="veg" pos="center 50%" active="chart" tab={<><Field icon="cal" label="Period" value={period} options={["This month", "Last 3 months", "2026"]} onPick={setPeriod} /><Field icon="basket" label="Items" value={items} options={["All", ...readProfile().buys]} onPick={setItems} /><Field icon="users" label="Compare" value={cmp} options={["Similar buyers", "My area", "No comparison"]} onPick={setCmp} /></>}>
      <Grid cols="1.5fr 1fr">
        <div>
          <div className="card">
            <Head t="Savings each month" right={<Chip>Last 12 months</Chip>} />
            <div className="row" style={{ alignItems: "flex-end", gap: 10, height: 240 }}>
              {vals.map((v, i) => (
                <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                  <div style={{ width: "100%", height: v * 5, borderRadius: "12px 12px 4px 4px", background: i === vals.length - 1 ? "var(--ac)" : "var(--acs)" }} />
                  <span className="lbl">{"JFMAMJJASOND"[i]}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="grid3" style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 16, marginTop: 16 }}>
            <div className="card"><Stat v={rs(Math.round(saved))} l="Saved with Toli (live)" cls="ok" /></div>
            <div className="card"><Stat v={calls} l="Seller calls Toli made" /></div>
            <div className="card"><Stat v="0" l="Bad deliveries paid for" /></div>
          </div>
        </div>
        <div className="card">
          <Chip><Ic n="spark" s={12} /> Toli suggests</Chip>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 14 }}>
            {tips.map(([k, t, d, to]) => (
              <div key={t} className="row" style={{ gap: 12, alignItems: "flex-start", padding: 12, borderRadius: 22, background: "var(--in)" }}>
                <img src={ph(k)} alt="" style={{ width: 58, height: 58, borderRadius: 16, objectFit: "cover" }} />
                <span style={{ flex: 1 }}><b style={{ fontSize: 14 }}>{t}</b><br /><span className="mt" style={{ fontSize: 12 }}>{d}</span><br /><Link className="ac" to={to} style={{ fontSize: 13, fontWeight: 700 }}>Start a pool →</Link></span>
              </div>
            ))}
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

// ================================================================ B13 Call history
export function Calls() {
  const [ofilter, setOfilter] = useState("All"), [callQ, setCallQ] = useState("");
  const { state } = useFg();
  const outcome = (q: Quote): [string, string] => q.terms !== "upi_reserve" ? ["No deal", "bdb"] : q.outcome === "accepted" ? ["Deal", "okb"] : ["Offer", "wnb"];
  const all = useMemo(() => (state?.pools ?? []).flatMap((p) => latestQuotes(p).map((q) => ({ p, q })))
    .filter(({ p, q }) => (ofilter === "All" || outcome(q)[0] === ofilter) && (!callQ || `${q.sellerName} ${p.goodName}`.toLowerCase().includes(callQ.toLowerCase()))), [state, ofilter, callQ]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState(0);
  const cur = all[sel] ?? all[0];
  return (
    <Screen ghost="Every Call, Kept" photo="mkt6" active="phone" tab={<><Field icon="search" label="Search" value="" input={{ placeholder: "Seller or item", onSubmit: setCallQ }} /><Field icon="filter" label="Outcome" value={ofilter} options={["All", "Deal", "Offer", "No deal"]} onPick={(v) => { setOfilter(v); setSel(0); }} /></>}>
      <Grid cols="1fr 1fr">
        <div className="card">
          <Head t="Calls Toli made" right={<span className="mt" style={{ fontSize: 13 }}>{all.length} calls</span>} />
          {!all.length && <p className="mt">No calls yet. <Link className="ac" to="/app/call">Start bargaining</Link></p>}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {all.map(({ p, q }, i) => {
              const [s, c] = outcome(q);
              return (
                <button key={p.id + q.seller} onClick={() => setSel(i)} className="row" aria-pressed={i === sel} style={{ gap: 14, padding: "12px 14px", borderRadius: 22, border: 0, color: "inherit", textAlign: "left", background: i === sel ? "var(--acs)" : "transparent" }}>
                  <img src={ph(SELLER_PHOTO(q.seller))} alt="" style={{ width: 48, height: 48, borderRadius: "50%", objectFit: "cover" }} />
                  <span style={{ flex: 1 }}><b style={{ fontSize: 14 }}>{q.sellerName}</b><br /><span className="mt" style={{ fontSize: 12 }}>{p.goodName.split(" (")[0]} · {q.outcome === "accepted" ? "agreed" : "offered"} {unitRs(q.price)}</span></span>
                  <span className="mono mt" style={{ fontSize: 13 }}>{when(q.at)}</span><Chip cls={c}>{s}</Chip>
                </button>
              );
            })}
          </div>
        </div>
        {cur && (
          <div className="card">
            <div className="row sb"><b>{cur.q.person} · {new Date(cur.q.at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</b><Chip cls={outcome(cur.q)[1]}>{outcome(cur.q)[0]}</Chip></div>
            <div className="row" style={{ gap: 12, margin: "16px 0" }}>
              <button className="cb" aria-label="Play" onClick={() => speak(cur.q.transcript.map((l) => l.text).join(" "), "ta-IN")}><Ic n="play" s={16} w={1.5} fill="currentColor" /></button>
              <span style={{ flex: 1, height: 44, borderRadius: 14, background: "var(--in)", display: "flex", alignItems: "center", padding: "0 12px" }}><Wave n={26} /></span>
            </div>
            <div className="fgScroll" style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320 }}>
              {cur.q.transcript.map((l, i) => <Bubble key={i} who={l.who.toLowerCase() === "toli" ? "Toli" : cur.q.person} text={l.text} sub={l.en !== l.text ? l.en : undefined} me={l.who.toLowerCase() !== "toli"} />)}
            </div>
            <p className="lbl" style={{ margin: "18px 0 8px" }}>SUMMARY</p>
            <p className="mt" style={{ fontSize: 14, lineHeight: 1.55, margin: 0 }}>
              Opened at {unitRs(cur.p.quotes.find((x) => x.seller === cur.q.seller)?.price ?? cur.q.price)}. Toli asked for the pool price of {unitRs(cur.p.benchmarkPrice)}. {cur.q.outcome === "accepted" ? `Agreed ${unitRs(cur.q.price)}.` : `Last offer ${unitRs(cur.q.price)}.`} Terms: {(TERMS[cur.q.terms] ?? [cur.q.terms])[0].toLowerCase()}.
            </p>
          </div>
        )}
      </Grid>
    </Screen>
  );
}

// ================================================================ B14 Report a problem
export function Problem() {
  const { say } = useFg();
  const [kind, setKind] = useState("Refund the bad part");
  const [sent, setSent] = useState(false);
  const tl: [any, string, string][] = [["camera", "Your photo is checked", "Gemini compares it with the delivery photo"], ["lock", "Seller’s money paused", "The disputed part of the payout is held"], ["phone", "Toli calls the seller", "With the photos, in Tamil"], ["wallet", "Refund to you", "Usually within a day"]];
  return (
    <Screen ghost="Something Wrong?" photo="tomato6" pos="center 50%" active="camera" tab={<><Field icon="file" label="Case" value="new" caret={false} /><Field icon="clock" label="Opened" value="now" caret={false} /></>}>
      <Grid cols="1fr 1fr">
        <div className="card">
          <div className="row" style={{ gap: 14 }}>
            <img src={ph("tomato6")} alt="" style={{ width: 150, height: 120, borderRadius: 20, objectFit: "cover" }} />
            <span><Chip cls="bdb">Report a problem</Chip><p style={{ fontWeight: 700, fontSize: 18, margin: "10px 0 4px" }}>Tell Toli what went wrong</p><p className="mt" style={{ fontSize: 13, margin: 0 }}>Add a photo if you can.</p></span>
          </div>
          <label style={{ marginTop: 18 }}><span className="lbl">WHAT WENT WRONG</span><textarea rows={3} defaultValue="About a quarter of the crate is soft and split at the bottom." style={{ marginTop: 8 }} /></label>
          <div className="row" style={{ gap: 10, marginTop: 14, flexWrap: "wrap" }} role="radiogroup" aria-label="What you want">
            {["Refund the bad part", "Replace it", "Discount"].map((t) => <button key={t} role="radio" aria-checked={kind === t} className="chip" onClick={() => setKind(t)} style={kind === t ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{t}</button>)}
          </div>
          <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={sent} onClick={() => { setSent(true); say("Sent. Toli will call the seller."); }}>{sent ? "Sent to the seller" : "Send to seller"}</button>
        </div>
        <div>
          <div className="gl" style={{ borderRadius: 30, padding: 24 }}>
            <Chip><Ic n="spark" s={12} /> How Toli handles it</Chip>
            <p style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.35, margin: "14px 0" }}>The seller isn’t paid for anything the photos show was damaged. Toli proposes a fair refund from both photos.</p>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <Head t="What happens next" />
            {tl.map(([n, t, d]) => (
              <div key={t} className="row" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", fontSize: 14, alignItems: "flex-start" }}>
                <span className="rb" style={{ width: 34, height: 34, background: "var(--acs)" }}><Ic n={n} s={15} /></span><span><b>{t}</b><br /><span className="mt" style={{ fontSize: 12 }}>{d}</span></span>
              </div>
            ))}
          </div>
        </div>
      </Grid>
    </Screen>
  );
}

export type { Pool };
