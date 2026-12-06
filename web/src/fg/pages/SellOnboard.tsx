// Voice-first seller onboarding: /sell → code → Toli chats with the seller → they check what it heard → seller app.
// Sellers are not only wholesalers: farmers, brands, distributors, dealers, and people who sell for someone else
// (brokers, commission agents, sales executives). Toli learns which, whom they represent, what and how much they
// supply, and where. GSTIN, FSSAI and the payout UPI ID are typed on the review screen, never asked by voice.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { placeLabel, usePlace } from "../locate";
import { Navigate } from "react-router-dom";
import { ai, type SellerHeard } from "../../desk/api";
import { listen, speak, stopSpeaking, sttSupported, setVoiceContext } from "../../voice";
import { useFlowNav } from "../flow";
import { Ic } from "../ui";
import { AiTag, Orb, photoFor, Sparkle } from "../kit";
import { Auth, H2, SELL_QUOTE } from "./Site";

const STEPS = ["Phone", "Code", "Talk", "Check"];
export const SELLER_KINDS: [string, string][] = [
  ["Farmer or grower", "farmer"], ["Wholesaler or trader", "trader"], ["Manufacturer or brand", "market"], ["Distributor or stockist", "ftruck"],
  ["Dealer or retailer", "dealer"], ["Broker", "agent"], ["Commission agent", "agent"], ["Sales executive", "agent"],
];
const INTERMEDIARY = new Set(["Broker", "Commission agent", "Sales executive"]);
const KIND_WORDS: [string, string[]][] = [
  ["Commission agent", ["commission"]], ["Sales executive", ["sales exec", "executive", "sales rep", "representative", "salesman"]],
  ["Broker", ["broker", "dalal", "middleman"]], ["Farmer or grower", ["farm", "grow", "vivasayi", "kisan"]],
  ["Manufacturer or brand", ["manufactur", "factory", "brand", "mill"]], ["Distributor or stockist", ["distribut", "stockist"]],
  ["Dealer or retailer", ["dealer", "showroom", "retail"]], ["Wholesaler or trader", ["wholesale", "trader", "mandi", "godown", "trade"]],
];
const normKind = (t: string) => KIND_WORDS.find(([, ws]) => ws.some((w) => t.toLowerCase().includes(w)))?.[0] ?? t.trim();
const photoOf = (kind: string) => SELLER_KINDS.find(([k]) => k === kind)?.[1] ?? "trader";

// ---------------------------------------------------------------- the seller's own profile (kept apart from the buyer's)
export type SellerProfile = {
  name: string; kind: string; business: string; represents: string; commission: string; area: string; reach: string;
  sells: string[]; capacity: string; minOrder: string; prices: Record<string, { price: number; unit: string }>; delivery: string; leadTime: string;
  langs: string[]; gstin: string; fssai: string; upi: string; done: boolean;
};
const KEY = "toli-seller";
export const EMPTY_SELLER: SellerProfile = { name: "", kind: "", business: "", represents: "", commission: "", area: "", reach: "", sells: [], capacity: "",
  minOrder: "", prices: {}, delivery: "", leadTime: "", langs: ["Tamil", "English"], gstin: "", fssai: "", upi: "", done: false };
export function readSeller(): SellerProfile {
  try { return { ...EMPTY_SELLER, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...EMPTY_SELLER }; }
}
export function useSellerProfile(): [SellerProfile, (p: Partial<SellerProfile>) => void] {
  const [p, setP] = useState(readSeller);
  useEffect(() => { const on = () => setP(readSeller()); window.addEventListener(KEY, on); return () => window.removeEventListener(KEY, on); }, []);
  return [p, (u) => { const n = { ...readSeller(), ...u }; localStorage.setItem(KEY, JSON.stringify(n)); setP(n); window.dispatchEvent(new Event(KEY)); }];
}
/** The seller app opens only for a seller who has finished registering. */
export function SellerGate({ children }: { children: ReactNode }) {
  const [s] = useSellerProfile();
  return s.done ? <>{children}</> : <Navigate to="/sell/talk" replace />; // signed in but not finished registering: finish it
}
/** A returning demo seller (recognised by number) opens straight into the seller app. */
export function seedDemoSeller(name: string) {
  if (readSeller().done) return;
  localStorage.setItem(KEY, JSON.stringify({ ...EMPTY_SELLER, name, kind: "Wholesaler or trader", business: `${name} Onion Traders`, area: "Koyambedu, Chennai", reach: "Chennai and nearby",
    sells: ["Onion", "Potato", "Tomato"], capacity: "5 tonnes a day", minOrder: "100 kg", delivery: "Own truck", leadTime: "Next day", done: true }));
  window.dispatchEvent(new Event(KEY));
}

function merge(p: SellerProfile, h: SellerHeard): Partial<SellerProfile> {
  const out: Partial<SellerProfile> = {};
  const str = (k: keyof SellerHeard & keyof SellerProfile) => { const v = (h[k] as string)?.trim(); if (v) (out as Record<string, unknown>)[k] = v; };
  (["name", "business", "represents", "commission", "area", "reach", "capacity", "delivery"] as const).forEach(str);
  if (h.kind) out.kind = normKind(h.kind);
  if (h.min_order) out.minOrder = h.min_order;
  if (h.lead_time?.trim()) out.leadTime = h.lead_time.trim();
  if (h.sells?.length) {
    const seen = new Set(p.sells.map((b) => b.toLowerCase()));
    const add = h.sells.map((b) => b.trim()).filter((b) => b && !seen.has(b.toLowerCase()) && seen.add(b.toLowerCase()));
    out.sells = [...p.sells, ...add.map((b) => b[0].toUpperCase() + b.slice(1))];
  }
  if (h.prices?.length) out.prices = { ...p.prices, ...Object.fromEntries(h.prices.map((c) => [c.item.toLowerCase(), { price: c.price, unit: c.unit || "kg" }])) };
  if (h.langs?.length) out.langs = [...new Set([...p.langs, ...h.langs])];
  return out;
}
const voiceLang = (t: string) => (/[஀-௿]/.test(t) ? "ta-IN" : /[ऀ-ॿ]/.test(t) ? "hi-IN" : "en-IN");
type Line = { role: "toli" | "user"; text: string };

export function SellTalk() {
  const nav = useFlowNav();
  const [prof, save] = useSellerProfile();
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [rec, setRec] = useState(false);
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [fresh, setFresh] = useState<string[]>([]);
  const stop = useRef<(() => void) | null>(null);
  const profRef = useRef(prof); profRef.current = prof;
  const linesRef = useRef(lines); linesRef.current = lines;
  const handsFreeRef = useRef(handsFree); handsFreeRef.current = handsFree;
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
      const { done: _d, gstin: _g, fssai: _f, upi: _u, ...known } = profRef.current;
      const r = await ai.sellerOnboard(history, known);
      if (!alive.current) return;
      const patch = merge(profRef.current, r.heard);
      if (Object.keys(patch).length) { save(patch); setFresh(Object.keys(patch)); window.setTimeout(() => setFresh([]), 1600); }
      setLines([...history, { role: "toli", text: r.reply }]);
      setDone(r.done);
      setBusy(false);
      setVoiceContext(r.reply);
      await speak(r.reply, voiceLang(r.reply));
      if (alive.current && !r.done && handsFreeRef.current && canListen) mic();
    } catch {
      if (!alive.current) return;
      setBusy(false);
      setLines([...history, { role: "toli", text: "Sorry, I lost the line for a moment. Say that again, or type it below." }]);
    }
  }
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
    const lang = langs.includes("Tamil") ? "ta-IN" : langs.includes("Hindi") ? "hi-IN" : "en-IN";
    stop.current = listen(lang, (t, final) => { setHeard(t || "…"); if (final) send(t); }, () => { setRec(false); stop.current = null; });
  }

  const agent = INTERMEDIARY.has(prof.kind);
  const prices = Object.entries(prof.prices);
  const F = ({ k, label, v }: { k: keyof SellerProfile; label: string; v: ReactNode }) => (
    <div className={`fgKnow${v ? " on" : ""}${fresh.includes(k) ? " fresh" : ""}`}><span className="lbl">{label}</span><b>{v || <span className="mt">listening for it…</span>}</b></div>
  );
  return (
    <Auth photo={[...lines].reverse().filter((l) => l.role === "user").map((l) => photoFor(l.text)).find(Boolean)
      ?? photoFor([prof.sells.join(" "), prof.kind].join(" ")) ?? photoOf(prof.kind)} ghost={<>Tell Toli<br />What You Sell</>} sub="No forms. Talk to Toli like you would to a buyer on the phone. It fills your seller profile as you speak." step={2} steps={STEPS} back="/sell/code" quote={SELL_QUOTE}>
      <div className="row sb" style={{ alignItems: "flex-end", marginBottom: 14 }}>
        <h2 className="h" style={{ fontSize: 30, lineHeight: 1.05, letterSpacing: "-.03em", margin: 0 }}>Talk to Toli</h2>
        <AiTag>Gemini listens</AiTag>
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
          {done && <button type="button" className="btn" style={{ marginTop: 10, width: "100%" }} onClick={() => { stop.current?.(); stopSpeaking(); nav("/sell/review"); }}>Check my details <Ic n="arrow" s={17} /></button>}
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
          <F k="kind" label="Sells as" v={prof.kind} />
          {agent ? <F k="represents" label="Sells for" v={prof.represents} /> : <F k="business" label="Firm" v={prof.business} />}
          {agent ? <F k="commission" label="Commission" v={prof.commission} /> : <F k="delivery" label="Delivery" v={prof.delivery} />}
          <F k="area" label={place && prof.area === placeLabel(place) ? "Based in · detected" : "Based in"} v={prof.area} />
          <F k="reach" label="Delivers to" v={prof.reach} />
          <F k="sells" label="Sells" v={prof.sells.join(", ")} />
          <F k="capacity" label="Can supply" v={[prof.capacity, prof.minOrder && `min ${prof.minOrder}`].filter(Boolean).join(" · ")} />
          <F k="leadTime" label="Delivers within" v={prof.leadTime} />
          <F k="prices" label="Usual price" v={prices.map(([i, c]) => `${i} ₹${c.price}/${c.unit}`).join(", ")} />
          <F k="langs" label="Speaks" v={prof.langs.join(", ")} />
        </div>
      </div>
      <button className="btn" style={{ width: "100%", marginTop: 16 }} disabled={!prof.name && !done} onClick={() => { stop.current?.(); stopSpeaking(); nav("/sell/review"); }}>
        {done ? "Check my details" : "Review what Toli heard"} <Ic n="arrow" s={17} />
      </button>
    </Auth>
  );
}

export function SellReview() {
  const nav = useFlowNav();
  const [prof, save] = useSellerProfile();
  const [p, setP] = useState<SellerProfile>({ ...prof, kind: prof.kind ? normKind(prof.kind) : "" });
  const [extra, setExtra] = useState("");
  const set = (patch: Partial<SellerProfile>) => setP({ ...p, ...patch });
  const agent = INTERMEDIARY.has(p.kind);
  const ok = p.name.trim() && p.kind.trim() && p.area.trim() && p.sells.length > 0 && (agent ? p.represents.trim() : p.business.trim());
  const upiOk = !p.upi || /^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(p.upi);
  const missingS = [!p.name.trim() && "your name", !p.kind.trim() && "how you sell", !p.area.trim() && "your area", !p.sells.length && "what you sell",
    !(agent ? p.represents.trim() : p.business.trim()) && (agent ? "who you sell for" : "the business name"), !upiOk && "a valid UPI ID"].filter(Boolean) as string[];
  return (
    <Auth photo={photoFor([p.sells.join(" "), p.kind].join(" ")) ?? photoOf(p.kind)} ghost={<>Check What<br />Toli Heard</>} sub="Fix anything it got wrong. Add your GSTIN, FSSAI and payout UPI here: Toli never asks for these by voice." step={3} steps={STEPS} back="/sell/talk" quote={SELL_QUOTE}>
      <H2 t={`${p.name ? p.name.split(" ")[0] + ", is" : "Is"} this right?`} s={<>Everything below came from your chat with Toli <Sparkle s={13} />. Tap any field to change it.</>} />
      <div className="fgReview">
        <label><span className="lbl">Your name</span><input value={p.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label><span className="lbl">You sell as</span>
          <input list="fgSellKinds" value={p.kind} onChange={(e) => set({ kind: e.target.value })} />
          <datalist id="fgSellKinds">{SELLER_KINDS.map(([k]) => <option key={k} value={k} />)}</datalist></label>
        {agent && <label style={{ gridColumn: "1 / -1" }}><span className="lbl">Whose goods you sell</span><input value={p.represents} onChange={(e) => set({ represents: e.target.value })} placeholder="e.g. 3 onion farmers in Krishnagiri, or Aachi Masala" /></label>}
        {agent && <label><span className="lbl">How you are paid</span><input value={p.commission} onChange={(e) => set({ commission: e.target.value })} placeholder="e.g. 2% from the seller" /></label>}
        <label><span className="lbl">{agent ? "Your agency (optional)" : "Firm or shop name"}</span><input value={p.business} onChange={(e) => set({ business: e.target.value })} /></label>
        <label><span className="lbl">Based in</span><input value={p.area} onChange={(e) => set({ area: e.target.value })} placeholder="e.g. Koyambedu, Chennai" /></label>
        <label><span className="lbl">Delivers to</span><input value={p.reach} onChange={(e) => set({ reach: e.target.value })} placeholder="e.g. all of Chennai" /></label>
        <label><span className="lbl">Can supply</span><input value={p.capacity} onChange={(e) => set({ capacity: e.target.value })} placeholder="e.g. 2 tonnes a day" /></label>
        <label><span className="lbl">Smallest order</span><input value={p.minOrder} onChange={(e) => set({ minOrder: e.target.value })} placeholder="e.g. 50 kg" /></label>
        <label style={{ gridColumn: "1 / -1" }}><span className="lbl">How soon, and at what hours</span><input value={p.leadTime} onChange={(e) => set({ leadTime: e.target.value })} placeholder="e.g. Next morning, 4 to 7 am" /></label>
        <label style={{ gridColumn: "1 / -1" }}><span className="lbl">Delivery</span><input value={p.delivery} onChange={(e) => set({ delivery: e.target.value })} placeholder="Own vehicle, buyer pickup, or needs transport" /></label>
      </div>
      <p className="lbl" style={{ margin: "20px 0 8px" }}>WHAT YOU SELL</p>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        {p.sells.length === 0 && <span className="mt" style={{ fontSize: 13 }}>Nothing yet. Add at least one item.</span>}
        {p.sells.map((b) => <button key={b} type="button" className="chip" aria-pressed="true" style={{ background: "var(--ac)", color: "var(--aci)" }} onClick={() => set({ sells: p.sells.filter((x) => x !== b) })}>{b} <Ic n="x" s={11} w={3} /></button>)}
      </div>
      <form className="row" style={{ gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); const t = extra.trim(); if (t && !p.sells.some((x) => x.toLowerCase() === t.toLowerCase())) set({ sells: [...p.sells, t] }); setExtra(""); }}>
        <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add another item" aria-label="Add another item" />
        <button className="btn2" style={{ flex: "none", minHeight: 50 }} disabled={!extra.trim()}><Ic n="plus" s={16} />Add</button>
      </form>
      {Object.keys(p.prices).length > 0 && <>
        <p className="lbl" style={{ margin: "20px 0 8px" }}>YOUR USUAL PRICE (TOLI NEVER SHOWS THIS TO BUYERS)</p>
        {Object.entries(p.prices).map(([item, c]) => (
          <div key={item} className="fgCapRow">
            <span style={{ flex: 1, fontWeight: 700, textTransform: "capitalize" }}>{item}</span>
            <span className="fgMoney">₹<input type="number" min={0} value={c.price} onChange={(e) => set({ prices: { ...p.prices, [item]: { ...c, price: Math.max(0, +e.target.value) } } })} aria-label={`${item} price`} /></span>
            <span className="mt" style={{ fontSize: 13 }}>/ {c.unit}</span>
          </div>
        ))}
      </>}
      <p className="lbl" style={{ margin: "22px 0 8px" }}>PAPERWORK (TYPED ONLY, ALL OPTIONAL NOW)</p>
      <div className="fgReview">
        <label><span className="lbl">GSTIN</span><input value={p.gstin} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} placeholder="33ABCDE1234F1Z5" maxLength={15} /></label>
        <label><span className="lbl">FSSAI licence (food sellers)</span><input value={p.fssai} inputMode="numeric" onChange={(e) => set({ fssai: e.target.value.replace(/\D/g, "").slice(0, 14) })} placeholder="14 digits" /></label>
        <label style={{ gridColumn: "1 / -1" }}><span className="lbl">UPI ID for payouts</span><input value={p.upi} onChange={(e) => set({ upi: e.target.value.trim() })} placeholder="name@bank" aria-invalid={!upiOk} />
          {!upiOk && <span className="mt" style={{ fontSize: 12 }}>That doesn’t look like a UPI ID (name@bank).</span>}</label>
      </div>
      <p className="row mt" style={{ gap: 8, fontSize: 12.5, marginTop: 14 }}><Ic n="shield" s={15} />Buyers pay into escrow; you are paid on proof of delivery. Toli never asks for your UPI PIN.</p>
      {!ok && <p className="mt" style={{ fontSize: 13, marginTop: 10 }}>Needed: your name, how you sell, {agent ? "whose goods you sell" : "your firm name"}, where you are based, and at least one item.</p>}
      {missingS.length > 0 && <p className="mt" role="status" style={{ fontSize: 14, margin: "18px 0 0" }}>Still needed: {missingS.join(", ")}.</p>}
      <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={!ok || !upiOk} onClick={() => { save({ ...p, done: true }); nav("/seller"); }}>Looks right, open my seller app <Ic n="arrow" s={17} /></button>
      <button type="button" className="btn2" style={{ width: "100%", marginTop: 10 }} onClick={() => { save(p); nav("/sell/talk"); }}>Talk to Toli again</button>
    </Auth>
  );
}
