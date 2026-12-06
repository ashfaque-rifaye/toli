// Website (canvas M1: the homepage) and sign-in / onboarding (A1–A6), in Frame Glass.
import { useFlowNav } from "../flow";
import { identify } from "../track";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Link, useParams } from "react-router-dom";
import { listen, sttSupported } from "../../voice";
import { Home } from "./Home";
import { findAccount, homeOf, registerAccount, signIn, signInAccount, useFg, useSession, type Role } from "../store";
import { Ic, Logo, Page, ph, VID, Wave } from "../ui";
import { AiTag, Orb, REF_PRICE, ROLE_ITEMS, ROLE_LOOKING, ROLE_PHOTO, Sparkle, useProfile } from "../kit";
import { ai } from "../../desk/api";
import { seedDemoSeller } from "./SellOnboard";

// ================================================================ website: one scrolling homepage (Home.tsx)
export const Landing = () => <Home />;
export const How = () => <Home section="how" />;
export const Sellers = () => <Home section="sellers" />;
export const Pricing = () => <Home section="pricing" />;
export const Agents = () => <Home section="agents" />;

// ================================================================ sign-in and onboarding (fg_auth)
const ONB = ["Phone", "Code", "You", "Role", "Needs", "Voice", "Rules"];
export const QUOTES: Record<string, [string, string, string]> = {
  "Restaurant or mess": ["Toli saved our mess ₹9,400 on onions and dal last month. I just talk to it in Tamil.", "Senthil, a mess owner in Anna Nagar", "kitchen"],
  "Kirana shop": ["Twenty of us restock together now. I get the wholesale rate without a godown.", "Selvi, a kirana owner in Mylapore", "selvi"],
  "Housing society": ["We buy for 412 flats now. The committee approves on WhatsApp and Toli does the calling.", "Revathi, a residents’ association secretary", "society"],
};
export function Auth({ photo, ghost, sub, step, children, pos = "center", quote, back, steps = ONB }: { photo: string; ghost: ReactNode; sub: string; step: number; children: ReactNode; pos?: string; quote?: [string, string, string]; back?: string; steps?: string[] }) {
  const ONB = steps;
  const q = quote ?? QUOTES["Restaurant or mess"];
  const go = useNavigate();
  return (
    <Page photo={photo}>
      <main className="frame fgFrame">
        {VID[photo] && !matchMedia("(prefers-reduced-motion: reduce)").matches
          ? <video key={photo} className="ph fgFadeIn" src={VID[photo]} poster={ph(photo)} muted autoPlay loop playsInline preload="metadata" aria-hidden="true" style={{ objectPosition: pos, maxHeight: "none" }} />
          : <img key={photo} className="ph drift fgFadeIn" src={ph(photo)} alt="" style={{ objectPosition: pos, maxHeight: "none" }} />}
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,var(--m0),rgba(0,0,0,0) 45%),linear-gradient(90deg,var(--scrim),rgba(0,0,0,0) 45%)" }} />
        <Link className="pill" to="/" style={{ position: "absolute", left: 24, top: 22, zIndex: 5, padding: "0 22px 0 12px" }}><Logo /></Link>
        <h1 className="ghost fgAuthGhost">{ghost}</h1>
        <p className="fgAuthSub">{sub}</p>
        <figure className="gl fgAuthQuote">
          <blockquote style={{ margin: 0, fontSize: 16, lineHeight: 1.5, fontWeight: 500 }}>“{q[0]}”</blockquote>
          <figcaption className="row" style={{ marginTop: 14, fontSize: 13 }}><img src={ph(q[2])} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }} /><span className="mt">{q[1]}</span></figcaption>
        </figure>
        <section className="fgAuthPanel" aria-label={`Step ${step + 1} of ${ONB.length}: ${ONB[step]}`}>
          <div className="row sb" style={{ marginBottom: 18, minHeight: 40 }}>
            {back ? <button type="button" className="fgBack" onClick={() => ((window.history.state?.idx ?? 0) > 0 ? go(-1) : go(back))}><Ic n="arrow" s={15} /> Back</button> : <span />}
            <span className="lbl">STEP {step + 1} OF {ONB.length}</span>
          </div>
          <div className="row" style={{ gap: 6, marginBottom: 28 }}>{ONB.map((_, i) => <span key={i} style={{ flex: 1, height: 6, borderRadius: 9, background: i <= step ? "var(--ac)" : "var(--acs)", transition: "background .4s" }} />)}</div>
          {children}
        </section>
      </main>
    </Page>
  );
}
export const H2 = ({ t, s }: { t: string; s: ReactNode }) => <><h2 className="h" style={{ fontSize: 40, lineHeight: 1.05, letterSpacing: "-.03em" }}>{t}</h2><p className="mt" style={{ margin: "10px 0 30px", fontSize: 16, lineHeight: 1.5 }}>{s}</p></>;
const onStyle = { background: "var(--ac)", color: "var(--aci)" };

const SELL_STEPS = ["Phone", "Code", "Talk", "Check"];
export const SELL_QUOTE: [string, string, string] = ["Toli brings me pooled orders from forty kitchens. I quote once and the truck goes out full.", "Murugan, an onion trader at Koyambedu", "murugan"];

const LOGIN_STEPS = ["Phone", "Code"];
const mask = (p?: string) => { const d = (p || "").replace(/\D/g, "").slice(-10); return d.length === 10 ? `+91 ${d.slice(0, 2)}••• ••${d.slice(7)}` : "this number"; };

/** /signin (buyer) and /sell (seller). Signed in already → straight into the app. Otherwise Toli first asks if you have an account:
 *  yes → sign in with your number (Toli recognises whether you are a buyer or a seller); no → register as a buyer or a seller. */
export function SignIn() {
  const nav = useFlowNav();
  const loc = useLocation();
  const seller = loc.pathname.startsWith("/sell");
  const role: Role = seller ? "seller" : "buyer";
  const sess = useSession();
  const q = new URLSearchParams(loc.search).get("have");
  const [mode, setMode] = useState<"ask" | "login" | "register">(q === "yes" ? "login" : q === "no" ? "register" : "ask");
  const codeAt = seller ? "/sell/code" : "/start/code";
  const [phone, setPhone] = useState("");
  const [lang, setLang] = useState("English");
  const ok = phone.replace(/\D/g, "").length === 10;
  if (sess[role]) return <Navigate to={(loc.state as { next?: string } | null)?.next || homeOf(role)} replace />;
  const login = mode === "login";
  const send = () => { identify({ phone }); nav(codeAt, { state: { phone, mode } }); };
  const shell = { photo: seller ? "farmer" : "neighbours", pos: "center 55%", ghost: login ? <>Welcome<br />Back</> : seller ? <>Sell<br />With Toli</> : <>Welcome<br />to Toli</>,
    sub: seller ? "Pooled bulk orders from kitchens, shops and societies. Paid on proof of delivery." : "Buy with your neighbours. Bargain by voice. Pay only on proof.",
    ...(seller ? { quote: SELL_QUOTE } : {}) };
  if (mode === "ask") return (
    <Auth {...shell} step={0} back="/" {...(seller ? { steps: SELL_STEPS } : {})}>
      <H2 t="Do you have a Toli account?" s={seller ? "Sign in if you already sell with Toli. New here? Register as a seller in two minutes." : "Sign in if you already buy with Toli. New here? Register as a buyer in two minutes."} />
      <button className="btn" style={{ width: "100%" }} onClick={() => setMode("login")}><Ic n="user" s={17} />Yes, sign in with my number</button>
      <button className="btn2" style={{ width: "100%", marginTop: 12 }} onClick={() => setMode("register")}>No, register as a {role} <Ic n="arrow" s={17} /></button>
      <p className="mt" style={{ fontSize: 14, lineHeight: 1.5, marginTop: 26 }}>
        {seller ? <>Want to buy instead? <Link className="ac" style={{ fontWeight: 700 }} to="/signin">Go to buyer sign-in</Link></> : <>Want to sell instead? <Link className="ac" style={{ fontWeight: 700 }} to="/sell">Go to seller sign-in</Link></>}
      </p>
    </Auth>
  );
  return (
    <Auth {...shell} step={0} back="/" {...(login ? { steps: LOGIN_STEPS } : seller ? { steps: SELL_STEPS } : {})}>
      <H2 t={login ? "Sign in" : seller ? "Register to sell" : "Register to buy"} s={login ? "Use the mobile number you registered with. Toli recognises whether you buy, sell or both, and takes you to the right place." : seller ? "Traders, farmers, brands, distributors, dealers, brokers, commission agents and sales executives. Start with your mobile number." : "Kitchens, kiranas, housing societies and offices. Start with your mobile number."} />
      <label htmlFor="ph" className="lbl" style={{ marginBottom: 8 }}>Mobile number</label>
      <div className="row" style={{ gap: 10 }}>
        <span className="row" style={{ height: 56, padding: "0 16px", borderRadius: 18, border: "1.5px solid var(--line)", background: "var(--card)", fontWeight: 700, gap: 6, flex: "none" }}>IN +91</span>
        <input id="ph" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98400 12345" value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && ok) send(); }} />
      </div>
      {login && <p className="fgDemoNote" role="note" style={{ margin: "14px 0 0", padding: "12px 16px", borderRadius: 16, background: "var(--acs)", color: "var(--ink)", fontSize: 14, fontWeight: 600, lineHeight: 1.45 }}>
        For demo: <b>98400 12345</b> is a buyer and <b>98410 54321</b> a seller. A number you registered on this device works too.
      </p>}
      <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={!ok} onClick={send}>Send code <Ic n="arrow" s={17} /></button>
      <button className="btn2" style={{ width: "100%", marginTop: 12 }} disabled={!ok} onClick={send}><Ic n="phone" s={17} />Call me with the code</button>
      <p className="mt" style={{ fontSize: 14, lineHeight: 1.5, marginTop: 18 }}>
        {login ? <>No account yet? <button type="button" className="ac" style={{ background: "none", border: 0, padding: 0, font: "inherit", fontWeight: 700, cursor: "pointer" }} onClick={() => setMode("register")}>Register as a {role}</button></>
          : <>Already have an account? <button type="button" className="ac" style={{ background: "none", border: 0, padding: 0, font: "inherit", fontWeight: 700, cursor: "pointer" }} onClick={() => setMode("login")}>Sign in</button></>}
      </p>
      <div className="row sb" style={{ marginTop: 26, fontSize: 14 }}>
        <span className="mt">Language</span>
        <span className="row" style={{ gap: 8 }} role="radiogroup" aria-label="Language">
          {["English", "தமிழ்", "हिन्दी"].map((l) => <button key={l} role="radio" aria-checked={lang === l} className="chip" onClick={() => setLang(l)} style={lang === l ? onStyle : undefined}>{l}</button>)}
        </span>
      </div>
      <p className="mt" style={{ fontSize: 12, lineHeight: 1.5, marginTop: 26 }}>Calls with sellers are recorded to settle disputes. Your phone number is stored masked.</p>
    </Auth>
  );
}

export function Code() {
  const nav = useFlowNav();
  const seller = useLocation().pathname.startsWith("/sell");
  const role: Role = seller ? "seller" : "buyer";
  const st = (useLocation().state || {}) as { phone?: string; mode?: string };
  const login = st.mode === "login";
  const [missing, setMissing] = useState(false);
  const register = (r: Role) => { registerAccount(st.phone, r); signIn(r); nav(r === "seller" ? "/sell/talk" : "/start/talk"); };
  const verify = () => {
    if (!login) { const a = findAccount(st.phone); if (a?.[role]) { signInAccount(a); if (a.seller && a.name) seedDemoSeller(a.name); nav(homeOf(role)); return; } register(role); return; }
    const a = findAccount(st.phone);
    if (!a) { setMissing(true); return; }
    signInAccount(a);
    if (a.seller && a.name) seedDemoSeller(a.name);
    nav(homeOf(a[role] ? role : a.buyer ? "buyer" : "seller"));
  };
  const [d, setD] = useState(["", "", "", "", "", ""]);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [t, setT] = useState(24);
  useEffect(() => { const i = setInterval(() => setT((x) => Math.max(0, x - 1)), 1000); return () => clearInterval(i); }, []);
  useEffect(() => { refs.current[0]?.focus(); }, []);
  const full = d.every((x) => x);
  return (
    <Auth photo={seller ? "farmer" : "neighbours"} pos="center 55%" step={1} ghost={seller ? <>Sell<br />With Toli</> : <>Welcome<br />to Toli</>} sub={seller ? "Pooled bulk orders from kitchens, shops and societies. Paid on proof of delivery." : "Buy with your neighbours. Bargain by voice. Pay only on proof."} back={seller ? "/sell" : "/signin"} {...(seller ? { steps: SELL_STEPS, quote: SELL_QUOTE } : {})} {...(login ? { steps: LOGIN_STEPS } : {})}>
      <H2 t="Enter the code" s={<>Sent to {mask(st.phone)}. <Link to={(seller ? "/sell" : "/signin") + (login ? "?have=yes" : "?have=no")} className="ac" style={{ fontWeight: 700 }}>Change number</Link></>} />
      <p className="fgDemoNote" role="note" style={{ margin: "0 0 16px", padding: "12px 16px", borderRadius: 16, background: "var(--acs)", color: "var(--ink)", fontSize: 15, fontWeight: 700, lineHeight: 1.4 }}>
        For demo: type any six-digit number to proceed.
      </p>
      <div className="row" style={{ gap: 10 }}>
        {d.map((x, i) => (
          <input key={i} ref={(el) => { refs.current[i] = el; }} aria-label={`Digit ${i + 1}`} inputMode="numeric" autoComplete={i ? "off" : "one-time-code"} maxLength={1} value={x}
            onPaste={(e) => { const v = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6); if (v.length > 1) { e.preventDefault(); setD((c) => c.map((y, j) => v[j] ?? y)); refs.current[Math.min(5, v.length)]?.focus(); } }}
            onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(-1); setD((c) => c.map((y, j) => (j === i ? v : y))); if (v) refs.current[i + 1]?.focus(); }}
            onKeyDown={(e) => { if (e.key === "Backspace" && !d[i]) refs.current[i - 1]?.focus(); if (e.key === "Enter" && full) verify(); }}
            style={{ width: 58, height: 72, textAlign: "center", fontSize: 30, fontWeight: 700, padding: 0 }} />
        ))}
      </div>
      <p className="row mt" style={{ gap: 8, fontSize: 14, margin: "18px 0 0" }}><Ic n="clock" s={16} />{t ? `Resend in 0:${String(t).padStart(2, "0")}` : <button className="ac" style={{ background: "none", border: 0, padding: 0, font: "inherit", fontWeight: 700, cursor: "pointer" }} onClick={() => setT(30)}>Resend the code</button>}</p>
      <button className="btn" style={{ width: "100%", marginTop: 26 }} disabled={!full} onClick={verify}>Verify <Ic n="arrow" s={17} /></button>
      {missing && (
        <div className="card" role="alert" style={{ marginTop: 18, borderRadius: 24, padding: "20px 22px" }}>
          <b>No Toli account for {mask(st.phone)}</b>
          <p className="mt" style={{ fontSize: 14, lineHeight: 1.5, margin: "6px 0 14px" }}>Register this number now. Choose how you will use Toli:</p>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <button className="btn" onClick={() => register("buyer")}>Register as a buyer</button>
            <button className="btn2" onClick={() => register("seller")}>Register as a seller</button>
          </div>
        </div>
      )}
      <div className="card" style={{ marginTop: 26, borderRadius: 24, padding: "20px 22px" }}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <span className="rb on" style={{ width: 42, height: 42 }}><Ic n="phone" s={18} /></span>
          <span><b>No SMS?</b><br /><span className="mt" style={{ fontSize: 14, lineHeight: 1.5 }}>Toli can call you and read the code in Tamil or English. Works on any phone.</span></span>
        </div>
      </div>
      <p className="row mt" style={{ gap: 8, fontSize: 12, marginTop: 26 }}><Ic n="shield" s={15} />We never ask for your bank PIN or UPI PIN.</p>
    </Auth>
  );
}

export const ROLES: [string, string, string][] = [["kitchen", "Restaurant or mess", "Daily vegetables, rice, oil"], ["kirana", "Kirana shop", "Restock with others nearby"], ["society", "Housing society", "Buy for residents together"], ["murugan", "Wholesaler", "Sell to pooled orders"]];
const OTHER_ROLES = ["Hostel or PG", "Hospital canteen", "Caterer", "Temple kitchen", "Office pantry", "School", "Bakery", "Hotel"];

export function Onboard() {
  const { step } = useParams();
  const nav = useFlowNav();
  const { say } = useFg();
  const [prof, save] = useProfile();
  const known = ROLES.some(([, t]) => t === prof.role);
  const [role, setRole] = useState(prof.role || "");
  const [other, setOther] = useState(prof.role && !known ? prof.role : "");
  const [name, setName] = useState(prof.name);
  const [biz, setBiz] = useState(prof.business);
  const [area, setArea] = useState(prof.area);
  const [gstin, setGstin] = useState(prof.gstin);
  const [looking, setLooking] = useState(prof.looking);
  const [buys, setBuys] = useState<string[]>(prof.buys);
  const [extra, setExtra] = useState("");
  const [langs, setLangs] = useState(new Set(prof.langs));
  const [rec, setRec] = useState(false);
  const [heard, setHeard] = useState("");
  const [caps, setCaps] = useState(prof.caps);
  const [approve, setApprove] = useState(prof.approveAbove);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const kind = role === "other" ? "other" : role;
  const photo = ROLE_PHOTO[role] ?? "apartment";
  const quote = QUOTES[role];
  const suggestions = [...new Set([...(ROLE_ITEMS[kind] ?? ROLE_ITEMS.other), ...buys])];
  const [hint, setHint] = useState<{ item: string; name: string; score: number } | null>(null);
  const addItem = (v: string) => {
    const t = v.trim(); if (t && !buys.some((b) => b.toLowerCase() === t.toLowerCase())) setBuys([...buys, t]); setExtra("");
    if (t) ai.match(t).then((r) => { const m = r.matches[0]; setHint(m && m.score >= 0.62 ? { item: t, name: m.name, score: m.score } : { item: t, name: "", score: 0 }); }).catch(() => setHint(null));
  };

  if (step === "you") return (
    <Auth photo="neighbours" pos="center 55%" step={2} ghost={<>Nice To<br />Meet You</>} sub="Toli uses your name on calls to sellers and on every bill." back="/start/code">
      <H2 t="What should Toli call you?" s="Your name, as sellers and your team will see it." />
      <label><span className="lbl">Your name</span><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Senthil Kumar" style={{ marginTop: 7 }} /></label>
      <button className="btn" style={{ width: "100%", marginTop: 24 }} disabled={!name.trim()} onClick={() => { save({ name: name.trim() }); identify({ name: name.trim() } as any); nav("/start/role"); }}>Continue <Ic n="arrow" s={17} /></button>
    </Auth>
  );

  if (step === "role") {
    const chosen = role === "other" ? other.trim() : role;
    return (
      <Auth photo={photo} step={3} ghost={<>Who Is<br />Buying?</>} sub="Toli works for anyone who buys often or in bulk: kitchens, shops, societies, offices and more." quote={quote} back="/start/you">
        <H2 t={`${name ? name.split(" ")[0] + ", who" : "Who"} are you buying for?`} s="Pick one, or tell us in your own words. You can add more later." />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }} role="radiogroup" aria-label="Role">
          {ROLES.map(([k, t, d]) => {
            const on = role === t;
            return (
              <button key={t} role="radio" aria-checked={on} className={`fgRole${on ? " on" : ""}`} onClick={() => setRole(t)}>
                <img src={ph(k)} alt="" />
                <span className="fgRoleShade" />
                <span className="fgRoleText"><b>{t}</b><br /><span>{d}</span></span>
                {on && <span className="fgRoleTick"><Ic n="check" s={15} c="var(--aci)" w={3} /></span>}
              </button>
            );
          })}
          <button role="radio" aria-checked={role === "other"} className={`fgRole fgRoleOther${role === "other" ? " on" : ""}`} onClick={() => setRole("other")} style={{ gridColumn: "span 2", height: 92 }}>
            <span className="row" style={{ gap: 12, padding: "0 20px", height: "100%" }}><span className="rb on" style={{ width: 44, height: 44 }}><Ic n="plus" s={18} /></span><span style={{ textAlign: "left" }}><b>Something else</b><br /><span className="mt" style={{ fontSize: 13 }}>Hostel, canteen, office, caterer… anything you buy for</span></span></span>
            {role === "other" && <span className="fgRoleTick"><Ic n="check" s={15} c="var(--aci)" w={3} /></span>}
          </button>
        </div>
        {role === "other" && (
          <div className="fgReveal" style={{ marginTop: 16 }}>
            <label><span className="lbl">Tell us what you run</span><input autoFocus value={other} onChange={(e) => setOther(e.target.value)} placeholder="e.g. Hospital canteen" style={{ marginTop: 7 }} /></label>
            <div className="row" style={{ flexWrap: "wrap", gap: 8, marginTop: 10 }}>{OTHER_ROLES.map((r) => <button key={r} className="chip" onClick={() => setOther(r)} style={other === r ? onStyle : undefined}>{r}</button>)}</div>
          </div>
        )}
        <button className="btn" style={{ width: "100%", marginTop: 26 }} disabled={!chosen} onClick={() => { save({ role: chosen }); identify({ role: chosen }); nav(role === "Wholesaler" ? "/sell/talk" : "/start/business"); }}>Continue <Ic n="arrow" s={17} /></button>
      </Auth>
    );
  }
  if (step === "business") {
    const label = role === "Housing society" ? "Society name" : "Business name";
    return (
      <Auth photo={photo} step={4} ghost={<>What Do<br />You Need?</>} sub="Your area decides who you pool with. Buyers within a few kilometres share one truck and one price." quote={quote} back="/start/role">
        <H2 t={role === "Housing society" ? "Your society" : "Your business"} s="Printed on bills and shown to sellers." />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <label style={{ gridColumn: "span 2" }}><span className="lbl">{label}</span><input value={biz} onChange={(e) => setBiz(e.target.value)} placeholder={role === "Housing society" ? "e.g. Sea Breeze Towers" : "e.g. Annapoorna Mess"} style={{ marginTop: 7 }} /></label>
          <label><span className="lbl">Area</span><input value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Anna Nagar, Chennai" style={{ marginTop: 7 }} /></label>
          <label><span className="lbl">GSTIN (optional)</span><input value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="33ABCDE1234F1Z5" style={{ marginTop: 7 }} /></label>
          <label style={{ gridColumn: "span 2" }}><span className="lbl row" style={{ gap: 6 }}>What are you looking for? <AiTag>Toli reads this</AiTag></span>
            <textarea rows={2} value={looking} onChange={(e) => setLooking(e.target.value)} placeholder={ROLE_LOOKING[kind] ?? ROLE_LOOKING.other} style={{ marginTop: 7 }} /></label>
        </div>
        <p className="lbl" style={{ margin: "22px 0 10px" }}>WHAT DO YOU BUY MOST? <span className="mt" style={{ textTransform: "none", letterSpacing: 0, fontWeight: 500 }}>Pick any, or add your own</span></p>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {suggestions.map((t) => { const on = buys.includes(t); return <button key={t} className="chip" aria-pressed={on} onClick={() => setBuys(on ? buys.filter((b) => b !== t) : [...buys, t])} style={on ? onStyle : undefined}>{on && <Ic n="check" s={12} w={3} />}{t}</button>; })}
        </div>
        <form className="row" style={{ gap: 8, marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); addItem(extra); }}>
          <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add an item, e.g. Basmati rice, Diesel, A4 paper" aria-label="Add your own item" />
          <button className="btn2" disabled={!extra.trim()} style={{ flex: "none" }}><Ic n="plus" s={16} />Add</button>
        </form>
        {hint && <p className="mt row fgFadeIn" style={{ gap: 6, fontSize: 13, margin: "10px 0 0" }}><Sparkle s={13} />{hint.name ? <>“{hint.item}” matches the Toli pool for <b style={{ color: "var(--ink)" }}>{hint.name}</b>.</> : <>No pool for “{hint.item}” yet. Toli will open one when buyers near you ask.</>}</p>}
        <button className="btn" style={{ width: "100%", marginTop: 24 }} disabled={!biz.trim()} onClick={() => { save({ business: biz.trim(), area: area.trim(), gstin, looking: looking.trim(), buys }); identify({ business: biz }); nav("/start/voice"); }}>Continue <Ic n="arrow" s={17} /></button>
      </Auth>
    );
  }
  if (step === "voice") {
    const lang = langs.has("Tamil") || langs.has("Tanglish") ? "ta-IN" : langs.has("Hindi") ? "hi-IN" : "en-IN";
    const mic = () => {
      if (rec) { stop.current?.(); stop.current = null; setRec(false); return; }
      if (!sttSupported()) { say("This browser can’t listen. Try Chrome, or type on the next screens."); return; }
      setHeard(""); setRec(true);
      stop.current = listen(lang, (t) => setHeard(t), () => { stop.current = null; setRec(false); });
    };
    const sample = buys[0] ? `${buys[0]} venum, Friday-kulla, nalla rate-la.` : "Friday-kulla 150 kilo vengayam venum, kilo 30 rupees-ku mela venam.";
    return (
      <Auth photo={photo} pos="center 40%" step={5} ghost={<>Speak<br />Naturally</>} sub="Toli understands Tamil, English and the mix in between, even over a noisy kitchen or shop." quote={quote} back="/start/business">
        <H2 t="Talk to Toli" s="Say a sample order so Toli learns your words. Speak as you would to a supplier." />
        <div className="gl" style={{ borderRadius: 30, padding: 26, textAlign: "center" }}>
          <span className="chip" style={{ margin: "0 auto" }}><Sparkle s={12} />{rec ? "Listening…" : heard ? "Toli heard" : "Tap the orb and speak"}</span>
          <p style={{ fontSize: 19, fontWeight: 600, margin: "16px 0 4px", lineHeight: 1.4, minHeight: 54 }} aria-live="polite">{heard ? `“${heard}”` : <span className="mt">“{sample}”</span>}</p>
          <button type="button" onClick={mic} aria-pressed={rec} aria-label={rec ? "Stop listening" : "Start listening"} className="fgOrbBtn" style={{ margin: "14px auto 0" }}><Orb size={96} live={rec} /></button>
          <div className="row" style={{ justifyContent: "center", marginTop: 12, height: 30 }}>{rec && <Wave n={18} live />}</div>
        </div>
        <p className="lbl" style={{ margin: "24px 0 10px" }}>TOLI SPEAKS TO SELLERS IN</p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {["Tanglish", "Tamil", "English", "Hindi", "Telugu", "Kannada", "Malayalam"].map((t) => <button key={t} className="chip" aria-pressed={langs.has(t)} onClick={() => { const n = new Set(langs); n.has(t) ? n.delete(t) : n.add(t); setLangs(n); }} style={langs.has(t) ? onStyle : undefined}>{t}</button>)}
        </div>
        <div className="card" style={{ borderRadius: 20, padding: "14px 18px", fontSize: 14, marginTop: 22 }}><b className="row" style={{ gap: 6 }}><Sparkle s={13} />Toli always says it is an AI</b><span className="mt" style={{ fontSize: 12 }}>The first line of every call. Calls are kept 90 days to settle disputes.</span></div>
        <button className="btn" style={{ width: "100%", marginTop: 22 }} onClick={() => { stop.current?.(); save({ langs: [...langs] }); nav("/start/rules"); }}>Sounds right <Ic n="arrow" s={17} /></button>
      </Auth>
    );
  }
  // rules: one limit per item the buyer picked, any amount they like
  const items = buys.length ? buys : ["Onion"];
  const capOf = (it: string) => caps[it] ?? (REF_PRICE[it.toLowerCase()] ? { price: Math.round(REF_PRICE[it.toLowerCase()][0] * 0.92), unit: REF_PRICE[it.toLowerCase()][1] } : { price: 0, unit: "kg" });
  const setCap = (it: string, v: Partial<{ price: number; unit: string }>) => setCaps({ ...caps, [it]: { ...capOf(it), ...v } });
  const MAXA = 1000000;
  return (
    <Auth photo={photo} step={6} ghost={<>You Stay<br />In Charge</>} sub="Toli never pays an advance, breaks your price limit or picks a lower grade without asking you first." quote={quote} back="/start/voice">
      <H2 t="Your rules for Toli" s="Toli bargains inside these limits. Anything outside them waits for your yes. Change them any time." />
      <p className="lbl" style={{ margin: "0 0 10px" }}>HIGHEST PRICE YOU WILL PAY</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.map((it) => {
          const c = capOf(it), ref = REF_PRICE[it.toLowerCase()];
          return (
            <div key={it} className="fgCapRow">
              <b style={{ fontSize: 15, flex: 1, minWidth: 0 }}>{it}{ref && <span className="mt" style={{ display: "block", fontSize: 12, fontWeight: 500 }}>Single-buyer price today about ₹{ref[0]} / {ref[1]}</span>}</b>
              <span className="fgMoney"><span>₹</span><input type="number" inputMode="decimal" min={0} value={c.price || ""} placeholder="No limit" onChange={(e) => setCap(it, { price: Math.max(0, +e.target.value) })} aria-label={`Highest price for ${it}`} /></span>
              <select value={c.unit} onChange={(e) => setCap(it, { unit: e.target.value })} aria-label={`Unit for ${it}`}>{["kg", "litre", "piece", "dozen", "bag", "cylinder", "month", "order"].map((u) => <option key={u} value={u}>/ {u}</option>)}</select>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 22 }}><span className="row sb"><b style={{ fontSize: 15 }}>Advance to a seller</b><b className="ac mono" style={{ fontSize: 14 }}>₹0, always</b></span><span className="mt" style={{ fontSize: 12 }}>Money stays blocked in your bank until photo proof passes</span></div>
      <div style={{ marginTop: 22 }}>
        <span className="row sb" style={{ gap: 12 }}><b style={{ fontSize: 15 }}>Ask me before orders above</b>
          <span className="fgMoney"><span>₹</span><input type="number" inputMode="numeric" min={0} value={approve} onChange={(e) => setApprove(Math.max(0, Math.round(+e.target.value)))} aria-label="Ask me before orders above, in rupees" /></span></span>
        <input className="fgRange" type="range" min={0} max={MAXA} step={500} value={Math.min(approve, MAXA)} onChange={(e) => setApprove(+e.target.value)} style={{ ["--p" as any]: `${(Math.min(approve, MAXA) / MAXA) * 100}%` }} aria-label="Ask me before orders above" />
        <span className="mt" style={{ fontSize: 12 }}>₹{approve.toLocaleString("en-IN")}. Drag, or type any amount.</span>
      </div>
      <div className="fgInfo" style={{ marginTop: 22 }}>
        <Ic n="bell" s={18} /><span><b>How a yes reaches you:</b> an alert in the app first, then WhatsApp, then a call from Toli. If nobody answers in 15 minutes, the deal is dropped.</span>
      </div>
      <button className="btn" style={{ width: "100%", marginTop: 18 }} onClick={() => { save({ caps: Object.fromEntries(items.map((it) => [it, capOf(it)])), approveAbove: approve }); nav("/app"); }}>Start buying <Ic n="arrow" s={17} /></button>
    </Auth>
  );
}
