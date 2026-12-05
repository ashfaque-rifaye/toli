// The homepage (canvas M1): one scrolling page. Hero, live numbers, how it works, the call, the ADK agent team,
// the three promises, sellers, pricing, what it runs on, questions. /how, /sellers and /pricing open the same page
// at their section. Numbers come from the live desk; people, sellers and prices are fictional or indicative.
import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { IconName } from "../icons";
import { useFg } from "../store";
import { Avs, Bubble, Field, Ic, Logo, Page, ph, Wave } from "../ui";

const SECTIONS: [string, string][] = [["how", "How it works"], ["agents", "AI agents"], ["sellers", "For sellers"], ["pricing", "Pricing"], ["faq", "Questions"]];
const go = (id: string, behavior: ScrollBehavior = "smooth") => {
  const el = document.getElementById(id);
  if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 84, behavior });
};

function Head({ eyebrow, title, sub, center = false }: { eyebrow: string; title: ReactNode; sub?: ReactNode; center?: boolean }) {
  return (
    <div className="fgSecHead" style={center ? { textAlign: "center", marginLeft: "auto", marginRight: "auto" } : undefined}>
      <p className="lbl" style={{ margin: 0, letterSpacing: ".12em" }}>{eyebrow}</p>
      <h2 className="h fgSecTitle">{title}</h2>
      {sub && <p className="mt" style={{ margin: "14px 0 0", fontSize: 17, lineHeight: 1.55 }}>{sub}</p>}
    </div>
  );
}

function TopBar() {
  const { theme, setTheme } = useFg();
  return (
    <header className="fgTop gl">
      <Link to="/" aria-label="Toli home" className="row" style={{ gap: 0 }}><Logo size={34} fs={20} /></Link>
      <nav aria-label="Sections" className="row fgHide" style={{ gap: 4 }}>
        {SECTIONS.map(([id, t]) => <button key={id} className="fgTopLink" onClick={() => go(id)}>{t}</button>)}
      </nav>
      <span className="row" style={{ gap: 8 }}>
        <button className="rb" aria-label={theme === "dark" ? "Light mode" : "Dark mode"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")} style={{ width: 40, height: 40, background: "var(--card)" }}><Ic n={theme === "dark" ? "sun" : "moon"} s={17} /></button>
        <Link className="fgTopLink fgHide" to="/signin">Sign in</Link>
        <Link className="btn" to="/signin" style={{ minHeight: 44, padding: "0 20px" }}>Start buying</Link>
      </span>
    </header>
  );
}

function Hero() {
  const { state } = useFg();
  const onion = state?.pools.find((p) => p.good === "onion");
  return (
    <section className="frame fgFrame fgHomeHero" aria-label="Toli">
      <img className="ph drift" src={ph("vegshop")} alt="" style={{ objectPosition: "center 45%", maxHeight: "none" }} />
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,var(--m0),rgba(0,0,0,0) 45%),linear-gradient(90deg,var(--scrim),rgba(0,0,0,0) 55%)" }} />
      <div className="tab fgHide"><Field icon="pin" label="Area" value="Anna Nagar" caret={false} /><Field icon="basket" label="Goods" value="Red onion" caret={false} /><Field icon="rupee" label="Max price" value="₹31 / kg" caret={false} /></div>
      <div className="fgHeroCopy">
        <p className="chip" style={{ background: "rgba(255,255,255,.16)", color: "#fff", backdropFilter: "blur(10px)" }}><Ic n="spark" s={13} />Gemini · Google ADK · Chennai pilot</p>
        <h1 className="ghost fgHomeTitle">Buy Together,<br />Pay On Proof</h1>
        <p className="fgHomePara">Kitchens, kiranas and housing societies pool what they buy. Toli phones the mandi, bargains in Tanglish, and pays only when the photo proves the goods.</p>
        <div className="row" style={{ gap: 12, flexWrap: "wrap", marginTop: 26 }}>
          <Link className="btn" to="/signin" style={{ minHeight: 56, padding: "0 28px", fontSize: 16 }}>Start buying <Ic n="arrow" s={17} /></Link>
          <button className="btn2 fgOnPhoto" onClick={() => go("call")}><Ic n="play" s={16} />Hear Toli bargain</button>
        </div>
      </div>
      <div className="fgHomePool" style={{ background: "var(--s)", borderRadius: "0 44px 0 0", padding: "28px 32px 26px", zIndex: 3 }}>
        <h2 className="h" style={{ fontSize: 22, marginBottom: 8 }}>Find your pool</h2>
        <p className="mt" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>Say what you need. Toli matches you with kitchens nearby buying the same thing this week.</p>
        <div className="row sb" style={{ marginTop: 18 }}>
          <span><b style={{ fontSize: 50, fontWeight: 700, letterSpacing: "-.03em", lineHeight: 1 }}>{onion ? onion.members : 38}+</b><br /><span style={{ fontSize: 12, fontWeight: 700 }}>Kitchens in the onion pool</span></span>
          <span className="row" style={{ gap: 0 }}><Avs keys={["kitchen", "selvi", "royal"]} size={40} /><Link className="cb" to="/signin" aria-label="Join a pool" style={{ marginLeft: -6 }}><Ic n="ur" s={18} /></Link></span>
        </div>
      </div>
      <div className="gl fgHomeDeal" style={{ borderRadius: 34, padding: 24, zIndex: 3 }}>
        <b style={{ fontSize: 19 }}>Murugan Onion Traders</b>
        <p className="mt row" style={{ fontSize: 13, gap: 6, margin: "6px 0 0" }}><Ic n="pin" s={14} />Koyambedu Market, Chennai</p>
        <p className="mt" style={{ fontSize: 13, lineHeight: 1.5, margin: "12px 0" }}>Phone-only wholesaler. Toli called, bargained ₹32.60 down to ₹29.35 a kilo, and he said “Deal”.</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 14px", fontSize: 13, fontWeight: 600 }}>
          {([["basket", "5,507 kg pooled"], ["rupee", "₹29.35 / kg"], ["camera", "Grade A on photo"], ["phone", "Phone only"]] as [IconName, string][]).map(([n, x]) => <span key={x} className="row" style={{ gap: 7 }}><Ic n={n} s={15} />{x}</span>)}
        </div>
      </div>
    </section>
  );
}

function Numbers() {
  const { state } = useFg();
  const pools = state?.pools ?? [];
  const kitchens = pools.reduce((s, p) => s + p.members, 0);
  const best = pools.reduce((m, p) => Math.max(m, p.tierDiscount), 0);
  const items: [string, string, string][] = [
    [kitchens ? kitchens.toLocaleString("en-IN") : "…", "buyers pooling", "across open pools in Chennai"],
    [best ? `${Math.round(best * 100)}%` : "…", "big-buyer discount", "at the largest pool’s volume"],
    ["₹0", "advance to sellers", "money waits in each buyer’s bank"],
    ["7", "AI agents", "built with Google ADK, one job each"]];
  return (
    <section className="fgNumbers" aria-label="Toli in numbers">
      {items.map(([v, l, s]) => (
        <div key={l} className="card" style={{ borderRadius: 28, padding: "22px 24px" }}>
          <b style={{ fontSize: 40, letterSpacing: "-.03em", lineHeight: 1 }}>{v}</b>
          <p style={{ margin: "8px 0 2px", fontWeight: 700 }}>{l}</p><p className="mt" style={{ margin: 0, fontSize: 13 }}>{s}</p>
        </div>
      ))}
    </section>
  );
}

function How() {
  const steps: [IconName, string, string, string][] = [
    ["mic", "Say it", "Speak in the app or call: “150 kilo onion by Friday.” Gemini turns it into a clean order and reads it back.", "kitchen"],
    ["users", "Pool", "Toli joins you with kitchens nearby buying the same thing, so you buy at wholesale volume.", "society"],
    ["phone", "Bargain", "Toli phones the wholesalers at Koyambedu and bargains in Tamil and English. Anything outside your rules waits for your yes.", "murugan"],
    ["camera", "Pay on proof", "Your share is blocked in your own bank. The seller is paid only after the delivery photo passes the checks.", "onion"]];
  return (
    <section id="how" className="fgSec">
      <Head eyebrow="HOW IT WORKS" title={<>One order,<br />many kitchens</>} sub="Four steps, one voice. You talk, Toli does the running around, and you keep the savings." />
      <div className="fgGrid4">
        {steps.map(([n, t, d, k], i) => (
          <article key={t} className={i ? "card" : "gl"} style={{ borderRadius: 30, padding: 0, overflow: "hidden" }}>
            <img src={ph(k)} alt="" style={{ width: "100%", height: 170, objectFit: "cover", display: "block" }} />
            <div style={{ padding: "20px 22px 24px" }}>
              <span className="row" style={{ gap: 10 }}><span className="rb on" style={{ width: 40, height: 40 }}><Ic n={n} s={17} /></span><b className="mono lbl">STEP {i + 1}</b></span>
              <h3 className="h" style={{ fontSize: 22, margin: "14px 0 6px" }}>{t}</h3><p className="mt" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{d}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Call() {
  return (
    <section id="call" className="fgSec fgSplit">
      <div>
        <Head eyebrow="THE CALL" title={<>Toli picks up<br />the phone</>} sub="Most wholesalers at Koyambedu don’t use apps. So Toli calls them, on a real phone line, and bargains the way people there do." />
        {([["chat", "Tamil, English and the mix", "Gemini Live hears and speaks Tanglish, and reads every price back before it agrees."],
          ["wave", "Built for a loud market", "A noise filter cleans the line before Gemini hears it. The delay of every turn is measured."],
          ["shield", "Says it’s an AI, first", "Every call opens by saying so. Calls are kept to settle disputes."]] as [IconName, string, string][]).map(([n, a, b]) => (
          <p key={a} className="row" style={{ gap: 12, margin: "18px 0 0", alignItems: "flex-start", fontSize: 15 }}><span className="rb on" style={{ width: 38, height: 38, flex: "none" }}><Ic n={n} s={16} /></span><span><b>{a}</b><br /><span className="mt">{b}</span></span></p>
        ))}
        <Link className="btn2" to="/app/call" style={{ marginTop: 26 }}><Ic n="phone" s={16} />Try the live call screen</Link>
      </div>
      <div className="gl" style={{ borderRadius: 36, padding: 26, display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row sb"><span className="row" style={{ gap: 10 }}><img src={ph("murugan")} alt="" style={{ width: 44, height: 44, borderRadius: "50%", objectFit: "cover" }} /><span><b>Murugan</b><br /><span className="mt" style={{ fontSize: 12 }}>Koyambedu · phone call</span></span></span><Wave n={12} /></div>
        <Bubble who="Toli" me text="Vanakkam anna, I’m Toli, an AI calling for 38 kitchens. 5,500 kilo onion this Friday. Rate enna?" />
        <Bubble who="Murugan" text="Kilo 32.60 aagum. Big order na konjam kammi pannalam." sub="It’s ₹32.60 a kilo. For a big order I can come down a bit." />
        <Bubble who="Toli" me text="Pool-ku ₹29.35 kudutha, pay on delivery photo. Advance illa. Ok-va?" />
        <Bubble who="Murugan" text="Seri, deal. Friday kaalaiyila anuppuren." sub="Okay, deal. I’ll send it Friday morning." />
        <p className="fgNote" style={{ margin: "6px 0 0" }}>Sample call. Prices are indicative.</p>
      </div>
    </section>
  );
}

const TEAM: [IconName, string, string, boolean][] = [
  ["users", "Fusion", "Pools your need with nearby buyers", false], ["phone", "Caller", "Finds sellers, calls, counters", false],
  ["scale", "Deal", "Ranks quotes, checks your rules", false], ["shield", "Human", "Asks you. It can’t say yes itself", false],
  ["wallet", "Credit", "Partner lender’s check", true], ["lock", "Pay", "Blocks and releases UPI money", false], ["camera", "Vision", "Reads the delivery photo", true]];

function Agents() {
  return (
    <section id="agents" className="fgSec">
      <Head eyebrow="AI AGENTS · BUILT WITH GOOGLE ADK" title={<>Seven agents,<br />one job each</>}
        sub="An orchestrator plans the purchase and hands each step to one agent. Each agent has only its own tools. Code holds the money: no agent can approve a deal or pay on its own." />
      <div className="fgAgents">
        <div className="gl fgOrch" style={{ borderRadius: 30, padding: 24 }}>
          <span className="row" style={{ gap: 12 }}><span className="rb on" style={{ width: 48, height: 48 }}><Ic n="route" s={21} /></span><span><b style={{ fontSize: 20 }}>Orchestrator</b><br /><span className="mt" style={{ fontSize: 13 }}>Gemini Flash · plans and delegates</span></span></span>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 16 }}>
            <span className="chip"><Ic n="shield" s={12} />ToliGuard plugin on every step</span><span className="chip"><Ic n="globe" s={12} />A2A to partners</span><span className="chip"><Ic n="play" s={12} />Stops and resumes for you</span>
          </div>
        </div>
        <div className="fgTeamGrid">
          {TEAM.map(([n, t, d, a2a]) => (
            <div key={t} className="card" style={{ borderRadius: 24, padding: 18 }}>
              <span className="row sb"><span className="rb" style={{ width: 36, height: 36, background: "var(--acs)" }}><Ic n={n} s={16} /></span>{a2a ? <span className="chip okb">A2A</span> : null}</span>
              <b style={{ display: "block", marginTop: 12, fontSize: 16 }}>{t}</b><span className="mt" style={{ fontSize: 13 }}>{d}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="row" style={{ gap: 12, marginTop: 26, flexWrap: "wrap" }}>
        <Link className="btn" to="/ai/team"><Ic n="play" s={16} />Watch the team work</Link>
        <Link className="btn2" to="/ai/agent">See every step it takes</Link>
      </div>
    </section>
  );
}

function Promises() {
  return (
    <section className="fgSec">
      <Head eyebrow="SAFE MONEY" title="Three promises" center />
      <div className="fgGrid3">
        {([["lock", "Held, not paid", "Your share is blocked in your own bank with UPI Reserve Pay. Toli never holds your money."],
          ["camera", "Paid on proof", "Gemini reads the delivery photo; code checks grade and quantity. Only then is the seller paid."],
          ["users", "Your rules", "Price caps, no advances, and a limit above which you’re asked. Anything outside them waits for your yes."]] as [IconName, string, string][]).map(([n, t, d]) => (
          <div key={t} className="card" style={{ borderRadius: 30, padding: 28 }}>
            <span className="rb on" style={{ width: 48, height: 48 }}><Ic n={n} s={20} /></span>
            <h3 className="h" style={{ fontSize: 24, margin: "18px 0 8px" }}>{t}</h3><p className="mt" style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>{d}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Sellers() {
  return (
    <section id="sellers" className="fgSec fgSplit">
      <div className="fgPhotoCard" style={{ backgroundImage: `url(${ph("porters")})` }} role="img" aria-label="Porters at a Chennai market">
        <div className="gl" style={{ position: "absolute", left: 18, right: 18, bottom: 18, borderRadius: 26, padding: "18px 20px" }}>
          <b style={{ fontSize: 30, letterSpacing: "-.03em" }}>₹1.6 lakh</b><br /><span className="mt" style={{ fontSize: 13 }}>a typical pooled order, from one phone call</span>
        </div>
      </div>
      <div>
        <Head eyebrow="FOR SELLERS" title={<>Sell more,<br />chase less</>} sub="Toli brings 30 to 60 kitchens to you as one order. You answer the phone like always. No app needed." />
        <div className="fgGrid2" style={{ marginTop: 22 }}>
          {([["phone", "Works on any phone"], ["globe", "Tamil and English"], ["wallet", "Paid the day the photo passes"], ["shield", "Money is blocked before you load"]] as [IconName, string][]).map(([n, x]) => (
            <span key={x} className="card row" style={{ borderRadius: 20, padding: "14px 16px", gap: 10, fontSize: 14, fontWeight: 600 }}><Ic n={n} s={17} />{x}</span>
          ))}
        </div>
        <Link className="btn" to="/seller" style={{ marginTop: 24 }}>See the seller app <Ic n="arrow" s={16} /></Link>
      </div>
    </section>
  );
}

function Pricing() {
  const plans: [string, string, string, string[], boolean][] = [
    ["Kitchen", "Free", "pay 1% only on what you save", ["Unlimited pools", "Voice ordering", "Photo proof"], false],
    ["Kirana", "₹499", "a month, plus 1% of savings", ["Everything in Kitchen", "Credit up to ₹50,000", "Weekly price report"], true],
    ["Society", "₹2,999", "a month for up to 400 flats", ["Resident group buying", "Committee approvals", "Monthly statements"], false]];
  return (
    <section id="pricing" className="fgSec">
      <Head eyebrow="PRICING" title={<>Toli is paid<br />when you save</>} sub="No setup fee. Cancel any time. Indicative prices for the Chennai pilot." />
      <div className="fgGrid3">
        {plans.map(([n, p, sub, feats, hot]) => (
          <div key={n} className={hot ? "gl" : "card"} style={{ borderRadius: 32, padding: 28, outline: hot ? "3px solid var(--ac)" : undefined }}>
            <div className="row sb"><b style={{ fontSize: 20 }}>{n}</b>{hot && <span className="chip">Most picked</span>}</div>
            <p style={{ margin: "16px 0 0" }}><b style={{ fontSize: 46, letterSpacing: "-.03em" }}>{p}</b></p><p className="mt" style={{ margin: "2px 0 16px", fontSize: 14 }}>{sub}</p><hr className="hr" />
            {feats.map((f) => <p key={f} className="row" style={{ gap: 8, margin: "12px 0 0", fontSize: 15 }}><Ic n="check" s={15} c="var(--ok)" w={2.4} />{f}</p>)}
            <Link className={hot ? "btn" : "btn2"} to="/signin" style={{ width: "100%", marginTop: 22 }}>Start free</Link>
          </div>
        ))}
      </div>
    </section>
  );
}

function BuiltOn() {
  const items: [string, string][] = [["Gemini", "orders, bargaining, photo checks"], ["Gemini Live", "the phone voice"], ["Agent Development Kit", "the agent team, A2A"],
    ["Cloud Run", "Mumbai region"], ["Firestore", "pools, orders, calls, audit"], ["Cloud Storage", "delivery photos"], ["Secret Manager", "keys"], ["Vertex AI", "fallback with daily caps"]];
  return (
    <section className="fgSec">
      <Head eyebrow="WHAT IT RUNS ON" title="Built on Google" center />
      <div className="fgGrid4">
        {items.map(([a, b]) => <div key={a} className="card" style={{ borderRadius: 22, padding: "18px 20px" }}><b>{a}</b><br /><span className="mt" style={{ fontSize: 13 }}>{b}</span></div>)}
      </div>
    </section>
  );
}

function Faq() {
  const qs: [string, string][] = [
    ["Does Toli hold my money?", "No. Your share is blocked in your own bank with UPI Reserve Pay and released to the seller only when the delivery photo passes. In this prototype the payment step is a mock."],
    ["What if the seller wants an advance?", "Your rules say no advances, so Toli skips that seller or asks you first. Code enforces it; the AI can’t override it."],
    ["Who decides on a big order?", "You do. Anything above your limit or outside your rules goes to you for a yes or no. Nothing is ordered until you decide."],
    ["Does the seller know they’re talking to an AI?", "Yes. Every call opens by saying so, in Tamil or English."],
    ["Which languages work?", "Tamil, English and the mix in between today. Hindi is next."]];
  return (
    <section id="faq" className="fgSec" style={{ maxWidth: 900, margin: "0 auto" }}>
      <Head eyebrow="QUESTIONS" title="Asked often" center />
      {qs.map(([q, a]) => (
        <details key={q} className="card fgFaq" style={{ borderRadius: 22, padding: "18px 22px", marginTop: 10 }}>
          <summary style={{ fontWeight: 700, fontSize: 17, cursor: "pointer" }}>{q}</summary>
          <p className="mt" style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.55 }}>{a}</p>
        </details>
      ))}
    </section>
  );
}

function Footer() {
  return (
    <footer className="fgSec fgFoot">
      <div className="gl" style={{ borderRadius: 36, padding: "34px 34px 26px" }}>
        <div className="row sb" style={{ flexWrap: "wrap", gap: 20 }}>
          <span><Logo size={40} /><p className="mt" style={{ margin: "10px 0 0", maxWidth: 340, fontSize: 14 }}>Buy together. Pay on proof. A Chennai pilot for kitchens, kiranas and housing societies.</p></span>
          <Link className="btn" to="/signin">Start buying <Ic n="arrow" s={16} /></Link>
        </div>
        <div className="row" style={{ gap: 18, flexWrap: "wrap", marginTop: 26, fontSize: 14, fontWeight: 600 }}>
          {SECTIONS.map(([id, t]) => <button key={id} className="fgTopLink" style={{ padding: 0 }} onClick={() => go(id)}>{t}</button>)}
          <Link to="/app">Buyer app</Link><Link to="/seller">Seller app</Link><Link to="/ai/team">Agent team</Link><Link to="/ops">Ops desk</Link>
        </div>
        <p className="fgNote" style={{ marginTop: 22 }}>Prototype for Build with Gemini. People, sellers and prices are fictional or indicative. Photos: Wikimedia Commons (credits in the app’s art folder).</p>
      </div>
    </footer>
  );
}

export function Home({ section }: { section?: string }) {
  // after the app's own scroll-to-top on a route change, jump to the section the URL names (/how, /sellers, /pricing)
  useEffect(() => {
    if (!section) return;
    const ts = [150, 700].map((ms) => setTimeout(() => go(section, "instant" as ScrollBehavior), ms));
    return () => ts.forEach(clearTimeout);
  }, [section]);
  return (
    <Page photo="vegshop" className="fgHome">
      <TopBar />
      <Hero />
      <Numbers />
      <How />
      <Call />
      <Agents />
      <Promises />
      <Sellers />
      <Pricing />
      <BuiltOn />
      <Faq />
      <Footer />
    </Page>
  );
}
