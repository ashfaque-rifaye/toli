// Shared pieces for the product feel: the AI sparkle, the voice orb, the buyer's own profile (kept on this device),
// and the inbox (alerts as a chat from Toli, plus a chat with Toli itself).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { desk, unitRs } from "../desk/api";
import { ME, useFg } from "./store";
import { attachSphere, wakeSphere } from "./sphere";

// ---------------------------------------------------------------- AI sparkle: marks every place where AI does the work
const SPARK = "M10 2.5c.5 3.9 3.6 7 7.5 7.5-3.9.5-7 3.6-7.5 7.5-.5-3.9-3.6-7-7.5-7.5 3.9-.5 7-3.6 7.5-7.5zM18.5 1.5c.2 1.6 1.4 2.8 3 3-1.6.2-2.8 1.4-3 3-.2-1.6-1.4-2.8-3-3 1.6-.2 2.8-1.4 3-3zM18.5 14.5c.2 1.6 1.4 2.8 3 3-1.6.2-2.8 1.4-3 3-.2-1.6-1.4-2.8-3-3 1.6-.2 2.8-1.4 3-3z";
export function Sparkle({ s = 16, c = "currentColor", style }: { s?: number; c?: string; style?: CSSProperties }) {
  return <svg aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill={c} style={{ flex: "none", ...style }}><path d={SPARK} /></svg>;
}
/** "AI" label: the sparkle with a word, for headings and chips. */
export const AiTag = ({ children = "AI" }: { children?: ReactNode }) => <span className="fgAi"><Sparkle s={12} />{children}</span>;

// ---------------------------------------------------------------- the voice orb (replaces every microphone)
// The voice sphere: a glass bubble with neon ribbons swirling inside (fg/sphere.ts, one shared WebGL renderer).
// Slow swirl at rest; faster, brighter and rippling while listening. Without WebGL the old glass lens shows instead.
export function Orb({ size = 84, live = false, label }: { size?: number; live?: boolean; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef(live);
  liveRef.current = live;
  const [gl, setGl] = useState(false);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const off = attachSphere(c, () => liveRef.current);
    setGl(!!off);
    return () => off?.();
  }, []);
  useEffect(() => { if (live) wakeSphere(); }, [live]);
  const px = Math.min(320, Math.round(size * 1.3 * (typeof devicePixelRatio === "number" ? Math.min(devicePixelRatio, 2) : 1)));
  return (
    <span className={`fgOrb${gl ? " gl" : ""}${live ? " live" : ""}${size < 50 ? " sm" : ""}`} style={{ fontSize: size }} aria-label={label} role={label ? "img" : undefined}>
      <canvas ref={ref} width={px} height={px} aria-hidden="true" />
      <b className="rim" /><b className="ripple" />
      {!gl && <span className="core"><i /><i /><i /><i /><i /></span>}
    </span>
  );
}

// ---------------------------------------------------------------- profile: the buyer's own answers from onboarding
export type Profile = {
  name: string; role: string; business: string; looking: string; area: string; gstin: string;
  buys: string[]; langs: string[]; caps: Record<string, { price: number; unit: string }>; approveAbove: number;
  deliverTo: string; deliverWhen: string; priorities: string[];
};
const KEY = "toli-profile";
export const EMPTY: Profile = { name: "", role: "", business: "", looking: "", area: "", gstin: "", buys: [], langs: ["Tamil", "English"], caps: {}, approveAbove: 100000, deliverTo: "", deliverWhen: "", priorities: [] };
export function readProfile(): Profile {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...EMPTY }; }
}
export function useProfile(): [Profile, (p: Partial<Profile>) => void] {
  const [p, setP] = useState(readProfile);
  useEffect(() => { const on = () => setP(readProfile()); window.addEventListener("toli-profile", on); return () => window.removeEventListener("toli-profile", on); }, []);
  return [p, (u) => { const n = { ...readProfile(), ...u }; localStorage.setItem(KEY, JSON.stringify(n)); setP(n); window.dispatchEvent(new Event("toli-profile")); }];
}
export const firstName = (p: Profile) => p.name.trim().split(/\s+/)[0] || "";
export function greeting() { const h = new Date().getHours(); return h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : "Good Evening"; }

/** What each kind of buyer usually needs: suggestions only; anyone can add their own. */
export const ROLE_ITEMS: Record<string, string[]> = {
  "Restaurant or mess": ["Onion", "Tomato", "Rice", "Toor dal", "Cooking oil", "Green chilli", "Potato", "Milk", "LPG cylinders", "Banana leaf"],
  "Kirana shop": ["Rice", "Atta", "Sugar", "Toor dal", "Cooking oil", "Salt", "Tea", "Spices", "Biscuits", "Soaps"],
  "Housing society": ["Monthly groceries", "Milk", "Water cans", "LPG cylinders", "Cleaning supplies", "Water purifiers", "Solar panels", "Cars", "Security service", "Gardening"],
  other: ["Groceries", "Office supplies", "Electronics", "Furniture", "Fuel", "Uniforms", "Cleaning supplies", "Packaging"],
};
export const ROLE_LOOKING: Record<string, string> = {
  "Restaurant or mess": "e.g. Daily vegetables for about 600 meals, a cheaper rice supplier",
  "Kirana shop": "e.g. Restock rice and oil every week at the wholesale rate",
  "Housing society": "e.g. Monthly groceries for 400 flats, a better deal on water purifiers",
  other: "e.g. Anything you buy often or in bulk",
};
export const ROLE_PHOTO: Record<string, string> = { "Restaurant or mess": "mess", "Kirana shop": "fkirana", "Housing society": "fsociety", Wholesaler: "trader" };
/** Today's indicative single-buyer price, where Toli knows one. */
export const REF_PRICE: Record<string, [number, string]> = { onion: [34, "kg"], tomato: [30, "kg"], rice: [62, "kg"], "toor dal": [148, "kg"], "cooking oil": [165, "litre"], potato: [32, "kg"], sugar: [44, "kg"], atta: [48, "kg"] };

// ---------------------------------------------------------------- inbox: alerts read like a chat from Toli, plus a chat with Toli
export const openInbox = (tab: "alerts" | "chat" = "alerts") => window.dispatchEvent(new CustomEvent("toli-inbox", { detail: tab }));
const SEEN = "toli-seen-alerts";
type Alert = { id: string; text: ReactNode; to?: string; cta?: string; when?: string };

export function useAlerts(): { alerts: Alert[]; unread: number; markSeen: () => void } {
  const { state } = useFg();
  const [p] = useProfile();
  const [seen, setSeen] = useState<string[]>(() => JSON.parse(localStorage.getItem(SEEN) || "[]"));
  const alerts = useMemo(() => {
    const out: Alert[] = [];
    for (const a of state?.approvals ?? []) if (a.status === "pending")
      out.push({ id: "ap-" + a.id, text: <><b>{a.sellerName}</b> offered {unitRs(a.price)}. That is outside your rules, so I am waiting for your yes.</>, to: "/app/approve", cta: "Review" });
    for (const pool of state?.pools ?? []) {
      const mine = pool.buyers[ME] !== undefined;
      if (!mine && pool.good !== "suv")
        out.push({ id: "pool-" + pool.id, text: <>A new pool opened near you: <b>{pool.goodName}</b> in {pool.area}, {pool.members} buyers so far.</>, to: "/app/pools", cta: "See the pool" });
    }
    for (const o of state?.orders ?? []) if (o.buyers[ME] !== undefined && o.proof?.ok && o.status !== "settled")
      out.push({ id: "proof-" + o.id, text: <>The delivery photo for <b>{o.goodName}</b> passed. Release the payment when you are happy.</>, to: "/app/paid", cta: "Release" });
    if (p.buys.length) out.push({ id: "watch-" + p.buys.join(","), text: <>I am watching prices for {p.buys.slice(0, 3).join(", ")}{p.buys.length > 3 ? " and more" : ""}. I will tell you when a pool opens.</> });
    return out;
  }, [state, p.buys]);
  const unread = alerts.filter((a) => !seen.includes(a.id)).length;
  return { alerts, unread, markSeen: () => { const ids = alerts.map((a) => a.id); localStorage.setItem(SEEN, JSON.stringify(ids)); setSeen(ids); } };
}

/** Just enough markdown for chat: **bold** and line breaks. */
function md(t: string): ReactNode {
  return t.split("\n").map((line, i) => <span key={i}>{i > 0 && <br />}{line.split(/\*\*(.+?)\*\*/g).map((x, j) => (j % 2 ? <b key={j}>{x}</b> : x.replace(/^[*-] /, "• ")))}</span>);
}
type Msg = { role: "user" | "model"; text: string; steps?: string[] };
export function Inbox() {
  const [open, setOpen] = useState<null | "alerts" | "chat">(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const { alerts, markSeen } = useAlerts();
  const { refresh } = useFg();
  const [p] = useProfile();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setHost(document.querySelector<HTMLElement>(".fgPage"));
    const on = (e: Event) => setOpen((e as CustomEvent).detail);
    window.addEventListener("toli-inbox", on);
    return () => window.removeEventListener("toli-inbox", on);
  }, []);
  useEffect(() => { if (open === "alerts") markSeen(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy, open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k);
  }, [open]);
  async function send() {
    const t = text.trim(); if (!t || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text: t }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      const r = await desk.chat(ME, next.map((m) => ({ role: m.role, text: m.text })), readProfile());
      setMsgs([...next, { role: "model", text: r.text, steps: r.steps.filter((s) => s.ok).map((s) => s.summary) }]);
      await refresh();
    } catch { setMsgs([...next, { role: "model", text: "I couldn't reach the desk just now. Try again in a moment." }]); }
    finally { setBusy(false); }
  }
  if (!host) return null;
  const hi = p.name ? `Hi ${p.name.split(/\s+/)[0]}. ` : "";
  return createPortal(
    <>
      <button type="button" className="fgChatFab" aria-label="Chat with Toli" onClick={() => setOpen(open === "chat" ? null : "chat")}><Sparkle s={20} c="#fff" /><span>Chat</span></button>
      <div className={`fgScrim${open ? " on" : ""}`} onClick={() => setOpen(null)} aria-hidden="true" />
      <aside className={`gl fgInbox${open ? " on" : ""}`} aria-label="Toli inbox" aria-hidden={!open} inert={!open || undefined}>
        <header className="row sb">
          <span className="row" style={{ gap: 10 }}><Orb size={38} /><span><b style={{ fontSize: 16 }}>Toli</b><br /><span className="mt" style={{ fontSize: 12 }}><Sparkle s={10} /> Your buying assistant</span></span></span>
          <button type="button" className="rb" aria-label="Close" onClick={() => setOpen(null)}>✕</button>
        </header>
        <div className="fgSeg" role="tablist">
          <button role="tab" aria-selected={open === "alerts"} className={open === "alerts" ? "on" : ""} onClick={() => setOpen("alerts")}>Alerts{alerts.length ? <em>{alerts.length}</em> : null}</button>
          <button role="tab" aria-selected={open === "chat"} className={open === "chat" ? "on" : ""} onClick={() => setOpen("chat")}>Chat</button>
        </div>
        <div className="fgThread">
          {open === "alerts" && (alerts.length ? alerts.map((a) => (
            <div key={a.id} className="fgMsg"><p>{a.text}</p>{a.to && <Link className="chip" to={a.to} onClick={() => setOpen(null)}>{a.cta ?? "Open"} →</Link>}</div>
          )) : <div className="fgMsg"><p>{hi}Nothing new right now. I will message you here when a pool opens near you or a deal needs your yes.</p></div>)}
          {open === "chat" && <>
            <div className="fgMsg"><p>{hi}Tell me what you need, in Tamil, English or both. I will find buyers nearby, call the sellers and only pay on proof.</p></div>
            {msgs.map((m, i) => (
              <div key={i} className={`fgMsg${m.role === "user" ? " me" : ""}`}><p>{md(m.text)}</p>
                {m.steps?.length ? <ul>{m.steps.map((s, j) => <li key={j}><Sparkle s={10} /> {s}</li>)}</ul> : null}
              </div>
            ))}
            {busy && <div className="fgMsg typing"><p><i /><i /><i /></p></div>}
          </>}
          <div ref={end} />
        </div>
        {open === "chat" && (
          <form className="fgCompose" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask Toli or say what you need…" aria-label="Message Toli" />
            <button className="btn" disabled={!text.trim() || busy} aria-label="Send">Send</button>
          </form>
        )}
      </aside>
    </>,
    host,
  );
}

// ---------------------------------------------------------------- photos that follow what the person says
// Real, credited photos only (public/art). Each entry: photo key → words in English, Tanglish or Tamil script.
const PHOTO_WORDS: [string, string[]][] = [
  ["onion", ["onion", "vengayam", "வெங்காயம்", "pyaz", "kanda"]], ["tomato2", ["tomato", "thakkali", "தக்காளி"]],
  ["banana", ["banana", "vaazhai", "vazhai", "வாழை", "plantain"]], ["coconut", ["coconut", "thengai", "தேங்காய்"]], ["mango", ["mango", "maanga", "மாங்காய்"]],
  ["spice", ["spice", "masala", "chilli", "turmeric", "dal", "paruppu", "oil", "ennai", "rice", "arisi", "அரிசி", "atta", "sugar", "grocer"]],
  ["veg", ["vegetable", "kaikari", "காய்கறி", "greens", "keerai", "potato", "carrot", "beans"]],
  ["biryani1", ["biryani", "caterer", "catering", "wedding"]], ["dosa", ["dosa", "idli", "tiffin", "hotel", "restaurant", "canteen", "eatery"]],
  ["mess", ["mess", "kitchen", "samayal", "hostel", "pg"]], ["fkirana", ["kirana", "provision", "shop", "store", "kadai", "கடை"]],
  ["fsociety", ["society", "residents", "association", "committee", "gate"]], ["neighbours", ["together", "neighbour", "group", "pool"]], ["apartment", ["flats", "apartment", "omr", "gated", "purifier", "solar"]],
  ["trader", ["mandi", "wholesale", "trader", "godown", "tonne", "ton ", "sack", "bags"]], ["market", ["koyambedu", "market"]],
  ["agent", ["broker", "commission", "agent", "middleman", "executive"]], ["farmer", ["farmer", "vivasayi", "grower", "farm", "harvest", "hosur"]],
  ["ftruck", ["lorry", "truck", "tempo", "vehicle", "transport", "deliver"]], ["verify", ["proof", "weigh", "scale", "photo of"]],
  ["tnagar", ["t nagar", "t. nagar", "pondy bazaar"]], ["vegshop", ["saidapet"]],
  ["cars/creta.jpg", ["creta"]], ["cars/nexon-ev.jpg", ["nexon"]], ["cars/seltos.jpg", ["seltos"]], ["cars/brezza.jpg", ["brezza"]], ["cars/punch-ev.jpg", ["punch"]],
  ["cars/innova-hycross.jpg", ["innova", "hycross"]], ["cars/grand-vitara.jpg", ["vitara"]], ["cars/city.jpg", ["honda city"]], ["cars/creta-hero.jpg", [" car", "suv", "dealer", "showroom"]],
];
/** The photo for the last thing mentioned in `text` (so the picture follows the conversation), or null. */
export function photoFor(text: string): string | null {
  const low = ` ${text.toLowerCase()} `;
  let best: [number, string] | null = null;
  for (const [k, ws] of PHOTO_WORDS) for (const w of ws) {
    // whole-word start only, so "pg" doesn't match "upgrade" or "oil" match "toilet"
    for (const m of low.matchAll(new RegExp(`(?<![a-z])${w.trim().replace(/\./g, "\\.")}`, "g"))) {
      const i = m.index ?? -1; if (i >= 0 && (!best || i > best[0])) best = [i, k];
    }
  }
  return best?.[1] ?? null;
}
