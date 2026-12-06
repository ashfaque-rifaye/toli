// Voice-first buyer onboarding: after the code, Toli chats with the buyer and fills their profile as they talk.
// Then a review screen shows everything it heard, editable, plus the paperwork Toli never asks by voice (GSTIN).
import { useEffect, useRef, useState } from "react";
import { placeLabel, usePlace } from "../locate";
import { ai, type OnboardHeard } from "../../desk/api";
import { listen, speak, stopSpeaking, sttSupported, setVoiceContext } from "../../voice";
import { useFlowNav } from "../flow";
import { Ic } from "../ui";
import { AiTag, EMPTY, Orb, photoFor, ROLE_ITEMS, ROLE_PHOTO, Sparkle, useProfile, type Profile } from "../kit";
import { Auth, H2, QUOTES, ROLES } from "./Site";

const STEPS = ["Phone", "Code", "Talk", "Check"];
type Line = { role: "toli" | "user"; text: string };

const ROLE_WORDS: [string, string[]][] = [
  ["Restaurant or mess", ["mess", "restaurant", "hotel", "canteen", "kitchen", "tiffin", "eatery"]],
  ["Kirana shop", ["kirana", "shop", "store", "provision"]],
  ["Housing society", ["society", "flats", "apartment", "association", "residents"]],
  ["Wholesaler", ["wholesale", "mandi", "trader"]],
];
/** Snap what was said ("a small mess") to one of the app's roles, or keep the buyer's own words. */
const normRole = (t: string) => ROLE_WORDS.find(([, ws]) => ws.some((w) => t.toLowerCase().includes(w)))?.[0] ?? t.trim();

/** Merge what Toli heard this turn into the profile (never wipes what is already there). */
function merge(p: Profile, h: OnboardHeard): Partial<Profile> {
  const out: Partial<Profile> = {};
  if (h.name) out.name = h.name;
  if (h.role) out.role = normRole(h.role);
  if (h.business) out.business = h.business;
  if (h.area) out.area = h.area;
  const looking = h.looking || h.volume;
  if (looking) out.looking = looking; // one item: what they want now replaces, never piles up
  // One item per buyer for now: Toli only sends a new item after the buyer confirms the switch, and it replaces the old one.
  const item = h.buys?.map((b) => b.trim()).find(Boolean);
  if (item) out.buys = [item[0].toUpperCase() + item.slice(1)];
  if (h.langs?.length) out.langs = [...new Set([...p.langs, ...h.langs])];
  if (h.caps?.length) out.caps = { ...p.caps, ...Object.fromEntries(h.caps.map((c) => [c.item.toLowerCase(), { price: c.price, unit: c.unit || "kg" }])) };
  if (h.approve_above > 0) out.approveAbove = h.approve_above;
  if (h.deliver_to?.trim()) out.deliverTo = h.deliver_to.trim();
  if (h.deliver_when?.trim()) out.deliverWhen = h.deliver_when.trim();
  if (h.priorities?.length) out.priorities = h.priorities;
  return out;
}
const PRIORITIES = ["Lowest price", "Quality and grade", "On-time delivery", "Trusted seller", "Pay after delivery"];
const voiceLang = (t: string) => (/[஀-௿]/.test(t) ? "ta-IN" : /[ऀ-ॿ]/.test(t) ? "hi-IN" : "en-IN");

/** The need Toli starts with, in the buyer's own terms from onboarding. */
function firstNeed(p: Profile): string {
  const item = p.buys[0] || p.looking;
  if (!item) return "";
  const cap = Object.entries(p.caps)[0]?.[1];
  return [`I need ${item}`, p.looking && p.looking !== item && `(${p.looking})`, p.deliverWhen && `by ${p.deliverWhen}`,
    cap && `up to Rs ${cap.price} per ${cap.unit}`, p.deliverTo && `delivered to ${p.deliverTo}`].filter(Boolean).join(", ") + ".";
}

export function TalkOnboard() {
  const nav = useFlowNav();
  const [prof, save] = useProfile();
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [rec, setRec] = useState(false);
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [fresh, setFresh] = useState<string[]>([]);
  const stop = useRef<(() => void) | null>(null);
  const profRef = useRef(prof);
  profRef.current = prof;
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const thread = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const canListen = sttSupported();

  useEffect(() => { thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: "smooth" }); }, [lines, busy, heard]);
  // Location is detected from the phone (nearest market area, kept on the device), so nobody has to say it.
  const [place] = usePlace();
  useEffect(() => { if (place && !profRef.current.area) { save({ area: placeLabel(place) }); setFresh(["area"]); window.setTimeout(() => setFresh([]), 1600); } }, [place]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { alive.current = true; ask([]); return () => { alive.current = false; stop.current?.(); stopSpeaking(); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function ask(history: Line[]) {
    setBusy(true);
    try {
      const r = await ai.onboard(history, profRef.current);
      if (!alive.current) return;
      const patch = merge(profRef.current, r.heard);
      if (Object.keys(patch).length) { save(patch); setFresh(Object.keys(patch)); window.setTimeout(() => setFresh([]), 1600); }
      const next = [...history, { role: "toli" as const, text: r.reply }];
      setLines(next);
      setDone(r.done);
      setBusy(false);
      setVoiceContext(r.reply);
      await speak(r.reply, voiceLang(r.reply));
      // a short gap after Toli stops talking, so the mic never records the tail of Toli's own voice as the buyer's words
      if (alive.current && !r.done && handsFreeRef.current && canListen) window.setTimeout(() => { if (alive.current) mic(); }, 450);
    } catch {
      if (!alive.current) return;
      setBusy(false);
      setLines([...history, { role: "toli", text: "Sorry, I lost the line for a moment. Say that again, or type it below." }]);
    }
  }
  const handsFreeRef = useRef(handsFree);
  handsFreeRef.current = handsFree;

  function send(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    stop.current?.(); stop.current = null; setRec(false); setHeard(""); setTyped("");
    ask([...linesRef.current, { role: "user", text: t }]);
  }
  function mic() {
    if (rec) { stop.current?.(); stop.current = null; setRec(false); return; }
    stopSpeaking();
    setRec(true); setHeard("");
    const langs = profRef.current.langs;
    const lang = langs.includes("Tamil") || langs.includes("Tanglish") ? "ta-IN" : langs.includes("Hindi") ? "hi-IN" : "en-IN";
    stop.current = listen(lang, (t, final) => { setHeard(t || "…"); if (final) send(t); }, () => { setRec(false); stop.current = null; });
  }

  const roleKey = ROLES.find(([, t]) => t === prof.role)?.[1] ?? "";
  // The picture follows the conversation: the latest thing the buyer mentioned that we have a real photo of.
  const photo = [...lines].reverse().filter((l) => l.role === "user").map((l) => photoFor(l.text)).find(Boolean)
    ?? photoFor([prof.buys.join(" "), prof.business, prof.role].join(" ")) ?? ROLE_PHOTO[roleKey] ?? "apartment";
  const caps = Object.entries(prof.caps);
  const F = ({ k, label, v }: { k: keyof Profile; label: string; v: React.ReactNode }) => (
    <div className={`fgKnow${v ? " on" : ""}${fresh.includes(k) ? " fresh" : ""}`}><span className="lbl">{label}</span><b>{v || <span className="mt">listening for it…</span>}</b></div>
  );
  return (
    <Auth photo={photo} ghost={<>Let’s Get<br />To Know You</>} sub="No forms. Just talk to Toli like you would to a supplier. It fills your details as you speak." step={2} steps={STEPS} back="/start/code" quote={QUOTES[roleKey]}>
      <div className="row sb" style={{ alignItems: "flex-end", marginBottom: 14 }}>
        <h2 className="h" style={{ fontSize: 30, lineHeight: 1.05, letterSpacing: "-.03em", margin: 0 }}>Talk to Toli</h2>
        <span className="row" style={{ gap: 10 }}>
          <button type="button" className="fgGuideGhost" style={{ fontSize: 13, fontWeight: 700, background: "none", border: 0, cursor: "pointer", color: "var(--ac)", textDecoration: "underline" }}
            onClick={() => { stop.current?.(); stopSpeaking(); nav("/app"); }}>Skip, show me pools</button>
          <AiTag>Gemini listens</AiTag>
        </span>
      </div>
      <div className="fgThread fgTalkThread" ref={thread} aria-live="polite">
        {lines.map((l, i) => <div key={i} className={`fgMsg${l.role === "user" ? " me" : ""}`}><p>{l.text}</p></div>)}
        {rec && heard && <div className="fgMsg me fgInterim"><p>{heard}</p></div>}
        {busy && <div className="fgMsg typing" aria-label="Toli is thinking"><p><i /><i /><i /></p></div>}
      </div>
      <div className="fgTalkCtl">
        <button type="button" className="fgOrbBtn" onClick={mic} disabled={!canListen || busy || done} aria-pressed={rec} aria-label={rec ? "Stop listening" : "Talk"}><Orb size={78} live={rec} /></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b style={{ fontSize: 15 }}>{done ? "All set. Check your details." : rec ? "Listening… pause when you’re done" : busy ? "Toli is thinking…" : canListen ? "Tap the lens and answer" : "Type your answer below"}</b>
          {done && <button type="button" className="btn" style={{ marginTop: 10, width: "100%" }} onClick={() => { stop.current?.(); stopSpeaking(); nav("/start/review"); }}>Check my details <Ic n="arrow" s={17} /></button>}
          {!done && <label className="row mt" style={{ gap: 8, fontSize: 12.5, marginTop: 6, cursor: "pointer" }}>
            <input type="checkbox" checked={handsFree} onChange={(e) => setHandsFree(e.target.checked)} style={{ width: 16, height: 16 }} /> Hands-free: listen after Toli speaks
          </label>}
        </div>
      </div>
      <form className="row" style={{ gap: 8, marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); send(typed); }}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type your answer…" aria-label="Type your answer" disabled={busy || done} />
        <button className="btn2" style={{ flex: "none", minHeight: 50, padding: "0 18px" }} disabled={!typed.trim() || busy}><Ic n="arrow" s={16} /></button>
      </form>

      <div className="fgKnowCard">
        <p className="lbl row" style={{ gap: 6, margin: "0 0 10px" }}><Sparkle s={12} />WHAT TOLI HAS SO FAR</p>
        <div className="fgKnowGrid">
          <F k="name" label="Name" v={prof.name} />
          <F k="business" label="Place" v={prof.business} />
          <F k="area" label={place && prof.area === placeLabel(place) ? "Area · detected" : "Area"} v={prof.area} />
          <F k="buys" label="Item (one for now)" v={prof.buys[0] ?? ""} />
          <F k="deliverTo" label="Deliver to" v={prof.deliverTo} />
          <F k="deliverWhen" label="Deliver when" v={prof.deliverWhen} />
          <F k="caps" label="Price limits" v={caps.length ? caps.map(([i, c]) => `${i} ≤ ₹${c.price}/${c.unit}`).join(", ") : ""} />
          <F k="priorities" label="Matters most" v={prof.priorities.join(" › ")} />
          <F k="approveAbove" label="Ask me above" v={prof.approveAbove && prof.approveAbove !== EMPTY.approveAbove ? `₹${prof.approveAbove.toLocaleString("en-IN")}` : ""} />
          <F k="langs" label="Speaks" v={prof.langs.join(", ")} />
        </div>
      </div>
      <button className="btn" style={{ width: "100%", marginTop: 16 }} disabled={!prof.name && !done} onClick={() => { stop.current?.(); stopSpeaking(); nav("/start/review"); }}>
        {done ? "Check my details" : "Review what Toli heard"} <Ic n="arrow" s={17} />
      </button>
      <button type="button" className="ac" onClick={() => nav("/start/you")} style={{ display: "block", margin: "14px auto 0", background: "none", border: 0, font: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Prefer tapping? Use the step-by-step form</button>
    </Auth>
  );
}

export function ReviewOnboard() {
  const nav = useFlowNav();
  const [prof, save] = useProfile();
  const [p, setP] = useState<Profile>({ ...prof, role: normRole(prof.role) });
  const [extra, setExtra] = useState("");
  const set = (patch: Partial<Profile>) => setP({ ...p, ...patch });
  const roleKey = ROLES.find(([, t]) => t === p.role)?.[1] ?? "";
  const caps = Object.entries(p.caps);
  const suggestions = (ROLE_ITEMS[roleKey] ?? ROLE_ITEMS.other).filter((x) => !p.buys.some((b) => b.toLowerCase() === x.toLowerCase())).slice(0, 6);
  // a business name is needed only for a business; a family buying a car can go ahead without one
  const needsBiz = /restaurant|mess|kirana|shop|society|office|hotel|caterer|school|hospital|bakery/i.test(p.role);
  const missing = [!p.name.trim() && "your name", needsBiz && !p.business.trim() && "the business name",
    !p.deliverTo.trim() && "where to deliver", !p.deliverWhen.trim() && "when to deliver"].filter(Boolean) as string[];
  const ok = missing.length === 0;
  return (
    <Auth photo={photoFor([p.buys.join(" "), p.business, p.role].join(" ")) ?? ROLE_PHOTO[roleKey] ?? "apartment"} ghost={<>Check What<br />Toli Heard</>} sub="Fix anything it got wrong. Add your GSTIN if you want it on bills. Change any of this later." step={3} steps={STEPS} back="/start/talk" quote={QUOTES[roleKey]}>
      <H2 t={`${p.name ? p.name.split(" ")[0] + ", is" : "Is"} this right?`} s={<>Everything below came from your chat with Toli <Sparkle s={13} />. Tap any field to change it.</>} />
      <div className="fgReview">
        <label><span className="lbl">Your name</span><input value={p.name} onChange={(e) => set({ name: e.target.value })} /></label>
        {needsBiz && <label><span className="lbl">{p.role === "Housing society" ? "Society name" : "Business name"}</span><input value={p.business} onChange={(e) => set({ business: e.target.value })} /></label>}
        <label><span className="lbl">Area</span><input value={p.area} onChange={(e) => set({ area: e.target.value })} /></label>
        <label style={{ gridColumn: "1 / -1" }}><span className="lbl">What you’re looking for</span><textarea rows={2} value={p.looking} onChange={(e) => set({ looking: e.target.value })} /></label>
        <label style={{ gridColumn: "1 / -1" }}><span className="lbl">Deliver to (address or landmark, which gate)</span><input value={p.deliverTo} onChange={(e) => set({ deliverTo: e.target.value })} placeholder="e.g. Back gate, 12 2nd Avenue, Anna Nagar" /></label>
        <label style={{ gridColumn: "1 / -1" }}><span className="lbl">Deliver when (days and time)</span><input value={p.deliverWhen} onChange={(e) => set({ deliverWhen: e.target.value })} placeholder="e.g. Every day before 6 am" /></label>
        <label style={{ gridColumn: "1 / -1" }}><span className="lbl">GSTIN (optional, typed only)</span><input value={p.gstin} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} placeholder="33ABCDE1234F1Z5" maxLength={15} /></label>
      </div>
      <p className="lbl" style={{ margin: "20px 0 8px" }}>WHAT YOU WANT TO BUY (ONE ITEM; PICK ANOTHER TO SWITCH)</p>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        {p.buys.map((b) => <button key={b} type="button" className="chip" aria-pressed="true" style={{ background: "var(--ac)", color: "var(--aci)" }} onClick={() => set({ buys: p.buys.filter((x) => x !== b) })}>{b} <Ic n="x" s={11} w={3} /></button>)}
        {suggestions.map((b) => <button key={b} type="button" className="chip" onClick={() => set({ buys: [b] })}><Ic n="plus" s={11} w={3} />{b}</button>)}
      </div>
      <form className="row" style={{ gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); const t = extra.trim(); if (t) set({ buys: [t] }); setExtra(""); }}>
        <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add another item" aria-label="Add another item" />
        <button className="btn2" style={{ flex: "none", minHeight: 50 }} disabled={!extra.trim()}><Ic n="plus" s={16} />Add</button>
      </form>
      <p className="lbl" style={{ margin: "20px 0 8px" }}>WHEN TOLI PICKS A SELLER, WHAT MATTERS MOST (TAP IN ORDER)</p>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        {PRIORITIES.map((x) => { const i = p.priorities.indexOf(x); return (
          <button key={x} type="button" className="chip" aria-pressed={i >= 0} style={i >= 0 ? { background: "var(--ac)", color: "var(--aci)" } : undefined}
            onClick={() => set({ priorities: i >= 0 ? p.priorities.filter((y) => y !== x) : [...p.priorities, x] })}>{i >= 0 ? `${i + 1}. ` : ""}{x}</button>); })}
      </div>
      <p className="mt" style={{ fontSize: 12.5, margin: "8px 0 0" }}>Toli also always checks: your price limit, the grade you asked for, that the seller can reach your drop point in your time window, their verified deliveries, and no advance.</p>
      <p className="lbl" style={{ margin: "20px 0 8px" }}>YOUR RULES FOR TOLI</p>
      {caps.length === 0 && <p className="mt" style={{ fontSize: 13, margin: "0 0 8px" }}>No price limits yet. Toli will ask before any deal until you set one.</p>}
      {caps.map(([item, c]) => (
        <div key={item} className="fgCapRow">
          <span style={{ flex: 1, fontWeight: 700, textTransform: "capitalize" }}>{item}</span>
          <span className="fgMoney">₹<input type="number" min={0} value={c.price} onChange={(e) => set({ caps: { ...p.caps, [item]: { ...c, price: Math.max(0, +e.target.value) } } })} aria-label={`Highest price for ${item}`} /></span>
          <span className="mt" style={{ fontSize: 13 }}>/ {c.unit}</span>
        </div>
      ))}
      <div className="fgCapRow" style={{ marginTop: 8 }}>
        <span style={{ flex: 1, fontWeight: 700 }}>Ask me before orders above</span>
        <span className="fgMoney">₹<input type="number" min={0} step={500} value={p.approveAbove} onChange={(e) => set({ approveAbove: Math.max(0, +e.target.value) })} aria-label="Ask me before orders above, in rupees" /></span>
      </div>
      <div className="fgCapRow" style={{ marginTop: 8 }}><span style={{ flex: 1, fontWeight: 700 }}>Advance to a seller</span><b className="ac mono">₹0, always</b></div>
      {!ok && <p className="mt" role="status" style={{ fontSize: 14, margin: "18px 0 0" }}>Still needed: {missing.join(", ")}.</p>}
      <button className="btn" style={{ width: "100%", marginTop: 22 }} disabled={!ok} onClick={() => { save(p); nav(firstNeed(p) ? "/app/need" : "/app", { state: { say: firstNeed(p) } }); }}>Looks right, find my pool <Ic n="arrow" s={17} /></button>
      <button type="button" className="btn2" style={{ width: "100%", marginTop: 10 }} onClick={() => { save(p); nav("/start/talk"); }}>Talk to Toli again</button>
    </Auth>
  );
}
