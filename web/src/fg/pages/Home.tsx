// The homepage (canvas M1): one scrolling page. Hero, live numbers, how it works, the call, the ADK agent team,
// the three promises, sellers, pricing, what it runs on, questions. /how, /sellers and /pricing open the same page
// at their section. Numbers come from the live desk; people, sellers and prices are fictional or indicative.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { IconName } from "../icons";
import { useFg } from "../store";
import { Avs, BottomNav, Bubble, Field, Ic, Logo, Nav, Page, ph, Rail, Wave, type NavItem } from "../ui";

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

// Same frame as every app screen (Screen in ui.tsx): corner pills, notch tab, icon nav, profile and theme rail,
// ghost title. Laid out like the Frame Glass reference: copy top left, "Find your pool" card cut into the bottom-left
// corner, a glass deal card bottom right, and the mark between them.
const SITE_NAV: NavItem[] = [["home", "Home", "/"], ["route", "How it works", "/how"], ["spark", "AI agents", "/agents"], ["store", "For sellers", "/sellers"], ["rupee", "Pricing", "/pricing"]];


/** The photo window of the hero as one SVG path: a rounded window with the tab notch cut into the top edge and the
 * rail + "Find your pool" steps cut into the bottom-left, every corner a true arc (convex where the photo rounds,
 * concave where a cut-out rounds). Rebuilt from the live element sizes whenever the frame resizes. */
function windowPath(W: number, H: number, tab: { w: number; h: number }, rail: { w: number; top: number }, card: { w: number; top: number }) {
  const R = 42, f = 30, tr = 34, rr = 40, cr = 44;
  const x1 = (W - tab.w) / 2, x2 = (W + tab.w) / 2, D = tab.h;
  return [
    `M ${R} 0`, `L ${x1 - f} 0`, `A ${f} ${f} 0 0 1 ${x1} ${f}`, `L ${x1} ${D - tr}`, `A ${tr} ${tr} 0 0 0 ${x1 + tr} ${D}`,
    `L ${x2 - tr} ${D}`, `A ${tr} ${tr} 0 0 0 ${x2} ${D - tr}`, `L ${x2} ${f}`, `A ${f} ${f} 0 0 1 ${x2 + f} 0`,
    `L ${W - R} 0`, `A ${R} ${R} 0 0 1 ${W} ${R}`, `L ${W} ${H - R}`, `A ${R} ${R} 0 0 1 ${W - R} ${H}`,
    `L ${card.w + f} ${H}`, `A ${f} ${f} 0 0 1 ${card.w} ${H - f}`, `L ${card.w} ${card.top + cr}`, `A ${cr} ${cr} 0 0 0 ${card.w - cr} ${card.top}`,
    `L ${rail.w + f} ${card.top}`, `A ${f} ${f} 0 0 1 ${rail.w} ${card.top - f}`, `L ${rail.w} ${rail.top + rr}`, `A ${rr} ${rr} 0 0 0 ${rail.w - rr} ${rail.top}`,
    `L ${f} ${rail.top}`, `A ${f} ${f} 0 0 1 0 ${rail.top - f}`, `L 0 ${R}`, `A ${R} ${R} 0 0 1 ${R} 0`, "Z"].join(" ");
}

function useWindowClip(frame: React.RefObject<HTMLElement | null>, win: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const m = frame.current, w = win.current;
    if (!m || !w) return;
    const fit = () => {
      const tab = m.querySelector<HTMLElement>(".tab"), rail = m.querySelector<HTMLElement>(".fgRail"), card = m.querySelector<HTMLElement>(".fgPoolCard");
      if (!tab || !rail || !card || getComputedStyle(tab).display === "none") { w.style.clipPath = ""; return; }
      const W = m.clientWidth, H = m.clientHeight;
      w.style.clipPath = `path("${windowPath(W, H, { w: tab.offsetWidth, h: tab.offsetHeight }, { w: rail.offsetWidth, top: rail.offsetTop }, { w: card.offsetWidth, top: card.offsetTop })}")`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(m);
    m.querySelectorAll(".tab, .fgRail, .fgPoolCard").forEach((e) => ro.observe(e));
    return () => ro.disconnect();
  }, [frame, win]);
}

function Hero({ active }: { active: string }) {
  const { state } = useFg();
  const biggest = (state?.pools ?? []).reduce((m, p) => Math.max(m, p.members), 0); // the largest open pool right now
  const frame = useRef<HTMLElement>(null), win = useRef<HTMLDivElement>(null);
  useWindowClip(frame, win);
  return (
    <main ref={frame} className="frame fgFrame fgHomeHero" style={{ ["--gs" as any]: "104px" }}>
      <div ref={win} className="fgWin" aria-hidden="true">
      <img className="ph drift" src={ph("vegshop")} alt="" style={{ objectPosition: "center 45%" }} />
      {/* colour grade: the reference's dusk sky (ice blue → periwinkle → mauve) laid over the market photo */}
      <div className="fgGrade" aria-hidden="true" />
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg,var(--scrim),rgba(0,0,0,0) 45%)" }} />
      </div>
      <div className="fgPills">
        <Link className="pill fgSidePill" to="/signin" style={{ left: 78 }}><Ic n="ul" s={18} c="var(--ac2)" w={2} /><span>Buy</span></Link>
        <Link className="pill fgSidePill" to="/seller" style={{ right: 78, justifyContent: "space-between" }}><span>Sell</span><Ic n="ur" s={18} c="var(--ac2)" w={2} /></Link>
      </div>
      <div className="tab"><Field icon="pin" label="Area" value="Anna Nagar" /><Field icon="basket" label="Goods" value="Red onion" /><Field icon="rupee" label="Max price" value="₹31 / kg" /></div>
      <Nav items={SITE_NAV} active={active} />
      <Rail who="kitchen" />
      <h1 className="ghost fgHeroGhost">Buy Together,<br />Pay On Proof</h1>
      <p className="fgHeroPara" style={{ top: 358 }}>Kitchens, kiranas and housing societies pool what they buy. Toli phones the mandi, bargains in Tanglish, and pays only when the photo proves the goods.</p>
      <div className="fgHeroCards fgPoolCard">
        <h2 className="h" style={{ fontSize: 23, marginBottom: 10 }}>Find Your Pool</h2>
        <p className="mt" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>Say what you need. Toli matches you with kitchens near you buying the same thing this week.</p>
        <div className="row sb" style={{ marginTop: 24 }}>
          <span><b style={{ fontSize: 56, fontWeight: 700, letterSpacing: "-.03em", lineHeight: 1 }}>{biggest || 38}+</b><br /><span style={{ fontSize: 12, fontWeight: 700 }}>Kitchens this week</span></span>
          <span className="row" style={{ gap: 0 }}><Avs keys={["kitchen", "selvi", "royal"]} size={42} /><Link className="cb" to="/signin" aria-label="Join a pool" style={{ marginLeft: -6 }}><Ic n="ur" s={18} /></Link></span>
        </div>
      </div>
      <div className="gl glx fgHeroCards fgDealCard">
        <div className="row sb" style={{ alignItems: "flex-start" }}>
          <span><b style={{ fontSize: 22, fontWeight: 700 }}>Murugan Onion Traders</b><br /><span className="mt row" style={{ fontSize: 13, gap: 6, marginTop: 8 }}><Ic n="pin" s={14} />Koyambedu Market, Chennai</span></span>
          <Link className="cb" to="/app/calls" aria-label="Open the call"><Ic n="ur" s={18} /></Link>
        </div>
        <p className="mt" style={{ fontSize: 13, lineHeight: 1.5, margin: "14px 0" }}>Phone-only wholesaler. Toli called, bargained ₹32.60 down to ₹29.35 a kilo, and he said “Deal”.</p>
        <div className="fgDealFacts" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "9px 14px", fontSize: 13, fontWeight: 600 }}>
          {([["basket", "5,507 kg"], ["rupee", "₹29.35 / kg"], ["camera", "Grade A"], ["phone", "Phone only"]] as [IconName, string][]).map(([n, x]) => <span key={x} className="row" style={{ gap: 7 }}><Ic n={n} s={15} />{x}</span>)}
        </div>
        <div className="row" style={{ justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
          {([["phone", "Hear it", "call"], ["users", "Pool", "/signin"], ["spark", "Agents", "/ai/team"]] as [IconName, string, string][]).map(([n, l, to]) => (
            <span key={l} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, fontSize: 11 }}>
              {to === "call" ? <button className="cb" aria-label={l} onClick={() => go("call")} style={{ width: 42, height: 42 }}><Ic n={n} s={16} /></button>
                : <Link className="cb" to={to} aria-label={l} style={{ width: 42, height: 42 }}><Ic n={n} s={16} /></Link>}{l}
            </span>))}
        </div>
      </div>
      <Link to="/ai/team" className="fgHide fgHeroMark" aria-label="Meet the agent team"><img className="logo3d" src="/art/fg/brand/toli-mark-dark.png" alt="" /></Link>
    </main>
  );
}


// The people Toli works for: a fan of portrait cards on a dark stage (canvas S7 web landing).
const PEOPLE: [string, string, string, string][] = [
  ["selvi", "Selvi", "Kirana owner, Anna Nagar", "#3fd0c9"], ["kitchen", "Senthil", "Kitchen, 120 meals a day", "#ff9a4d"],
  ["murugan", "Murugan", "Phone only · “Deal”", "#ffffff"], ["royal", "Royal Agro", "Koyambedu wholesaler", "#a98bff"], ["dealer", "Arjun", "Housing society, 400 flats", "#ff7ab8"]];

function People() {
  return (
    <section className="fgStage" aria-label="The people Toli works for">
      <div className="fgStageHead">
        <p className="lbl" style={{ margin: 0, letterSpacing: ".14em", color: "rgba(214,206,255,.7)" }}>ONE VOICE FOR THE WHOLE MARKET</p>
        <h2 className="fgStageTitle">Real kitchens, real sellers, one voice.</h2>
        <p style={{ margin: "12px auto 0", maxWidth: 560, color: "rgba(226,222,248,.72)", fontSize: 16, lineHeight: 1.55 }}>Speak once and Toli pools the order, rings the traders who have no app, and pays only on proof.</p>
        <button className="btn fgStageBtn" onClick={() => go("call")}><Ic n="play" s={15} />Hear a live call</button>
      </div>
      <div className="fgFan">
        {PEOPLE.map(([k, name, role, glow], i) => (
          <figure key={k} className={`fgFanCard fgFan${i}`} style={{ ["--glow" as any]: glow }}>
            <img src={ph(k)} alt="" loading="lazy" />
            <figcaption><b>{name}</b><span>{role}</span></figcaption>
          </figure>
        ))}
      </div>
      <p className="fgNote" style={{ textAlign: "center", color: "rgba(226,222,248,.5)", margin: "22px 0 0", fontSize: 12 }}>People and businesses are fictional, shown for the pilot.</p>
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

const ACTIVE: Record<string, string> = { how: "route", agents: "spark", sellers: "store", pricing: "rupee" };

export function Home({ section }: { section?: string }) {
  // after the app's own scroll-to-top on a route change, jump to the section the URL names (/how, /sellers, /pricing)
  useEffect(() => {
    if (!section) return;
    const ts = [150, 700].map((ms) => setTimeout(() => go(section, "instant" as ScrollBehavior), ms));
    return () => ts.forEach(clearTimeout);
  }, [section]);
  return (
    <Page photo="vegshop" className="fgHome">
      <Hero active={ACTIVE[section ?? ""] ?? "home"} />
      <People />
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
      <BottomNav />
    </Page>
  );
}
