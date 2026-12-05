// Website (canvas M1: the homepage) and sign-in / onboarding (A1–A6), in Frame Glass.
import { useFlowNav } from "../flow";
import { identify } from "../track";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { listen, sttSupported } from "../../voice";
import { Home } from "./Home";
import { useFg } from "../store";
import { Ic, Logo, Page, ph, Wave } from "../ui";

// ================================================================ website: one scrolling homepage (Home.tsx)
export const Landing = () => <Home />;
export const How = () => <Home section="how" />;
export const Sellers = () => <Home section="sellers" />;
export const Pricing = () => <Home section="pricing" />;
export const Agents = () => <Home section="agents" />;

// ================================================================ sign-in and onboarding (fg_auth)
const ONB = ["Phone", "Code", "Role", "Business", "Voice", "Rules"];
function Auth({ photo, ghost, sub, step, children, pos = "center", quote }: { photo: string; ghost: ReactNode; sub: string; step: number; children: ReactNode; pos?: string; quote?: [string, string, string] }) {
  const q = quote ?? ["Toli saved our mess ₹9,400 on onions and dal last month. I just talk to it in Tamil.", "Senthil, Annapoorna Mess, Anna Nagar (sample)", "kitchen"];
  return (
    <Page photo={photo}>
      <main className="frame fgFrame">
        <img className="ph drift" src={ph(photo)} alt="" style={{ objectPosition: pos, maxHeight: "none" }} />
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,var(--m0),rgba(0,0,0,0) 45%),linear-gradient(90deg,var(--scrim),rgba(0,0,0,0) 45%)" }} />
        <Link className="pill" to="/" style={{ position: "absolute", left: 24, top: 22, zIndex: 5, padding: "0 22px 0 12px" }}><Logo /></Link>
        <h1 className="ghost fgAuthGhost">{ghost}</h1>
        <p className="fgAuthSub">{sub}</p>
        <figure className="gl fgAuthQuote">
          <blockquote style={{ margin: 0, fontSize: 16, lineHeight: 1.5, fontWeight: 500 }}>“{q[0]}”</blockquote>
          <figcaption className="row" style={{ marginTop: 14, fontSize: 13 }}><img src={ph(q[2])} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }} /><span className="mt">{q[1]}</span></figcaption>
        </figure>
        <section className="fgAuthPanel" aria-label={`Step ${step + 1} of ${ONB.length}: ${ONB[step]}`}>
          <div className="row" style={{ gap: 6, marginBottom: 28 }}>{ONB.map((_, i) => <span key={i} style={{ flex: 1, height: 6, borderRadius: 9, background: i <= step ? "var(--ac)" : "var(--acs)" }} />)}</div>
          <p className="lbl" style={{ margin: "-16px 0 18px" }}>STEP {step + 1} OF {ONB.length} · {ONB[step].toUpperCase()}</p>
          {children}
        </section>
      </main>
    </Page>
  );
}
const H2 = ({ t, s }: { t: string; s: ReactNode }) => <><h2 className="h" style={{ fontSize: 40, lineHeight: 1.05, letterSpacing: "-.03em" }}>{t}</h2><p className="mt" style={{ margin: "10px 0 30px", fontSize: 16, lineHeight: 1.5 }}>{s}</p></>;

export function SignIn() {
  const nav = useFlowNav();
  const [phone, setPhone] = useState("98400 12345");
  const [lang, setLang] = useState("English");
  return (
    <Auth photo="kitchen" pos="center 35%" step={0} ghost={<>Welcome<br />to Toli</>} sub="Buy with your neighbours. Bargain by voice. Pay only on proof.">
      <H2 t="Sign in" s="Use your mobile number. We send a 6-digit code by SMS, or Toli can call and read it out." />
      <label htmlFor="ph" className="lbl" style={{ marginBottom: 8 }}>Mobile number</label>
      <div className="row" style={{ gap: 10 }}>
        <span className="row" style={{ height: 56, padding: "0 16px", borderRadius: 18, border: "1.5px solid var(--line)", background: "var(--card)", fontWeight: 700, gap: 6, flex: "none" }}>IN +91</span>
        <input id="ph" type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={phone.replace(/\D/g, "").length < 10} onClick={() => { identify({ phone }); nav("/start/code", { state: { phone } }); }}>Send code <Ic n="arrow" s={17} /></button>
      <button className="btn2" style={{ width: "100%", marginTop: 12 }} onClick={() => { identify({ phone }); nav("/start/code", { state: { phone } }); }}><Ic n="phone" s={17} />Call me with the code</button>
      <div className="row sb" style={{ marginTop: 34, fontSize: 14 }}>
        <span className="mt">Language</span>
        <span className="row" style={{ gap: 8 }} role="radiogroup" aria-label="Language">
          {["English", "தமிழ்", "हिन्दी"].map((l) => <button key={l} role="radio" aria-checked={lang === l} className="chip" onClick={() => setLang(l)} style={lang === l ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{l}</button>)}
        </span>
      </div>
      <p className="mt" style={{ fontSize: 12, lineHeight: 1.5, marginTop: 34 }}>Demo sign-in: no SMS is sent and any number works. Calls with sellers are recorded to settle disputes. Toli logs which screens are opened, when and on what device; phone numbers are stored masked.</p>
    </Auth>
  );
}

export function Code() {
  const nav = useFlowNav();
  const [d, setD] = useState(["4", "8", "2", "1", "", ""]);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [t, setT] = useState(24);
  useEffect(() => { const i = setInterval(() => setT((x) => Math.max(0, x - 1)), 1000); return () => clearInterval(i); }, []);
  const full = d.every((x) => x);
  return (
    <Auth photo="kitchen" pos="center 35%" step={1} ghost={<>Welcome<br />to Toli</>} sub="Buy with your neighbours. Bargain by voice. Pay only on proof.">
      <H2 t="Enter the code" s={<>Sent to +91 98400 12345. <Link to="/signin" className="ac" style={{ fontWeight: 700 }}>Change</Link></>} />
      <div className="row" style={{ gap: 10 }}>
        {d.map((x, i) => (
          <input key={i} ref={(el) => { refs.current[i] = el; }} aria-label={`Digit ${i + 1}`} inputMode="numeric" maxLength={1} value={x}
            onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(-1); setD((c) => c.map((y, j) => (j === i ? v : y))); if (v) refs.current[i + 1]?.focus(); }}
            onKeyDown={(e) => { if (e.key === "Backspace" && !d[i]) refs.current[i - 1]?.focus(); }}
            style={{ width: 58, height: 72, textAlign: "center", fontSize: 30, fontWeight: 700, padding: 0 }} />
        ))}
      </div>
      <p className="row mt" style={{ gap: 8, fontSize: 14, margin: "18px 0 0" }}><Ic n="clock" s={16} />{t ? `Resend in 0:${String(t).padStart(2, "0")}` : "You can resend now"}</p>
      <button className="btn" style={{ width: "100%", marginTop: 26 }} disabled={!full} onClick={() => nav("/start/role")}>Verify <Ic n="arrow" s={17} /></button>
      <p className="fgNote" style={{ marginTop: 10 }}>Demo: type any two digits to finish the code.</p>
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

export function Onboard() {
  const { step } = useParams();
  const nav = useFlowNav();
  const { say } = useFg();
  const [role, setRole] = useState("Restaurant or mess");
  const [biz, setBiz] = useState("Annapoorna Mess");
  const [buys, setBuys] = useState(new Set(["Onion", "Tomato", "Rice", "Oil"]));
  const [langs, setLangs] = useState(new Set(["Tanglish", "Tamil"]));
  const [rec, setRec] = useState(false);
  const [heard, setHeard] = useState("Anna, Friday-kulla 150 kilo vengayam venum, kilo 30 rupees-ku mela venam.");
  const [cap, setCap] = useState(31);
  const [approve, setApprove] = useState(100000);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const tog = (s: Set<string>, v: string, set: (x: Set<string>) => void) => { const n = new Set(s); n.has(v) ? n.delete(v) : n.add(v); set(n); };

  if (step === "role") {
    const roles: [string, string, string][] = [["kitchen", "Restaurant or mess", "Daily vegetables, rice, oil"], ["kirana", "Kirana shop", "Restock with others nearby"], ["society", "Housing society", "Buy for residents together"], ["murugan", "Wholesaler", "Sell to pooled orders"]];
    return (
      <Auth photo="mkt3" step={2} ghost={<>Who Is<br />Buying?</>} sub="Toli works for anyone who buys or sells food in bulk across Chennai." quote={["We buy for 412 flats now. The committee approves on WhatsApp and Toli does the calling.", "Revathi, Green Park Residents’ Association (sample)", "society"]}>
        <H2 t="Who are you buying for?" s="Pick one. You can add a second business later." />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }} role="radiogroup" aria-label="Role">
          {roles.map(([k, t, d]) => {
            const on = role === t;
            return (
              <button key={t} role="radio" aria-checked={on} onClick={() => setRole(t)} style={{ display: "block", borderRadius: 26, overflow: "hidden", position: "relative", height: 176, border: 0, padding: 0, outline: on ? "3px solid var(--ac)" : undefined, outlineOffset: 3 }}>
                <img src={ph(k)} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
                <span style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,rgba(0,0,0,0) 35%,rgba(10,8,25,.8))" }} />
                <span style={{ position: "absolute", left: 16, right: 16, bottom: 14, color: "#fff", textAlign: "left" }}><b style={{ fontSize: 16 }}>{t}</b><br /><span style={{ fontSize: 12, opacity: 0.85 }}>{d}</span></span>
                {on && <span style={{ position: "absolute", top: 12, right: 12, width: 30, height: 30, borderRadius: "50%", background: "var(--ac)", display: "grid", placeItems: "center" }}><Ic n="check" s={15} c="var(--aci)" w={3} /></span>}
              </button>
            );
          })}
        </div>
        <button className="btn" style={{ width: "100%", marginTop: 26 }} onClick={() => { identify({ role }); nav(role === "Wholesaler" ? "/seller" : "/start/business"); }}>Continue <Ic n="arrow" s={17} /></button>
      </Auth>
    );
  }
  if (step === "business") {
    return (
      <Auth photo="tnagar" step={3} ghost={<>Where Do<br />You Cook?</>} sub="Your area decides who you pool with. Kitchens within a few kilometres share one truck.">
        <H2 t="Your business" s="This is printed on bills and shown to sellers." />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <label style={{ gridColumn: "span 2" }}><span className="lbl">Business name</span><input value={biz} onChange={(e) => setBiz(e.target.value)} style={{ marginTop: 7 }} /></label>
          <label><span className="lbl">GSTIN (optional)</span><input defaultValue="" placeholder="33ABCDE1234F1Z5" style={{ marginTop: 7 }} /></label>
          <label><span className="lbl">Meals a day</span><input defaultValue="about 600" style={{ marginTop: 7 }} /></label>
          <label style={{ gridColumn: "span 2" }}><span className="lbl">Delivery address</span><input defaultValue="2nd Avenue, Anna Nagar, Chennai 600040" style={{ marginTop: 7 }} /></label>
        </div>
        <p className="lbl" style={{ margin: "20px 0 10px" }}>WHAT DO YOU BUY MOST?</p>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          {["Onion", "Tomato", "Rice", "Toor dal", "Oil", "Green chilli", "Banana leaf"].map((t) => <button key={t} className="chip" aria-pressed={buys.has(t)} onClick={() => tog(buys, t, setBuys)} style={buys.has(t) ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{t}</button>)}
        </div>
        <button className="btn" style={{ width: "100%", marginTop: 24 }} onClick={() => { identify({ business: biz }); nav("/start/voice"); }}>Continue <Ic n="arrow" s={17} /></button>
      </Auth>
    );
  }
  if (step === "voice") {
    const mic = () => {
      if (rec) { stop.current?.(); setRec(false); return; }
      if (!sttSupported()) { say("This browser can’t listen; the sample line is used"); return; }
      setRec(true); stop.current = listen("ta-IN", (t) => setHeard(t), () => setRec(false));
    };
    return (
      <Auth photo="vendor" pos="center 30%" step={4} ghost={<>Speak<br />Naturally</>} sub="Toli understands Tamil, English and the mix in between, even over market noise." quote={["It understood me with the pressure cooker going. I didn’t have to repeat once.", "Fathima, Ponni Biryani Centre (sample)", "biryani1"]}>
        <H2 t="Talk to Toli" s="Say a sample order so Toli learns your words. Speak as you would to a supplier." />
        <div className="card" style={{ borderRadius: 30, padding: 26, textAlign: "center" }}>
          <div className="row" style={{ justifyContent: "center", gap: 18 }}><Wave n={18} live={rec} /></div>
          <p style={{ fontSize: 19, fontWeight: 600, margin: "18px 0 4px", lineHeight: 1.4 }} aria-live="polite">“{heard}”</p>
          <button onClick={mic} aria-pressed={rec} aria-label={rec ? "Stop" : "Record"} style={{ width: 84, height: 84, borderRadius: "50%", background: "var(--ac2)", border: 0, display: "grid", placeItems: "center", margin: "20px auto 0", boxShadow: "0 0 0 10px rgba(226,98,43,.16)" }}><Ic n={rec ? "pause" : "mic"} s={32} c="#fff" w={2} /></button>
        </div>
        <p className="lbl" style={{ margin: "24px 0 10px" }}>TOLI SPEAKS TO SELLERS IN</p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          {["Tanglish", "Tamil", "English", "Hindi"].map((t) => <button key={t} className="chip" aria-pressed={langs.has(t)} onClick={() => tog(langs, t, setLangs)} style={langs.has(t) ? { background: "var(--ac)", color: "var(--aci)" } : undefined}>{t}</button>)}
        </div>
        <div className="card" style={{ borderRadius: 20, padding: "14px 18px", fontSize: 14, marginTop: 22 }}><b>Toli always says it is an AI</b><br /><span className="mt" style={{ fontSize: 12 }}>The first line of every call. Calls are kept 90 days to settle disputes.</span></div>
        <button className="btn" style={{ width: "100%", marginTop: 22 }} onClick={() => nav("/start/rules")}>Sounds right <Ic n="arrow" s={17} /></button>
      </Auth>
    );
  }
  // rules
  return (
    <Auth photo="onionsacks" step={5} ghost={<>You Stay<br />In Charge</>} sub="Toli never pays an advance, breaks your price cap or picks a lower grade without asking you first.">
      <H2 t="Your rules for Toli" s="Toli bargains inside these limits. Anything outside them waits for your yes." />
      <label style={{ marginTop: 10 }}><span className="row sb"><b style={{ fontSize: 15 }}>Highest price for onion</b><b className="ac mono" style={{ fontSize: 14 }}>₹{cap} / kg</b></span>
        <input type="range" min={25} max={40} value={cap} onChange={(e) => setCap(+e.target.value)} style={{ height: 30, padding: 0, border: 0, background: "none", accentColor: "var(--ac)" as any }} />
        <span className="mt" style={{ fontSize: 12 }}>Single-kitchen price today is about ₹34</span></label>
      <div style={{ marginTop: 20 }}><span className="row sb"><b style={{ fontSize: 15 }}>Advance to a seller</b><b className="ac mono" style={{ fontSize: 14 }}>₹0, always</b></span><span className="mt" style={{ fontSize: 12 }}>Money stays blocked in your bank until photo proof passes</span></div>
      <label style={{ marginTop: 20 }}><span className="row sb"><b style={{ fontSize: 15 }}>Ask me before pool orders above</b><b className="ac mono" style={{ fontSize: 14 }}>₹{approve.toLocaleString("en-IN")}</b></span>
        <input type="range" min={50000} max={500000} step={50000} value={approve} onChange={(e) => setApprove(+e.target.value)} style={{ height: 30, padding: 0, border: 0, background: "none", accentColor: "var(--ac)" as any }} /></label>
      <div className="card wnb" style={{ marginTop: 22, borderRadius: 22, padding: "16px 18px", fontSize: 14, lineHeight: 1.5, display: "flex", gap: 12 }}>
        <Ic n="alert" s={20} /><span><b>How a yes reaches you:</b> an app alert first. WhatsApp and a phone call from Toli are next. If nobody answers in 15 minutes, the deal is dropped.</span>
      </div>
      <p className="fgNote" style={{ marginTop: 10 }}>The demo desk uses the rules set for Annapoorna Mess: onion up to ₹31, ask above ₹1,00,000, pay on proof only.</p>
      <button className="btn" style={{ width: "100%", marginTop: 16 }} onClick={() => nav("/app")}>Start buying <Ic n="arrow" s={17} /></button>
    </Auth>
  );
}
